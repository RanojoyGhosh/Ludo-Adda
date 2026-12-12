import { Stage, tween, ease, wait, THREE } from './stage.js';
import { LudoView, SnakesView } from './boards.js';
import { COLORS, newGame, act, botChoice, LUDO_END } from './engine.js';
import { HostRoom, GuestRoom } from './net.js';
import { sfx, unlockAudio, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
};
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BOT_NAMES = ['Bablu', 'Pinki', 'Tukai', 'Mithu', 'Rintu', 'Jhumpa', 'Gopal', 'Bunty'];
const SEATS_FOR = { 1: [0], 2: [0, 2], 3: [0, 1, 2], 4: [0, 1, 2, 3] };

let cid = store.get('rg-cid');
if (!cid) { cid = Math.random().toString(36).slice(2, 10); store.set('rg-cid', cid); }

// ------------------------------------------------------------------
// app state
// ------------------------------------------------------------------
const App = {
  mode: null,          // 'host' | 'guest' | 'local'
  room: null,
  myId: null,
  lobby: { game: store.get('rg-game', 'ludo'), players: [] },
  started: false,
};
const H = { state: null, botN: 0, guestN: 0, conns: new Map() }; // host-only
const G = { state: null, view: null, me: -1, queue: [], busy: false, lastReact: 0 };

let stage;

// ------------------------------------------------------------------
// screens
// ------------------------------------------------------------------
const SCREENS = ['home', 'join', 'lobby', 'hud', 'result'];
function show(...ids) {
  SCREENS.forEach((s) => $(s).classList.toggle('hidden', !ids.includes(s)));
}

function toast(text, ms = 2600) {
  const box = $('toasts');
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = text;
  box.prepend(el);
  while (box.children.length > 4) box.lastChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, ms);
}

function bigCall(text, color = '#fff') {
  const el = $('bigCall');
  el.textContent = text;
  el.style.color = color;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}

function confirmBox(text) {
  return new Promise((res) => {
    $('modalText').textContent = text;
    $('modal').classList.remove('hidden');
    const done = (v) => { $('modal').classList.add('hidden'); $('modalYes').onclick = $('modalNo').onclick = null; res(v); };
    $('modalYes').onclick = () => done(true);
    $('modalNo').onclick = () => done(false);
  });
}

function alertBox(text) {
  $('modalNo').classList.add('hidden');
  $('modalYes').textContent = 'OK';
  return confirmBox(text).then(() => { $('modalNo').classList.remove('hidden'); $('modalYes').textContent = 'Leave'; });
}

// ------------------------------------------------------------------
// home
// ------------------------------------------------------------------
function myName(inputId) {
  const v = $(inputId).value.trim().slice(0, 14);
  if (v) store.set('rg-name', v);
  return v || 'Player';
}

function selectGame(g) {
  App.lobby.game = g;
  store.set('rg-game', g);
  document.querySelectorAll('.game-card').forEach((b) => b.classList.toggle('on', b.dataset.game === g));
  document.querySelectorAll('#hostGamePick button').forEach((b) => b.classList.toggle('on', b.dataset.game === g));
  if (App.mode === null) previewBoard(g);
}

function initHome() {
  $('nameInput').value = store.get('rg-name', '');
  $('joinName').value = store.get('rg-name', '');
  document.querySelectorAll('.game-card').forEach((b) => b.addEventListener('click', () => { sfx.click(); selectGame(b.dataset.game); }));
  document.querySelectorAll('#hostGamePick button').forEach((b) => b.addEventListener('click', () => {
    if (App.mode === 'guest') return;
    sfx.click(); selectGame(b.dataset.game); pushLobby();
  }));
  $('btnInvite').onclick = () => { unlockAudio(); sfx.click(); startHosting(true); };
  $('btnBots').onclick = () => { unlockAudio(); sfx.click(); startHosting(false); };
  $('btnJoin').onclick = () => { unlockAudio(); sfx.click(); joinRoom(); };
  $('joinName').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnJoin').click(); });
  $('btnJoinHome').onclick = () => { history.replaceState(null, '', location.pathname); goHome(); };
  $('btnLobbyBack').onclick = async () => {
    if (App.mode === 'host' && App.lobby.players.length > 1 && !(await confirmBox('Close this table? Friends in it will be sent out.'))) return;
    goHome();
  };
  $('btnAddBot').onclick = () => { sfx.pop(); addBot(); };
  $('btnStart').onclick = () => { sfx.click(); hostStart(); };
  $('btnCopy').onclick = async () => {
    const link = $('inviteLink').value;
    try { await navigator.clipboard.writeText(link); } catch (e) { $('inviteLink').select(); document.execCommand('copy'); }
    $('btnCopy').textContent = 'Copied!';
    setTimeout(() => ($('btnCopy').textContent = 'Copy'), 1500);
  };
  if (navigator.share) {
    $('btnShare').classList.remove('hidden');
    $('btnShare').onclick = () => navigator.share({ title: 'Ludo Adda', text: 'Come play with me!', url: $('inviteLink').value }).catch(() => {});
  }
  selectGame(App.lobby.game);
}

