// Tiny JSON-file store. Good enough for a crew of a few bots.
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DATA_DIR = process.env.CREW_DATA || join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
mkdirSync(join(DATA_DIR, 'messages'), { recursive: true });

const crewFile = join(DATA_DIR, 'crew.json');
const load = (f, d) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : d);
// Write-then-rename so a crash never leaves half a file behind.
const save = (f, v) => {
  writeFileSync(f + '.tmp', JSON.stringify(v, null, 2));
  renameSync(f + '.tmp', f);
};

let crew = load(crewFile, { bots: [] });
const msgCache = new Map();
// Group chats live beside the bots' threads. The crew room is the first one: everyone is in it,
// and new hires join it. Group ids start with "_" so they can never clash with a bot id.
export const ROOM = '_room';
if (!Array.isArray(crew.groups)) crew.groups = [{ id: ROOM, name: 'Crew room', everyone: true, members: [], created: new Date().toISOString() }];
crew.prefs ||= {};

export const store = {
  bots: () => crew.bots,
  bot: (id) => crew.bots.find((b) => b.id === id),
  addBot(bot) {
    crew.bots.push(bot);
    save(crewFile, crew);
    return bot;
  },
  updateBot(id, patch) {
    const b = this.bot(id);
    if (b) {
      Object.assign(b, patch);
      save(crewFile, crew);
    }
    return b;
  },
  removeBot(id) {
    crew.bots = crew.bots.filter((b) => b.id !== id);
    for (const g of crew.groups) g.members = (g.members || []).filter((m) => m !== id);
    save(crewFile, crew);
    msgCache.delete(id);
    rmSync(join(DATA_DIR, 'messages', id + '.json'), { force: true });
  },
  groups: () => crew.groups,
  group: (id) => crew.groups.find((g) => g.id === id),
  addGroup(g) {
    crew.groups.push(g);
    save(crewFile, crew);
    return g;
  },
  updateGroup(id, patch) {
    const g = this.group(id);
    if (g) {
      Object.assign(g, patch);
      save(crewFile, crew);
    }
    return g;
  },
  removeGroup(id) {
    crew.groups = crew.groups.filter((g) => g.id !== id);
    save(crewFile, crew);
    msgCache.delete(id);
    rmSync(join(DATA_DIR, 'messages', id + '.json'), { force: true });
  },
  // Small human preferences the bots should know, like the time zone.
  prefs: () => crew.prefs,
  setPref(k, v) {
    if (crew.prefs[k] !== v) {
      crew.prefs[k] = v;
      save(crewFile, crew);
    }
  },
  messages(id) {
    if (!this.group(id) && !this.bot(id)) return [];
    if (!msgCache.has(id)) msgCache.set(id, load(join(DATA_DIR, 'messages', id + '.json'), []));
    return msgCache.get(id);
  },
  addMessage(id, m) {
    const list = this.messages(id);
    list.push(m);
    save(join(DATA_DIR, 'messages', id + '.json'), list);
    return m;
  },
  updateMessage(id, mid, patch) {
    const m = this.messages(id).find((x) => x.id === mid);
    if (m) {
      Object.assign(m, patch);
      save(join(DATA_DIR, 'messages', id + '.json'), this.messages(id));
    }
    return m;
  },
};
