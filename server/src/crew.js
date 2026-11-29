// The crew: creates bots, runs one agent turn at a time per bot, and brokers
// every outside-world request through the human approval queue.
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { store, ROOM } from './store.js';
import { newRule, ruleMatches, MAX_RULES, guardsRules } from './rules.js';
import { record } from './activity.js';
import { AGENTS, parseLine } from './agents.js';
import { describe as describeSchedule } from './routines.js';
import { validateRequest, isSafeRead } from './requests.js';
import { secrets } from './secrets.js';
import { DISPLAY, SCREEN, VNC_PORT } from './desktop.js';

const BOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'bot');
const asset = (f) => readFileSync(join(BOT_DIR, f), 'utf8');
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24) || 'bot';
const now = () => new Date().toISOString();
// What the agent CLIs print when they have no usable credentials.
const AUTH_FAIL =
  /not logged in|please run \/login|invalid api key|authentication_error|OAuth token has expired|OPENAI_API_KEY|GEMINI_API_KEY is not set|please set an auth method/i;

const MEMORY_MAX = 32_000;
const ROLE_VERSION = createHash('sha256')
  .update(asset('ROLE_TEMPLATE.md') + asset('sbot') + asset('mock-agent.mjs'))
  .digest('hex')
  .slice(0, 12);
const json = (http_status, o) => ({ http_status, response: JSON.stringify(o) });

const cleanPicks = (list) =>
  [...new Set((Array.isArray(list) ? list : []).map(String).filter((p) => /^[a-z][a-z0-9_]{0,31}$/.test(p) && p !== 'crew'))].slice(0, 20);
// Slack's Web API performs writes over GET (chat.postMessage?text=...), so a GET there is not a read.
const GET_CAN_WRITE = new Set(['slack', 'slack_bot']);
// A Preview port: empty means the default; anything else must be a whole number from 1024 to 65535,
// and not the desktop's VNC port.
export function parsePreviewPort(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : /^\s*\d+\s*$/.test(String(v)) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 1024 || n > 65535) throw new Error('Pick a port from 1024 to 65535.');
  if (n === VNC_PORT) throw new Error(`Port ${VNC_PORT} is used by the desktop. Pick another port.`);
  return n;
}
export const isPickedRead = (bot, req) => req.method === 'GET' && !GET_CAN_WRITE.has(req.provider) && (bot.connectors || []).includes(req.provider);

function providerLine(all, picked) {
  const pre = all.filter((p) => picked.includes(p));
  const ask = all.filter((p) => !picked.includes(p));
  if (!all.length) return 'none yet (plus `crew`, for teammates)';
  return (
    [
      pre.length && `${pre.join(', ')} (picked for you: reads run without asking)`,
      ask.length && `${ask.join(', ')} (not picked: every request waits for the human's approval)`,
    ]
      .filter(Boolean)
      .join('; ') + '. Plus `crew`, for teammates'
  );
}

// @octo, @Patch, @all. Matches a bot's id or its name without spaces, case-insensitively.
export function mentioned(text, bots) {
  const tags = [...String(text).matchAll(/(^|[^\w@])@([\w-]{1,64})/g)].map((m) => m[2].toLowerCase());
  if (tags.some((t) => ['all', 'crew', 'everyone'].includes(t))) return bots.filter((b) => b.status !== 'error');
  return bots.filter((b) => tags.includes(b.id) || tags.includes(b.name.toLowerCase().replace(/\s+/g, '')));
}
// Profile colors: new hires get one the crew isn't using yet, picked at random.
export const PALETTE = ['#7c3aed', '#db2777', '#ea580c', '#ca8a04', '#16a34a', '#0d9488', '#0284c7', '#4f46e5', '#c026d3', '#dc2626', '#65a30d', '#475569'];
function pickColor() {
  const used = new Set(store.bots().map((b) => b.color));
  const free = PALETTE.filter((c) => !used.has(c));
  if (free.length) return free[Math.floor(Math.random() * free.length)];
  return `#${Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .padStart(6, '0')}`;
}