function goHome() {
  App.room?.close();
  App.room = null; App.mode = null; App.started = false; App.myId = null;
  App.lobby.players = [];
  H.state = null; H.conns.clear();
  G.queue = []; G.busy = false; G.state = null;
  stopConfetti();
  history.replaceState(null, '', location.pathname);
  show('home');
  previewBoard(App.lobby.game);
}

// backdrop on the menu: a board slowly turning on the table
function previewBoard(game) {
  stage.clearWorld();
  stage.dice.visible = false;
  stage.setDiceGlow(false);
  const view = game === 'ludo' ? new LudoView(stage) : new SnakesView(stage);
  const fake = game === 'ludo'
    ? { tokens: [[-1, 4, -1, -1], [-1, -1, 20, -1], [9, -1, -1, LUDO_END], [-1, 30, -1, -1]] }
    : { pos: [12, 33, 57, 0] };
  view.setPlayers(COLORS.map((c, i) => ({ seat: i })));
  view.sync(fake, false);
  G.view = view;
  stage.controls.autoRotate = true;
  stage.controls.autoRotateSpeed = 0.6;
  stage.fit(view.size + (game === 'snakes' ? 1.5 : 0));
}

// ------------------------------------------------------------------
// hosting
// ------------------------------------------------------------------
function startHosting(online) {
  const name = myName('nameInput');
  App.mode = online ? 'host' : 'local';
  App.myId = 'h';
  App.lobby.players = [{ id: 'h', name, cid, connected: true }];
  H.botN = 0; H.guestN = 0;
  if (!online) addBot(true);
  showLobby();
  if (online) {
    $('netStatus').textContent = 'Opening your table…';
    $('inviteLink').value = 'Getting your link…';
    App.room = new HostRoom({
      onReady: (code) => {
        App.code = code;
        const link = `${location.origin}${location.pathname}?room=${code}`;
        $('inviteLink').value = link;
        $('lobbyCode').textContent = code;
        $('btnWhatsApp').href = 'https://wa.me/?text=' + encodeURIComponent(`Come play ${App.lobby.game === 'ludo' ? 'Ludo' : 'Saap Ludo'} with me 🎲 ${link}`);
        $('netStatus').textContent = 'Table is open. Waiting for friends…';
      },
      onConn: () => {},
      onData: hostOnData,
      onClose: hostOnClose,
      onError: (msg) => { $('netStatus').textContent = msg; toast(esc(msg), 5000); },
    });
  }
}

function showLobby() {
  show('lobby');
  const host = App.mode !== 'guest';
  $('hostGamePick').classList.toggle('hidden', !host);
  $('guestGameNote').classList.toggle('hidden', host);
  $('inviteBox').classList.toggle('hidden', App.mode !== 'host');
  $('netStatus').classList.toggle('hidden', App.mode === 'local');
  $('lobbyCode').classList.toggle('hidden', App.mode === 'local');
  $('btnAddBot').classList.toggle('hidden', !host);
  $('btnStart').classList.toggle('hidden', !host);
  $('lobbyWait').classList.toggle('hidden', host);
  $('lobbyTitle').textContent = App.mode === 'local' ? 'You vs computer' : host ? 'Your table' : 'Joined!';
  renderLobby();
}

