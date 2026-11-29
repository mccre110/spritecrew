// Connectors you can add from the app. In real mode the list comes from Sprites itself
// (GET /v1/oauth/providers, ~60 providers), so new Sprites connectors show up without a release.
// Every connector made here is locked to the desk Sprite, so bots only reach it through an approval.
export const DESK_POLICY = { sprite_labels: ['crew-desk'] };
export const DASHBOARD_URL = 'https://sprites.dev/account';

// Used when the live catalog can't be fetched (and as the local/Docker mock catalog).
export const FALLBACK_PROVIDERS = [
  {
    name: 'github',
    display_name: 'GitHub',
    description: 'Repos, issues, pull requests',
    provider_type: 'oauth',
    authorization_flow: true,
    default_scopes: ['repo', 'read:org'],
    categories: ['developer'],
    featured_rank: 1,
  },
  {
    name: 'kagi',
    display_name: 'Kagi',
    description: 'Web search and page contents for agents',
    provider_type: 'api_key',
    supports_byok: true,
    website_url: 'https://kagi.com/api/keys',
    categories: ['search'],
    featured_rank: 2,
  },
  {
    name: 'slack_bot',
    display_name: 'Slack (Bot)',
    description: 'Post and read messages as a bot',
    provider_type: 'oauth',
    authorization_flow: true,
    default_scopes: ['chat:write', 'channels:read', 'channels:history'],
    categories: ['communication'],
    featured_rank: 3,
  },
  {
    name: 'openrouter',
    display_name: 'OpenRouter',
    description: 'Any model through one key',
    provider_type: 'api_key',
    supports_byok: true,
    supports_provisioning: true,
    website_url: 'https://openrouter.ai/keys',
    categories: ['ai'],
    featured_rank: 4,
  },
  {
    name: 'openai',
    display_name: 'OpenAI',
    description: 'GPT models and embeddings',
    provider_type: 'api_key',
    supports_byok: true,
    website_url: 'https://platform.openai.com/api-keys',
    categories: ['ai'],
  },
  {
    name: 'linear',
    display_name: 'Linear',
    description: 'Issues and projects',
    provider_type: 'api_key',
    supports_byok: true,
    website_url: 'https://linear.app/settings/api',
    categories: ['productivity'],
  },
  {
    name: 'upstash',
    display_name: 'Upstash Redis',
    description: 'Serverless Redis over REST',
    long_description: 'Use a database REST URL and REST token from Upstash.',
    provider_type: 'api_key',
    supports_byok: true,
    website_url: 'https://console.upstash.com/',
    categories: ['data'],
  },
  {
    name: 's3_object_store',
    display_name: 'S3-compatible Object Store',
    description: 'Buckets on any S3-compatible service',
    provider_type: 'api_key',
    supports_byok: false,
    categories: ['data'],
  },
  {
    name: 'custom_api',
    display_name: 'Custom API',
    description: 'Any REST API that takes a token',
    provider_type: 'api_key',
    supports_byok: false,
    categories: ['developer'],
  },
];

const NEEDS_BASE_URL = new Set(['upstash']);

// Turns a Sprites provider entry into what the UI needs: how to connect it, and what to ask for.
export function normalizeProvider(p) {
  const name = String(p.name || '');
  let kind;
  if (name === 'custom_api') kind = 'custom';
  else if (p.provider_type === 'oauth' || p.authorization_flow) kind = 'oauth';
  else if (p.supports_byok) kind = 'api_key';
  else kind = 'dashboard'; // e.g. S3: needs fields the public API doesn't take
  return {
    provider: name,
    name: p.display_name || p.public_name || name,
    blurb: p.description || '',
    detail: p.long_description || '',
    kind,
    scopes: (p.default_scopes || []).join(','),
    keyUrl: /^https:\/\//.test(p.website_url || '') ? p.website_url : undefined,
    keyLabel: `${p.display_name || name} API key`,
    needsBaseUrl: NEEDS_BASE_URL.has(name),
    canProvision: !!p.supports_provisioning,
    categories: Array.isArray(p.categories) ? p.categories.slice(0, 4) : [],
    rank: Number.isFinite(p.featured_rank) && p.featured_rank > 0 ? p.featured_rank : 999,
  };
}

export function buildCatalog(providers) {
  return providers
    .filter((p) => p && typeof p.name === 'string' && /^[a-z0-9_]{1,40}$/.test(p.name))
    .map(normalizeProvider)
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const httpsUrl = (v, what) => {
  let u;
  try {
    u = new URL(str(v, 500));
  } catch {
    throw new Error(`${what} must be a full https:// URL.`);
  }
  if (u.protocol !== 'https:') throw new Error(`${what} must use https.`);
  return u.origin + u.pathname.replace(/\/$/, '');
};

// Validates what the browser sent against the catalog. Secrets go straight to Sprites; never stored or echoed.
export function parseAddRequest(body = {}, catalog) {
  const item = catalog.find((c) => c.provider === body.provider);
  if (!item) throw new Error('Unknown connector');
  if (item.kind === 'dashboard') throw new Error(`${item.name} has to be set up in the Sprites dashboard.`);
  if (item.kind === 'oauth') return { item, mode: 'oauth' };
  if (item.kind === 'custom') {
    const name = str(body.name, 40)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '');
    const access_token = str(body.access_token, 2000);
    const base_api_url = httpsUrl(body.base_api_url, 'Base URL');
    if (!name) throw new Error('Give the API a short name.');
    if (access_token.length < 8) throw new Error('Paste the API token.');
    return { item, mode: 'custom', name, base_api_url, access_token };
  }
  if (body.mode === 'managed') {
    if (!item.canProvision) throw new Error(`${item.name} can't be managed by Fly.`);
    return { item, mode: 'managed' };
  }
  const api_key = str(body.api_key, 2000);
  if (!api_key) throw new Error(`Paste your ${item.keyLabel}.`);
  if (api_key.length < 8) throw new Error(`That ${item.keyLabel} looks too short. Copy the whole key and paste it again.`);
  const out = { item, mode: 'api_key', api_key };
  if (item.needsBaseUrl) out.base_api_url = httpsUrl(body.base_api_url, 'REST URL');
  return out;
}
