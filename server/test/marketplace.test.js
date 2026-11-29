import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listTemplates } from '../src/marketplace.js';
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
  }
});

test('remote registries are merged and bad entries skipped', async (t) => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ json: async () => [{ id: 'remote', name: 'R', role: 'r', agent: 'codex', extra: 'dropped' }, { name: 'no id' }] });
  process.env.CREW_REGISTRY_URLS = 'https://registry.example/crew.json';
  t.after(() => {
    globalThis.fetch = realFetch;
    delete process.env.CREW_REGISTRY_URLS;
  });
  const remote = (await listTemplates()).filter((x) => x.source === 'registry.example');
  assert.equal(remote.length, 1);
  assert.equal(remote[0].id, 'remote');
  assert.equal(remote[0].extra, undefined);
});