function renderLobby() {
  const L = App.lobby;
  const seats = SEATS_FOR[Math.max(1, L.players.length)] || [0, 1, 2, 3];
  const ul = $('seatList');
  ul.innerHTML = '';
  for (let i = 0; i < 4; i++) {
    const p = L.players[i];
    const li = document.createElement('li');
    if (!p) {
      li.className = 'seat empty';
      li.innerHTML = `<span class="dot" style="background:transparent"></span><span class="nm">${App.mode === 'host' ? 'Empty seat. Share the link!' : 'Empty seat'}</span>`;
    } else {
      const col = COLORS[seats[i] ?? i];
      li.className = 'seat';
      const tags = [];
      if (p.id === App.myId) tags.push('you');
      if (p.id === 'h' && App.mode !== 'local') tags.push('host');
      if (p.bot) tags.push('computer');
      if (p.connected === false) tags.push('offline');
      li.innerHTML = `<span class="dot" style="background:${col.hex}"></span><span class="nm">${esc(p.name)}</span>` +
        tags.map((t) => `<span class="tagx">${t}</span>`).join('') +
        (p.bot && App.mode !== 'guest' ? `<button class="rm" data-id="${p.id}" title="Remove">✕</button>` : '');
    }
    ul.appendChild(li);
  }
  ul.querySelectorAll('.rm').forEach((b) => b.onclick = () => { removePlayer(b.dataset.id); });
  $('btnAddBot').disabled = L.players.length >= 4;
  $('btnStart').disabled = L.players.length < 2;
  $('btnStart').textContent = L.players.length < 2 ? 'Need 2+ players' : 'Start game';
  $('guestGameNote').innerHTML = `Game: <b>${L.game === 'ludo' ? 'Ludo' : 'Saap Ludo (Snakes & Ladders)'}</b>`;
  document.querySelectorAll('#hostGamePick button').forEach((b) => b.classList.toggle('on', b.dataset.game === L.game));
}

function publicLobby() {
  return { game: App.lobby.game, players: App.lobby.players.map(({ id, name, bot, connected }) => ({ id, name, bot, connected })) };
}

function pushLobby() {
  renderLobby();
  if (App.mode === 'host') App.room?.broadcast({ type: 'lobby', lobby: publicLobby() });
  if (App.code && App.mode === 'host') {
    const link = $('inviteLink').value;
    $('btnWhatsApp').href = 'https://wa.me/?text=' + encodeURIComponent(`Come play ${App.lobby.game === 'ludo' ? 'Ludo' : 'Saap Ludo'} with me 🎲 ${link}`);
  }
}

function addBot(silent) {
  if (App.lobby.players.length >= 4) return;
  const used = new Set(App.lobby.players.map((p) => p.name));
  const name = BOT_NAMES.find((n) => !used.has(n)) || 'Bot';
  App.lobby.players.push({ id: 'b' + (++H.botN), name, bot: true, connected: true });
  if (!silent) pushLobby();
}

function removePlayer(id) {
  App.lobby.players = App.lobby.players.filter((p) => p.id !== id);
  pushLobby();
}

function hostOnData(conn, msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'hello') {
    const name = String(msg.name || 'Friend').slice(0, 14);
    // coming back after a drop?
    let p = App.lobby.players.find((x) => x.cid && x.cid === msg.cid && !x.bot);
    if (p) {
      p.connected = true; p.name = name;
      H.conns.set(conn.connectionId, p.id);
      App.room.send(conn, { type: 'welcome', you: p.id, lobby: publicLobby() });
      if (App.started && H.state) {
        App.room.send(conn, { type: 'start', state: H.state });
        toast(`<b>${esc(name)}</b> is back`);
        markOnline();
      }
      pushLobby();
      return;
    }
    if (App.started) { App.room.send(conn, { type: 'nope', why: 'The game already started. Ask the host to start a new round.' }); return; }
    if (App.lobby.players.length >= 4) {
      // kick a bot out to make room for a real friend
      const bot = [...App.lobby.players].reverse().find((x) => x.bot);
      if (bot) App.lobby.players = App.lobby.players.filter((x) => x !== bot);
      else { App.room.send(conn, { type: 'nope', why: 'This table is full (4 players).' }); return; }
    }
    p = { id: 'g' + (++H.guestN), name, cid: msg.cid, connected: true };
    App.lobby.players.push(p);
    H.conns.set(conn.connectionId, p.id);
    App.room.send(conn, { type: 'welcome', you: p.id, lobby: publicLobby() });
    sfx.pop();
    $('netStatus').textContent = `${name} joined!`;
    pushLobby();
    return;
  }
  const pid = H.conns.get(conn.connectionId);
  if (!pid) return;
  if (msg.type === 'act' && H.state) {
    const pi = H.state.players.findIndex((p) => p.id === pid);
    const a = msg.a === 'move' ? { a: 'move', tok: msg.tok | 0 } : { a: 'roll' };
    hostAct(pi, a);
  } else if (msg.type === 'react') {
    const e = String(msg.e || '').slice(0, 4);
    App.room.broadcast({ type: 'react', id: pid, e }, conn);
    showReact(pid, e);
  }
}

