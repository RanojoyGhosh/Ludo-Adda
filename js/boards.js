import { THREE, tween, ease, wait, makePawn, woodTexture } from './stage.js';
import {
  COLORS, LUDO_TRACK, LUDO_START, LUDO_SAFE, LUDO_HOME_COL, LUDO_YARD, LUDO_END,
  ludoPoint, SNAKES, LADDERS,
} from './engine.js';
import { sfx } from './audio.js';

const FONT = '"Baloo 2", "Trebuchet MS", system-ui, sans-serif';
const SEAT_HEX = COLORS.map((c) => c.hex);
const SEAT_SOFT = ['#f6c9c3', '#bfe3cb', '#fbe5a1', '#c3d6f5'];

function canvasTex(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function paperGrain(g, w, h, alpha = 0.05) {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 255 * alpha;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

function star(g, cx, cy, r, fill, stroke) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath();
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = r * 0.12; g.stroke(); }
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// A wooden tray that the printed board sits in
function boardBase(size, tex) {
  const grp = new THREE.Group();
  const wood = woodTexture(512, 512, '#7a4a2a', '#4b2b16');
  const frameMat = new THREE.MeshStandardMaterial({ map: wood, roughness: 0.55 });
  const t = 0.5, rim = 0.45;
  const base = new THREE.Mesh(new THREE.BoxGeometry(size + rim * 2, t, size + rim * 2), frameMat);
  base.position.y = -t / 2 - 0.12;
  base.castShadow = true; base.receiveShadow = true;
  grp.add(base);
  // raised rim
  const rimH = 0.18;
  const sides = [
    [size + rim * 2, rim, 0, -(size / 2 + rim / 2)],
    [size + rim * 2, rim, 0, size / 2 + rim / 2],
    [rim, size, -(size / 2 + rim / 2), 0],
    [rim, size, size / 2 + rim / 2, 0],
  ];
  for (const [w, d, x, z] of sides) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, rimH, d), frameMat);
    m.position.set(x, -0.12 + rimH / 2, z);
    m.castShadow = true; m.receiveShadow = true;
    grp.add(m);
  }
  const top = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78 })
  );
  top.rotation.x = -Math.PI / 2;
  top.position.y = -0.115;
  top.receiveShadow = true;
  grp.add(top);
  return grp;
}

// Spread pawns that share a spot so all of them are visible
function spread(n, i) {
  if (n <= 1) return [0, 0, 1];
  const r = n === 2 ? 0.2 : 0.24;
  const a = (i / n) * Math.PI * 2 + Math.PI / 4;
  return [Math.cos(a) * r, Math.sin(a) * r, n === 2 ? 0.8 : 0.68];
}

async function hop(pawn, to, ms = 190, h = 0.55) {
  const from = pawn.position.clone();
  await tween(ms, (k) => {
    pawn.position.lerpVectors(from, to, k);
    pawn.position.y = from.y + (to.y - from.y) * k + Math.sin(k * Math.PI) * h;
  }, ease.inOut);
  // little squash when it lands
  const s0 = pawn.userData.baseScale || 0.95;
  tween(120, (k) => {
    const q = Math.sin(k * Math.PI) * 0.12;
    pawn.scale.set(s0 * (1 + q * 0.5), s0 * (1 - q), s0 * (1 + q * 0.5));
  }, ease.linear).then(() => pawn.scale.setScalar(s0));
}

