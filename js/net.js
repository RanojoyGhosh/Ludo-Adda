// Peer-to-peer rooms with PeerJS. The person who creates the room is the
// host: their browser runs the game and everyone else connects to it.
const PREFIX = 'rg-ludo3d-';
const ICE = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
  { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
  { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
  { urls: 'turn:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' },
];

const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function makeCode(n = 5) {
  let s = '';
  for (let i = 0; i < n; i++) s += ALPHA[Math.floor(Math.random() * ALPHA.length)];
  return s;
}

function newPeer(id) {
  if (!window.Peer) throw new Error('Online play could not load. Check your internet and refresh.');
  return new window.Peer(id, Object.assign({ debug: 0, config: { iceServers: ICE } }, window.__PEER_OPTS || {}));
}

// ---------------- host ----------------
export class HostRoom {
  constructor({ onConn, onData, onClose, onReady, onError }) {
    Object.assign(this, { onConn, onData, onClose, onReady, onError });
    this.conns = new Map(); // connId -> conn
    this.tries = 0;
    this.open();
    // heartbeat: notice quickly when a friend closes the tab or loses signal
    this.beat = setInterval(() => {
      const now = Date.now();
      for (const c of [...this.conns.values()]) {
        if (now - (c._seen || now) > 12000) { try { c.close(); } catch (e) {} c._gone?.(); }
        else this.send(c, { type: 'ping' });
      }
    }, 3000);
  }

  open() {
    this.code = makeCode();
    let peer;
    try { peer = this.peer = newPeer(PREFIX + this.code); } catch (e) { this.onError?.(e.message); return; }
    peer.on('open', () => this.onReady?.(this.code));
    peer.on('connection', (conn) => {
      conn.on('open', () => { conn._seen = Date.now(); this.conns.set(conn.connectionId, conn); this.onConn?.(conn); });
      conn.on('data', (d) => {
        conn._seen = Date.now();
        if (d && d.type === 'pong') return;
        this.onData?.(conn, d);
      });
      const gone = conn._gone = () => {
        if (!this.conns.has(conn.connectionId)) return;
        this.conns.delete(conn.connectionId);
        this.onClose?.(conn);
      };
      conn.on('close', gone);
      conn.on('error', gone);
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id' && this.tries++ < 4) { peer.destroy(); this.open(); return; }
      if (err.type === 'peer-unavailable') return;
      this.onError?.(friendly(err));
    });
  }

  send(conn, msg) { try { if (conn.open) conn.send(msg); } catch (e) {} }
  broadcast(msg, except) { for (const c of this.conns.values()) if (c !== except) this.send(c, msg); }
  close() { clearInterval(this.beat); try { this.peer?.destroy(); } catch (e) {} }
}

// ---------------- guest ----------------
export class GuestRoom {
  constructor(code, { onOpen, onData, onClose, onError }) {
    Object.assign(this, { onOpen, onData, onClose, onError });
    this.code = code;
    this.closed = false;
    let peer;
    try { peer = this.peer = newPeer(); } catch (e) { setTimeout(() => onError?.(e.message)); return; }
    const timer = setTimeout(() => {
      if (!this.conn || !this.conn.open) this.onError?.("Couldn't reach that room. Make sure your friend still has the game open, then try again.");
    }, 15000);
    peer.on('open', () => {
      const conn = this.conn = peer.connect(PREFIX + code, { reliable: true });
      conn.on('open', () => {
        clearTimeout(timer);
        this.seen = Date.now();
        this.beat = setInterval(() => {
          if (Date.now() - this.seen > 15000 && !this.closed) { this.closed = true; clearInterval(this.beat); this.onClose?.(); }
        }, 3000);
        this.onOpen?.();
      });
      conn.on('data', (d) => {
        this.seen = Date.now();
        if (d && d.type === 'ping') { this.send({ type: 'pong' }); return; }
        this.onData?.(d);
      });
      conn.on('close', () => { if (!this.closed) { this.closed = true; clearInterval(this.beat); this.onClose?.(); } });
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
    peer.on('error', (err) => {
      clearTimeout(timer);
      if (err.type === 'peer-unavailable') this.onError?.('That room is closed or the link is wrong. Ask your friend for a fresh link.');
      else this.onError?.(friendly(err));
    });
  }
  send(msg) { try { if (this.conn?.open) this.conn.send(msg); } catch (e) {} }
  close() { this.closed = true; clearInterval(this.beat); try { this.peer?.destroy(); } catch (e) {} }
}

function friendly(err) {
  const t = err?.type || '';
  if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed')
    return 'Lost connection to the game server. Check your internet and try again.';
  if (t === 'browser-incompatible') return 'This browser cannot do online play. Try Chrome or Safari.';
  return 'Something went wrong with the connection (' + (t || 'unknown') + ').';
}
