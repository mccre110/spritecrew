// Local mock backend: each bot is a folder under data/local/<id> standing in for
// a Sprite's home directory. Same files, same sbot, same approval flow. No Fly account needed.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DATA_DIR } from '../store.js';

const homeOf = (bot) => join(DATA_DIR, 'local', bot.id);
// Bots run as plain host processes in local mode: never hand them the server's secrets.
// Only an allow-list of harmless variables gets through, like a fresh machine would have.
const KEEP = ['PATH', 'LANG', 'LC_ALL', 'TERM', 'TZ', 'TMPDIR', 'SHELL', 'USER', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE'];
const safeEnv = () => Object.fromEntries(KEEP.filter((k) => process.env[k] != null).map((k) => [k, process.env[k]]));

export function localBackend() {
  return {
    mode: 'local',
    async init() {},
    async connectors() {
      return [
        { provider: 'github', id: 'conn_mock_github', name: 'GitHub (mock)' },
        { provider: 'kagi', id: 'conn_mock_kagi', name: 'Kagi (mock)' },
        { provider: 'slack_bot', id: 'conn_mock_slack', name: 'Slack (mock)' },
      ];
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
    async readFile(bot, rel) { return readFileSync(join(homeOf(bot), rel), 'utf8'); },
    async listDir(bot, rel) {
      const p = join(homeOf(bot), rel);
      return existsSync(p) ? readdirSync(p) : [];
    },
    async removeFile(bot, rel) { rmSync(join(homeOf(bot), rel), { force: true }); },
    spawnTurn(bot, cmd, env = {}) {
      const home = homeOf(bot);
      const child = spawn('bash', ['-c', cmd], {
        cwd: join(home, 'work'),
        env: { ...safeEnv(), ...env, HOME: home, CREW_DIR: join(home, '.crew'), PATH: `${join(home, '.crew', 'bin')}:${process.env.PATH}` },
      });
      return wrapChild(child);
    },
    async runOnDesk(req) {
      // No real gateway locally: pretend the provider answered.
      await new Promise((r) => setTimeout(r, 300));
      const fake = req.method === 'GET'
        ? [{ number: 41, title: 'Docs typo', state: 'open' }]
        : { ok: true, mock: true, html_url: `https://github.com${req.path.replace('/repos', '').replace(/\/issues$/, '/issues/42')}` };
      return { http_status: req.method === 'GET' ? 200 : 201, response: JSON.stringify(fake) };
    },
    async deleteBot(bot) { rmSync(homeOf(bot), { recursive: true, force: true }); },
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
