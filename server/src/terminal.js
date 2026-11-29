// Per-bot terminals: a WebSocket at /api/bots/:id/terminal bridged to a TTY on the bot's machine.
// Client -> server: JSON {t:'i', d:'keys'} or {t:'r', c:cols, r:rows}. Server -> client: raw output bytes.
// The crew token (?token=) and same-origin check guard the upgrade, like every other /api route.
// /api/bots/:id/desktop is the same, carrying raw VNC (RFB) bytes to the bot's desktop for noVNC.
import { WebSocketServer } from 'ws';
import { bridgeDesktop } from './desktop.js';

const clamp = (n, lo, hi, d) => (Number.isFinite(+n) ? Math.max(lo, Math.min(hi, Math.floor(+n))) : d);

export function attachTerminals(server, { backend, store, sameToken, allowedOrigin, onOpen, onDesktop }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  // noVNC may offer the "binary" subprotocol; accept it, or none.
  const vnc = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024, handleProtocols: (p) => (p.has('binary') ? 'binary' : false) });
  const reject = (socket, code, msg) => {
    socket.write(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  };

  server.on('upgrade', (req, socket, head) => {
    const u = new URL(req.url, 'http://local');
    const m = u.pathname.match(/^\/api\/bots\/([A-Za-z0-9-]{1,64})\/(terminal|desktop)$/);
    if (!m) return reject(socket, 404, 'Not Found');
    if (!sameToken(u.searchParams.get('token')) && !sameToken(req.headers['x-crew-token'])) return reject(socket, 401, 'Unauthorized');
    if (!allowedOrigin(req.headers.origin, req.headers.host)) return reject(socket, 403, 'Forbidden');
    const bot = store.bot(m[1]);
    if (!bot?.spriteName || bot.status === 'provisioning') return reject(socket, 409, 'Bot Not Ready');
    if (m[2] === 'desktop') {
      if (!bot.desktop?.on || bot.desktop.state !== 'ready' || !backend.openDesktop) return reject(socket, 409, 'No Desktop');
      return vnc.handleUpgrade(req, socket, head, (ws) => {
        let stream;
        try {
          stream = backend.openDesktop(bot);
        } catch (e) {
          return ws.close(1011, String(e.message).slice(0, 120));
        }
        onDesktop?.(bot);
        bridgeDesktop(ws, stream);
      });
    }
    wss.handleUpgrade(req, socket, head, (ws) =>
      session(ws, bot, clamp(u.searchParams.get('cols'), 10, 1000, 80), clamp(u.searchParams.get('rows'), 5, 500, 24)),
    );
  });

  function session(ws, bot, cols, rows) {
    let term;
    try {
      term = backend.openTerminal(bot, { cols, rows });
    } catch (e) {
      ws.close(1011, String(e.message).slice(0, 120));
      return;
    }
    onOpen?.(bot);
    term.onData((d) => {
      if (ws.readyState === ws.OPEN) ws.send(d);
    });
    term.onExit((code) => {
      if (ws.readyState === ws.OPEN) ws.close(1000, `exit ${code ?? ''}`.trim());
    });
    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (msg?.t === 'i' && typeof msg.d === 'string') term.write(msg.d);
      else if (msg?.t === 'r') term.resize(clamp(msg.c, 10, 1000, cols), clamp(msg.r, 5, 500, rows));
    });
    ws.on('close', () => term.kill());
    ws.on('error', () => term.kill());
  }
  return wss;
}
