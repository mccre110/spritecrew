import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAddRequest, buildCatalog, normalizeProvider, FALLBACK_PROVIDERS } from '../src/connectors.js';

// Real entries from GET /v1/oauth/providers (trimmed).
const LIVE = [
  {
    name: 'kagi',
    display_name: 'Kagi',
    description: 'Web search and page contents for agents',
    provider_type: 'api_key',
    supports_byok: true,
    supports_oauth: false,
    supports_provisioning: false,
    authorization_flow: false,
    website_url: 'https://kagi.com/api/keys',
    categories: ['search'],
    default_scopes: [],
    available_scopes: [],
  },
  {
    name: 'github',
    display_name: 'GitHub',
    description: 'Repos, issues, pull requests',
    provider_type: 'oauth',
    supports_byok: false,
    authorization_flow: true,
    default_scopes: ['repo', 'read:org'],
    featured_rank: 1,
  },
  { name: 'upstash', display_name: 'Upstash Redis', provider_type: 'api_key', supports_byok: true, website_url: 'https://console.upstash.com/' },
  { name: 'discourse', display_name: 'Discourse', provider_type: 'api_key', supports_byok: false, authorization_flow: true },
  { name: 's3_object_store', display_name: 'S3-compatible Object Store', provider_type: 'api_key', supports_byok: false },
  { name: 'openrouter', display_name: 'OpenRouter', provider_type: 'api_key', supports_byok: true, supports_provisioning: true, featured_rank: 2 },
  { name: 'custom_api', display_name: 'Custom API', provider_type: 'api_key', supports_byok: false },
  { name: '../evil', display_name: 'Evil' },
  { name: 'bad', display_name: 'Bad link', provider_type: 'api_key', supports_byok: true, website_url: 'javascript:alert(1)' },
];

test('live providers map to the right connect flow', () => {
  const cat = buildCatalog(LIVE);
  const by = Object.fromEntries(cat.map((c) => [c.provider, c]));
  assert.equal(by.kagi.kind, 'api_key');
  assert.equal(by.github.kind, 'oauth');
  assert.equal(by.github.scopes, 'repo,read:org');
  assert.equal(by.discourse.kind, 'oauth', 'browser flow even though api_key typed');
  assert.equal(by.s3_object_store.kind, 'dashboard');
  assert.equal(by.custom_api.kind, 'custom');
  assert.equal(by.upstash.needsBaseUrl, true);
  assert.equal(by.openrouter.canProvision, true);
  assert.equal(by['../evil'], undefined, 'bad provider names are dropped');
  assert.equal(by.bad.keyUrl, undefined, 'only https key links are kept');
  assert.deepEqual(
    cat.slice(0, 2).map((c) => c.provider),
    ['github', 'openrouter'],
    'featured first',
  );
});

test('fallback list is valid', () => {
  const cat = buildCatalog(FALLBACK_PROVIDERS);
  assert.ok(cat.length >= 8);
  for (const c of cat) assert.ok(c.provider && c.name && ['oauth', 'api_key', 'custom', 'dashboard'].includes(c.kind));
});

test('parseAddRequest validates per kind against the catalog', () => {
  const cat = buildCatalog(LIVE);
  assert.throws(() => parseAddRequest({ provider: 'nope' }, cat), /Unknown/);
  assert.equal(parseAddRequest({ provider: 'github' }, cat).mode, 'oauth');
  assert.throws(() => parseAddRequest({ provider: 's3_object_store' }, cat), /dashboard/);
  assert.throws(() => parseAddRequest({ provider: 'kagi', api_key: 'short' }, cat), /Kagi API key/);
  assert.equal(parseAddRequest({ provider: 'kagi', api_key: '  kagi-key-123456  ' }, cat).api_key, 'kagi-key-123456');
  assert.throws(() => parseAddRequest({ provider: 'upstash', api_key: 'token-123456789' }, cat), /REST URL/);
  assert.equal(
    parseAddRequest({ provider: 'upstash', api_key: 'token-123456789', base_api_url: 'https://x.upstash.io/' }, cat).base_api_url,
    'https://x.upstash.io',
  );
  assert.equal(parseAddRequest({ provider: 'openrouter', mode: 'managed' }, cat).mode, 'managed');
  assert.throws(() => parseAddRequest({ provider: 'kagi', mode: 'managed' }, cat), /managed/);
  assert.throws(() => parseAddRequest({ provider: 'custom_api', name: 'x', base_api_url: 'http://insecure.example', access_token: '12345678' }, cat), /https/);
  const c = parseAddRequest({ provider: 'custom_api', name: ' Acme API! ', base_api_url: 'https://api.acme.com/v1/?x=1', access_token: 'secret-123456' }, cat);
  assert.equal(c.name, 'acme-api');
  assert.equal(c.base_api_url, 'https://api.acme.com/v1');
});

test('normalizeProvider tolerates sparse entries', () => {
  const n = normalizeProvider({ name: 'x' });
  assert.equal(n.name, 'x');
  assert.equal(n.kind, 'dashboard');
  assert.equal(n.rank, 999);
});
