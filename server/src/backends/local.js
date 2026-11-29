// Local mock backend: each bot is a folder under data/local/<id> standing in for
// a Sprite's home directory. Same files, same sbot, same approval flow. No Fly account needed.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync, chmodSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DATA_DIR } from '../store.js';
import { FALLBACK_PROVIDERS } from '../connectors.js';
import { fileURLToPath } from 'node:url';
import { fakeDesktop } from '../desktop.js';

const PTY = fileURLToPath(new URL('./pty-helper.py', import.meta.url));
// Mock connectors added from the app in local/Docker mode (nothing leaves your machine).
const extraConnectors = [];

const homeOf = (bot) => join(DATA_DIR, 'local', bot.id);
// Each local bot gets its own port for apps it serves (bots share one machine here), unless you set a Preview port.
export const portOf = (bot) => bot.previewPort || 9100 + ([...bot.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 800);
export async function probe(url) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2000), redirect: 'manual' });
    return true;
  } catch {
    return false;
  }
}
const cpDir = (bot) => join(DATA_DIR, 'checkpoints', bot.id);
// Bots run as plain host processes in local mode: never hand them the server's secrets.
// Only an allow-list of harmless variables gets through, like a fresh machine would have.
const KEEP = [
  'PATH',
  'LANG',
  'LC_ALL',
  'TERM',
  'TZ',
  'TMPDIR',
  'SHELL',
  'USER',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
  'https_proxy',
  'http_proxy',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
];
const safeEnv = () => Object.fromEntries(KEEP.filter((k) => process.env[k] != null).map((k) => [k, process.env[k]]));

