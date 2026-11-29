// Docker backend: each bot is a long-lived container standing in for a Sprite.
// Real process isolation and a real Linux box per bot, no Fly account needed.
// Uses the docker CLI, so DOCKER_HOST / contexts work as usual.
// The Connector gateway only exists on Fly, so approved requests get the same
// canned responses as local mode.
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localBackend, wrapChild, ptyTerminal, probe } from './local.js';
import { INSTALL_SCRIPT, START_SCRIPT, STOP_SCRIPT, VNC_PORT, DISPLAY } from '../desktop.js';

const run = promisify(execFile);
const IMAGE = process.env.CREW_DOCKER_IMAGE || 'spritecrew-sprite:latest';
const HOME = '/home/sprite';
const CONTEXT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'docker');
const q = (s) => `'${String(s).replaceAll("'", `'\\''`)}'`;

export function dockerBackend() {
  const name = (bot) => `crew-${bot.id}`;
  const sh = async (bot, script, input, user) => {
    const p = spawn('docker', ['exec', '-i', ...(user ? ['-u', user, '-e', `HOME=${HOME}`] : []), name(bot), 'bash', '-c', script]);
    let out = '',
      err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.stdin.end(input ?? '');
    const code = await new Promise((r) => p.on('close', r));
    if (code !== 0) throw new Error(`docker exec failed (${code}): ${err.trim()}`);
    return out;
  };

  return {
    mode: 'docker',
    async init() {
      await run('docker', ['version', '--format', '{{.Server.Version}}']).catch(() => {
        throw new Error('CREW_MODE=docker but no Docker daemon is reachable. Start Docker or set DOCKER_HOST.');
      });
      const have = await run('docker', ['image', 'inspect', IMAGE]).then(
        () => true,
        () => false,
      );
      if (!have) {
        console.log(`Building ${IMAGE} from docker/Dockerfile (first run only)...`);
        await run('docker', ['build', '-t', IMAGE, CONTEXT], { maxBuffer: 64 * 1024 * 1024 });
      }
    },
    connectors: localBackend().connectors,
    refreshConnectors() {},
    addConnector: localBackend().addConnector,
    async lockConnector() {},
    async lockNew() {},
    providerCatalog: localBackend().providerCatalog,
    openTerminal(bot, { cols, rows }) {
      const display = bot.desktop?.state === 'ready' ? ['-e', `DISPLAY=${DISPLAY}`] : [];
      return ptyTerminal(['docker', 'exec', '-it', '-e', 'TERM=xterm-256color', ...display, '-w', `${HOME}/work`, name(bot), 'bash', '-l'], {}, cols, rows);
    },
    async createBot(bot) {
      await run('docker', ['rm', '-f', name(bot)]).catch(() => {});
      await run('docker', [
        'run',
        '-d',
        '--name',
        name(bot),
        '--label',
        'spritecrew=bot',
        '--hostname',
        name(bot),
        '-e',
        'PORT=8080',
        '-p',
        '127.0.0.1::8080',
        IMAGE,
      ]);
      await sh(bot, 'mkdir -p ~/work ~/.crew/bin ~/.crew/outbox ~/.crew/inbox');
      return { spriteName: `docker:${name(bot)}`, home: HOME };
    },
    async writeFile(bot, rel, content, mode) {
      const p = `${HOME}/${rel}`;
      await sh(bot, `mkdir -p "$(dirname ${q(p)})" && cat > ${q(p)}${mode ? ` && chmod ${mode.toString(8)} ${q(p)}` : ''}`, content);
    },
    readFile: (bot, rel) => sh(bot, `cat ${q(`${HOME}/${rel}`)}`),
    async listDir(bot, rel) {
      const out = await sh(bot, `ls -1 ${q(`${HOME}/${rel}`)} 2>/dev/null || true`);
      return out.split('\n').filter(Boolean);
    },
    removeFile: (bot, rel) => sh(bot, `rm -f ${q(`${HOME}/${rel}`)}`),
    spawnTurn(bot, cmd, env = {}) {
      const envArgs = Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
      return wrapChild(
        spawn(
          'docker',
          ['exec', '-i', '-e', 'PORT=8080', ...envArgs, '-w', `${HOME}/work`, name(bot), 'bash', '-lc', `export PATH="$HOME/.crew/bin:$PATH"; ${cmd}`],
          { stdio: ['ignore', 'pipe', 'pipe'] },
        ),
      );
    },
    runOnDesk: localBackend().runOnDesk,
    // Port 8080 in the container is published on a random localhost port.
    async preview(bot) {
      const out = await run('docker', ['port', name(bot), '8080']).then(
        (r) => r.stdout,
        () => '',
      );
      const hostPort = /:(\d+)\s*$/m.exec(out)?.[1];
      const url = hostPort ? `http://localhost:${hostPort}/` : null;
      return { url, port: 8080, listening: url ? await probe(url) : false, public: false, canShare: false };
    },
    async setPreviewPublic() {
      throw new Error('Sharing a public link needs Sprites mode.');
    },
    // Desktop: packages installed as root (the image has no sudo), processes started as the sprite user.
    // A restarted container loses them, so opening the Desktop tab starts whatever isn't running.
    async enableDesktop(bot, log = () => {}) {
      const out = await sh(bot, 'SUDO= bash -s', INSTALL_SCRIPT, 'root');
      await sh(bot, `chown -R sprite:sprite ${HOME}/.config`, '', 'root');
      for (const l of out.split('\n')) if (/could not be installed/.test(l)) log(l);
      await sh(bot, 'bash -s', START_SCRIPT);
    },
    async disableDesktop(bot) {
      await sh(bot, 'bash -s', STOP_SCRIPT);
    },
    openDesktop(bot) {
      const p = spawn('docker', [
        'exec',
        '-i',
        name(bot),
        'bash',
        '-c',
        `bash -s >/dev/null 2>&1 <<'EOF'\n${START_SCRIPT}EOF\nexec 3<>/dev/tcp/127.0.0.1/${VNC_PORT} || exit 1; cat <&3 & cat >&3; kill $! 2>/dev/null`,
      ]);
      return pipeStream(p);
    },
    // Checkpoints: a tarball of the home folder kept inside the container.
    async checkpoints(bot) {
      const out = await sh(bot, 'cat /var/tmp/crew-cp/*.json 2>/dev/null || true');
      return out
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
        .sort((a, b) => b.created - a.created);
    },
    async createCheckpoint(bot, comment = '') {
      const n = Number((await sh(bot, 'ls /var/tmp/crew-cp 2>/dev/null | grep -c .json || true')).trim()) + 1;
      const meta = { id: `v${n}`, created: Date.now(), comment };
      await sh(
        bot,
        `mkdir -p /var/tmp/crew-cp && tar -C ${HOME} -czf /var/tmp/crew-cp/v${n}.tgz . && cat > /var/tmp/crew-cp/v${n}.json`,
        JSON.stringify(meta) + '\n',
      );
      return meta;
    },
    async restoreCheckpoint(bot, id) {
      if (!/^v\d+$/.test(id)) throw new Error('No such checkpoint');
      await sh(bot, `test -f /var/tmp/crew-cp/${id}.tgz && find ${HOME} -mindepth 1 -delete && tar -C ${HOME} -xzf /var/tmp/crew-cp/${id}.tgz`);
    },
    async deleteBot(bot) {
      await run('docker', ['rm', '-f', name(bot)]).catch(() => {});
    },
  };
}

// A child process whose stdin/stdout carry the desktop's bytes.
export function pipeStream(p) {
  let closeCb = () => {};
  let closed = false;
  const finish = (why) => {
    if (closed) return;
    closed = true;
    p.kill();
    closeCb(why);
  };
  p.on('close', (code) => finish(code ? 'desktop not reachable' : 'desktop closed'));
  p.on('error', () => finish('desktop not reachable'));
  p.stdin.on('error', () => finish());
  return {
    onData: (cb) => p.stdout.on('data', cb),
    onClose: (cb) => (closeCb = cb),
    write: (d) => !closed && p.stdin.write(d),
    close: () => finish(),
  };
}
