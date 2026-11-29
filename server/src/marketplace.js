// Marketplace: shareable bot definitions. Local files in /marketplace plus any
// remote registries (JSON arrays) listed in CREW_REGISTRY_URLS.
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

export async function listTemplates() {
  const out = readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => clean(JSON.parse(readFileSync(join(DIR, f), 'utf8')), 'built-in'));
  for (const url of (process.env.CREW_REGISTRY_URLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)) {
    try {
      const list = await (await fetch(url, { signal: AbortSignal.timeout(5000) })).json();
      for (const t of Array.isArray(list) ? list : [list]) if (t?.id && t?.role) out.push(clean(t, new URL(url).host));
    } catch (e) {
      console.warn(`registry ${url}: ${e.message}`);
    }
  }
  return out;
}
