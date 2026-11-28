// Tiny JSON-file store. Good enough for a crew of a few bots.
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DATA_DIR = process.env.CREW_DATA || join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
mkdirSync(join(DATA_DIR, 'messages'), { recursive: true });

const crewFile = join(DATA_DIR, 'crew.json');
const load = (f, d) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : d);
// Write-then-rename so a crash never leaves half a file behind.
const save = (f, v) => { writeFileSync(f + '.tmp', JSON.stringify(v, null, 2)); renameSync(f + '.tmp', f); };

let crew = load(crewFile, { bots: [] });
const msgCache = new Map();
// The crew room: one shared thread with every bot. Its messages live beside the bots' threads.
export const ROOM = '_room';

export const store = {
  bots: () => crew.bots,
  bot: (id) => crew.bots.find((b) => b.id === id),
  addBot(bot) { crew.bots.push(bot); save(crewFile, crew); return bot; },
  updateBot(id, patch) {
    const b = this.bot(id);
    if (b) { Object.assign(b, patch); save(crewFile, crew); }
    return b;
  },
  removeBot(id) {
    crew.bots = crew.bots.filter((b) => b.id !== id);
    save(crewFile, crew);
    msgCache.delete(id);
    rmSync(join(DATA_DIR, 'messages', id + '.json'), { force: true });
  },
  messages(id) {
    if (id !== ROOM && !this.bot(id)) return [];
    if (!msgCache.has(id)) msgCache.set(id, load(join(DATA_DIR, 'messages', id + '.json'), []));
    return msgCache.get(id);
  },
  addMessage(id, m) { const list = this.messages(id); list.push(m); save(join(DATA_DIR, 'messages', id + '.json'), list); return m; },
  updateMessage(id, mid, patch) {
    const m = this.messages(id).find((x) => x.id === mid);
    if (m) { Object.assign(m, patch); save(join(DATA_DIR, 'messages', id + '.json'), this.messages(id)); }
    return m;
  },
};
