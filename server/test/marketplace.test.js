import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listTemplates, registries, parseRegistryUrl } from '../src/marketplace.js';
import { AGENTS } from '../src/agents.js';

test('built-in templates are complete and valid', async () => {
  const list = await listTemplates();
  assert.ok(list.length >= 3);
  const ids = new Set();
  for (const t of list) {
    assert.ok(t.id && !ids.has(t.id), `unique id ${t.id}`);
    ids.add(t.id);
    assert.ok(t.name && t.tagline && t.role, `${t.id} has name/tagline/role`);
    assert.ok(AGENTS[t.agent], `${t.id} uses a known agent`);
    assert.ok(Array.isArray(t.connectors));
    assert.equal(t.source, 'built-in');
    assert.match(t.color, /^#[0-9a-f]{6}$/, `${t.id} has a profile color`);
    assert.ok(t.desktop === undefined || typeof t.desktop === 'boolean', `${t.id} desktop is a boolean`);
  }
  assert.equal(new Set(list.map((t) => t.color)).size, list.length, 'every built-in teammate has its own color');
  assert.ok(new Set(list.map((t) => t.agent)).size >= 3, 'built-ins use more than one agent');
  assert.ok(
    list.some((t) => t.desktop),
    'at least one built-in comes with a desktop',
  );
});

test('remote registries are merged and bad entries skipped', async (t) => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => [
      { id: 'remote', name: 'R', role: 'r', agent: 'codex', extra: 'dropped', color: '#ABCDEF', desktop: true },
      { id: 'odd', name: 'O', role: 'o', color: 'red; background: url(x)', desktop: 'yes' },
      { name: 'no id' },
    ],
  });
  process.env.CREW_REGISTRY_URLS = 'https://registry.example/crew.json';
  t.after(() => {
    globalThis.fetch = realFetch;
    delete process.env.CREW_REGISTRY_URLS;
  });
  const remote = (await listTemplates()).filter((x) => x.source === 'registry.example');
  assert.deepEqual(
    remote.map((x) => x.id),
    ['remote', 'odd'],
  );
  assert.equal(remote[0].extra, undefined);
  assert.equal(remote[0].color, '#abcdef');
  assert.equal(remote[0].desktop, true);
  assert.equal(remote[1].color, undefined, 'a color that is not #rrggbb is dropped');
  assert.equal(remote[1].desktop, undefined, 'desktop must be a boolean');
});

test('registries: the env var comes first, saved ones follow, duplicates once', () => {
  process.env.CREW_REGISTRY_URLS = 'https://a.example/x.json, https://b.example/y.json';
  try {
    assert.deepEqual(registries(['https://b.example/y.json', 'https://c.example/z.json']), [
      { url: 'https://a.example/x.json', from: 'env' },
      { url: 'https://b.example/y.json', from: 'env' },
      { url: 'https://c.example/z.json', from: 'settings' },
    ]);
  } finally {
    delete process.env.CREW_REGISTRY_URLS;
  }
  assert.deepEqual(registries(), []);
});

test('registry URLs are checked and normalised', () => {
  assert.equal(parseRegistryUrl('  https://Example.com/crew.json '), 'https://example.com/crew.json');
  assert.throws(() => parseRegistryUrl(''), /Paste/);
  assert.throws(() => parseRegistryUrl('file:///etc/passwd'), /https/);
  assert.throws(() => parseRegistryUrl('https://me:pw@example.com/x'), /password/);
  assert.throws(() => parseRegistryUrl('https://x.example/' + 'a'.repeat(600)), /too long/);
});
