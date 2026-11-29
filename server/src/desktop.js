// Optional desktops: a virtual screen on a bot's machine that you can watch and take over in the Desktop tab.
// On a Sprite (or Docker container) that's Xvfb + openbox + x11vnc, with VNC bound to localhost only.
// The browser never reaches the VNC port directly: it opens a WebSocket to this server (crew token
// required), and the server tunnels the bytes to the bot's port 5900 (the Sprites proxy API on Fly).
// In local mode a small built-in stand-in desktop speaks the same protocol, so the tab works with no installs.
import { appendFileSync } from 'node:fs';

export const DISPLAY = ':1';
export const VNC_PORT = 5900;
export const SCREEN = { width: 1280, height: 800 };

// Runs as the bot's user, with $SUDO set to "sudo" (Sprites) or "" (Docker, run as root then chowned).
// Safe to run again: it skips what is already installed.
export const INSTALL_SCRIPT = `set -e
export DEBIAN_FRONTEND=noninteractive
if ! command -v Xvfb >/dev/null || ! command -v x11vnc >/dev/null || ! command -v openbox >/dev/null; then
  $SUDO apt-get update -qq
  $SUDO apt-get install -y -qq --no-install-recommends xvfb x11vnc openbox xterm xdotool x11-utils fonts-dejavu-core >/dev/null
fi
if ! command -v google-chrome >/dev/null && [ "$(dpkg --print-architecture)" = amd64 ]; then
  if curl -fsSLo /tmp/crew-chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb \\
    && $SUDO apt-get install -y -qq /tmp/crew-chrome.deb >/dev/null; then :; else echo "Chrome could not be installed; the desktop works without it."; fi
  rm -f /tmp/crew-chrome.deb
fi
$SUDO mkdir -p /tmp/.X11-unix && $SUDO chmod 1777 /tmp/.X11-unix
mkdir -p "$HOME/.config/openbox"
cat > "$HOME/.config/openbox/menu.xml" <<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<openbox_menu xmlns="http://openbox.org/3.4/menu">
  <menu id="root-menu" label="Desktop">
    <item label="Browser"><action name="Execute"><command>google-chrome --no-first-run --no-default-browser-check --disable-gpu</command></action></item>
    <item label="Terminal"><action name="Execute"><command>xterm -fa Monospace -fs 11</command></action></item>
  </menu>
</openbox_menu>
XML
`;