function hostOnClose(conn) {
  const pid = H.conns.get(conn.connectionId);
  H.conns.delete(conn.connectionId);
  const p = App.lobby.players.find((x) => x.id === pid);
  if (!p) return;
  if (!App.started) {
    App.lobby.players = App.lobby.players.filter((x) => x !== p);
    toast(`<b>${esc(p.name)}</b> left`);
  } else {
    p.connected = false;
    toast(`<b>${esc(p.name)}</b> went offline. The computer will play for them.`, 4000);
    markOnline();
  }
  pushLobby();
}

function markOnline() {
  if (!H.state) return;
  const off = App.lobby.players.filter((p) => p.connected === false).map((p) => p.id);
  App.room?.broadcast({ type: 'presence', off });
  setPresence(off);
  hostAuto();
}

function hostStart() {
  if (App.lobby.players.length < 2) return;
  App.started = true;
  H.state = newGame(App.lobby.game, App.lobby.players);
  App.room?.broadcast({ type: 'start', state: H.state });
  startGame(H.state);
}

function hostAct(pi, action) {
  if (!H.state || pi < 0) return;
  const res = act(H.state, pi, action);
  if (!res) return;
  H.state = res.state;
  const up = { type: 'update', events: res.events, state: res.state };
  App.room?.broadcast(up);
  receiveUpdate(up);
}

// Bots, offline friends and "only one possible move" get played by the host.
let autoTimer = null;
function hostAuto() {
  if (App.mode === 'guest' || !H.state || H.state.over || !G.state) return;
  if (G.state.seq !== H.state.seq || G.busy) return; // wait for the animations to catch up
  clearTimeout(autoTimer);
  const s = H.state, seq = s.seq;
  const pl = s.players[s.turn];
  const lp = App.lobby.players.find((x) => x.id === pl.id);
  const offline = lp && lp.connected === false;
  const doIt = (a, ms) => {
    autoTimer = setTimeout(() => { if (H.state.seq === seq) hostAct(H.state.turn, a); }, ms);
  };
  if (pl.bot || offline) {
    const a = botChoice(s);
    if (!a) return;
    doIt(a, s.phase === 'roll' ? (offline ? 2200 : 700 + Math.random() * 600) : 450 + Math.random() * 350);
  } else if (s.phase === 'move' && s.movable) {
    const progs = new Set(s.movable.map((t) => s.tokens[s.turn][t]));
    if (progs.size === 1) doIt({ a: 'move', tok: s.movable[0] }, 420);
  }
}

// ------------------------------------------------------------------
// joining
// ------------------------------------------------------------------
function joinRoom() {
  const code = App.joinCode;
  const name = myName('joinName');
  $('btnJoin').disabled = true;
  $('btnJoin').textContent = 'Connecting…';
  $('joinErr').classList.add('hidden');
  App.mode = 'guest';
  App.room = new GuestRoom(code, {
    onOpen: () => App.room.send({ type: 'hello', name, cid }),
    onData: guestOnData,
    onClose: () => {
      if (App.mode !== 'guest') return;
      alertBox('The host closed the table.').then(() => goHome());
    },
    onError: (msg) => {
      $('btnJoin').disabled = false;
      $('btnJoin').textContent = 'Try again';
      $('joinErr').textContent = msg;
      $('joinErr').classList.remove('hidden');
      App.room?.close(); App.room = null; App.mode = null;
      if (App.started) { toast(esc(msg), 5000); }
    },
  });
}

function guestOnData(msg) {
  if (!msg || typeof msg !== 'object') return;
  switch (msg.type) {
    case 'welcome':
      App.myId = msg.you;
      App.lobby = msg.lobby;
      App.code = App.joinCode;
      $('lobbyCode').textContent = App.joinCode;
      $('btnJoin').disabled = false; $('btnJoin').textContent = 'Join the table';
      if (!App.started) showLobby();
      break;
    case 'lobby':
      App.lobby = msg.lobby;
      if (!App.started) renderLobby();
      break;
    case 'start':
      App.started = true;
      startGame(msg.state);
      break;
    case 'update':
      receiveUpdate(msg);
      break;
    case 'react':
      showReact(msg.id, msg.e);
      break;
    case 'presence':
      setPresence(msg.off || []);
      break;
    case 'nope':
      $('joinErr').textContent = msg.why;
      $('joinErr').classList.remove('hidden');
      $('btnJoin').disabled = false; $('btnJoin').textContent = 'Join the table';
      App.room?.close(); App.room = null; App.mode = null;
      break;
    case 'tolobby':
      App.started = false;
      G.state = null;
      stopConfetti();
      stage.controls.autoRotate = true;
      showLobby();
      break;
  }
}

