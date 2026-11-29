// What's running: the release number from package.json, plus the commit it was built from.
// `npm run deploy` passes CREW_COMMIT/CREW_BUILT, since the home Sprite gets files, not a git checkout.
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

function gitCommit() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
}

export const VERSION = {
  version: pkg.version,
  commit: process.env.CREW_COMMIT || gitCommit(),
  built: process.env.CREW_BUILT || null,
};

// CHANGELOG.md, split into releases: [{ version, date, items: [text] }]. "Unreleased" comes first when present.
export function parseChangelog(text) {
  const out = [];
  let cur = null;
  for (const line of String(text).split('\n')) {
    const h = /^## \[?([^\]\s]+)\]?(?:\s+-\s+(\d{4}-\d{2}-\d{2}))?\s*$/.exec(line);
    if (h) {
      cur = { version: h[1], date: h[2] || null, items: [] };
      out.push(cur);
    } else if (cur && /^[-*] /.test(line)) cur.items.push(line.slice(2).trim());
    else if (cur && /^\s{2,}\S/.test(line) && cur.items.length) cur.items[cur.items.length - 1] += ' ' + line.trim();
  }
  return out;
}

export function changelog() {
  const f = join(ROOT, 'CHANGELOG.md');
  return existsSync(f) ? parseChangelog(readFileSync(f, 'utf8')) : [];
}

// Why a checkout can't be deployed to the home Sprite, or null when it can.
export function deployProblem({ branch, dirty, head, remote }) {
  if (branch !== 'main') return `you're on "${branch}". Only main is deployed; merge your PR first.`;
  if (dirty) return 'there are uncommitted changes. Commit or stash them first.';
  if (!remote) return "couldn't fetch origin/main to check you're up to date.";
  if (head !== remote) return "your main doesn't match origin/main. Run git pull (and push nothing to main directly).";
  return null;
}
