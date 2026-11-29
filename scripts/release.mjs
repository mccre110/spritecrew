#!/usr/bin/env node
// npm run release -- patch|minor|major
// Bumps the version in every package.json (and the lockfile), and turns CHANGELOG.md's "Unreleased"
// section into the new release with today's date. Commit the result on a branch and merge it like any PR.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const kind = process.argv[2];
if (!['patch', 'minor', 'major'].includes(kind)) {
  console.error('Usage: npm run release -- patch|minor|major');
  process.exit(1);
}

const read = (f) => readFileSync(join(ROOT, f), 'utf8');
const pkg = JSON.parse(read('package.json'));
const [maj, min, pat] = pkg.version.split('.').map(Number);
const next = kind === 'major' ? `${maj + 1}.0.0` : kind === 'minor' ? `${maj}.${min + 1}.0` : `${maj}.${min}.${pat + 1}`;

const log = read('CHANGELOG.md');
const m = /^## Unreleased\s*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(log);
if (!m || !m[1].trim()) {
  console.error('CHANGELOG.md has nothing under "## Unreleased". Add what changed first.');
  process.exit(1);
}
const today = new Date().toISOString().slice(0, 10);
writeFileSync(join(ROOT, 'CHANGELOG.md'), log.replace(m[0], `## Unreleased\n\n## ${next} - ${today}\n\n${m[1].trim()}\n\n`));

for (const f of ['package.json', 'server/package.json', 'web/package.json', 'desktop/package.json']) {
  const text = read(f);
  writeFileSync(join(ROOT, f), text.replace(/("version":\s*")[^"]+(")/, `$1${next}$2`));
}
execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: ROOT, stdio: 'inherit' });
console.log(`\nSpritecrew ${pkg.version} → ${next}. Commit this as "Release ${next}", open a PR, merge it, then deploy main.`);