// ------------------------------------------------------------------
// the game itself (same code for host and guests)
// ------------------------------------------------------------------
function startGame(state) {
  stopConfetti();
  clearTimeout(autoTimer);
  G.queue = []; G.busy = false; G.pending = false;
  G.state = state;
  G.me = state.players.findIndex((p) => p.id === App.myId);
  G.offline = new Set();
  stage.clearWorld();
  stage.controls.autoRotate = false;
  const view = G.view = state.game === 'ludo' ? new LudoView(stage) : new SnakesView(stage);
  view.setPlayers(state.players);
  view.sync(state, false);
  const spot = view.diceSpot(state.turn);
  stage.diceDrift = spot.drift;
  stage.setDiceSpot(spot.x, spot.z, spot.color, spot.y);
  stage.showDiceValue(6);
  stage.fit(view.size + (state.game === 'snakes' ? 1.6 : 0));
  $('hudCode').textContent = App.code ? 'Room ' + App.code : '';
  $('hudCode').classList.toggle('hidden', App.mode !== 'host' || !App.code);
  $('reacts').classList.toggle('hidden', App.mode === 'local');
  show('hud');
  renderPlayers();
  updateControls();
  const first = state.players[state.turn];
  setTimeout(() => {
    bigCall(state.game === 'ludo' ? 'Ludo time!' : 'Saap Ludo!');
    toast(`${first.id === App.myId ? 'You go' : '<b>' + esc(first.name) + '</b> goes'} first`);
    if (state.turn === G.me) sfx.turn();
  }, 600);
  hostAuto();
}

function receiveUpdate(up) {
  if (!G.state) return;
  G.queue.push(up);
  pump();
}

async function pump() {
  if (G.busy) return;
  G.busy = true;
  updateControls();
  while (G.queue.length) {
    const up = G.queue.shift();
    G.pending = false;
    if (up.state.seq <= G.state.seq) continue;
    for (const ev of up.events) {
      try { await playEvent(ev, up.state); } catch (e) { console.error(e); }
    }
    G.state = up.state;
    await G.view.sync(up.state, true);
    renderPlayers();
  }
  G.busy = false;
  updateControls();
  hostAuto();
}

function nm(pi, state = G.state) {
  if (pi === G.me) return 'You';
  return '<b>' + esc(state.players[pi].name) + '</b>';
}
function hexOf(pi, state = G.state) { return COLORS[state.players[pi].seat].hex; }

async function moveDiceTo(pi, state) {
  const spot = G.view.diceSpot(pi);
  const d = stage.dice;
  stage.diceDrift = spot.drift;
  const from = d.position.clone();
  const to = new THREE.Vector3(spot.x, spot.y ?? 0.385, spot.z);
  if (from.distanceTo(to) < 0.05) { stage.setDiceSpot(spot.x, spot.z, spot.color, spot.y); return; }
  stage.diceRing.material.color.set(spot.color);
  await tween(420, (k) => {
    d.position.lerpVectors(from, to, k);
    d.position.y = from.y + (to.y - from.y) * k + Math.sin(k * Math.PI) * 1.4;
    d.rotation.y += 0.08;
  }, ease.inOut);
  stage.setDiceSpot(spot.x, spot.z, spot.color, spot.y);
}

