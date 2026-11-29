// Runs the full approval flow against real containers. Skipped when no Docker daemon is reachable.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { freshDataDir, until } from './helpers.js';

let hasDocker = true;
try {
  execFileSync('docker', ['version', '--format', '{{.Server.Version}}'], { stdio: 'ignore' });
} catch {
  hasDocker = false;
}

let Crew, dockerBackend, store, crew;
before(async () => {
  if (!hasDocker) return;
  freshDataDir();
  ({ Crew } = await import('../src/crew.js'));
  ({ dockerBackend } = await import('../src/backends/docker.js'));
  ({ store } = await import('../src/store.js'));
  const backend = dockerBackend();
  await backend.init();
  crew = new Crew(backend);
});
after(async () => {
  if (crew) for (const b of store.bots()) await crew.deleteBot(b.id);
});

test('docker: bot container runs the agent and pauses for approval', { skip: !hasDocker && 'no Docker daemon', timeout: 300_000 }, async () => {
  const bot = await crew.createBot({ name: 'Dock', agent: 'mock', setup: 'whoami > ~/work/me.txt' });
  await until(() => store.bot(bot.id).status === 'idle', { timeout: 60_000 });
  assert.equal((await crew.backend.readFile(store.bot(bot.id), 'work/me.txt')).trim(), 'sprite');
  crew.send(bot.id, 'file an issue on acme/web');
  const p = await until(() => store.messages(bot.id).find((m) => m.role === 'approval' && m.state === 'pending'), { timeout: 30_000 });
  await crew.decide(bot.id, p.id, 'approve');
  await until(() => store.bot(bot.id).status === 'idle', { timeout: 30_000 });
  assert.ok(store.messages(bot.id).some((m) => m.role === 'bot' && m.text.startsWith('Filed it:')));
});