export function localBackend() {
  return {
    mode: 'local',
    async init() {},
    refreshConnectors() {},
    async addConnector(req) {
      if (req.mode === 'oauth') return { authorize_url: `https://example.com/mock-oauth/${req.item.provider}` };
      const provider = req.mode === 'custom' ? req.name : req.item.provider;
      if (!extraConnectors.some((c) => c.provider === provider))
        extraConnectors.push({ provider, id: `conn_mock_${provider}`, name: `${req.mode === 'custom' ? req.name : req.item.name} (mock)` });
      return { created: true };
    },
    async lockConnector() {},
    async lockNew() {},
    async providerCatalog() {
      return FALLBACK_PROVIDERS;
    },
    openTerminal(bot, { cols, rows }) {
      const home = homeOf(bot);
      return ptyTerminal(
        ['bash', '-l'],
        {
          cwd: join(home, 'work'),
          env: {
            ...safeEnv(),
            PORT: String(portOf(bot)),
            HOME: home,
            CREW_DIR: join(home, '.crew'),
            PATH: `${join(home, '.crew', 'bin')}:${process.env.PATH}`,
            TERM: 'xterm-256color',
          },
        },
        cols,
        rows,
      );
    },
    async connectors() {
      return [
        { provider: 'github', id: 'conn_mock_github', name: 'GitHub (mock)' },
        { provider: 'kagi', id: 'conn_mock_kagi', name: 'Kagi (mock)' },
        { provider: 'slack_bot', id: 'conn_mock_slack', name: 'Slack (mock)' },
        ...extraConnectors,
      ].filter((c, i, all) => all.findIndex((x) => x.provider === c.provider) === i);
    },
    async createBot(bot) {
      const home = homeOf(bot);
      mkdirSync(join(home, 'work'), { recursive: true });
      return { spriteName: `local:${bot.id}`, home };
    },
    async writeFile(bot, rel, content, mode) {
      const p = join(homeOf(bot), rel);
      mkdirSync(join(p, '..'), { recursive: true });
      writeFileSync(p, content);
      if (mode) chmodSync(p, mode);
    },
    async readFile(bot, rel) {
      return readFileSync(join(homeOf(bot), rel), 'utf8');
    },
    async listDir(bot, rel) {
      const p = join(homeOf(bot), rel);
      return existsSync(p) ? readdirSync(p) : [];
    },
    async removeFile(bot, rel) {
      rmSync(join(homeOf(bot), rel), { force: true });
    },
    spawnTurn(bot, cmd, env = {}) {
      const home = homeOf(bot);
      const child = spawn('bash', ['-c', cmd], {
        cwd: join(home, 'work'),
        env: {
          ...safeEnv(),
          PORT: String(portOf(bot)),
          ...env,
          HOME: home,
          CREW_DIR: join(home, '.crew'),
          PATH: `${join(home, '.crew', 'bin')}:${process.env.PATH}`,
        },
      });
      return wrapChild(child);
    },
    async runOnDesk(req) {
      // No real gateway locally: pretend the provider answered.
      await new Promise((r) => setTimeout(r, 300));
      const fake =
        req.method === 'GET'
          ? [{ number: 41, title: 'Docs typo', state: 'open' }]
          : { ok: true, mock: true, html_url: `https://github.com${req.path.replace('/repos', '').replace(/\/issues$/, '/issues/42')}` };
      return { http_status: req.method === 'GET' ? 200 : 201, response: JSON.stringify(fake) };
    },
    async preview(bot) {
      const url = `http://localhost:${portOf(bot)}/`;
      return { url, port: portOf(bot), listening: await probe(url), public: false, canShare: false };
    },
    async setPreviewPublic() {
      throw new Error('Sharing a public link needs Sprites mode.');
    },
    // The port is read from the bot on every turn and preview, so there's nothing to set up.
    async setPreviewPort() {},
    // Local mode draws a stand-in desktop in-process instead of installing anything on your machine.
    async enableDesktop() {
      await new Promise((r) => setTimeout(r, 300));
    },
    async disableDesktop() {},
    openDesktop(bot) {
      return fakeDesktop({ name: `${bot.name} (stand-in desktop)`, inputLog: join(homeOf(bot), '.crew', 'desktop-input.log') });
    },
    // Checkpoints: a copy of the bot's home folder, like a Sprite's filesystem checkpoint.
    async checkpoints(bot) {
      const dir = cpDir(bot);
      if (!existsSync(dir)) return [];
      return readdirSync(dir)
        .filter((v) => existsSync(join(dir, v, 'meta.json')))
        .map((v) => JSON.parse(readFileSync(join(dir, v, 'meta.json'), 'utf8')))
        .sort((a, b) => b.created - a.created);
    },
    async createCheckpoint(bot, comment = '') {
      const dir = cpDir(bot);
      mkdirSync(dir, { recursive: true });
      const n =
        readdirSync(dir)
          .map((v) => Number(v.slice(1)) || 0)
          .reduce((a, b) => Math.max(a, b), 0) + 1;
      const id = `v${n}`;
      cpSync(homeOf(bot), join(dir, id, 'home'), { recursive: true });
      const meta = { id, created: Date.now(), comment };
      writeFileSync(join(dir, id, 'meta.json'), JSON.stringify(meta));
      return meta;
    },
    async restoreCheckpoint(bot, id) {
      const src = join(cpDir(bot), String(id), 'home');
      if (!/^v\d+$/.test(id) || !existsSync(src)) throw new Error('No such checkpoint');
      rmSync(homeOf(bot), { recursive: true, force: true });
      cpSync(src, homeOf(bot), { recursive: true });
    },
    async deleteBot(bot) {
      rmSync(homeOf(bot), { recursive: true, force: true });
      rmSync(cpDir(bot), { recursive: true, force: true });
    },
  };
}

export function wrapChild(child) {
  return {
    onLine(cb) {
      createInterface({ input: child.stdout }).on('line', cb);
      createInterface({ input: child.stderr }).on('line', (l) => cb(l, 'stderr'));
    },
    wait: () => new Promise((res) => child.on('close', (code) => res(code ?? 1))),
    kill: () => child.kill('SIGTERM'),
  };
}

// Runs argv inside a real pseudo-terminal (via pty-helper.py) and exposes the same shape as the Sprites terminal.
export function ptyTerminal(argv, opts, cols, rows) {
  const child = spawn('python3', [PTY, String(cols), String(rows), ...argv], { ...opts, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
  let exited = false;
  return {
    onData: (cb) => {
      child.stdout.on('data', cb);
      child.stderr.on('data', cb);
    },
    onExit: (cb) =>
      child.on('close', (code) => {
        exited = true;
        cb(code);
      }),
    write: (d) => {
      if (!exited) child.stdin.write(d);
    },
    resize: (c, r) => {
      if (!exited) child.stdio[3].write(`${c} ${r}\n`);
    },
    kill: () => {
      if (!exited) child.kill('SIGHUP');
    },
  };
}