async function playEvent(ev, next) {
  const s = G.state;
  switch (ev.t) {
    case 'roll': {
      stage.setDiceGlow(false);
      sfx.dice();
      setStatus(`${ev.p === G.me ? 'You' : esc(s.players[ev.p].name)} rolled…`);
      await stage.rollDice(ev.v);
      setStatus(`${ev.p === G.me ? 'You' : esc(s.players[ev.p].name)} rolled a <b>${ev.v}</b>`);
      if (ev.v === 6) { sfx.six(); bigCall('SIX!', hexOf(ev.p)); }
      await wait(250);
      break;
    }
    case 'move':
      await G.view.play(ev);
      if (s.game === 'ludo' && ev.to === LUDO_END) toast(`${nm(ev.p)} got a pawn home 🏠`);
      break;
    case 'capture': {
      bigCall(pickOne(['Kat gaya!', 'Gone!', 'Back home!', 'Oops!']), hexOf(ev.by));
      toast(pickOne([
        `${nm(ev.by)} sent ${nm(ev.p).replace('You', 'you')} back home`,
        `${nm(ev.p)} got knocked out by ${nm(ev.by).replace('You', 'you')}`,
        `Ouch! ${nm(ev.by)} cut ${ev.p === G.me ? 'your' : nm(ev.p) + "'s"} pawn`,
      ]), 3200);
      await G.view.play(ev);
      break;
    }
    case 'snake':
      bigCall(pickOne(['Sssss!', 'Snake!', 'Uh oh!']), '#7ed957');
      toast(pickOne([
        `Snake at ${ev.from}! ${nm(ev.p)} slide${ev.p === G.me ? '' : 's'} down to ${ev.to} 🐍`,
        `${nm(ev.p)} got bitten at ${ev.from}. Back to ${ev.to}.`,
        `Bad luck. The snake on ${ev.from} drops ${ev.p === G.me ? 'you' : nm(ev.p)} to ${ev.to}.`,
      ]), 3200);
      await G.view.play(ev);
      break;
    case 'ladder':
      bigCall(pickOne(['Ladder!', 'Up we go!', 'Zoom!']), '#ffd36b');
      toast(pickOne([
        `${nm(ev.p)} climb${ev.p === G.me ? '' : 's'} from ${ev.from} to ${ev.to} 🪜`,
        `Lucky! ${nm(ev.p)} take${ev.p === G.me ? '' : 's'} the ladder to ${ev.to}.`,
      ]), 3000);
      await G.view.play(ev);
      break;
    case 'say': {
      const who = nm(ev.p);
      const t = {
        nomove: `No move for ${ev.p === G.me ? 'you' : who} with a ${ev.v}`,
        three6: `Three sixes in a row! ${who === 'You' ? 'Your' : who + "'s"} turn is gone`,
        exact: `${who} need${ev.p === G.me ? '' : 's'} exactly ${ev.need} to finish`,
      }[ev.k];
      if (t) toast(t);
      await wait(650);
      break;
    }
    case 'again':
      if (ev.why === 'capture') toast(`Bonus roll for ${nm(ev.p).replace('You', 'you')}!`);
      else if (ev.why === 'home') toast(`${nm(ev.p)} roll${ev.p === G.me ? '' : 's'} again`);
      else if (ev.why === 'six') toast(`6 means ${ev.p === G.me ? 'you go' : nm(ev.p) + ' goes'} again`);
      G.state = { ...G.state, turn: ev.p };
      renderPlayers(ev.p);
      break;
    case 'turn':
      renderPlayers(ev.p);
      await moveDiceTo(ev.p, next);
      if (ev.p === G.me) sfx.turn();
      break;
    case 'finish': {
      const place = ['', '1st', '2nd', '3rd', '4th'][ev.place];
      bigCall(ev.p === G.me ? 'You finished!' : 'Finished!', hexOf(ev.p));
      toast(`${nm(ev.p)} finished ${place}! 🎉`, 3500);
      sfx.home();
      await wait(900);
      break;
    }
    case 'over':
      G.state = next;
      await wait(600);
      showResult(next);
      break;
  }
}

function setStatus(html, mine = false) {
  $('status').innerHTML = html;
  $('status').classList.toggle('mine', mine);
}

function renderPlayers(turnOverride) {
  const s = G.state;
  if (!s) return;
  const turn = turnOverride ?? s.turn;
  const box = $('players');
  // keep the cards (so bubbles survive), just update
  if (box.children.length !== s.players.length) {
    box.innerHTML = s.players.map((p, i) => `<div class="pcard" data-id="${p.id}"><span class="av"></span><div class="info"><span class="nm"></span><span class="sub"></span></div><span class="medal"></span></div>`).join('');
  }
  s.players.forEach((p, i) => {
    const el = box.children[i];
    const col = COLORS[p.seat];
    el.querySelector('.av').style.background = col.hex;
    el.querySelector('.av').textContent = (p.name[0] || '?').toUpperCase();
    el.querySelector('.nm').textContent = p.name;
    let sub;
    if (s.game === 'ludo') {
      const home = s.tokens[i].filter((t) => t === LUDO_END).length;
      const out = s.tokens[i].filter((t) => t >= 0 && t < LUDO_END).length;
      sub = `${home}/4 home · ${out} out`;
    } else {
      sub = s.pos[i] ? `on square ${s.pos[i]}` : 'not started';
    }
    if (p.bot) sub += ' · bot';
    if (i === G.me) sub = 'you · ' + sub;
    if (G.offline?.has(p.id)) sub = 'offline · bot playing';
    el.querySelector('.sub').textContent = sub;
    const place = s.finished.indexOf(i);
    el.querySelector('.medal').textContent = place >= 0 && s.game === 'ludo' ? ['🥇', '🥈', '🥉', ''][place] : '';
    el.classList.toggle('turn', i === turn && !s.over);
    el.classList.toggle('off', !!G.offline?.has(p.id));
  });
}

