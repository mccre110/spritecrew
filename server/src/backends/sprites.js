// Real backend: every bot is its own Fly.io Sprite. One extra Sprite, the
// "approval desk", is the only one the Connectors trust (by label), so bots
// themselves can never reach GitHub or Slack without the human saying yes.
import { SpritesClient } from '@fly/sprites';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { gatewayUrl } from '../requests.js';
import { DESK_POLICY } from '../connectors.js';
import { INSTALL_SCRIPT, SERVICES, VNC_PORT, DISPLAY } from '../desktop.js';

const API = process.env.SPRITES_API || 'https://api.sprites.dev';
export const BOT_LABEL = 'crew-bot';
export const DESK_LABEL = 'crew-desk';
// A Sprite's URL routes to port 8080 unless a service names another http_port. A bot with its own Preview port
// gets a do-nothing service that only carries that http_port, so its URL routes there.
export const DEFAULT_PORT = 8080;
export const PREVIEW_SERVICE = 'crew-preview';
const portFor = (bot) => bot.previewPort || DEFAULT_PORT;

// The Sprites API sometimes answers "sprite_start_unavailable", a 502/503, or drops
// the exec WebSocket while a new Sprite is still starting. Those calls are safe to repeat.
const TRANSIENT = /sprite_start_unavailable|WebSocket error|\b50[23]\b|ECONNRESET|socket hang up|fetch failed/i;
export async function retry(fn, { tries = 6, delay = 500 } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries || !TRANSIENT.test(`${e?.message} ${e?.code}`)) throw e;
      await new Promise((r) => setTimeout(r, delay * i));
    }
  }
}

async function drainStream(stream) {
  let err = null;
  await stream.processAll((m) => {
    if (m.type === 'error') err = m.error || m.data || 'failed';
  });
  if (err) throw new Error(err);
}

