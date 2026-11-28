import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// store.js reads CREW_DATA at import time, so set it before importing anything that uses it.
export function freshDataDir() {
  const dir = mkdtempSync(join(tmpdir(), 'crew-test-'));
  process.env.CREW_DATA = dir;
  return dir;
}

export async function until(fn, { timeout = 8000, step = 50 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('until(): timed out');
    await new Promise((r) => setTimeout(r, step));
  }
}