function setPresence(offIds) {
  G.offline = new Set(offIds);
  renderPlayers();
  updateControls();
}

function updateControls() {
  const s = G.state;
  const btn = $('btnRoll');
  if (!s || !G.view) return;
  const mineTurn = !s.over && s.turn === G.me;
  const idle = !G.busy;
  const col = s.players[s.turn] ? COLORS[s.players[s.turn].seat].hex : '#e2453c';
  btn.style.background = col;
  btn.style.color = s.players[s.turn]?.seat === 2 ? '#2b1d14' : '#fff';
  const canRoll = mineTurn && idle && !G.pending && s.phase === 'roll';
  btn.disabled = !canRoll;
  btn.innerHTML = canRoll ? 'Roll<kbd>space</kbd>' : mineTurn && s.phase === 'move' ? 'Pick a pawn' : 'Roll';
  stage.setDiceGlow(canRoll, col);

  if (mineTurn && idle && !G.pending && s.phase === 'move' && s.game === 'ludo' && s.movable) {
    G.view.setMovable(s.movable.map((tok) => ({ tok, pawn: G.view.pawns[G.me][tok] })));
  } else G.view.setMovable(null);
  if (canRoll) stage.hoverables = [stage.dice];

  if (!idle) return;
  if (s.over) setStatus('Game over');
  else if (canRoll) setStatus(pickOne(['Your turn! Roll the dice', 'Your go. Tap the dice!', 'Your turn. Need a six?']), true);
  else if (mineTurn && s.phase === 'move') setStatus(`You rolled a <b>${s.dice}</b>. Tap a glowing pawn`, true);
  else {
    const p = s.players[s.turn];
    setStatus(p.bot ? `${esc(p.name)} is thinking…` : G.offline?.has(p.id) ? `Playing for ${esc(p.name)}…` : `Waiting for <b>${esc(p.name)}</b>…`);
  }
}

function doRoll() {
  const s = G.state;
  if (!s || G.busy || s.over || s.turn !== G.me || s.phase !== 'roll') return;
  unlockAudio();
  $('btnRoll').disabled = true;
  stage.setDiceGlow(false);
  sendAct({ a: 'roll' });
}

function doMove(tok) {
  const s = G.state;
  if (!s || G.busy || s.turn !== G.me || s.phase !== 'move' || !s.movable?.includes(tok)) return;
  sfx.pick();
  G.view.setMovable(null);
  sendAct({ a: 'move', tok });
}

function sendAct(a) {
  G.pending = true;
  if (App.mode === 'guest') {
    App.room?.send({ type: 'act', ...a });
    setTimeout(() => { if (G.pending) { G.pending = false; updateControls(); } }, 4000);
  } else hostAct(G.me, a);
}

// ------------------------------------------------------------------
// reactions
// ------------------------------------------------------------------
function sendReact(e) {
  const now = performance.now();
  if (now - G.lastReact < 700) return;
  G.lastReact = now;
  sfx.pop();
  if (App.mode === 'guest') App.room?.send({ type: 'react', e });
  else App.room?.broadcast({ type: 'react', id: App.myId, e });
  showReact(App.myId, e);
}

function showReact(pid, e) {
  const s = G.state;
  const card = document.querySelector(`.pcard[data-id="${CSS.escape(pid)}"]`);
  if (card) {
    const b = document.createElement('span');
    b.className = 'bubble'; b.textContent = e;
    card.appendChild(b);
    setTimeout(() => b.remove(), 1700);
  }
  const p = s?.players.find((x) => x.id === pid);
  const f = document.createElement('div');
  f.className = 'floater';
  f.style.left = (15 + Math.random() * 70) + '%';
  f.innerHTML = `${esc(e)}<small>${esc(pid === App.myId ? 'you' : p?.name || '')}</small>`;
  $('floaters').appendChild(f);
  setTimeout(() => f.remove(), 2300);
  if (pid !== App.myId) sfx.pop();
}

// ------------------------------------------------------------------
// result + confetti
// ------------------------------------------------------------------
function showResult(s) {
  const winner = s.finished[0];
  sfx.win();
  $('resultTitle').textContent = winner === G.me ? 'You won! 🎉' : `${s.players[winner].name} wins!`;
  $('resultList').innerHTML = s.finished.map((pi, i) => {
    const p = s.players[pi];
    const extra = s.game === 'snakes' && i > 0 ? ` <small style="opacity:.6">(square ${s.pos[pi]})</small>` : '';
    return `<li style="animation-delay:${i * 0.12}s"><span class="m">${['🥇', '🥈', '🥉', '🙂'][i]}</span><span class="dot" style="background:${COLORS[p.seat].hex}"></span>${esc(p.name)}${pi === G.me ? ' (you)' : ''}${extra}</li>`;
  }).join('');
  const host = App.mode !== 'guest';
  $('btnAgain').classList.toggle('hidden', !host);
  $('btnToLobby').classList.toggle('hidden', !host);
  $('resultWait').classList.toggle('hidden', host);
  show('hud', 'result');
  confetti(winner === G.me ? 260 : 120);
}

