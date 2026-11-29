// Marketplace: shareable bot definitions. Local files in /marketplace plus any
// remote registries (JSON arrays): ones listed in CREW_REGISTRY_URLS, and ones added in Settings › Marketplace.
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'marketplace');
const FIELDS = ['id', 'name', 'tagline', 'author', 'agent', 'color', 'desktop', 'connectors', 'role', 'setup', 'starters'];
// A template's color must be a #rrggbb hex and desktop a real boolean; anything else is dropped, not guessed at.
const VALID = { color: (v) => /^#[0-9a-f]{6}$/i.test(String(v)), desktop: (v) => typeof v === 'boolean' };
const keep = (t, k) => t[k] != null && (!VALID[k] || VALID[k](t[k]));
const clean = (t, source) => ({
  ...Object.fromEntries(FIELDS.filter((k) => keep(t, k)).map((k) => [k, k === 'color' ? t[k].toLowerCase() : t[k]])),
  source,
});
export const MAX_REGISTRIES = 20;

const envUrls = () =>
  (process.env.CREW_REGISTRY_URLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

// Every registry the server reads: the env var's first (set by whoever runs the server), then the ones added in the app.
export function registries(saved = []) {
  const seen = new Set();
  const out = [];
  for (const [url, from] of [...envUrls().map((u) => [u, 'env']), ...(Array.isArray(saved) ? saved : []).map((u) => [u, 'settings'])])
    if (!seen.has(url)) seen.add(url) && out.push({ url, from });
  return out;
}

// A registry URL someone typed: http(s) only, normalised so the same one can't be added twice.
export function parseRegistryUrl(s) {
  const raw = typeof s === 'string' ? s.trim() : '';
  if (!raw) throw new Error('Paste the registry URL.');
  if (raw.length > 500) throw new Error('That URL is too long.');
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("That isn't a URL. It should start with https://.");
  }
  if (!['https:', 'http:'].includes(u.protocol)) throw new Error('Use an address starting with https:// (or http://).');
  if (u.username || u.password) throw new Error("Don't put a password in the URL.");
  // The same file however it's typed: no #fragment, no trailing slash.
  u.hash = '';
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
  return u.href;
}

// One registry's teammates. Entries without an id and role are skipped.
export async function fetchRegistry(url) {
  let r;
  try {
    r = await fetch(url, { signal: AbortSignal.timeout(5000) });
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'it took too long to answer.' : 'nothing answered at that address. Check the URL and that the server is up.');
  }
  if (r.status === 401 || r.status === 403) throw new Error('that address needs a login. Use a public link to a JSON list of teammates.');
  if (r.status === 404) throw new Error('nothing is at that address. Check the link points to the JSON file itself.');
  if (!r.ok) throw new Error(`the server answered with an error (${r.status}). Try again later or check the link.`);
  let list;
  try {
    list = await r.json();
  } catch {
    throw new Error("it isn't JSON. Link to a .json file that lists teammates.");
  }
  return (Array.isArray(list) ? list : [list]).filter((t) => t?.id && t?.role).map((t) => clean(t, new URL(url).host));
}

export function builtIns() {
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => clean(JSON.parse(readFileSync(join(DIR, f), 'utf8')), 'built-in'));
}

export async function listTemplates(saved = []) {
  const out = builtIns();
  const lists = await Promise.all(
    registries(saved).map(({ url }) =>
      fetchRegistry(url).catch((e) => {
        console.warn(`registry ${url}: ${e.message}`);
        return [];
      }),
    ),
  );
  return out.concat(...lists);
}

// For Settings: each registry with how many teammates it lists right now, or why it couldn't be read.
export function registryStatus(saved = []) {
  return Promise.all(
    registries(saved).map(async (r) => {
      try {
        return { ...r, count: (await fetchRegistry(r.url)).length };
      } catch (e) {
        return { ...r, error: e.message };
      }
    }),
  );
}
