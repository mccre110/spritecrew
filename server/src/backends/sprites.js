// Real backend: every bot is its own Fly.io Sprite. One extra Sprite, the
// "approval desk", is the only one the Connectors trust (by label), so bots
// themselves can never reach GitHub or Slack without the human saying yes.
import { SpritesClient } from '@fly/sprites';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { gatewayUrl } from '../requests.js';

const API = process.env.SPRITES_API || 'https://api.sprites.dev';
export const BOT_LABEL = 'crew-bot';
export const DESK_LABEL = 'crew-desk';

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
    try { return await client.getSprite(name); } catch { /* not found */ }
    return client.createSprite(name, { labels, waitForCapacity: true });
  }

  const backend = {
    mode: 'sprites',
    client, api, deskName,
    async init() { await ensureSprite(deskName, [DESK_LABEL]); },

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

    async createBot(bot) {
      const spriteName = `crew-${bot.id}`;
      const s = await ensureSprite(spriteName, [BOT_LABEL]);
      const { stdout } = await s.execFile('bash', ['-lc', 'echo $HOME && mkdir -p ~/work ~/.crew/bin ~/.crew/outbox ~/.crew/inbox']);
      return { spriteName, home: String(stdout).trim().split('\n')[0] };
    },
    async writeFile(bot, rel, content, mode) {
      const fs = sprite(bot).filesystem();
      await fs.writeFile(abs(bot, rel), content);
      if (mode) await fs.chmod(abs(bot, rel), mode);
    },
    async readFile(bot, rel) { return sprite(bot).filesystem().readFile(abs(bot, rel), 'utf8'); },
    async listDir(bot, rel) {
      try { return (await sprite(bot).filesystem().readdir(abs(bot, rel))).map((d) => (typeof d === 'string' ? d : d.name)); }
      catch { return []; }
    },
    async removeFile(bot, rel) { await sprite(bot).filesystem().rm(abs(bot, rel), { force: true }); },

    spawnTurn(bot, cmd, env = {}) {
      const c = sprite(bot).spawn('bash', ['-lc', `export PATH="$HOME/.crew/bin:$PATH"; cd ~/work && ${cmd}`], { env });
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
      const args = ['-sS', '-g', '--max-time', '60', '-X', req.method, '-H', 'Content-Type: application/json', '-H', 'Accept: application/json', '-w', '\n__HTTP__%{http_code}', url];
      if (req.body) {
        const tmp = `/tmp/crew-req-${randomUUID()}.json`;
        await desk.filesystem().writeFile(tmp, req.body);
        args.push('--data-binary', '@' + tmp);
      }
      // curl exits non-zero on network errors: ExecError carries its output. Anything else is a real failure.
      const { stdout, stderr } = await desk.execFile('curl', args, { maxBuffer: 10 * 1024 * 1024 }).catch((e) => {
        if (e && 'exitCode' in e && 'stdout' in e) return e;
        throw e;
      });
      const out = String(stdout || '');
      const m = out.match(/\n?__HTTP__(\d+)\s*$/);
      return { http_status: m ? Number(m[1]) : 0, response: m ? out.slice(0, m.index) : out + String(stderr || '') };
    },

    async deleteBot(bot) { await client.deleteSprite(bot.spriteName).catch(() => {}); },
  };
  return backend;
}