let confettiRAF = null;
function confetti(n) {
  const c = $('confetti');
  const g = c.getContext('2d');
  c.width = innerWidth; c.height = innerHeight;
  const cols = ['#e2453c', '#2f9e5b', '#f2b705', '#2f6fd6', '#fff8ec'];
  const bits = Array.from({ length: n }, () => ({
    x: Math.random() * c.width, y: -20 - Math.random() * c.height * 0.6,
    vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3,
    w: 6 + Math.random() * 8, h: 4 + Math.random() * 6, c: cols[Math.floor(Math.random() * cols.length)],
  }));
  const t0 = performance.now();
  const step = (t) => {
    g.clearRect(0, 0, c.width, c.height);
    let alive = 0;
    for (const b of bits) {
      b.x += b.vx; b.y += b.vy; b.vy += 0.03; b.r += b.vr; b.vx *= 0.995;
      if (b.y < c.height + 20) alive++;
      g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.fillStyle = b.c;
      g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h * Math.abs(Math.cos(b.r * 2))); g.restore();
    }
    if (alive && t - t0 < 9000) confettiRAF = requestAnimationFrame(step);
    else g.clearRect(0, 0, c.width, c.height);
  };
  cancelAnimationFrame(confettiRAF);
  confettiRAF = requestAnimationFrame(step);
}
function stopConfetti() {
  cancelAnimationFrame(confettiRAF);
  const c = $('confetti');
  c.getContext('2d').clearRect(0, 0, c.width, c.height);
}

// ------------------------------------------------------------------
// boot
// ------------------------------------------------------------------
async function boot() {
  try { await Promise.race([document.fonts.load('800 40px "Baloo 2"'), wait(2500)]); } catch (e) {}
  stage = new Stage($('stage'));
  stage.onPick = (id) => {
    if (id === 'dice') doRoll();
    else if (id.startsWith('tok:')) doMove(+id.slice(4));
  };
  stage.onHover = (id) => G.view?.setHover?.(id);

  initHome();

  $('btnRoll').onclick = doRoll;
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.code === 'Space' && !$('hud').classList.contains('hidden')) { e.preventDefault(); doRoll(); }
    if (/^Digit[1-4]$/.test(e.code) && G.state?.phase === 'move') {
      const k = +e.code.slice(5) - 1;
      if (G.state.movable?.includes(k)) doMove(k);
    }
  });
  document.querySelectorAll('#reacts button').forEach((b) => b.onclick = () => sendReact(b.dataset.e));
  const muteIcon = () => ($('btnMute').textContent = isMuted() ? '🔇' : '🔊');
  muteIcon();
  $('btnMute').onclick = () => { setMuted(!isMuted()); muteIcon(); sfx.click(); };
  $('btnView').onclick = () => { if (G.view) stage.fit(G.view.size + (G.state?.game === 'snakes' ? 1.6 : 0)); };
  $('btnLeave').onclick = async () => {
    const host = App.mode === 'host';
    if (await confirmBox(host ? 'Leave? This ends the game for everyone.' : 'Leave this game?')) goHome();
  };
  $('btnResultLeave').onclick = () => goHome();
  $('btnAgain').onclick = () => { sfx.click(); hostStart(); };
  $('btnToLobby').onclick = () => {
    sfx.click();
    App.started = false; H.state = null; G.state = null;
    stopConfetti();
    App.room?.broadcast({ type: 'tolobby' });
    // friends who dropped mid-game lose their seat now
    App.lobby.players = App.lobby.players.filter((p) => p.connected !== false);
    showLobby();
    pushLobby();
    stage.controls.autoRotate = true;
  };

  const params = new URLSearchParams(location.search);
  const room = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (room) {
    App.joinCode = room;
    $('joinCode').textContent = room;
    previewBoard(App.lobby.game);
    show('join');
  } else {
    previewBoard(App.lobby.game);
    show('home');
  }
  setTimeout(() => $('loader').classList.add('gone'), 250);

  // test hook
  window.__ludo = { App, G, H, stage, hostAct };
}

boot();
