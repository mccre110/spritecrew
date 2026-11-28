// Connectors you can add from the app. The Sprites API supports OAuth (GitHub, Slack),
// bring-your-own-key and Fly-managed connectors, plus Custom API. Every connector made here
// is locked to the desk Sprite right away, so bots can only use it through an approval.
export const DESK_POLICY = { sprite_labels: ['crew-desk'] };

export const CATALOG = [
  { provider: 'github', name: 'GitHub', kind: 'oauth', scopes: 'repo,read:org', blurb: 'Issues, pull requests and code.' },
  { provider: 'kagi', name: 'Kagi', kind: 'api_key', blurb: 'Web search and page extraction.', keyLabel: 'Kagi API key', keyUrl: 'https://kagi.com/settings?p=api' },
  { provider: 'slack', name: 'Slack', kind: 'oauth', scopes: 'chat:write,channels:read,channels:history', blurb: 'Read channels and post messages.' },
  { provider: 'openrouter', name: 'OpenRouter', kind: 'api_key', blurb: 'Any model through one key.', keyLabel: 'OpenRouter API key', keyUrl: 'https://openrouter.ai/keys' },
  { provider: 'custom_api', name: 'Custom API', kind: 'custom', blurb: 'Any REST API that takes a token.' },
];

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Validates what the browser sent. Secrets are passed straight through to Sprites and never stored or echoed.
export function parseAddRequest(body = {}) {
  const item = CATALOG.find((c) => c.provider === body.provider);
  if (!item) throw new Error('Unknown connector');
  if (item.kind === 'api_key') {
    const api_key = str(body.api_key, 500);
    if (api_key.length < 8) throw new Error(`Paste your ${item.keyLabel || 'API key'}.`);
    return { item, api_key };
  }
  if (item.kind === 'custom') {
    const name = str(body.name, 40).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    const access_token = str(body.access_token, 2000);
    let base;
    try { base = new URL(str(body.base_api_url, 500)); } catch { throw new Error('Base URL must be a full https:// URL.'); }
    if (base.protocol !== 'https:') throw new Error('Base URL must use https.');
    if (!name) throw new Error('Give the API a short name.');
    if (access_token.length < 8) throw new Error('Paste the API token.');
    return { item, name, base_api_url: base.origin + base.pathname.replace(/\/$/, ''), access_token };
  }
  return { item };
}
