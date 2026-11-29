// Agent credentials, set once in the app (Settings) and handed to each bot's
// agent CLI as environment variables on every turn. Stored only on the server
// (data/secrets.json, mode 600). The API reports which keys are set, never their values.
import { existsSync, readFileSync, writeFileSync, renameSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './store.js';

export const AGENT_KEYS = [
  {
    key: 'CLAUDE_CODE_OAUTH_TOKEN',
    agent: 'claude',
    label: 'Claude Code token',
    hint: 'Run `claude setup-token` on your laptop and paste the token. Uses your Claude subscription.',
  },
  { key: 'ANTHROPIC_API_KEY', agent: 'claude', label: 'Anthropic API key', hint: 'Or an API key from console.anthropic.com (billed per use).' },
  { key: 'OPENAI_API_KEY', agent: 'codex', label: 'OpenAI API key', hint: 'For Codex teammates.' },
  { key: 'GEMINI_API_KEY', agent: 'gemini', label: 'Gemini API key', hint: 'For Gemini CLI teammates.' },
];
const KNOWN = new Set(AGENT_KEYS.map((k) => k.key));
const file = join(DATA_DIR, 'secrets.json');

let values = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const save = () => {
  writeFileSync(file + '.tmp', JSON.stringify(values), { mode: 0o600 });
  renameSync(file + '.tmp', file);
  chmodSync(file, 0o600);
};

export const secrets = {
  status: () => AGENT_KEYS.map(({ key, agent, label, hint }) => ({ key, agent, label, hint, set: !!values[key] })),
  // { KEY: 'value' } sets, { KEY: '' } clears. Unknown keys are rejected.
  update(patch) {
    if (!patch || typeof patch !== 'object') throw new Error('Expected an object of keys');
    const next = { ...values };
    for (const [k, v] of Object.entries(patch)) {
      if (!KNOWN.has(k)) throw new Error(`Unknown setting ${k.slice(0, 40)}`);
      const s = String(v ?? '').trim();
      if (!s) {
        delete next[k];
        continue;
      }
      if (s.length > 4000 || /[\s\u0000-\u001f'"`$\\]/.test(s))
        throw new Error(`${AGENT_KEYS.find((a) => a.key === k).label} doesn't look like a key. Paste it with no spaces or quotes.`);
      next[k] = s;
    }
    values = next;
    save();
  },
  // Env for one agent's turn: only that agent's keys.
  envFor(agent) {
    const env = {};
    for (const k of AGENT_KEYS) if (k.agent === agent && values[k.key]) env[k.key] = values[k.key];
    return env;
  },
  hasFor: (agent) => AGENT_KEYS.some((k) => k.agent === agent && values[k.key]),
};
