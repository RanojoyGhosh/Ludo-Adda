// Game rules for Ludo and Snakes & Ladders.
// Pure-ish: the host runs these, everybody else just watches the events.

export const COLORS = [
  { key: 'red',    name: 'Red',    hex: '#e2453c' },
  { key: 'green',  name: 'Green',  hex: '#2f9e5b' },
  { key: 'yellow', name: 'Yellow', hex: '#f2b705' },
  { key: 'blue',   name: 'Blue',   hex: '#2f6fd6' },
];

// ---------- Ludo layout (15x15 grid, x = column, y = row) ----------
export const LUDO_TRACK = (() => {
  const t = [];
  for (let x = 1; x <= 5; x++) t.push([x, 6]);
  for (let y = 5; y >= 0; y--) t.push([6, y]);
  t.push([7, 0]);
  for (let y = 0; y <= 5; y++) t.push([8, y]);
  for (let x = 9; x <= 14; x++) t.push([x, 6]);
  t.push([14, 7]);
  for (let x = 14; x >= 9; x--) t.push([x, 8]);
  for (let y = 9; y <= 14; y++) t.push([8, y]);
  t.push([7, 14]);
  for (let y = 14; y >= 9; y--) t.push([6, y]);
  for (let x = 5; x >= 0; x--) t.push([x, 8]);
  t.push([0, 7]);
  t.push([0, 6]);
  return t; // 52 cells
})();