// Each piece waits for the X socket, so start order doesn't matter (services start together after a Sprite wakes).
const waitX = `until [ -e /tmp/.X11-unix/X${DISPLAY.slice(1)} ]; do sleep 0.2; done; `;
export const SERVICES = [
  ['crew-xvfb', `exec Xvfb ${DISPLAY} -screen 0 ${SCREEN.width}x${SCREEN.height}x24 -nolisten tcp`, `Xvfb ${DISPLAY}`],
  ['crew-wm', `${waitX}export DISPLAY=${DISPLAY}; exec openbox`, 'openbox'],
  ['crew-vnc', `${waitX}exec x11vnc -display ${DISPLAY} -localhost -rfbport ${VNC_PORT} -forever -shared -nopw -quiet`, `x11vnc -display ${DISPLAY}`],
];
// Docker has no service manager: start whatever isn't running yet, detached, then wait for the VNC port.
const q = (s) => `'${s.replaceAll("'", `'\\''`)}'`;
export const START_SCRIPT =
  SERVICES.map(([name, cmd, match]) => `pgrep -f ${q(match)} >/dev/null || (setsid nohup bash -c ${q(cmd)} >/tmp/${name}.log 2>&1 < /dev/null &)`).join('\n') +
  `\nfor i in $(seq 50); do (exec 3<>/dev/tcp/127.0.0.1/${VNC_PORT}) 2>/dev/null && exit 0; sleep 0.2; done\necho "The desktop did not start. See /tmp/crew-*.log." >&2; exit 1\n`;
export const STOP_SCRIPT = `pkill -f 'x11vnc -display ${DISPLAY}' || true; pkill -f 'Xvfb ${DISPLAY}' || true; pkill -x openbox || true\n`;

// Bridges a browser WebSocket to a desktop stream ({ onData, onClose, write, close }). Bytes only, both ways.
export function bridgeDesktop(ws, stream) {
  stream.onData((d) => {
    if (ws.readyState === ws.OPEN) ws.send(d);
  });
  stream.onClose((why) => {
    if (ws.readyState === ws.OPEN) ws.close(1000, String(why || 'desktop closed').slice(0, 120));
  });
  ws.on('message', (raw, isBinary) => {
    if (isBinary) stream.write(Buffer.from(raw));
  });
  ws.on('close', () => stream.close());
  ws.on('error', () => stream.close());
}

// A stand-in desktop for local mode: a tiny RFB 3.8 server (no auth, raw encoding) drawing a fixed scene.
// Clicks paint a dot, so "Take control" visibly works, and every input event is appended to inputLog.
export function fakeDesktop({ name = 'Spritecrew desktop', inputLog } = {}) {
  const W = 640,
    H = 400;
  const fb = new Uint8Array(W * H * 3); // RGB
  const fill = (x0, y0, w, h, [r, g, b]) => {
    for (let y = Math.max(0, y0); y < Math.min(H, y0 + h); y++) for (let x = Math.max(0, x0); x < Math.min(W, x0 + w); x++) fb.set([r, g, b], (y * W + x) * 3);
  };
  fill(0, 0, W, H, [43, 37, 34]);
  fill(60, 50, 520, 300, [241, 233, 225]);
  fill(60, 50, 520, 28, [124, 58, 237]);
  fill(80, 100, 220, 14, [180, 170, 160]);
  fill(80, 130, 300, 14, [200, 190, 180]);

  let dataCb = () => {},
    closeCb = () => {};
  let closed = false;
  let stage = 'version';
  let buf = Buffer.alloc(0);
  let fmt = { bpp: 32, big: false, rMax: 255, gMax: 255, bMax: 255, rShift: 16, gShift: 8, bShift: 0 };
  let pending = false;
  let dirty = true;
  let buttons = 0;

  const send = (b) => setImmediate(() => !closed && dataCb(b));
  const log = (line) => {
    if (inputLog)
      try {
        appendFileSync(inputLog, line + '\n');
      } catch {
        /* the bot's folder may be gone */
      }
  };
  const frame = () => {
    const bytes = fmt.bpp / 8;
    const out = Buffer.alloc(4 + 12 + W * H * bytes);
    out.writeUInt8(0, 0); // FramebufferUpdate
    out.writeUInt16BE(1, 2);
    out.writeUInt16BE(0, 4);
    out.writeUInt16BE(0, 6);
    out.writeUInt16BE(W, 8);
    out.writeUInt16BE(H, 10);
    out.writeInt32BE(0, 12); // raw
    let o = 16;
    for (let i = 0; i < W * H; i++) {
      const [r, g, b] = [fb[i * 3], fb[i * 3 + 1], fb[i * 3 + 2]];
      const px = (((r * fmt.rMax) / 255) << fmt.rShift) | (((g * fmt.gMax) / 255) << fmt.gShift) | (((b * fmt.bMax) / 255) << fmt.bShift);
      if (bytes === 4) fmt.big ? out.writeUInt32BE(px >>> 0, o) : out.writeUInt32LE(px >>> 0, o);
      else if (bytes === 2) fmt.big ? out.writeUInt16BE(px & 0xffff, o) : out.writeUInt16LE(px & 0xffff, o);
      else out.writeUInt8(px & 0xff, o);
      o += bytes;
    }
    dirty = false;
    pending = false;
    send(out);
  };

  // Returns how many bytes of buf one complete client message needs, or 0 if more must arrive first.
  const need = () => {
    if (!buf.length) return 0;
    if (stage === 'version') return buf.length >= 12 ? 12 : 0;
    if (stage === 'security' || stage === 'init') return buf.length >= 1 ? 1 : 0;
    const t = buf[0];
    if (t === 0) return buf.length >= 20 ? 20 : 0;
    if (t === 2) return buf.length >= 4 && buf.length >= 4 + 4 * buf.readUInt16BE(2) ? 4 + 4 * buf.readUInt16BE(2) : 0;
    if (t === 3) return buf.length >= 10 ? 10 : 0;
    if (t === 4) return buf.length >= 8 ? 8 : 0;
    if (t === 5) return buf.length >= 6 ? 6 : 0;
    if (t === 6) return buf.length >= 8 && buf.length >= 8 + buf.readUInt32BE(4) ? 8 + buf.readUInt32BE(4) : 0;
    if (t === 150) return buf.length >= 10 ? 10 : 0; // EnableContinuousUpdates
    return -1; // unknown: drop the connection
  };
  const handle = (m) => {
    if (stage === 'version') {
      stage = 'security';
      return send(Buffer.from([1, 1])); // one type: None
    }
    if (stage === 'security') {
      stage = 'init';
      return send(Buffer.from([0, 0, 0, 0]));
    }
    if (stage === 'init') {
      stage = 'normal';
      const nm = Buffer.from(name);
      const b = Buffer.alloc(24 + nm.length);
      b.writeUInt16BE(W, 0);
      b.writeUInt16BE(H, 2);
      Buffer.from([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]).copy(b, 4);
      b.writeUInt32BE(nm.length, 20);
      nm.copy(b, 24);
      return send(b);
    }
    const t = m[0];
    if (t === 0)
      fmt = {
        bpp: m[4],
        big: !!m[6],
        rMax: m.readUInt16BE(8),
        gMax: m.readUInt16BE(10),
        bMax: m.readUInt16BE(12),
        rShift: m[14],
        gShift: m[15],
        bShift: m[16],
      };
    else if (t === 3) {
      if (!m[1] || dirty) frame();
      else pending = true;
    } else if (t === 4) log(`key ${m[1] ? 'down' : 'up'} ${m.readUInt32BE(4)}`);
    else if (t === 5) {
      const mask = m[1],
        x = m.readUInt16BE(2),
        y = m.readUInt16BE(4);
      if (mask & 1 && !(buttons & 1)) {
        log(`click ${x} ${y}`);
        fill(x - 4, y - 4, 9, 9, [219, 39, 119]);
        dirty = true;
        if (pending) frame();
      }
      buttons = mask;
    }
  };

  send(Buffer.from('RFB 003.008\n'));
  return {
    onData: (cb) => (dataCb = cb),
    onClose: (cb) => (closeCb = cb),
    write(d) {
      if (closed) return;
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const n = need();
        if (n < 0) return this.close('unsupported message');
        if (!n) break;
        const m = buf.subarray(0, n);
        buf = buf.subarray(n);
        handle(m);
      }
    },
    close(why) {
      if (closed) return;
      closed = true;
      closeCb(why);
    },
  };
}
