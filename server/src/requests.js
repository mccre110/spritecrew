// Validation for requests a bot drops in its outbox. Everything in the file is
// bot-controlled (and the bot may be prompt-injected), so trust nothing.

const ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const PROVIDER_RE = /^[a-z][a-z0-9_]{0,31}$/;
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_BODY = 1024 * 1024;

// Reads that may run without asking. Anything else, including GETs that are
// not on this list, waits for a human. Slack's Web API accepts GET for write
// methods (chat.postMessage?text=...), so a bare "is it a GET" check is unsafe.
const SAFE_READS = {
  github: (p) => true,
  crew: (p) => ['/bots', '/routines', '/rules'].includes(p),
  slack_bot: (p) => /^\/[a-z]+(\.[a-z]+)*\.(list|history|info|replies|members)$/i.test(p),
};

// The Sprites Kagi Connector exposes search and page extraction as POSTs
// (POST /search, POST /extract). Both only read the web, so they run without asking.
const SAFE_POST_READS = {
  kagi: (p) => /^\/(search|extract)$/.test(p),
};

export function validateRequest(raw, filename) {
  if (!filename.endsWith('.json')) throw new Error('not a request file');
  const id = filename.slice(0, -5);
  if (!ID_RE.test(id)) throw new Error(`bad request id "${id.slice(0, 80)}"`);
  if (!raw || typeof raw !== 'object') throw new Error('request is not an object');
  const provider = String(raw.provider || '');
  if (!PROVIDER_RE.test(provider)) throw new Error('bad provider');
  const method = String(raw.method || '').toUpperCase();
  if (!METHODS.has(method)) throw new Error(`method ${method.slice(0, 10)} not allowed`);
  const path = String(raw.path || '');
  checkPath(path);
  const body = raw.body == null ? '' : String(raw.body);
  if (body.length > MAX_BODY) throw new Error('body too large');
  if (body) JSON.parse(body); // throws on invalid JSON
  const why = String(raw.why || '')
    .replace(/[\u0000-\u001f‪-‮⁦-⁩]/g, ' ')
    .slice(0, 300);
  return { id, provider, method, path, body, why, created: Number(raw.created) || 0 };
}

export function checkPath(path) {
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('path must start with a single /');
  if (path.length > 2000) throw new Error('path too long');
  if (/[\s\\@\u0000-\u001f\u007f]/.test(path)) throw new Error('path contains forbidden characters');
  if (/(^|\/)\.\.?(\/|$|\?)/.test(path) || /%2e|%2f|%5c/i.test(path)) throw new Error('path traversal is not allowed');
  if (/[\[\]{}]/.test(path.split('?')[0])) throw new Error('path contains glob characters');
  return path;
}

export function isSafeRead(req) {
  const rule = req.method === 'GET' ? SAFE_READS[req.provider] : req.method === 'POST' ? SAFE_POST_READS[req.provider] : null;
  return !!rule && rule(req.path.split('?')[0]);
}

export function gatewayUrl(base, provider, connId, path) {
  checkPath(path);
  if (!PROVIDER_RE.test(provider) || !/^[A-Za-z0-9_-]+$/.test(String(connId))) throw new Error('bad connector');
  const prefix = `/v1/gateway/${provider}/${connId}/`;
  const u = new URL(base.replace(/\/$/, '') + prefix.slice(0, -1) + path);
  if (!u.pathname.startsWith(prefix) || u.origin !== new URL(base).origin) throw new Error('gateway URL escaped its prefix');
  return u.href;
}