// =====================================================================
// LUDO
// =====================================================================
function ludoTexture() {
  const S = 2048, C = S / 15;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#f8f0e1'; g.fillRect(0, 0, S, S);

  const cell = (x, y, fill) => {
    g.fillStyle = fill; g.fillRect(x * C, y * C, C, C);
    g.strokeStyle = '#3b2a1e'; g.lineWidth = 3;
    g.strokeRect(x * C + 1.5, y * C + 1.5, C - 3, C - 3);
  };

  // track
  LUDO_TRACK.forEach(([x, y]) => cell(x, y, '#fffaf0'));
  // home columns
  LUDO_HOME_COL.forEach((col, s) => col.forEach(([x, y]) => cell(x, y, SEAT_HEX[s])));
  // starting squares
  LUDO_START.forEach((ti, s) => {
    const [x, y] = LUDO_TRACK[ti];
    cell(x, y, SEAT_HEX[s]);
    star(g, (x + 0.5) * C, (y + 0.5) * C, C * 0.3, 'rgba(255,255,255,0.85)');
  });
  // safe stars
  [...LUDO_SAFE].filter((i) => !LUDO_START.includes(i)).forEach((i) => {
    const [x, y] = LUDO_TRACK[i];
    star(g, (x + 0.5) * C, (y + 0.5) * C, C * 0.32, null, '#8a7563');
  });
  // little arrows showing the way into each home column
  const arrows = [[0, 7, 0], [7, 0, Math.PI / 2], [14, 7, Math.PI], [7, 14, -Math.PI / 2]];
  arrows.forEach(([x, y, rot], s) => {
    g.save();
    g.translate((x + 0.5) * C, (y + 0.5) * C);
    g.rotate(rot);
    g.fillStyle = SEAT_HEX[s];
    g.beginPath();
    g.moveTo(C * 0.3, 0); g.lineTo(-C * 0.15, -C * 0.25); g.lineTo(-C * 0.05, 0); g.lineTo(-C * 0.15, C * 0.25);
    g.closePath(); g.fill();
    g.restore();
  });

  // yards
  const yardOrigin = [[0, 0], [9, 0], [9, 9], [0, 9]];
  yardOrigin.forEach(([ox, oy], s) => {
    g.fillStyle = SEAT_HEX[s];
    g.fillRect(ox * C, oy * C, 6 * C, 6 * C);
    g.strokeStyle = '#3b2a1e'; g.lineWidth = 4;
    g.strokeRect(ox * C + 2, oy * C + 2, 6 * C - 4, 6 * C - 4);
    g.fillStyle = '#fffaf0';
    roundRect(g, (ox + 0.85) * C, (oy + 0.85) * C, 4.3 * C, 4.3 * C, C * 0.35);
    g.fill();
    g.lineWidth = 3; g.stroke();
    LUDO_YARD[s].forEach(([x, y]) => {
      g.fillStyle = SEAT_SOFT[s];
      g.beginPath(); g.arc(x * C, y * C, C * 0.55, 0, Math.PI * 2); g.fill();
      g.strokeStyle = SEAT_HEX[s]; g.lineWidth = 8; g.stroke();
    });
  });

  // centre
  const m = 7.5 * C;
  const tri = [
    [[6, 6], [6, 9]], [[6, 6], [9, 6]], [[9, 6], [9, 9]], [[6, 9], [9, 9]],
  ];
  tri.forEach(([[ax, ay], [bx, by]], s) => {
    g.fillStyle = SEAT_HEX[s];
    g.beginPath(); g.moveTo(ax * C, ay * C); g.lineTo(bx * C, by * C); g.lineTo(m, m); g.closePath(); g.fill();
    g.strokeStyle = '#3b2a1e'; g.lineWidth = 3; g.stroke();
  });
  g.fillStyle = '#fffaf0';
  g.beginPath(); g.arc(m, m, C * 0.38, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#3b2a1e'; g.lineWidth = 3; g.stroke();
  star(g, m, m, C * 0.26, '#e2a72e');

  g.strokeStyle = '#3b2a1e'; g.lineWidth = 6; g.strokeRect(3, 3, S - 6, S - 6);
  paperGrain(g, S, S, 0.045);
  return canvasTex(c);
}

export class LudoView {
  constructor(stage) {
    this.stage = stage;
    this.size = 15;
    this.group = new THREE.Group();
    this.group.add(boardBase(15, ludoTexture()));
    stage.world.add(this.group);
    this.pawns = [];
    this.movable = null;
    this.hovered = null;
    this.busyTok = null;
    stage.frameHooks.add((t) => this.tick(t));
  }

  w(gx, gy, y = 0) { return new THREE.Vector3(gx - 7.5, y - 0.11, gy - 7.5); }

  setPlayers(players) {
    this.pawns.forEach((arr) => arr.forEach((p) => this.group.remove(p)));
    this.players = players;
    this.pawns = players.map((pl) => [0, 1, 2, 3].map(() => {
      const p = makePawn(SEAT_HEX[pl.seat]);
      p.userData.baseScale = 0.95;
      this.group.add(p);
      return p;
    }));
  }

  diceSpot(pi) {
    const seat = this.players[pi].seat;
    const c = [[3, 3], [12, 3], [12, 12], [3, 12]][seat];
    return { x: c[0] - 7.5, z: c[1] - 7.5, color: SEAT_HEX[seat], drift: 0.08 };
  }

  targets(state) {
    // where every pawn should stand, with sharing handled
    const spots = new Map();
    const out = this.players.map(() => []);
    state.tokens.forEach((arr, pi) => arr.forEach((p, ti) => {
      const [gx, gy] = ludoPoint(this.players[pi].seat, ti, p);
      const key = p < 0 ? `y${pi}-${ti}` : p === LUDO_END ? `f${pi}` : `${gx},${gy}`;
      if (!spots.has(key)) spots.set(key, []);
      spots.get(key).push([pi, ti, gx, gy]);
    }));
    for (const list of spots.values()) {
      list.forEach(([pi, ti, gx, gy], i) => {
        const [dx, dz, s] = spread(list.length, i);
        out[pi][ti] = { pos: this.w(gx + dx, gy + dz), scale: 0.95 * s };
      });
    }
    return out;
  }

  sync(state, animate = true) {
    const t = this.targets(state);
    const jobs = [];
    t.forEach((arr, pi) => arr.forEach(({ pos, scale }, ti) => {
      const p = this.pawns[pi][ti];
      p.userData.baseScale = scale;
      if (!animate) { p.position.copy(pos); p.scale.setScalar(scale); return; }
      const from = p.position.clone(), s0 = p.scale.x;
      if (from.distanceTo(pos) < 0.001 && Math.abs(s0 - scale) < 0.001) return;
      jobs.push(tween(260, (k) => { p.position.lerpVectors(from, pos, k); p.scale.setScalar(s0 + (scale - s0) * k); }, ease.out));
    }));
    return Promise.all(jobs);
  }

  pointOf(pi, ti, p) {
    const [gx, gy] = ludoPoint(this.players[pi].seat, ti, p);
    return this.w(gx, gy);
  }

  async play(ev) {
    if (ev.t === 'move') {
      const pawn = this.pawns[ev.p][ev.tok];
      this.busyTok = pawn;
      pawn.userData.baseScale = 0.95;
      pawn.scale.setScalar(0.95);
      if (ev.from < 0) {
        sfx.pick();
        await hop(pawn, this.pointOf(ev.p, ev.tok, 0), 480, 1.6);
        sfx.hop();
      } else {
        for (let i = 0; i < ev.path.length; i++) {
          const p = ev.path[i];
          const last = i === ev.path.length - 1;
          const ms = last ? 230 : 165;
          await hop(pawn, this.pointOf(ev.p, ev.tok, p), ms, p === LUDO_END ? 1.2 : 0.5);
          sfx.hop(i);
        }
        if (ev.to === LUDO_END) sfx.home();
      }
      this.busyTok = null;
    } else if (ev.t === 'capture') {
      const pawn = this.pawns[ev.p][ev.tok];
      sfx.capture();
      await wait(80);
      const to = this.pointOf(ev.p, ev.tok, -1);
      const from = pawn.position.clone();
      await tween(750, (k) => {
        pawn.position.lerpVectors(from, to, k);
        pawn.position.y = from.y + Math.sin(k * Math.PI) * 3.2;
        pawn.rotation.z = k * Math.PI * 2;
      }, ease.inOut);
      pawn.rotation.z = 0;
    }
  }

  setMovable(list) {
    this.movable = list;
    const pawns = list ? list.map((m) => m.pawn) : [];
    this.stage.hoverables = pawns.slice();
    pawns.forEach((p, i) => { p.userData.pickId = 'tok:' + list[i].tok; });
    if (!list) this.pawns.flat().forEach((p) => { p.userData.pickId = null; });
  }

  setHover(id) { this.hovered = id; }

  tick(t) {
    const set = new Set(this.movable ? this.movable.map((m) => m.pawn) : []);
    this.pawns.flat().forEach((p, idx) => {
      const ring = p.userData.ring;
      const on = set.has(p);
      const target = on ? 0.6 + Math.sin(t * 6) * 0.3 : 0;
      ring.material.opacity += (target - ring.material.opacity) * 0.2;
      if (on && p !== this.busyTok) {
        const isHover = this.hovered && p.userData.pickId === this.hovered;
        p.userData.body.position.y = Math.abs(Math.sin(t * 4 + idx)) * 0.18 + (isHover ? 0.15 : 0);
        const s = isHover ? 1.12 : 1;
        p.userData.body.scale.lerp(new THREE.Vector3(s, s, s), 0.2);
      } else {
        p.userData.body.position.y *= 0.8;
        p.userData.body.scale.lerp(new THREE.Vector3(1, 1, 1), 0.2);
      }
    });
  }
}

// =====================================================================
// SNAKES & LADDERS
// =====================================================================
export function sqToGrid(n) {
  const row = Math.floor((n - 1) / 10);
  const k = (n - 1) % 10;
  const col = row % 2 === 0 ? k : 9 - k;
  return [col, row];
}

const SNAKE_TILE = ['#f4d9a6', '#cfe6c8', '#f6c4b0', '#c9dcef', '#f3e3b5'];

function snakesTexture() {
  const S = 2000, C = S / 10;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  for (let n = 1; n <= 100; n++) {
    const [col, row] = sqToGrid(n);
    const x = col * C, y = (9 - row) * C;
    g.fillStyle = SNAKE_TILE[(col + row * 2) % 5];
    g.fillRect(x, y, C, C);
    g.strokeStyle = 'rgba(59,42,30,0.55)'; g.lineWidth = 3;
    g.strokeRect(x + 1.5, y + 1.5, C - 3, C - 3);
    g.fillStyle = '#3b2a1e';
    g.font = `800 ${C * 0.3}px ${FONT}`;
    g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillText(String(n), x + C * 0.08, y + C * 0.04);
  }
  // start and finish
  const lab = (n, text, color) => {
    const [col, row] = sqToGrid(n);
    const x = (col + 0.5) * C, y = (9 - row + 0.66) * C;
    g.font = `800 ${C * 0.2}px ${FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(text, x, y);
  };
  lab(1, 'START', '#a33a26');
  const [c100, r100] = sqToGrid(100);
  star(g, (c100 + 0.62) * C, (9 - r100 + 0.55) * C, C * 0.28, '#e2a72e', '#9a6a12');
  g.strokeStyle = '#3b2a1e'; g.lineWidth = 8; g.strokeRect(4, 4, S - 8, S - 8);
  paperGrain(g, S, S, 0.04);
  return canvasTex(c);
}

function snakeSkin(base, band, belly) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, 128);
  // diamond back pattern
  g.fillStyle = band;
  for (let x = 0; x < 256; x += 64) {
    g.beginPath();
    g.moveTo(x, 64); g.lineTo(x + 32, 30); g.lineTo(x + 64, 64); g.lineTo(x + 32, 98); g.closePath(); g.fill();
  }
  g.fillStyle = belly;
  g.fillRect(0, 0, 256, 14); g.fillRect(0, 114, 256, 14);
  // scales
  g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 1;
  for (let y = 0; y < 128; y += 10) for (let x = (y / 10) % 2 ? 0 : 6; x < 256; x += 12) {
    g.beginPath(); g.arc(x, y, 6, 0, Math.PI); g.stroke();
  }
  const t = canvasTex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const SNAKE_STYLES = [
  ['#3f8f3a', '#1f5223', '#d9e07a'],
  ['#d0632b', '#6b2a12', '#f2c46d'],
  ['#7a4fa3', '#3c2357', '#e6c7f0'],
  ['#2a8f8a', '#13504d', '#bfe8d8'],
  ['#c9a227', '#5a4508', '#f6e7a3'],
  ['#b8323a', '#3a0f12', '#f0b0a8'],
];

export class SnakesView {
  constructor(stage) {
    this.stage = stage;
    this.size = 10;
    this.group = new THREE.Group();
    this.group.add(boardBase(10, snakesTexture()));
    stage.world.add(this.group);
    this.curves = {};
    this.tongues = [];
    this.buildSnakes();
    this.buildLadders();
    this.pawns = [];
    stage.frameHooks.add((t) => this.tick(t));
  }

  w(n, y = 0) {
    if (n <= 0) return new THREE.Vector3(-4.6, y - 0.62, 6.3);
    const [col, row] = sqToGrid(n);
    return new THREE.Vector3(col - 4.5, y - 0.11, 4.5 - row);
  }

  buildSnakes() {
    let i = 0;
    for (const [h, t] of Object.entries(SNAKES)) {
      const head = this.w(+h), tail = this.w(t);
      const dir = new THREE.Vector3().subVectors(tail, head);
      const len = dir.length();
      const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
      const pts = [];
      const waves = Math.max(2, Math.round(len / 1.6));
      const N = waves * 4;
      for (let k = 0; k <= N; k++) {
        const u = k / N;
        const amp = 0.42 * Math.sin(u * Math.PI) + 0.08;
        const off = Math.sin(u * waves * Math.PI * 2 + (i % 2) * Math.PI) * amp;
        const p = head.clone().lerp(tail, u).addScaledVector(side, off);
        p.y = 0.1 + Math.sin(u * Math.PI) * 0.06;
        pts.push(p);
      }
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      this.curves[h] = curve;
      const segs = Math.round(len * 18), rad = 12, r0 = 0.15;
      const geo = new THREE.TubeGeometry(curve, segs, r0, rad, false);
      // taper towards the tail, slight neck behind the head
      const pos = geo.attributes.position;
      const ctr = new THREE.Vector3(), v = new THREE.Vector3();
      for (let a = 0; a <= segs; a++) {
        const u = a / segs;
        curve.getPointAt(u, ctr);
        let s = u < 0.06 ? 0.75 + (u / 0.06) * 0.25 : 1 - Math.pow((u - 0.06) / 0.94, 1.6) * 0.82;
        for (let b = 0; b <= rad; b++) {
          const idx = a * (rad + 1) + b;
          v.fromBufferAttribute(pos, idx).sub(ctr).multiplyScalar(s).add(ctr);
          v.y = Math.max(v.y, -0.08);
          pos.setXYZ(idx, v.x, v.y, v.z);
        }
      }
      geo.computeVertexNormals();
      const [base, band, belly] = SNAKE_STYLES[i % SNAKE_STYLES.length];
      const skin = snakeSkin(base, band, belly);
      skin.repeat.set(Math.max(2, Math.round(len * 1.4)), 1);
      const mat = new THREE.MeshStandardMaterial({ map: skin, roughness: 0.45 });
      const body = new THREE.Mesh(geo, mat);
      body.castShadow = true; body.receiveShadow = true;
      this.group.add(body);

      // head
      const hg = new THREE.Group();
      const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), new THREE.MeshStandardMaterial({ color: base, roughness: 0.4 }));
      headMesh.scale.set(1.05, 0.62, 1.35);
      headMesh.castShadow = true;
      hg.add(headMesh);
      const eyeW = new THREE.MeshStandardMaterial({ color: 0xfff8e0, roughness: 0.3 });
      const eyeB = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.2 });
      [-1, 1].forEach((sx) => {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), eyeW);
        e.position.set(sx * 0.11, 0.08, 0.1);
        const p = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), eyeB);
        p.position.set(sx * 0.125, 0.1, 0.14);
        hg.add(e, p);
      });
      const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.01, 0.22), new THREE.MeshStandardMaterial({ color: 0xc8102e }));
      tongue.position.set(0, -0.02, 0.3);
      tongue.userData.phase = Math.random() * 6;
      hg.add(tongue);
      this.tongues.push(tongue);
      const a = curve.getPointAt(0), b = curve.getPointAt(0.03);
      hg.position.copy(a); hg.position.y += 0.04;
      hg.lookAt(a.clone().multiplyScalar(2).sub(b).setY(hg.position.y));
      this.group.add(hg);
      i++;
    }
  }

  buildLadders() {
    const wood = new THREE.MeshStandardMaterial({ color: 0xb07a44, roughness: 0.6 });
    const rungMat = new THREE.MeshStandardMaterial({ color: 0xd9a066, roughness: 0.55 });
    for (const [b, t] of Object.entries(LADDERS)) {
      const A = this.w(+b), B = this.w(t);
      const d = new THREE.Vector3().subVectors(B, A);
      const L = d.length();
      const grp = new THREE.Group();
      [-0.2, 0.2].forEach((x) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, L + 0.2), wood);
        rail.position.set(x, 0, 0);
        rail.castShadow = true;
        grp.add(rail);
      });
      const n = Math.floor(L / 0.36);
      for (let k = 0; k <= n; k++) {
        const r = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 8), rungMat);
        r.rotation.z = Math.PI / 2;
        r.position.set(0, 0.01, -L / 2 + (k + 0.5) * (L / (n + 1)));
        r.castShadow = true;
        grp.add(r);
      }
      grp.position.copy(A).add(B).multiplyScalar(0.5);
      grp.position.y = -0.065;
      grp.rotation.y = Math.atan2(d.x, d.z);
      this.group.add(grp);
    }
  }

  setPlayers(players) {
    this.pawns.forEach((p) => this.group.remove(p));
    this.players = players;
    this.pawns = players.map((pl) => {
      const p = makePawn(SEAT_HEX[pl.seat]);
      p.userData.baseScale = 0.95;
      this.group.add(p);
      return p;
    });
  }

  diceSpot(pi) {
    const seat = this.players ? this.players[pi].seat : 0;
    return { x: 0.6, z: 6.3, y: -0.12, color: SEAT_HEX[seat], drift: 0.6 };
  }

  sync(state, animate = true) {
    const groups = new Map();
    state.pos.forEach((n, pi) => {
      if (!groups.has(n)) groups.set(n, []);
      groups.get(n).push(pi);
    });
    const jobs = [];
    for (const [n, list] of groups) {
      list.forEach((pi, i) => {
        const [dx, dz, s] = spread(list.length, i);
        const target = this.w(n).add(new THREE.Vector3(dx, 0, dz));
        if (n <= 0) { target.x = -4.6 + pi * 0.75; target.z = 6.3; target.y = -0.62; }
        const scale = (n <= 0 ? 0.85 : 0.85 * s);
        const p = this.pawns[pi];
        p.userData.baseScale = scale;
        if (!animate) { p.position.copy(target); p.scale.setScalar(scale); return; }
        const from = p.position.clone(), s0 = p.scale.x;
        jobs.push(tween(260, (k) => { p.position.lerpVectors(from, target, k); p.scale.setScalar(s0 + (scale - s0) * k); }, ease.out));
      });
    }
    return Promise.all(jobs);
  }

  async play(ev) {
    const pawn = this.pawns[ev.p];
    if (ev.t === 'move') {
      pawn.userData.baseScale = 0.85; pawn.scale.setScalar(0.85);
      for (let i = 0; i < ev.path.length; i++) {
        await hop(pawn, this.w(ev.path[i]), i === ev.path.length - 1 ? 230 : 170, 0.5);
        sfx.hop(i);
      }
    } else if (ev.t === 'snake') {
      sfx.snake();
      const curve = this.curves[ev.from];
      const start = pawn.position.clone();
      const first = curve.getPointAt(0);
      await tween(200, (k) => { pawn.position.lerpVectors(start, first, k); pawn.position.y = first.y + 0.1 + Math.sin(k * Math.PI) * 0.3; });
      const len = curve.getLength();
      await tween(Math.max(1100, len * 260), (k) => {
        const p = curve.getPointAt(k);
        pawn.position.set(p.x, p.y + 0.1, p.z);
        pawn.rotation.z = Math.sin(k * Math.PI * 6) * 0.25;
      }, ease.inOut);
      pawn.rotation.z = 0;
      await hop(pawn, this.w(ev.to), 220, 0.3);
    } else if (ev.t === 'ladder') {
      sfx.ladder();
      const A = this.w(ev.from), B = this.w(ev.to);
      const steps = Math.max(4, Math.round(A.distanceTo(B) / 0.6));
      for (let i = 1; i <= steps; i++) {
        const p = A.clone().lerp(B, i / steps);
        p.y += 0.12;
        await hop(pawn, p, 110, 0.25);
      }
      await hop(pawn, B, 160, 0.3);
    }
  }

  setMovable() { this.stage.hoverables = []; }
  setHover() {}

  tick(t) {
    this.tongues.forEach((tg) => {
      const k = (Math.sin(t * 2.2 + tg.userData.phase) + 1) / 2;
      const flick = k > 0.85 ? (k - 0.85) / 0.15 : 0;
      tg.scale.z = 0.2 + flick * 0.8;
      tg.position.z = 0.2 + flick * 0.1;
    });
  }
}
