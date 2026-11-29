// Always-allow rules: "Herald may always POST /chat.postMessage to #standup".
// Made only by the human (API with the crew token), per bot. A bot can't create or widen one.
import { randomUUID } from 'node:crypto';

const PROVIDER_RE = /^[a-z][a-z0-9_]{0,31}$/;
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const SEG_RE = /^([A-Za-z0-9._~:-]+|\*)$/;
const PIN_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
export const MAX_RULES = 30;

// Body fields worth pinning by default: where it goes, not what it says.
export const DEFAULT_PINS = ['channel', 'channel_id', 'repo', 'owner', 'project', 'to', 'chat_id', 'base', 'head'];

export function normalizeRule(r = {}) {
  const provider = String(r.provider || '');
  if (!PROVIDER_RE.test(provider)) throw new Error('bad provider');
  const method = String(r.method || '').toUpperCase();
  if (!METHODS.has(method)) throw new Error('bad method');
  const path = String(r.path || '').split('?')[0];
  // Segments are literal or a single "*" (one segment). The final segment may be "**" (the rest).
  const segs = path.split('/').slice(1);
  if (!path.startsWith('/') || !segs.length || segs.length > 20) throw new Error('Path must look like /repos/owner/name/issues');
  segs.forEach((s, i) => {
    if (s === '**' && i === segs.length - 1) return;
    if (s === '**') throw new Error('** (match the rest) can only be the last part of the path.');
    if (!SEG_RE.test(s) || s === '.' || s === '..')
      throw new Error(`The path part "${s.slice(0, 40)}" can't be used. Use letters, numbers, - _ . ~ :, or * for a part that changes.`);
  });
  if (!segs.some((s) => s !== '*' && s !== '**')) throw new Error('Keep at least one fixed part in the path, e.g. /repos/acme/*/issues, not just * parts.');
  if (provider === 'crew' && ['rules', '*', '**'].includes(segs[0])) throw new Error("A rule can't cover changes to rules: those always ask you.");
  const pins = {};
  for (const [k, v] of Object.entries(r.pins || {})) {
    if (!PIN_KEY_RE.test(k)) throw new Error(`Bad field name "${String(k).slice(0, 40)}"`);
    if (!['string', 'number', 'boolean'].includes(typeof v)) throw new Error(`Field ${k} must be a plain value`);
    pins[k] = v;
  }
  if (Object.keys(pins).length > 8) throw new Error('Pin at most 8 fields.');
  const label =
    String(r.label || '')
      .trim()
      .slice(0, 120) || describeRule({ provider, method, path, pins });
  return { provider, method, path, pins, label };
}

export function describeRule({ provider, method, path, pins }) {
  const p = Object.entries(pins || {})
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  return `${method} ${provider} ${path}${p ? ` where ${p}` : ''}`;
}

export function ruleMatches(rule, req) {
  if (rule.provider !== req.provider || rule.method !== req.method) return false;
  const want = rule.path.split('/').slice(1);
  const got = req.path.split('?')[0].split('/').slice(1);
  for (let i = 0; i < want.length; i++) {
    if (want[i] === '**') {
      if (got.length <= i) return false;
      break;
    }
    if (i >= got.length) return false;
    if (want[i] !== '*' && want[i] !== got[i]) return false;
    if (i === want.length - 1 && got.length !== want.length) return false;
  }
  const keys = Object.keys(rule.pins || {});
  if (!keys.length) return true;
  let body;
  try {
    body = JSON.parse(req.body || '{}');
  } catch {
    return false;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  return keys.every((k) => Object.prototype.hasOwnProperty.call(body, k) && body[k] === rule.pins[k]);
}

export function newRule(input, now = Date.now()) {
  return { id: randomUUID().slice(0, 8), ...normalizeRule(input), created: now, uses: 0 };
}

// Changes to a bot's own rules always need a card, so a rule can never approve widening the rules.
export function guardsRules(req) {
  return req.provider === 'crew' && /^\/rules(\/|$|\?)/.test(req.path) && req.method !== 'GET';
}
