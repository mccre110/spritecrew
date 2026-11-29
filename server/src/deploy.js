// Deploy Spritecrew itself to a "home" Sprite, so the whole crew lives on Fly:
// the server runs as a Sprites service with its own URL, and your laptop is just a client.
//
//   npm run deploy -w server            # create/update crew-home and print the link
//   npm run deploy -w server -- --public  # make the URL reachable without Fly login (the crew token still guards it)
//
// It only deploys a clean checkout of main that matches origin/main (see RELEASING.md).
import { SpritesClient } from '@fly/sprites';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { retry } from './backends/sprites.js';
import { deployProblem } from './version.js';

const token = process.env.SPRITES_TOKEN;
if (!token) {
  console.error('Set SPRITES_TOKEN in .env first.');
  process.exit(1);
}
const NAME = process.env.HOME_SPRITE || 'crew-home';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = '/home/sprite/spritecrew';
const PORT = '8080';

// Only main goes to the home Sprite: a branch deploy once overwrote a release. --allow-branch is for throwaway Sprites.
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const commit = git('rev-parse', '--short', 'HEAD');
if (!process.argv.includes('--allow-branch')) {
  const problem = deployProblem({
    branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
    dirty: git('status', '--porcelain'),
    head: git('rev-parse', 'HEAD'),
    remote: (() => {
      try {
        git('fetch', '--quiet', 'origin', 'main');
        return git('rev-parse', 'FETCH_HEAD');
      } catch {
        return null;
      }
    })(),
  });
  if (problem) {
    console.error(`Not deploying: ${problem}`);
    process.exit(1);
  }
}

const client = new SpritesClient(token, { timeout: 120_000 });
const step = (s) => console.log(`\n▸ ${s}`);

step(`Home Sprite ${NAME}`);
let sprite;
try {
  sprite = await client.getSprite(NAME);
  console.log('  exists');
} catch {
  sprite = await client.createSprite(NAME, { labels: ['crew-home'], waitForCapacity: true });
  console.log('  created');
}

step('Uploading the app (tracked files only)');
const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
const fs = sprite.filesystem();
for (const d of new Set(files.map((f) => dirname(`${DIR}/${f}`)))) await retry(() => fs.mkdir(d, { recursive: true }));
for (const f of files) {
  await retry(() => fs.writeFile(`${DIR}/${f}`, readFileSync(join(ROOT, f)), f.startsWith('bot/') ? { mode: 0o755 } : undefined));
}
console.log(`  ${files.length} files`);

step('Installing and building on the Sprite');
const sh = async (cmd) => {
  const r = await sprite.execFile('bash', ['-lc', cmd], { maxBuffer: 32 * 1024 * 1024 }).catch((e) => e);
  // A failed exec (e.g. the WebSocket never connected) comes back as an Error with no exitCode. Treat that as a failure too,
  // or the steps below run on "undefined": a deploy once skipped the build and set the crew token to the word "undefined".
  if (r instanceof Error || r.exitCode || typeof r.stdout === 'undefined') {
    console.error(String(r.stdout ?? '').slice(-2000), String(r.stderr ?? r.message ?? '').slice(-2000));
    throw new Error(`failed on the Sprite: ${cmd.split(' ')[0]}… (${r.message || `exit ${r.exitCode}`})`);
  }
  return String(r.stdout).trim();
};
const nodeV = await sh('node -v');
console.log(`  node ${nodeV}`);
if (Number(nodeV.replace(/^v/, '').split('.')[0]) < 24)
  console.warn('  ⚠ The Sprites SDK wants Node 24+. If startup fails, install it on the Sprite (e.g. `nvm install 24`).');
await sh(`cd ${DIR} && npm ci --no-audit --no-fund && npm run build`);

step('Starting the service');
// Keep the existing token, so links you've already opened keep working. If it can't be read, stop rather than make a new one.
let crewToken = (await sh(`cat ${DIR}/data/.token 2>/dev/null || true`)) || null;
crewToken ||= process.env.CREW_AUTH_TOKEN || randomBytes(18).toString('base64url');
if (!/^[A-Za-z0-9_-]{16,}$/.test(crewToken) || crewToken === 'undefined') throw new Error('Refusing to deploy with a malformed crew token.');
const env = {
  SPRITES_TOKEN: token,
  CREW_MODE: 'sprites',
  HOST: '0.0.0.0',
  PORT,
  CREW_AUTH_TOKEN: crewToken,
  CREW_DATA: `${DIR}/data`,
  CREW_COMMIT: commit,
  CREW_BUILT: new Date().toISOString(),
  DESK_SPRITE: process.env.DESK_SPRITE || 'crew-desk',
  ...(process.env.CREW_REGISTRY_URLS ? { CREW_REGISTRY_URLS: process.env.CREW_REGISTRY_URLS } : {}),
};
await sh(`mkdir -p ${DIR}/data && printf %s '${crewToken}' > ${DIR}/data/.token && chmod 600 ${DIR}/data/.token`);
await sprite.deleteService('spritecrew').catch(() => {});
const logs = await sprite.createService('spritecrew', { cmd: 'node', args: ['server/src/index.js'], dir: DIR, env, httpPort: Number(PORT) }, '20s');
await logs
  .processAll((e) => {
    if (e?.data) process.stdout.write(`  ${String(e.data).trim()}\n`);
  })
  .catch(() => {});

if (process.argv.includes('--public')) {
  await sprite.updateURLSettings({ auth: 'public' });
  console.log('  URL is public; the crew token still protects every API call.');
}
const info = await client.getSprite(NAME);
step('Done');
console.log(`  Open: ${info.url}/?token=${crewToken}`);
console.log("  Keep this link private. It is the key to approving your bots' actions.");