export const LUDO_START = [0, 13, 26, 39];
export const LUDO_SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
export const LUDO_HOME_COL = [
  [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
  [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
];
export const LUDO_YARD = [
  [[2, 2], [4, 2], [2, 4], [4, 4]],
  [[11, 2], [13, 2], [11, 4], [13, 4]],
  [[11, 11], [13, 11], [11, 13], [13, 13]],
  [[2, 11], [4, 11], [2, 13], [4, 13]],
];
export const LUDO_FINISH = [[6.55, 7.5], [7.5, 6.55], [8.45, 7.5], [7.5, 8.45]];
export const LUDO_END = 56; // progress value when a token is home

// progress -> grid point (cell centre, in grid units)
export function ludoPoint(seat, tokIdx, p) {
  if (p < 0) return LUDO_YARD[seat][tokIdx];
  if (p <= 50) {
    const [x, y] = LUDO_TRACK[(LUDO_START[seat] + p) % 52];
    return [x + 0.5, y + 0.5];
  }
  if (p < LUDO_END) {
    const [x, y] = LUDO_HOME_COL[seat][p - 51];
    return [x + 0.5, y + 0.5];
  }
  return LUDO_FINISH[seat];
}

export function ludoAbs(seat, p) {
  return p >= 0 && p <= 50 ? (LUDO_START[seat] + p) % 52 : -1;
}

// ---------- Snakes & Ladders ----------
export const SNAKES = { 17: 7, 54: 34, 62: 19, 64: 60, 87: 36, 93: 73, 95: 75, 99: 78 };
export const LADDERS = { 4: 14, 9: 31, 20: 38, 28: 84, 40: 59, 51: 67, 63: 81, 71: 91 };

// ---------- helpers ----------
const rnd = () => 1 + Math.floor(Math.random() * 6);
const clone = (o) => JSON.parse(JSON.stringify(o));

function seatsFor(n) {
  return n === 2 ? [0, 2] : n === 3 ? [0, 1, 2] : [0, 1, 2, 3];
}

export function newGame(game, lobbyPlayers) {
  const seats = seatsFor(lobbyPlayers.length);
  const players = lobbyPlayers.map((p, i) => ({
    id: p.id, name: p.name, bot: !!p.bot, seat: seats[i], color: COLORS[seats[i]].key,
  }));
  const s = {
    game, players, turn: 0, phase: 'roll', dice: null, sixes: 0,
    finished: [], over: false, seq: 0,
  };
  if (game === 'ludo') s.tokens = players.map(() => [-1, -1, -1, -1]);
  else s.pos = players.map(() => 0);
  return s;
}

export function ludoMovable(s, pi, d) {
  const out = [];
  s.tokens[pi].forEach((p, i) => {
    if (p === LUDO_END) return;
    if (p < 0) { if (d === 6) out.push(i); return; }
    if (p + d <= LUDO_END) out.push(i);
  });
  return out;
}

function nextTurn(s, ev) {
  s.sixes = 0; s.dice = null; s.phase = 'roll';
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const t = (s.turn + k) % n;
    if (!s.finished.includes(t)) { s.turn = t; break; }
  }
  ev.push({ t: 'turn', p: s.turn });
}

function sameAgain(s, ev, why) {
  s.dice = null; s.phase = 'roll';
  ev.push({ t: 'again', p: s.turn, why });
}

// Returns { state, events } or null if the action is not allowed.
export function act(state, pi, action) {
  if (state.over || pi !== state.turn) return null;
  const s = clone(state);
  const ev = [];
  if (s.game === 'ludo') {
    if (action.a === 'roll' && s.phase === 'roll') ludoRoll(s, ev, action.v);
    else if (action.a === 'move' && s.phase === 'move') { if (!ludoMove(s, ev, action.tok)) return null; }
    else return null;
  } else {
    if (action.a === 'roll' && s.phase === 'roll') snakeRoll(s, ev, action.v);
    else return null;
  }
  s.seq++;
  return { state: s, events: ev };
}

function ludoRoll(s, ev, forced) {
  const v = forced || rnd();
  const pi = s.turn;
  ev.push({ t: 'roll', p: pi, v });
  s.sixes = v === 6 ? s.sixes + 1 : 0;
  if (s.sixes === 3) {
    ev.push({ t: 'say', k: 'three6', p: pi });
    nextTurn(s, ev);
    return;
  }
  const mv = ludoMovable(s, pi, v);
  if (!mv.length) {
    ev.push({ t: 'say', k: 'nomove', p: pi, v });
    if (v === 6) sameAgain(s, ev, 'six'); else nextTurn(s, ev);
    return;
  }
  s.dice = v; s.phase = 'move'; s.movable = mv;
}

function ludoMove(s, ev, tok) {
  const pi = s.turn, d = s.dice;
  if (!s.movable || !s.movable.includes(tok)) return false;
  const me = s.players[pi];
  const from = s.tokens[pi][tok];
  const to = from < 0 ? 0 : from + d;
  const path = [];
  if (from < 0) path.push(0); else for (let p = from + 1; p <= to; p++) path.push(p);
  s.tokens[pi][tok] = to;
  ev.push({ t: 'move', p: pi, tok, from, to, path });
  let bonus = d === 6 ? 'six' : null;

  const abs = ludoAbs(me.seat, to);
  if (abs >= 0 && !LUDO_SAFE.has(abs)) {
    s.players.forEach((op, oi) => {
      if (oi === pi) return;
      s.tokens[oi].forEach((op_p, ti) => {
        if (ludoAbs(op.seat, op_p) === abs) {
          ev.push({ t: 'capture', p: oi, tok: ti, from: op_p, by: pi });
          s.tokens[oi][ti] = -1;
          bonus = 'capture';
        }
      });
    });
  }
  if (to === LUDO_END) {
    bonus = 'home';
    if (s.tokens[pi].every((p) => p === LUDO_END)) {
      s.finished.push(pi);
      ev.push({ t: 'finish', p: pi, place: s.finished.length });
      bonus = null;
      if (s.finished.length >= s.players.length - 1) {
        const last = s.players.findIndex((_, i) => !s.finished.includes(i));
        if (last >= 0) s.finished.push(last);
        s.over = true; s.phase = 'over';
        ev.push({ t: 'over', order: s.finished.slice() });
        s.movable = null;
        return true;
      }
    }
  }
  s.movable = null;
  if (bonus) sameAgain(s, ev, bonus); else nextTurn(s, ev);
  return true;
}

function snakeRoll(s, ev, forced) {
  const v = forced || rnd();
  const pi = s.turn;
  ev.push({ t: 'roll', p: pi, v });
  s.sixes = v === 6 ? s.sixes + 1 : 0;
  const from = s.pos[pi];
  const to = from + v;
  if (to > 100) {
    ev.push({ t: 'say', k: 'exact', p: pi, need: 100 - from });
    nextTurn(s, ev);
    return;
  }
  const path = [];
  for (let n = from + 1; n <= to; n++) path.push(n);
  ev.push({ t: 'move', p: pi, from, to, path });
  let end = to;
  if (SNAKES[to]) { end = SNAKES[to]; ev.push({ t: 'snake', p: pi, from: to, to: end }); }
  else if (LADDERS[to]) { end = LADDERS[to]; ev.push({ t: 'ladder', p: pi, from: to, to: end }); }
  s.pos[pi] = end;
  if (end === 100) {
    s.finished.push(pi);
    s.over = true; s.phase = 'over';
    const rest = s.players.map((_, i) => i).filter((i) => i !== pi).sort((a, b) => s.pos[b] - s.pos[a]);
    s.finished.push(...rest);
    ev.push({ t: 'over', order: s.finished.slice() });
    return;
  }
  if (v === 6 && s.sixes < 3) sameAgain(s, ev, 'six'); else nextTurn(s, ev);
}

// ---------- the computer player ----------
export function botChoice(s) {
  const pi = s.turn;
  if (s.phase === 'roll') return { a: 'roll' };
  if (s.game !== 'ludo' || s.phase !== 'move') return null;
  const me = s.players[pi];
  const d = s.dice;
  let best = s.movable[0], bestScore = -1e9;
  for (const tok of s.movable) {
    const from = s.tokens[pi][tok];
    const to = from < 0 ? 0 : from + d;
    let score = to;
    const abs = ludoAbs(me.seat, to);
    if (from < 0) score += 40;
    if (to === LUDO_END) score += 60;
    if (to > 50) score += 25;
    if (abs >= 0 && LUDO_SAFE.has(abs)) score += 15;
    // can I knock someone out?
    if (abs >= 0 && !LUDO_SAFE.has(abs)) {
      s.players.forEach((op, oi) => {
        if (oi === pi) return;
        s.tokens[oi].forEach((pp) => { if (ludoAbs(op.seat, pp) === abs) score += 80 + pp; });
      });
    }
    // is anybody sitting 1-6 behind where I land?
    const danger = (cell) => {
      if (cell < 0 || LUDO_SAFE.has(cell)) return 0;
      let n = 0;
      s.players.forEach((op, oi) => {
        if (oi === pi) return;
        s.tokens[oi].forEach((pp) => {
          const a = ludoAbs(op.seat, pp);
          if (a < 0) return;
          const gap = (cell - a + 52) % 52;
          if (gap >= 1 && gap <= 6) n++;
        });
      });
      return n;
    };
    score -= danger(abs) * 30;
    score += danger(ludoAbs(me.seat, from)) * 20;
    score += Math.random() * 6; // a bit of personality
    if (score > bestScore) { bestScore = score; best = tok; }
  }
  return { a: 'move', tok: best };
}
