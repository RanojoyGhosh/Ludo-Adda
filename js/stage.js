import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';

// ---------- tiny tween helper ----------
const tweens = new Set();
export const ease = {
  linear: (t) => t,
  out: (t) => 1 - Math.pow(1 - t, 3),
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t) => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
};
export function tween(ms, fn, e = ease.inOut) {
  return new Promise((res) => {
    tweens.add({ start: performance.now(), ms, fn, e, res });
  });
}
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function stepTweens(now) {
  for (const tw of tweens) {
    const t = Math.min(1, (now - tw.start) / tw.ms);
    tw.fn(tw.e(t), t);
    if (t >= 1) { tweens.delete(tw); tw.res(); }
  }
}

// ---------- procedural textures ----------
function woodTexture(w = 1024, h = 1024, base = '#6b4226', dark = '#4a2c17') {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  // planks
  const planks = 6;
  for (let p = 0; p < planks; p++) {
    const y0 = (p * h) / planks;
    const tint = (Math.random() - 0.5) * 18;
    g.fillStyle = `rgba(${tint > 0 ? 255 : 0},${tint > 0 ? 220 : 0},${tint > 0 ? 180 : 0},${Math.abs(tint) / 255})`;
    g.fillRect(0, y0, w, h / planks);
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = `rgba(40,20,8,${0.05 + Math.random() * 0.12})`;
      g.lineWidth = 0.6 + Math.random() * 2.2;
      g.beginPath();
      const yy = y0 + Math.random() * (h / planks);
      g.moveTo(0, yy);
      for (let x = 0; x <= w; x += 32) {
        g.lineTo(x, yy + Math.sin(x * 0.01 + i) * 3 + Math.sin(x * 0.043 + p) * 1.5);
      }
      g.stroke();
    }
    // a knot here and there
    if (Math.random() < 0.7) {
      const kx = Math.random() * w, ky = y0 + (0.3 + Math.random() * 0.4) * (h / planks);
      for (let r = 26; r > 2; r -= 3) {
        g.strokeStyle = `rgba(40,20,8,${0.12})`;
        g.beginPath(); g.ellipse(kx, ky, r * 2.2, r * 0.7, 0, 0, Math.PI * 2); g.stroke();
      }
    }
    g.fillStyle = dark;
    g.fillRect(0, y0, w, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function diceFace(n) {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  g.fillStyle = '#fbf6ea'; g.fillRect(0, 0, s, s);
  const grd = g.createRadialGradient(s / 2, s / 2, s * 0.2, s / 2, s / 2, s * 0.75);
  grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(120,90,40,0.18)');
  g.fillStyle = grd; g.fillRect(0, 0, s, s);
  const P = { a: 0.26, b: 0.5, c: 0.74 };
  const spots = {
    1: [['b', 'b']], 2: [['a', 'a'], ['c', 'c']], 3: [['a', 'a'], ['b', 'b'], ['c', 'c']],
    4: [['a', 'a'], ['c', 'a'], ['a', 'c'], ['c', 'c']],
    5: [['a', 'a'], ['c', 'a'], ['b', 'b'], ['a', 'c'], ['c', 'c']],
    6: [['a', 'a'], ['c', 'a'], ['a', 'b'], ['c', 'b'], ['a', 'c'], ['c', 'c']],
  }[n];
  const red = n === 1 || n === 4; // like the dice we grew up with
  for (const [x, y] of spots) {
    const r = n === 1 ? 34 : 22;
    const px = P[x] * s, py = P[y] * s;
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath(); g.arc(px + 2, py + 3, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = red ? '#c0262d' : '#1d1b1a';
    g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// face order of a box: +x, -x, +y, -y, +z, -z
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
const FACE_EULER = { 1: [0, 0], 6: [Math.PI, 0], 2: [-Math.PI / 2, 0], 5: [Math.PI / 2, 0], 3: [0, Math.PI / 2], 4: [0, -Math.PI / 2] };

// ---------- the stage ----------
export class Stage {
  constructor(container) {
    this.container = container;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    this.camera.position.set(0, 16, 14);

    const ctl = (this.controls = new OrbitControls(this.camera, r.domElement));
    ctl.enableDamping = true;
    ctl.dampingFactor = 0.08;
    ctl.enablePan = false;
    ctl.minPolarAngle = 0.12;
    ctl.maxPolarAngle = 1.12;
    ctl.rotateSpeed = 0.6;
    ctl.zoomSpeed = 0.7;

    // warm room light, like a lamp over the table
    this.scene.add(new THREE.HemisphereLight(0xfff1dc, 0x3a2414, 0.9));
    const sun = (this.sun = new THREE.DirectionalLight(0xffe2b8, 2.3));
    sun.position.set(-6, 18, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 50;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    const fill = new THREE.PointLight(0xffb37a, 30, 40, 2);
    fill.position.set(10, 6, -8);
    this.scene.add(fill);

    // table
    const wood = woodTexture();
    wood.repeat.set(3, 3);
    const table = new THREE.Mesh(
      new THREE.CircleGeometry(40, 64),
      new THREE.MeshStandardMaterial({ map: wood, roughness: 0.62, metalness: 0.0 })
    );
    table.rotation.x = -Math.PI / 2;
    table.position.y = -0.62;
    table.receiveShadow = true;
    this.scene.add(table);

    this.world = new THREE.Group();
    this.scene.add(this.world);

    this.buildDice();

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.hoverables = [];
    this.onPick = null;
    this.onHover = null;
    this._hover = null;
    this.frameHooks = new Set();

    const dom = r.domElement;
    let downAt = null;
    dom.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY, performance.now()]; });
    dom.addEventListener('pointerup', (e) => {
      if (!downAt) return;
      const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
      const quick = performance.now() - downAt[2] < 450;
      downAt = null;
      if (moved < 8 && quick) {
        const hit = this.pick(e);
        if (hit && this.onPick) this.onPick(hit);
      }
    });
    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const hit = this.pick(e);
      if (hit !== this._hover) {
        this._hover = hit;
        dom.style.cursor = hit ? 'pointer' : '';
        if (this.onHover) this.onHover(hit);
      }
    });

    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.clock = new THREE.Clock();
    r.setAnimationLoop(() => this.frame());
  }

  pick(e) {
    if (!this.hoverables.length) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.hoverables, true);
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.pickId) o = o.parent;
      if (o) return o.userData.pickId;
    }
    return null;
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.boardSize) this.fit(this.boardSize, false);
  }

  // place the camera so the whole board is visible on this screen
  fit(size, animate = true) {
    this.boardSize = size;
    const aspect = this.camera.aspect;
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const portrait = aspect < 0.8;
    const need = size * 0.5 + (portrait ? 0.75 : 2.3);
    const hDist = need / Math.tan(fov / 2);
    const wDist = need / (Math.tan(fov / 2) * aspect);
    const dist = Math.max(hDist, wDist * (portrait ? 0.9 : 1));
    const tilt = portrait ? 0.3 : 0.6; // portrait phones look more top-down
    const target = new THREE.Vector3(0, 0, portrait ? 0.9 : 1.6);
    const to = new THREE.Vector3(0, Math.cos(tilt) * dist, Math.sin(tilt) * dist).add(target);
    this.controls.minDistance = dist * 0.55;
    this.controls.maxDistance = dist * 1.5;
    if (!animate) {
      this.camera.position.copy(to);
      this.controls.target.copy(target);
      return Promise.resolve();
    }
    const from = this.camera.position.clone();
    const fromT = this.controls.target.clone();
    return tween(1400, (k) => {
      this.camera.position.lerpVectors(from, to, k);
      this.controls.target.lerpVectors(fromT, target, k);
    }, ease.inOut);
  }

  clearWorld() {
    while (this.world.children.length) {
      const o = this.world.children.pop();
      o.traverse?.((m) => {
        m.geometry?.dispose?.();
        if (m.material) [].concat(m.material).forEach((mt) => { mt.map?.dispose?.(); mt.dispose?.(); });
      });
    }
    this.hoverables = [];
    this.frameHooks.clear();
  }

  buildDice() {
    const mats = FACE_VALUES.map((v) => new THREE.MeshStandardMaterial({ map: diceFace(v), roughness: 0.35 }));
    const d = (this.dice = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 5, 0.14), mats));
    d.castShadow = true;
    d.rotation.order = 'YXZ';
    d.userData.pickId = 'dice';
    this.diceRest = new THREE.Vector3(0, 0.5, 0);
    d.position.copy(this.diceRest);
    d.visible = false;
    this.scene.add(d);

    // soft glow ring under the dice when it is your turn
    const ring = (this.diceRing = new THREE.Mesh(
      new THREE.RingGeometry(0.78, 0.95, 48),
      new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0, depthWrite: false })
    ));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    this.scene.add(ring);
    this.diceGlow = false;
  }

  setDiceSpot(x, z, color, y = 0.385) {
    this.diceRest.set(x, y, z);
    this.dice.position.copy(this.diceRest);
    this.diceRing.position.set(x, this.diceRest.y - 0.47, z);
    this.dice.visible = true;
    if (color) this.diceRing.material.color.set(color);
  }

  setDiceGlow(on, color) {
    this.diceGlow = on;
    if (color) this.diceRing.material.color.set(color);
  }

  showDiceValue(v) {
    const [x, z] = FACE_EULER[v] || [0, 0];
    this.dice.rotation.set(x, this.dice.rotation.y, z);
  }

  async rollDice(v) {
    const d = this.dice;
    const [tx, tz] = FACE_EULER[v];
    const ty = (Math.random() - 0.5) * 0.8;
    const sx = tx + Math.PI * 2 * (2 + Math.floor(Math.random() * 2)) * (Math.random() < 0.5 ? -1 : 1);
    const sz = tz + Math.PI * 2 * (1 + Math.floor(Math.random() * 2)) * (Math.random() < 0.5 ? -1 : 1);
    const sy = ty + Math.PI * (Math.random() - 0.5) * 4;
    const base = this.diceRest.clone();
    const dr = this.diceDrift ?? 1.2;
    const drift = new THREE.Vector3((Math.random() - 0.5) * dr, 0, (Math.random() - 0.5) * dr);
    // lift
    await tween(140, (k) => { d.position.y = base.y + k * 0.6; }, ease.out);
    await tween(900, (k, raw) => {
      d.rotation.x = sx + (tx - sx) * k;
      d.rotation.y = sy + (ty - sy) * k;
      d.rotation.z = sz + (tz - sz) * k;
      // bouncing: three hops getting smaller
      const b = raw < 0.45 ? Math.sin((raw / 0.45) * Math.PI) * 2.0 :
        raw < 0.75 ? Math.sin(((raw - 0.45) / 0.3) * Math.PI) * 0.6 :
          Math.sin(((raw - 0.75) / 0.25) * Math.PI) * 0.15;
      d.position.y = base.y + Math.max(0, b) + (raw < 0.45 ? 0.6 * (1 - raw / 0.45) : 0);
      const sway = Math.sin(raw * Math.PI);
      d.position.x = base.x + drift.x * sway;
      d.position.z = base.z + drift.z * sway;
    }, ease.out);
    d.position.copy(base);
    d.rotation.set(tx, ty, tz);
    // tiny settle squash
    await tween(160, (k) => { const s = 1 - Math.sin(k * Math.PI) * 0.06; d.scale.set(1 / s, s, 1 / s); }, ease.linear);
    d.scale.set(1, 1, 1);
  }

  frame() {
    const now = performance.now();
    const dt = this.clock.getDelta();
    stepTweens(now);
    for (const f of this.frameHooks) f(now / 1000, dt);
    const ring = this.diceRing;
    const target = this.diceGlow ? 0.55 + Math.sin(now / 260) * 0.3 : 0;
    ring.material.opacity += (target - ring.material.opacity) * 0.15;
    if (this.diceGlow && this.dice.visible) {
      this.dice.position.y = this.diceRest.y + Math.abs(Math.sin(now / 380)) * 0.12;
      const s = 1 + Math.sin(now / 260) * 0.05;
      ring.scale.set(s, s, s);
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}

// ---------- pawn ----------
const pawnGeo = (() => {
  const pts = [
    [0, 0], [0.36, 0], [0.38, 0.05], [0.36, 0.11], [0.27, 0.16], [0.2, 0.26],
    [0.15, 0.42], [0.13, 0.52], [0.2, 0.56], [0.2, 0.6], [0.12, 0.63],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  // round head
  for (let i = 0; i <= 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * Math.PI;
    pts.push(new THREE.Vector2(Math.cos(a) * 0.19, 0.8 + Math.sin(a) * 0.19));
  }
  const g = new THREE.LatheGeometry(pts, 40);
  g.computeVertexNormals();
  return g;
})();

export function makePawn(hex) {
  const grp = new THREE.Group();
  const m = new THREE.MeshPhysicalMaterial({
    color: hex, roughness: 0.28, metalness: 0.0, clearcoat: 0.8, clearcoatRoughness: 0.2,
  });
  const body = new THREE.Mesh(pawnGeo, m);
  body.castShadow = true;
  body.receiveShadow = true;
  grp.add(body);
  // white band so pawns read well on their own colour
  const band = new THREE.Mesh(
    new THREE.TorusGeometry(0.205, 0.025, 8, 32),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 })
  );
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.58;
  grp.add(band);
  // highlight ring (shown when the pawn can move)
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.4, 0.5, 40),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  grp.add(ring);
  grp.userData.ring = ring;
  grp.userData.body = body;
  // bigger invisible hit area so fingers can tap it
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.1, 12), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = 0.5;
  grp.add(hit);
  grp.scale.setScalar(0.95);
  return grp;
}

export { THREE, woodTexture };
