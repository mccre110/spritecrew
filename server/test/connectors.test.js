import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAddRequest, CATALOG } from '../src/connectors.js';

test('catalog entries are well formed', () => {
  for (const c of CATALOG) assert.ok(c.provider && c.name && ['oauth', 'api_key', 'custom'].includes(c.kind));
});

test('parseAddRequest validates per kind and never invents providers', () => {
  assert.throws(() => parseAddRequest({ provider: 'evil' }), /Unknown/);
  assert.equal(parseAddRequest({ provider: 'github' }).item.kind, 'oauth');
  assert.throws(() => parseAddRequest({ provider: 'kagi', api_key: 'short' }), /Kagi API key/);
  assert.equal(parseAddRequest({ provider: 'kagi', api_key: '  kagi-key-123456  ' }).api_key, 'kagi-key-123456');
  assert.throws(() => parseAddRequest({ provider: 'custom_api', name: 'x', base_api_url: 'http://insecure.example', access_token: '12345678' }), /https/);
  assert.throws(() => parseAddRequest({ provider: 'custom_api', name: 'x', base_api_url: 'not a url', access_token: '12345678' }), /full https/);
  const c = parseAddRequest({ provider: 'custom_api', name: ' Acme API! ', base_api_url: 'https://api.acme.com/v1/?x=1', access_token: 'secret-123456' });
  assert.equal(c.name, 'acme-api');
  assert.equal(c.base_api_url, 'https://api.acme.com/v1');
});
