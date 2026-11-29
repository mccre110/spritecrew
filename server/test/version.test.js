import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VERSION, parseChangelog, changelog, deployProblem } from '../src/version.js';

test('the running version comes from package.json, with a commit', () => {
  assert.equal(VERSION.version, JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version);
  assert.ok(VERSION.commit === null || /^[0-9a-f]{4,40}$/.test(VERSION.commit));
});

test('the changelog parses into releases, and the current version is in it', () => {
  const r = parseChangelog('# Changelog\n\nintro\n\n## Unreleased\n\n- one\n  more\n\n## 1.2.0 - 2026-01-02\n\n- two\n* three\n');
  assert.deepEqual(r, [
    { version: 'Unreleased', date: null, items: ['one more'] },
    { version: '1.2.0', date: '2026-01-02', items: ['two', 'three'] },
  ]);
  assert.ok(
    changelog().some((x) => x.version === VERSION.version && x.date),
    'CHANGELOG.md has a dated entry for the version in package.json',
  );
});

test('only a clean main that matches origin/main can be deployed', () => {
  const ok = { branch: 'main', dirty: '', head: 'abc', remote: 'abc' };
  assert.equal(deployProblem(ok), null);
  assert.match(deployProblem({ ...ok, branch: 'feature' }), /Only main/);
  assert.match(deployProblem({ ...ok, dirty: ' M x.js' }), /uncommitted/);
  assert.match(deployProblem({ ...ok, remote: 'def' }), /doesn't match/);
  assert.match(deployProblem({ ...ok, remote: null }), /couldn't fetch/);
});