export function spritesBackend(token) {
  const client = new SpritesClient(token, { timeout: 60_000 });
  const deskName = process.env.DESK_SPRITE || 'crew-desk';
  let connCache = null;

  const api = async (path, init = {}) => {
    const r = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers } });
    const text = await r.text();
    if (!r.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${r.status}: ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
  const sprite = (bot) => client.sprite(bot.spriteName);
  const abs = (bot, rel) => `${bot.home}/${rel}`;

  async function ensureSprite(name, labels) {
    try {
      return await client.getSprite(name);
    } catch {
      /* not found */
    }
    return client.createSprite(name, { labels, waitForCapacity: true });
  }

  const backend = {
    mode: 'sprites',
    client,
    api,
    deskName,
    async init() {
      await ensureSprite(deskName, [DESK_LABEL]);
    },

    async connectors() {
      if (connCache) return connCache;
      const raw = await api('/v1/oauth/connections');
      const list = Array.isArray(raw) ? raw : raw?.connections || raw?.data || [];
      connCache = list.map((c) => ({ provider: c.provider, id: c.id, name: c.name || c.provider, policy: c.access_policy }));
      const pin = { github: process.env.GITHUB_CONNECTION_ID, slack_bot: process.env.SLACK_CONNECTION_ID };
      for (const [provider, id] of Object.entries(pin)) {
        if (id && !connCache.some((c) => c.id === id)) connCache.push({ provider, id, name: provider });
      }
      return connCache;
    },

    refreshConnectors() {
      connCache = null;
    },

    // The live provider catalog. Undocumented but stable: GET /v1/oauth/providers -> { providers: [...] }.
    async providerCatalog() {
      const r = await api('/v1/oauth/providers');
      return Array.isArray(r) ? r : r?.providers || [];
    },

    // Returns { authorize_url } for OAuth providers (finish in the browser, then refresh with lock),
    // or { created: true } once the connector exists and is locked to the desk.
    async addConnector(req) {
      connCache = null;
      const { item } = req;
      if (req.mode === 'oauth') {
        const r = await api(`/v1/oauth/${item.provider}/authorize?scopes=${encodeURIComponent(item.scopes || '')}`);
        if (!r?.authorize_url) throw new Error('Sprites did not return an authorization link.');
        return { authorize_url: r.authorize_url };
      }
      if (req.mode === 'managed') {
        const r = await api('/v1/oauth/connections/provision', { method: 'POST', body: JSON.stringify({ provider: item.provider }) });
        const id = r?.connection?.id || r?.id;
        if (id) await backend.lockConnector(id);
        return { created: true };
      }
      if (req.mode === 'api_key') {
        await api('/v1/oauth/connections/api_key', {
          method: 'POST',
          body: JSON.stringify({
            provider: item.provider,
            api_key: req.api_key,
            ...(req.base_api_url ? { base_api_url: req.base_api_url } : {}),
            access_policy: DESK_POLICY,
          }),
        });
        return { created: true };
      }
      await api('/v1/oauth/connections/custom_api', {
        method: 'POST',
        body: JSON.stringify({
          name: req.name,
          base_api_url: req.base_api_url,
          access_token: req.access_token,
          auth_method: 'header',
          auth_header_prefix: 'Bearer',
          access_policy: DESK_POLICY,
        }),
      });
      return { created: true };
    },
    // After an OAuth sign-in finishes, lock that provider's new connections (they start with no policy).
    async lockNew(provider) {
      connCache = null;
      for (const c of await backend.connectors()) {
        const p = c.policy || {};
        const open = !p.allow_all && !(p.sprite_labels || []).length && !p.name_prefix;
        if (c.provider === provider && open) await backend.lockConnector(c.id);
      }
      connCache = null;
    },
    async lockConnector(id) {
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new Error('bad connector id');
      await api(`/v1/oauth/connections/${id}`, { method: 'PUT', body: JSON.stringify({ access_policy: DESK_POLICY }) });
      connCache = null;
    },

    // An interactive shell on the bot's Sprite, through the Sprites TTY exec API.
    openTerminal(bot, { cols, rows }) {
      const env = { TERM: 'xterm-256color', ...(bot.desktop?.state === 'ready' ? { DISPLAY } : {}) };
      const c = sprite(bot).spawn('bash', ['-l'], { tty: true, cols, rows, cwd: `${bot.home}/work`, env });
      let exited = false;
      return {
        onData: (cb) => c.stdout.on('data', cb),
        onExit: (cb) => {
          c.on('exit', (code) => {
            exited = true;
            cb(code);
          });
          c.on('error', () => {
            if (!exited) {
              exited = true;
              cb(1);
            }
          });
        },
        write: (d) => c.stdin.write(d),
        resize: (cols2, rows2) => c.resize(cols2, rows2),
        kill: () => {
          if (!exited) {
            try {
              c.kill('SIGHUP');
            } catch {
              /* already gone */
            }
          }
        },
      };
    },

    async createBot(bot) {
      const spriteName = `crew-${bot.id}`;
      const s = await ensureSprite(spriteName, [BOT_LABEL]);
      const { stdout } = await retry(() => s.execFile('bash', ['-lc', 'echo $HOME && mkdir -p ~/work ~/.crew/bin ~/.crew/outbox ~/.crew/inbox']));
      return { spriteName, home: String(stdout).trim().split('\n')[0] };
    },
    async writeFile(bot, rel, content, mode) {
      const fs = sprite(bot).filesystem();
      await retry(() => fs.writeFile(abs(bot, rel), content));
      if (mode) await retry(() => fs.chmod(abs(bot, rel), mode));
    },
    async readFile(bot, rel) {
      return retry(() => sprite(bot).filesystem().readFile(abs(bot, rel), 'utf8'));
    },
    async listDir(bot, rel) {
      try {
        return (await retry(() => sprite(bot).filesystem().readdir(abs(bot, rel)), { tries: 3 })).map((d) => (typeof d === 'string' ? d : d.name));
      } catch {
        return [];
      }
    },
    async removeFile(bot, rel) {
      await retry(() => sprite(bot).filesystem().rm(abs(bot, rel), { force: true }));
    },

    spawnTurn(bot, cmd, env = {}) {
      const c = sprite(bot).spawn('bash', ['-lc', `export PATH="$HOME/.crew/bin:$PATH"; cd ~/work && ${cmd}`], { env: { PORT: String(portFor(bot)), ...env } });
      return {
        onLine(cb) {
          createInterface({ input: c.stdout }).on('line', cb);
          createInterface({ input: c.stderr }).on('line', (l) => cb(l, 'stderr'));
        },
        wait: () => c.wait().catch(() => 1),
        kill: () => c.kill('SIGTERM'),
      };
    },

    // Runs the approved request from the desk Sprite. The Sprite sends no
    // Authorization header; the Connector gateway injects the stored credential.
    async runOnDesk(req) {
      const conns = await backend.connectors();
      const conn = conns.find((c) => c.provider === req.provider);
      if (!conn) throw new Error(`No "${req.provider}" connector in this Fly org. Add one under Sprites > Connectors.`);
      const desk = client.sprite(deskName);
      const url = gatewayUrl(API, req.provider, conn.id, req.path);
      // -g: no URL globbing, so one approval is exactly one request.
      const args = [
        '-sS',
        '-g',
        '--max-time',
        '60',
        '-X',
        req.method,
        '-H',
        'Content-Type: application/json',
        '-H',
        'Accept: application/json',
        '-w',
        '\n__HTTP__%{http_code}',
        url,
      ];
      if (req.body) {
        const tmp = `/tmp/crew-req-${randomUUID()}.json`;
        await retry(() => desk.filesystem().writeFile(tmp, req.body));
        args.push('--data-binary', '@' + tmp);
      }
      // A cold desk Sprite can drop the first exec WebSocket while it wakes. Wake it with a harmless
      // command first (safe to retry), so the real request below runs exactly once.
      await retry(() => desk.execFile('true'));
      // curl exits non-zero on network errors: ExecError carries its output. Anything else is a real failure.
      const run = () =>
        desk.execFile('curl', args, { maxBuffer: 10 * 1024 * 1024 }).catch((e) => {
          if (e && 'exitCode' in e && 'stdout' in e) return e;
          throw e;
        });
      // Reads are safe to repeat if the exec itself fails; writes are not, so they run once.
      const { stdout, stderr } = req.method === 'GET' ? await retry(run) : await run();
      const out = String(stdout || '');
      const m = out.match(/\n?__HTTP__(\d+)\s*$/);
      return { http_status: m ? Number(m[1]) : 0, response: m ? out.slice(0, m.index) : out + String(stderr || '') };
    },

    // A bot whose setup failed never got spriteName saved, but its Sprite may exist: use the same name createBot picks.
    // Live view: the Sprite's URL routes to the bot's Preview port (8080 by default). Private URLs need a signed-in Sprites user.
    async preview(bot) {
      const port = portFor(bot);
      const [info, probe] = await Promise.all([
        retry(() => client.getSprite(bot.spriteName)),
        retry(() => sprite(bot).execFile('bash', ['-lc', `curl -s -o /dev/null -m 3 -w "%{http_code}" http://localhost:${port}/ || true`])).catch(() => ({
          stdout: '000',
        })),
      ]);
      const code = String(probe.stdout || '').trim();
      return { url: info.url || null, port, listening: !!code && code !== '000', public: info.urlSettings?.auth === 'public', canShare: true };
    },
    async setPreviewPublic(bot, on) {
      await retry(() => sprite(bot).updateURLSettings({ auth: on ? 'public' : 'sprite' }));
    },
    async setPreviewPort(bot, port) {
      const s = sprite(bot);
      await retry(() => s.deleteService(PREVIEW_SERVICE)).catch(() => {});
      if (port && port !== DEFAULT_PORT)
        await drainStream(await retry(() => s.createService(PREVIEW_SERVICE, { cmd: 'sleep', args: ['infinity'], httpPort: port }, '1s')));
    },
    // Desktop: packages once, then three Sprite services (they come back by themselves when the Sprite wakes).
    async enableDesktop(bot, log = () => {}) {
      const s = sprite(bot);
      const run = s.spawn('bash', ['-lc', INSTALL_SCRIPT], { env: { SUDO: 'sudo' } });
      const out = [];
      createInterface({ input: run.stdout }).on('line', (l) => out.push(l));
      createInterface({ input: run.stderr }).on('line', (l) => out.push(l));
      const code = await run.wait().catch(() => 1);
      if (code !== 0) throw new Error(`installing the desktop failed:\n${out.slice(-15).join('\n')}`);
      for (const l of out) if (/could not be installed/.test(l)) log(l);
      for (const [name, cmd] of SERVICES) {
        await retry(() => s.deleteService(name)).catch(() => {});
        await drainStream(await retry(() => s.createService(name, { cmd: 'bash', args: ['-c', cmd] }, '2s')));
      }
      // x11vnc takes a moment after the services report started.
      await retry(() =>
        s.execFile('bash', ['-c', `for i in $(seq 50); do (exec 3<>/dev/tcp/127.0.0.1/${VNC_PORT}) 2>/dev/null && exit 0; sleep 0.2; done; exit 1`]),
      );
    },
    async disableDesktop(bot) {
      const s = sprite(bot);
      for (const [name] of [...SERVICES].reverse())
        await retry(() => s.deleteService(name)).catch((e) => {
          if (!/not.?found|404/i.test(e?.message)) throw e;
        });
    },
    // A raw byte stream to the bot's VNC port, through the Sprites proxy API (wss://.../v1/sprites/<name>/proxy).
    // Only this server holds the Sprites token, so the desktop is never reachable from the Sprite's public URL.
    openDesktop(bot) {
      const ws = new WebSocket(`${API.replace(/^http/, 'ws')}/v1/sprites/${encodeURIComponent(bot.spriteName)}/proxy`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      ws.binaryType = 'arraybuffer';
      let dataCb = () => {},
        closeCb = () => {};
      let connected = false,
        closed = false;
      const early = [];
      const finish = (why) => {
        if (closed) return;
        closed = true;
        try {
          ws.close();
        } catch {
          /* not open */
        }
        closeCb(why);
      };
      ws.addEventListener('open', () => ws.send(JSON.stringify({ host: 'localhost', port: VNC_PORT })));
      ws.addEventListener('message', (e) => {
        if (typeof e.data === 'string') {
          if (connected) return;
          let r = {};
          try {
            r = JSON.parse(e.data);
          } catch {
            /* not JSON */
          }
          if (r.status !== 'connected') return finish(`desktop not reachable${r.message || r.error ? `: ${r.message || r.error}` : ''}`);
          connected = true;
          for (const d of early.splice(0)) ws.send(d);
        } else dataCb(Buffer.from(e.data));
      });
      ws.addEventListener('close', () => finish(connected ? 'desktop closed' : 'desktop not reachable'));
      ws.addEventListener('error', () => finish('desktop connection failed'));
      return {
        onData: (cb) => (dataCb = cb),
        onClose: (cb) => (closeCb = cb),
        write: (d) => (connected ? ws.send(d) : early.push(d)),
        close: () => finish(),
      };
    },
    // Sprite checkpoints snapshot the whole machine; restoring rolls it back.
    async checkpoints(bot) {
      const list = await retry(() => sprite(bot).listCheckpoints());
      return list
        .filter((c) => c.id !== 'Current')
        .map((c) => ({ id: c.id, created: new Date(c.createTime).getTime(), comment: c.comment || '', auto: !!c.isAuto }))
        .sort((a, b) => b.created - a.created);
    },
    async createCheckpoint(bot, comment = '') {
      await drainStream(await sprite(bot).createCheckpoint(comment));
      return (await this.checkpoints(bot))[0];
    },
    async restoreCheckpoint(bot, id) {
      await drainStream(await sprite(bot).restoreCheckpoint(id));
    },
    async deleteBot(bot) {
      const name = bot.spriteName || `crew-${bot.id}`;
      await retry(() => client.deleteSprite(name)).catch((e) => {
        if (e?.status !== 404 && e?.statusCode !== 404 && !/not.?found|404/i.test(e?.message))
          throw new Error(`Could not destroy Sprite ${name}: ${e.message}`);
      });
    },
  };
  return backend;
}