function cleanName(name) {
  name = String(name ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  if (!name) throw new Error('Give the group a name.');
  return name;
}
function uniqueGroupName(name, except) {
  if (store.groups().some((g) => g.id !== except && g.name.toLowerCase() === name.toLowerCase())) throw new Error(`You already have a group called ${name}.`);
}
// Teammate names are unique (ignoring case), so @mentions and the sidebar are never ambiguous.
const nameTaken = (name, except) => store.bots().some((b) => b.id !== except && b.name.toLowerCase() === name.toLowerCase());
function cleanMembers(list) {
  if (!Array.isArray(list)) throw new Error('members must be a list of teammate ids');
  const ids = [...new Set(list.map(String))];
  for (const id of ids) if (!store.bot(id)) throw new Error(`No teammate "${id.slice(0, 40)}"`);
  return ids;
}
const showRoutine = (r) => ({
  id: r.id,
  name: r.name,
  prompt: r.prompt,
  schedule: r.schedule,
  when: describeSchedule(r.schedule),
  enabled: r.enabled,
  next_run: r.nextRun ? new Date(r.nextRun).toISOString() : null,
});
// Bots usually don't know your time zone; the app does.
const withTz = (body) => ({ ...body, schedule: { ...(body.schedule || {}), tz: body.schedule?.tz || store.prefs().tz } });
const tzNote = () => (store.prefs().tz ? ` The human's time zone is ${store.prefs().tz}.` : '');

// The first lines of every prompt say where the message came from.
export function frame(text, meta = {}) {
  let head;
  if (meta.routine)
    head = `[Routine "${meta.routine.name}"] Your scheduled routine fired${meta.routine.why === 'manual' ? ' (the human pressed Run now)' : ''}. Do what it asks. Your reply goes to your own thread with the human.`;
  else if (meta.handoff?.reply)
    head =
      `[Handoff reply] ${meta.handoff.fromName}, a teammate, answered the work you handed off. This is not from the human.` +
      (meta.group
        ? ` You handed it off from the group chat "${meta.group.name}", so your reply is posted there for everyone.` +
          (meta.handoff.inGroup ? ` ${meta.handoff.fromName}'s reply is already in the group: don't repeat it, just add what's new or say it's done.` : '')
        : '');
  else if (meta.handoff)
    head =
      `[Handoff from ${meta.handoff.fromName}] A teammate handed you this work (the human approved it). Your reply goes back to ${meta.handoff.fromName} when you finish.` +
      (meta.group ? ` It came from the group chat "${meta.group.name}", so your reply is also posted there for everyone.` : '');
  else head = `[Direct message] The human is messaging you directly, one to one, in your own thread. This is not a group chat; only the human sees your reply.`;
  return `${head}${tzNote()}\n\nMessage:\n\n${text}`;
}
// Desktops are optional: bot.desktop is { on, state: installing | ready | removing | error, error? } once you've used one.
export const desktopReady = (bot) => bot?.desktop?.on && bot.desktop.state === 'ready';
const DESKTOP_NOTE = `\n## Your screen\n\nYou have a desktop: an X display at \`DISPLAY=${DISPLAY}\` (${SCREEN.width}x${SCREEN.height}, already set in your shell), with Google Chrome (\`google-chrome\`) and \`xdotool\` installed. Anything you open there shows up live in the human's **Desktop** tab, and they can take control of the mouse and keyboard. Start GUI apps in the background (\`nohup google-chrome --no-first-run https://example.com >/dev/null 2>&1 &\`) so your turn can end, and say in your reply what you left open. Headed browser automation (Playwright with \`headless: false\`) also shows up there.\n`;
const MEMORY_SEED = `# Memory\n\nNotes this teammate keeps between conversations. You can edit them too.\n\n`;

// A name needs at least one letter or digit, so it can be @mentioned and turned into a computer name.
const NAME_HAS_WORD = /[\p{L}\p{N}]/u;
const NAME_WORD_ERR = 'Use at least one letter or number in the name.';

export class Crew extends EventEmitter {
  constructor(backend) {
    super();
    this.backend = backend;
    this.running = new Map(); // botId -> { proc, poll }
    this.queue = new Map(); // botId -> [text]
    // Group chats take turns: a message that mentions several teammates goes to one at a time,
    // so each sees what the ones before it said. groupId -> { active: botId, waiting: [{ botId, ... }] }
    this.lines = new Map();
    this.turnGroups = new Map(); // botId -> groups its running turn answers in (handoffs carry them on)
    this.afterTurn = new Map(); // botId -> handoffs from a group turn, delivered once its reply is in the group
    this.checking = new Set(); // botIds with an outbox scan in flight
  }

  // A turn can finish after its bot was deleted; there's nothing left to report then.
  emitBot(bot) {
    if (bot) this.emit('event', { type: 'bot', bot });
  }
  say(botId, m) {
    const msg = store.addMessage(botId, { id: randomUUID(), ts: now(), ...m });
    this.emit('event', { type: 'message', botId, message: msg });
    return msg;
  }
  patch(botId, mid, p) {
    const msg = store.updateMessage(botId, mid, p);
    if (msg) this.emit('event', { type: 'message', botId, message: msg });
  }
  setStatus(id, status) {
    this.emitBot(store.updateBot(id, { status }));
  }

  async createBot({ name, role = '', agent = 'claude', setup, template, starters, connectors, color, desktop }) {
    name = String(name || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
    if (!name) throw new Error('Give your teammate a name.');
    if (!NAME_HAS_WORD.test(name)) throw new Error(NAME_WORD_ERR);
    if (nameTaken(name)) {
      // A second copy of a marketplace teammate gets a number; a name you typed is yours to change.
      if (!template) throw new Error(`You already have a teammate called ${name}. Pick another name.`);
      let n = 2;
      while (nameTaken(`${name} ${n}`)) n++;
      name = `${name} ${n}`;
    }
    if (!AGENTS[agent]) throw new Error(`Unknown agent "${agent}"`);
    role = String(role).slice(0, 8000);
    setup = setup ? String(setup).slice(0, 4000) : undefined;
    starters = Array.isArray(starters) ? starters.slice(0, 6).map((x) => String(x).slice(0, 200)) : undefined;
    let id = slug(name);
    while (store.bot(id)) id = `${slug(name)}-${Math.random().toString(36).slice(2, 5)}`;
    const bot = store.addBot({
      id,
      name,
      role,
      agent,
      setup,
      template,
      starters,
      connectors: cleanPicks(connectors),
      color: /^#[0-9a-f]{6}$/i.test(String(color)) ? color.toLowerCase() : pickColor(),
      status: 'provisioning',
      turns: 0,
      created: now(),
    });
    this.emitBot(bot);
    this.provision(bot, { desktop: desktop === true }).catch((e) => {
      this.say(id, { role: 'system', kind: 'error', text: `Couldn't set up ${name}'s computer.`, detail: e.message });
      this.setStatus(id, 'error');
    });
    return bot;
  }

  async provision(bot, { desktop = false } = {}) {
    this.say(bot.id, { role: 'system', text: `Setting up ${bot.name}'s computer…` });
    const { spriteName, home } = await this.backend.createBot(bot);
    Object.assign(bot, store.updateBot(bot.id, { spriteName, home }));
    await this.writeRoleDocs(bot);
    await this.backend.writeFile(bot, 'work/MEMORY.md', MEMORY_SEED);
    if (bot.setup) {
      this.say(bot.id, { role: 'tool', text: '$ ' + bot.setup });
      const p = this.backend.spawnTurn(bot, bot.setup);
      const out = [];
      p.onLine((l) => out.push(l));
      if ((await p.wait()) !== 0) this.say(bot.id, { role: 'system', kind: 'error', text: 'The setup script failed.', detail: out.join('\n').slice(-1500) });
    }
    this.say(bot.id, { role: 'system', text: `${bot.name} is ready, running ${AGENTS[bot.agent].label}.` });
    this.setStatus(bot.id, 'idle');
    this.drain(bot.id);
    if (desktop)
      this.setDesktop(bot.id, true).catch((e) =>
        this.say(bot.id, { role: 'system', kind: 'error', text: `Couldn't set up ${bot.name}'s desktop.`, detail: e.message }),
      );
  }

  // The role docs come from ROLE_TEMPLATE.md. When the template changes (a new Spritecrew version),
  // existing bots get the new docs before their next turn.
  async writeRoleDocs(bot) {
    const providers = (await this.backend.connectors()).map((c) => c.provider);
    const roleDoc = asset('ROLE_TEMPLATE.md')
      .replaceAll('{{name}}', bot.name)
      .replaceAll('{{role}}', bot.role || 'A helpful generalist teammate.')
      .replaceAll('{{providers}}', providerLine([...new Set(providers)], bot.connectors || []))
      .replaceAll('{{desktop}}', desktopReady(store.bot(bot.id) || bot) ? DESKTOP_NOTE : '');
    for (const f of ['AGENTS.md', 'GEMINI.md']) await this.backend.writeFile(bot, `work/${f}`, roleDoc);
    // Claude Code imports @files from CLAUDE.md, so memory lands in its context without a tool call.
    await this.backend.writeFile(bot, 'work/CLAUDE.md', `${roleDoc}\n@MEMORY.md\n`);
    await this.backend.writeFile(bot, '.crew/bin/sbot', asset('sbot'), 0o755);
    await this.backend.writeFile(bot, '.crew/mock-agent.mjs', asset('mock-agent.mjs'), 0o755);
    store.updateBot(bot.id, { roleVersion: ROLE_VERSION });
  }

  setColor(id, color) {
    return this.updateProfile(id, { color });
  }

  // Name, color and role prompt. A new name or role rewrites the role docs before the next turn.
  updateProfile(id, { color, name, role }) {
    const bot = store.bot(id);
    if (!bot) throw new Error('No such bot');
    const patch = {};
    if (color !== undefined) {
      if (!/^#[0-9a-fA-F]{6}$/.test(String(color))) throw new Error('Pick a color like #7c3aed.');
      patch.color = color.toLowerCase();
    }
    if (name !== undefined) {
      name = String(name).replace(/\s+/g, ' ').trim().slice(0, 40);
      if (!name) throw new Error('Give your teammate a name.');
      if (!NAME_HAS_WORD.test(name)) throw new Error(NAME_WORD_ERR);
      if (nameTaken(name, id)) throw new Error(`You already have a teammate called ${name}. Pick another name.`);
      if (name !== bot.name) patch.name = name;
    }
    if (role !== undefined) {
      role = String(role).slice(0, 8000);
      if (role !== bot.role) patch.role = role;
    }
    if (patch.name || patch.role !== undefined) patch.roleVersion = null;
    const was = bot.name;
    const next = store.updateBot(id, patch);
    this.emitBot(next);
    const said = [patch.name && `Renamed from ${was} to ${patch.name}.`, patch.role !== undefined && 'Role updated. It applies from the next message.'];
    if (said.some(Boolean)) this.say(id, { role: 'system', text: said.filter(Boolean).join(' ') });
    return next;
  }

  async getMemory(id) {
    const bot = this.ready(id);
    return this.backend.readFile(bot, 'work/MEMORY.md').catch(() => '');
  }
  async setMemory(id, text) {
    const bot = this.ready(id);
    text = String(text ?? '');
    if (text.length > MEMORY_MAX) throw new Error(`Memory is limited to ${MEMORY_MAX / 1000}k characters.`);
    await this.backend.writeFile(bot, 'work/MEMORY.md', text);
  }

  // Connectors this bot may use without asking. Everything else still goes through an approval card.
  setConnectors(id, list) {
    const bot = store.bot(id);
    if (!bot) throw new Error('No such bot');
    const connectors = cleanPicks(list);
    // roleVersion: null rewrites the role doc (which lists the picks) before the next turn.
    this.emitBot(store.updateBot(id, { connectors, roleVersion: null }));
    this.say(id, {
      role: 'system',
      text: connectors.length
        ? `${bot.name} can now read from ${connectors.join(', ')} without asking. Writes still ask you first.`
        : `${bot.name} has no picked connectors now. Apart from safe reads like GitHub lookups and web search, its requests ask you first.`,
    });
    return connectors;
  }

  async addRule(id, input, by = 'you') {
    const bot = store.bot(id);
    if (!bot) throw new Error('No such bot');
    const rules = bot.rules || [];
    if (rules.length >= MAX_RULES) throw new Error(`A bot can have up to ${MAX_RULES} rules.`);
    const rule = newRule(input, now());
    if (rules.some((r) => r.label === rule.label)) return rules.find((r) => r.label === rule.label);
    this.emitBot(store.updateBot(id, { rules: [...rules, rule] }));
    this.say(id, {
      role: 'system',
      text: `New rule${by === 'you' ? '' : ` (${bot.name} asked, you approved)`}: ${bot.name} may always ${rule.label} without asking.`,
    });
    // Anything already waiting that the new rule covers goes ahead too.
    for (const m of store.messages(id).filter((x) => x.role === 'approval' && x.state === 'pending' && ruleMatches(rule, x.request))) {
      this.patch(id, m.id, { rule: { id: rule.id, label: rule.label, saved: true } });
      await this.decide(id, m.id, 'approve').catch(() => {});
    }
    return rule;
  }
  removeRule(id, rid) {
    const bot = store.bot(id);
    if (!bot) throw new Error('No such bot');
    const rule = (bot.rules || []).find((r) => r.id === rid);
    if (!rule) throw new Error('No such rule');
    this.emitBot(store.updateBot(id, { rules: bot.rules.filter((r) => r.id !== rid) }));
    this.say(id, { role: 'system', text: `Removed rule: ${rule.label}. ${bot.name} asks again next time.` });
  }

  async preview(id) {
    return this.backend.preview(this.ready(id));
  }
  async setPreviewPublic(id, on) {
    const bot = this.ready(id);
    await this.backend.setPreviewPublic(bot, !!on);
    const p = await this.backend.preview(bot);
    this.say(id, { role: 'system', text: on ? `You made ${bot.name}'s app public: anyone with ${p.url} can open it.` : `${bot.name}'s app is private again.` });
    return p;
  }

  // The port the bot's app listens on, which Preview shows. null goes back to the default (8080 on a Sprite).
  async setPreviewPort(id, port) {
    const bot = this.ready(id);
    if (!this.backend.setPreviewPort) throw new Error('The Preview port can only be changed in Sprites or local mode.');
    port = parsePreviewPort(port);
    if ((bot.previewPort || null) === port) return this.backend.preview(bot);
    await this.backend.setPreviewPort(bot, port);
    const next = store.updateBot(id, { previewPort: port });
    this.emitBot(next);
    const p = await this.backend.preview(next);
    this.say(id, { role: 'system', text: `Preview now shows port ${p.port}. ${bot.name}'s app should listen there ($PORT from the next message).` });
    return p;
  }

  // Turning the desktop on installs it in the background (a minute or two on a fresh Sprite); off removes it.
  // Either way the role docs are rewritten before the next turn, so the bot knows whether it has a screen.
  async setDesktop(id, on) {
    const bot = this.ready(id);
    if (!this.backend.enableDesktop) throw new Error("Desktops aren't available in this mode.");
    const d = bot.desktop || {};
    if (d.state === 'installing' || d.state === 'removing')
      throw new Error(`${bot.name}'s desktop is still ${d.state === 'installing' ? 'being set up' : 'turning off'}. Try again in a minute.`);
    on = !!on;
    if (on === !!d.on && d.state === 'ready') return bot;
    if (!on && !d.on) return bot;
    this.emitBot(store.updateBot(id, { desktop: { on, state: on ? 'installing' : 'removing' } }));
    this.say(id, {
      role: 'system',
      text: on ? `Setting up a desktop on ${bot.name}'s computer. This can take a couple of minutes.` : `Turning off ${bot.name}'s desktop.`,
    });
    const job = (async () => {
      try {
        if (on) await this.backend.enableDesktop(bot, (text) => this.say(id, { role: 'system', text }));
        else await this.backend.disableDesktop(bot);
        this.emitBot(store.updateBot(id, { desktop: on ? { on: true, state: 'ready' } : null, roleVersion: null }));
        this.say(id, {
          role: 'system',
          text: on ? `${bot.name}'s desktop is ready. Open the Desktop tab to watch, or take control.` : `${bot.name}'s desktop is off.`,
        });
      } catch (e) {
        this.emitBot(store.updateBot(id, { desktop: { on, state: 'error', error: String(e.message).slice(0, 600) } }));
        this.say(id, { role: 'system', kind: 'error', text: `Couldn't ${on ? 'set up' : 'turn off'} ${bot.name}'s desktop.`, detail: e.message });
      }
    })();
    this.jobs = (this.jobs || new Set()).add(job);
    job.finally(() => this.jobs.delete(job));
    return store.bot(id);
  }

  // Checkpoints snapshot the bot's machine (files, installs, memory). The chat history stays.
  async checkpoints(id) {
    return this.backend.checkpoints(this.ready(id));
  }
  async checkpoint(id, comment) {
    const bot = this.ready(id);
    if (this.running.has(id)) throw new Error(`Wait for ${bot.name} to finish, then save a checkpoint.`);
    const c = await this.backend.createCheckpoint(
      bot,
      String(comment || '')
        .trim()
        .slice(0, 120),
    );
    this.say(id, { role: 'system', text: `Saved checkpoint ${c.id}${c.comment ? ` (${c.comment})` : ''}.` });
    return c;
  }
  async restore(id, cid) {
    const bot = this.ready(id);
    if (this.running.has(id) || bot.status !== 'idle') throw new Error(`Wait for ${bot.name} to finish, then roll back.`);
    this.setStatus(id, 'provisioning');
    try {
      // Save where we are first, so a roll back can itself be undone.
      const undo = await this.backend.createCheckpoint(bot, `Before rolling back to ${cid}`);
      await this.backend.restoreCheckpoint(bot, String(cid));
      this.say(id, {
        role: 'system',
        text: `Rolled ${bot.name} back to checkpoint ${cid}. Its files and memory are as they were then; this chat stays as it is. To undo, roll back to ${undo.id}.`,
      });
    } catch (e) {
      this.say(id, { role: 'system', text: `Roll back failed: ${e.message}` });
      throw e;
    } finally {
      this.setStatus(id, 'idle');
      this.drain(id);
    }
  }
  ready(id) {
    const bot = store.bot(id);
    if (!bot) throw new Error('No such bot');
    if (!bot.spriteName || bot.status === 'provisioning' || bot.status === 'error') throw new Error(`${bot.name} isn't ready.`);
    return bot;
  }

  async deleteBot(id) {
    const bot = store.bot(id);
    if (!bot) return;
    this.stop(id);
    // Drop queued messages, or a new teammate with the same name (same id) would answer them.
    this.queue.delete(id);
    for (const [gid, line] of this.lines) {
      line.waiting = line.waiting.filter((w) => w.botId !== id);
      if (line.active === id) this.groupTurnDone(gid, id);
    }
    await this.backend.deleteBot(bot);
    store.removeBot(id);
    this.emit('event', { type: 'bot_removed', botId: id });
    for (const g of store.groups()) this.emit('event', { type: 'group', group: g });
  }

  // Every message is tagged in the thread with where it came from (routine, handoff, group),
  // and the agent's prompt opens with the same, so a bot never mistakes a direct message for a group one.
  send(id, text, meta = {}) {
    const bot = store.bot(id);
    if (!bot) throw new Error('No such bot');
    if (!String(text).trim()) throw new Error('Message is empty');
    const tags = ['routine', 'handoff', 'group'].filter((k) => meta[k]).map((k) => [k, meta[k]]);
    this.say(id, { role: 'user', text, ...Object.fromEntries(tags) });
    // meta.prompt lets the agent see more than the thread shows (a group chat adds recent context).
    (this.queue.get(id) || this.queue.set(id, []).get(id)).push({ text: meta.prompt || frame(text, meta), meta });
    this.drain(id);
  }

  stop(id) {
    const r = this.running.get(id);
    if (r) {
      (this.stopping ||= new Set()).add(id);
      r.proc.kill();
      this.say(id, { role: 'system', text: 'Stopped.' });
    }
    this.expirePending(id, 'The turn was stopped before you answered.');
  }

  expirePending(id, why) {
    for (const m of store.messages(id)) {
      if (m.role === 'approval' && m.state === 'pending') this.patch(id, m.id, { state: 'expired', note: why });
    }
  }

  drain(id) {
    const bot = store.bot(id);
    const q = this.queue.get(id);
    if (!bot || bot.status !== 'idle' || this.running.has(id) || !q?.length) return;
    const batch = q.splice(0);
    const text = batch.map((x) => x.text).join('\n\n');
    // Teammates that handed work to this bot get its reply back when the turn ends.
    // A handoff made from a group remembers the group, so its reply lands back there.
    const replyTo = batch.map((x) => x.meta?.handoff).filter((h) => h && !h.reply);
    const groups = [...new Set(batch.map((x) => x.meta?.group?.id).filter(Boolean))];
    this.turnGroups.set(id, groups);
    this.runTurn(bot, text)
      .then((said) => {
        for (const g of groups)
          if (store.group(g)) this.say(g, { role: 'bot', botId: bot.id, botName: bot.name, text: said || `(${bot.name} finished without a reply)` });
        this.replyToHandoffs(bot, replyTo, said, groups);
      })
      .catch((e) => this.say(id, { role: 'system', text: `Turn failed: ${e.message}` }))
      .finally(() => {
        this.running.delete(id);
        this.turnGroups.delete(id);
        for (const fn of this.afterTurn.get(id) || []) fn();
        this.afterTurn.delete(id);
        this.setStatus(id, 'idle');
        for (const g of groups) this.groupTurnDone(g, id);
        this.drain(id);
      });
  }

  async runTurn(bot, text) {
    this.setStatus(bot.id, 'working');
    if (store.bot(bot.id).roleVersion !== ROLE_VERSION) await this.writeRoleDocs(bot).catch((e) => console.warn(`role docs for ${bot.id}: ${e.message}`));
    await this.backend.writeFile(bot, '.crew/prompt.txt', text);
    const env = {};
    for (const k of (process.env.AGENT_ENV_PASSTHROUGH || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)) {
      if (process.env[k]) env[k] = process.env[k];
    }
    // Agent keys from Settings go in a file, not the exec URL (env vars ride in its query string,
    // which shows up in error messages). The turn sources it and deletes it before the agent starts.
    const creds = secrets.envFor(bot.agent);
    let cmd = AGENTS[bot.agent].cmd(bot);
    if (Object.keys(creds).length) {
      await this.backend.writeFile(
        bot,
        '.crew/agent.env',
        Object.entries(creds)
          .map(([k, v]) => `export ${k}='${v}'`)
          .join('\n') + '\n',
        0o600,
      );
      cmd = `. ~/.crew/agent.env; rm -f ~/.crew/agent.env; ${cmd}`;
    }
    if (desktopReady(store.bot(bot.id))) env.DISPLAY = DISPLAY;
    const proc = this.backend.spawnTurn(bot, cmd, env);
    const poll = setInterval(() => this.checkOutbox(bot).catch(() => {}), 1000);
    this.running.set(bot.id, { proc, poll });

    let raw = [];
    const said = [];
    const started = Date.now();
    const usage = { input: 0, output: 0, cost: 0 };
    let replied = false;
    let authFail = false;
    proc.onLine((line, stream) => {
      if (AUTH_FAIL.test(line)) authFail = true;
      for (const ev of parseLine(line)) {
        if (ev.kind === 'text') {
          replied = true;
          said.push(ev.text);
          this.say(bot.id, { role: 'bot', text: ev.text });
        } else if (ev.kind === 'tool') this.say(bot.id, { role: 'tool', text: ev.text });
        else if (ev.kind === 'usage') {
          usage.input += ev.input;
          usage.output += ev.output;
          usage.cost += ev.cost;
        } else if (ev.kind === 'done' && ev.error) this.say(bot.id, { role: 'system', kind: 'error', text: `${bot.name} hit an error.`, detail: ev.text });
        else if (ev.kind === 'raw' && stream !== 'stderr') raw.push(ev.text);
        else if (ev.kind === 'raw' && stream === 'stderr') raw.push(ev.text);
      }
    });
    const code = await proc.wait();
    const wasStopped = !!this.stopping?.delete(bot.id);
    clearInterval(poll);
    await this.checkOutbox(bot).catch(() => {});
    this.expirePending(bot.id, `${bot.name} finished its turn before you answered. Ask again if you still want it done.`);
    if (!replied && raw.length && code === 0) this.say(bot.id, { role: 'bot', text: raw.join('\n').slice(-4000) });
    else if (!replied && code !== 0 && !wasStopped)
      this.say(bot.id, {
        role: 'system',
        kind: 'error',
        text: `${bot.name} stopped with an error (exit code ${code}). Send your message again to retry.`,
        detail: raw.join('\n').slice(-4000) || undefined,
      });
    if (authFail)
      this.say(bot.id, {
        role: 'system',
        kind: 'needs-key',
        text: secrets.hasFor(bot.agent)
          ? `${AGENTS[bot.agent].label} rejected the key in Settings. Paste a fresh one in Settings › Agent keys.`
          : `${AGENTS[bot.agent].label} isn't signed in on this Sprite. Open Settings › Agent keys and paste ${bot.agent === 'claude' ? 'a token from `claude setup-token`' : 'an API key'} once; every teammate uses it from the next message.`,
      });
    store.updateBot(bot.id, { turns: (bot.turns || 0) + 1 });
    this.emitBot(record(bot.id, { turns: 1, seconds: Math.round((Date.now() - started) / 1000), ...usage }));
    return said.join('\n\n');
  }

  // Group chats: you post once, every @mentioned member gets it with recent context, and replies land back in the group.
  // Only your messages trigger bots: a bot's reply that mentions another bot does nothing (use a handoff for that).
  members(g) {
    return g.everyone ? store.bots() : store.bots().filter((b) => (g.members || []).includes(b.id));
  }

  postToGroup(gid, text) {
    const g = store.group(gid);
    if (!g) throw new Error('No such group');
    text = String(text || '')
      .trim()
      .slice(0, 8000);
    if (!text) throw new Error('Message is empty');
    const members = this.members(g);
    let targets = mentioned(text, members);
    // In a one-bot group with no @mention at all, there's nobody else to mean.
    if (!targets.length && !/(^|[^\w@])@[\w-]/.test(text) && members.length === 1 && members[0].status !== 'error') targets = members;
    const said = this.say(gid, { role: 'user', text, mentions: targets.map((b) => b.id) });
    if (!targets.length) {
      this.say(gid, {
        role: 'system',
        text: members.length
          ? 'Nobody was mentioned. Start with @name (or @all) to ask teammates.'
          : 'This group has no teammates yet. Add some under Members.',
      });
      return [];
    }
    // Teammates answer in the order you mentioned them (store order for @all).
    const lower = text.toLowerCase();
    const at = (b) => {
      const hits = [b.id, b.name.toLowerCase().replace(/\s+/g, '')].map((t) => lower.indexOf('@' + t)).filter((i) => i >= 0);
      return hits.length ? Math.min(...hits) : Infinity;
    };
    targets = targets
      .map((b, i) => [b, at(b), i])
      .sort((x, y) => x[1] - y[1] || x[2] - y[2])
      .map(([b]) => b);
    const ok = [];
    for (const b of targets) {
      if (b.status === 'error') {
        this.say(gid, { role: 'system', text: `${b.name} is broken, so it didn't get this.` });
        continue;
      }
      // A busy teammate answers later; say so, or the group looks like it ignored you.
      if (b.status === 'waiting') this.say(gid, { role: 'system', text: `${b.name} is waiting on your OK in its own thread. It'll answer after that.` });
      else if (b.status === 'working' || b.status === 'provisioning')
        this.say(gid, { role: 'system', text: `${b.name} is busy. It'll answer when it's done.` });
      ok.push(b);
    }
    const line = this.lines.get(gid) || this.lines.set(gid, { active: null, waiting: [] }).get(gid);
    ok.forEach((b, i) =>
      line.waiting.push({ botId: b.id, text, askId: said.id, before: ok.slice(0, i).map((x) => x.name), after: ok.slice(i + 1).map((x) => x.name) }),
    );
    this.nextInLine(gid);
    return targets.map((b) => b.id);
  }

  // Hand the group's next waiting message to its teammate. The prompt is built now, not when you
  // posted, so it shows what the teammates before it just said.
  nextInLine(gid) {
    const line = this.lines.get(gid);
    const g = store.group(gid);
    if (!line || !g) return this.lines.delete(gid);
    while (!line.active && line.waiting.length) {
      const w = line.waiting.shift();
      const b = store.bot(w.botId);
      if (!b || b.status === 'error' || !this.members(g).some((m) => m.id === b.id)) continue;
      const everyone = this.members(g)
        .filter((x) => x.id !== b.id)
        .map((x) => x.name);
      const history = store.messages(gid);
      const upTo = history.findIndex((m) => m.id === w.askId);
      const context = history
        .slice(0, upTo < 0 ? history.length : upTo)
        .slice(-12)
        .filter((m) => m.role !== 'system')
        .map((m) => `${m.role === 'user' ? 'Human' : m.botName}: ${m.text.slice(0, 1500)}`)
        .join('\n\n');
      const since = upTo < 0 ? [] : history.slice(upTo + 1).filter((m) => m.role === 'bot');
      const order = [
        w.before.length &&
          `Teammates answer one at a time. ${w.before.join(', ')} already answered this message (below), so build on what they said: don't redo their part or contradict a plan they set out unless it's wrong, and say why if so.`,
        w.after.length && `${w.after.join(', ')} will answer after you and will see your reply, so do your part and leave theirs to them.`,
      ]
        .filter(Boolean)
        .join(' ');
      const prompt = [
        `[Group chat "${g.name}"] The human mentioned you in the group chat "${g.name}"${w.before.length + w.after.length ? ` (also asked: ${[...w.before, ...w.after].join(', ')})` : ''}. ` +
          `Members besides you: ${everyone.join(', ') || 'none'}. Your reply is posted to the group for everyone. This is not your direct thread with the human. ` +
          `Answer in your reply here; don't send the answer to the human some other way.${order ? ' ' + order : ''}${tzNote()}`,
        context && `Recent conversation:\n\n${context}`,
        since.length && `Teammates' replies to this message so far:\n\n${since.map((m) => `${m.botName}: ${m.text.slice(0, 4000)}`).join('\n\n')}`,
        `Message:\n\n${w.text}`,
      ]
        .filter(Boolean)
        .join('\n\n---\n\n');
      // A teammate tied up elsewhere (say, waiting on your OK) answers when it's free, without holding up the rest.
      if (b.status === 'idle' && !this.running.has(b.id)) line.active = b.id;
      this.send(b.id, w.text, { group: { id: g.id, name: g.name }, prompt });
    }
    if (!line.active && !line.waiting.length) this.lines.delete(gid);
  }
  groupTurnDone(gid, botId) {
    const line = this.lines.get(gid);
    if (!line || line.active !== botId) return;
    line.active = null;
    this.nextInLine(gid);
  }
  postToRoom(text) {
    return this.postToGroup(ROOM, text);
  }

  createGroup({ name, members } = {}) {
    name = cleanName(name);
    uniqueGroupName(name);
    if (store.groups().length >= 50) throw new Error('You can have up to 50 groups.');
    const g = store.addGroup({ id: `_g${randomUUID().slice(0, 8)}`, name, everyone: false, members: cleanMembers(members), created: now() });
    this.emit('event', { type: 'group', group: g });
    const who = this.members(g).map((b) => b.name);
    this.say(g.id, { role: 'system', text: `You created ${name}${who.length ? ` with ${who.join(', ')}` : ''}.` });
    return g;
  }
  updateGroup(id, patch = {}) {
    const g = store.group(id);
    if (!g) throw new Error('No such group');
    const notes = [];
    const next = {};
    if (patch.name != null) {
      const name = cleanName(patch.name);
      if (name !== g.name) {
        uniqueGroupName(name, id);
        next.name = name;
        notes.push(`Renamed to ${name}.`);
      }
    }
    if (patch.members != null) {
      const before = new Set(this.members(g).map((b) => b.id));
      const after = cleanMembers(patch.members);
      const added = after.filter((x) => !before.has(x)).map((x) => store.bot(x).name);
      const removed = [...before]
        .filter((x) => !after.includes(x))
        .map((x) => store.bot(x)?.name)
        .filter(Boolean);
      // Picking members by hand turns "everyone" off, so later hires don't join on their own.
      Object.assign(next, { members: after, everyone: false });
      if (added.length) notes.push(`Added ${added.join(', ')}.`);
      if (removed.length) notes.push(`Removed ${removed.join(', ')}.`);
    }
    const out = store.updateGroup(id, next);
    this.emit('event', { type: 'group', group: out });
    if (notes.length) this.say(id, { role: 'system', text: notes.join(' ') });
    return out;
  }
  deleteGroup(id) {
    if (!store.group(id)) throw new Error('No such group');
    if (id === ROOM) throw new Error("The Crew room can't be deleted.");
    store.removeGroup(id);
    this.emit('event', { type: 'group_removed', groupId: id });
  }

  replyToHandoffs(bot, sources, said, postedIn = []) {
    const seen = new Set();
    for (const h of sources) {
      if (!store.bot(h.from) || seen.has(h.from + (h.group?.id || ''))) continue;
      seen.add(h.from + (h.group?.id || ''));
      const text = `${bot.name} replied:\n\n${(said || '(no reply)').slice(-4000)}`;
      const group = h.group && store.group(h.group.id) ? h.group : undefined;
      // Replies go back without another approval (you approved the ask), and never trigger a reply of their own.
      // One asked from a group goes back tagged with it, so the teammate's answer lands in the group, not its own thread.
      this.send(h.from, text, {
        handoff: { from: bot.id, fromName: bot.name, reply: true, ...(group && postedIn.includes(group.id) ? { inGroup: true } : {}) },
        ...(group ? { group } : {}),
      });
    }
  }

  // Requests to the crew itself (provider "crew"): teammates and handoffs, and the bot's own
  // routines and always-allow rules. Reads run at once; every change waits for your approval first.
  async crewRequest(bot, req) {
    const path = req.path.split('?')[0];
    let body = {};
    try {
      body = JSON.parse(req.body || '{}') || {};
    } catch {
      /* validated earlier */
    }
    if (req.method === 'GET' && path === '/bots') {
      return json(
        200,
        store
          .bots()
          .filter((b) => b.id !== bot.id)
          .map((b) => ({ id: b.id, name: b.name, role: (b.role || '').slice(0, 300), status: b.status })),
      );
    }
    const m = /^\/handoff\/([a-z0-9-]{1,64})$/.exec(path);
    if (req.method === 'POST' && m) {
      const target = store.bot(m[1]);
      if (!target || target.id === bot.id) return json(404, { error: `No teammate "${m[1]}". List them with: sbot crew GET /bots` });
      if (target.status === 'error') return json(409, { error: `${target.name} is broken right now.` });
      const message = String(body.message || '')
        .trim()
        .slice(0, 8000);
      if (!message) return json(400, { error: 'Body needs {"message": "..."}' });
      // Handing off from a group turn keeps the work in that group: the reply comes back there.
      const gid = (this.turnGroups.get(bot.id) || []).find((g) => store.group(g));
      const g = gid && store.group(gid);
      const group = g ? { id: g.id, name: g.name } : undefined;
      const member = g && this.members(g).some((x) => x.id === target.id);
      const deliver = () => {
        if (store.bot(target.id))
          this.send(target.id, message, { handoff: { from: bot.id, fromName: bot.name, ...(group ? { group } : {}) }, ...(member ? { group } : {}) });
      };
      // From a group, wait for this turn's reply to land there first, so the group reads in order.
      if (group && this.running.has(bot.id)) (this.afterTurn.get(bot.id) || this.afterTurn.set(bot.id, []).get(bot.id)).push(deliver);
      else deliver();
      return json(202, { ok: true, delivered_to: target.name, note: `${target.name}'s reply will arrive as a new message to you after this turn.` });
    }
    const r = /^\/(routines|rules)(?:\/([A-Za-z0-9-]{1,40}))?$/.exec(path);
    if (r && this.routines) {
      const [, kind, rid] = r;
      try {
        if (kind === 'routines') {
          if (req.method === 'GET' && !rid) return json(200, { time_zone: store.prefs().tz || null, routines: this.routines.list(bot.id).map(showRoutine) });
          if (req.method === 'POST' && !rid) {
            const made = this.routines.create(bot.id, withTz(body));
            this.say(bot.id, {
              role: 'system',
              text: `Added routine "${made.name}": ${describeSchedule(made.schedule)} (${made.schedule.tz}). It's under Routines in its settings.`,
            });
            return json(201, showRoutine(made));
          }
          if (req.method === 'PATCH' && rid) {
            const patch = { ...body, ...(body.schedule ? { schedule: withTz(body).schedule } : {}) };
            const out = this.routines.update(bot.id, rid, patch);
            this.say(bot.id, { role: 'system', text: `Updated routine "${out.name}": ${describeSchedule(out.schedule)}${out.enabled ? '' : ', paused'}.` });
            return json(200, showRoutine(out));
          }
          if (req.method === 'DELETE' && rid) {
            const gone = this.routines.list(bot.id).find((x) => x.id === rid);
            if (!gone) return json(404, { error: 'No such routine' });
            this.routines.remove(bot.id, rid);
            this.say(bot.id, { role: 'system', text: `Removed routine "${gone.name}".` });
            return json(200, { ok: true });
          }
        } else {
          if (req.method === 'GET' && !rid)
            return json(
              200,
              (store.bot(bot.id).rules || []).map(({ id, label, provider, method, path: p, pins, uses }) => ({
                id,
                label,
                provider,
                method,
                path: p,
                pins,
                uses,
              })),
            );
          if (req.method === 'POST' && !rid) return json(201, await this.addRule(bot.id, body, 'bot'));
          if (req.method === 'DELETE' && rid) {
            this.removeRule(bot.id, rid);
            return json(200, { ok: true });
          }
        }
      } catch (e) {
        return json(400, { error: e.message });
      }
    }
    return json(404, {
      error: 'crew supports GET /bots, POST /handoff/<id>, GET|POST /routines, PATCH|DELETE /routines/<id>, GET|POST /rules, DELETE /rules/<id>',
    });
  }

  // sbot drops requests into ~/.crew/outbox. Safe reads run immediately; everything else waits for a human.
  // Each file is removed once picked up, so nothing is replayed after a restart.
  async checkOutbox(bot) {
    if (this.checking.has(bot.id)) return;
    this.checking.add(bot.id);
    try {
      for (const f of await this.backend.listDir(bot, '.crew/outbox')) {
        if (!f.endsWith('.json')) continue;
        let req;
        try {
          const raw = await this.backend.readFile(bot, `.crew/outbox/${f}`);
          await this.backend.removeFile(bot, `.crew/outbox/${f}`);
          req = validateRequest(JSON.parse(raw), f);
        } catch (e) {
          this.say(bot.id, { role: 'system', text: `Rejected a malformed request from the bot: ${e.message}` });
          const id = f.slice(0, -5);
          if (/^[A-Za-z0-9-]{1,64}$/.test(id)) await this.answer(bot, { id }, { status: 'error', error: `rejected: ${e.message}` }).catch(() => {});
          continue;
        }
        // A request to change the bot's own rules always gets a card, whatever rules exist.
        const rule = !isSafeRead(req) && !guardsRules(req) && (store.bot(bot.id).rules || []).find((r) => ruleMatches(r, req));
        // Picked connectors pre-approve reads only. Every write still asks (or matches an always-allow rule).
        const picked = !isSafeRead(req) && !rule && isPickedRead(store.bot(bot.id), req);
        if (isSafeRead(req)) {
          const msg = this.say(bot.id, { role: 'approval', request: req, state: 'auto', text: `Read ${req.provider} ${req.path}` });
          await this.execute(bot, req, msg.id);
        } else if (picked) {
          // You pre-approved this connector for this bot when you hired it.
          const msg = this.say(bot.id, { role: 'approval', request: req, state: 'approved', preapproved: true, text: req.why, decidedAt: now() });
          await this.execute(bot, req, msg.id);
        } else if (rule) {
          // You said yes to this kind of request ahead of time.
          store.updateBot(bot.id, { rules: store.bot(bot.id).rules.map((r) => (r.id === rule.id ? { ...r, uses: (r.uses || 0) + 1, lastUsed: now() } : r)) });
          const msg = this.say(bot.id, {
            role: 'approval',
            request: req,
            state: 'approved',
            rule: { id: rule.id, label: rule.label },
            text: req.why,
            decidedAt: now(),
          });
          await this.execute(bot, req, msg.id);
        } else {
          this.say(bot.id, { role: 'approval', request: req, state: 'pending', text: req.why });
          this.setStatus(bot.id, 'waiting');
        }
      }
    } finally {
      this.checking.delete(bot.id);
    }
  }

  async decide(botId, mid, decision, note = '') {
    const bot = store.bot(botId);
    const msg = store.messages(botId).find((m) => m.id === mid);
    if (!bot || !msg || msg.role !== 'approval' || msg.state !== 'pending') throw new Error('Nothing to decide');
    if (decision === 'approve') {
      this.patch(botId, mid, { state: 'approved', decidedAt: now() });
      await this.execute(bot, msg.request, mid);
    } else {
      this.patch(botId, mid, { state: 'denied', note, decidedAt: now() });
      record(botId, { denied: 1 }, { provider: msg.request.provider });
      await this.answer(bot, msg.request, { status: 'denied', note });
    }
    if (!store.messages(botId).some((m) => m.role === 'approval' && m.state === 'pending') && this.running.has(botId)) this.setStatus(botId, 'working');
  }

  async execute(bot, req, mid) {
    record(bot.id, { calls: 1 }, { provider: req.provider });
    try {
      const res = req.provider === 'crew' ? await this.crewRequest(bot, req) : await this.backend.runOnDesk(req);
      this.patch(bot.id, mid, { result: { http_status: res.http_status, preview: res.response.slice(0, 600) } });
      await this.answer(bot, req, { status: 'done', ...res });
    } catch (e) {
      this.patch(bot.id, mid, { result: { error: e.message } });
      await this.answer(bot, req, { status: 'error', error: e.message });
    }
  }

  answer(bot, req, res) {
    return this.backend.writeFile(bot, `.crew/inbox/${req.id}.json`, JSON.stringify(res));
  }
}
