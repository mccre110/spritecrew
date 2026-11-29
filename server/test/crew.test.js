import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { freshDataDir, until } from './helpers.js';

let Crew, localBackend, store, isSafeRead, mentioned, ROOM, isPickedReadFor, parsePreviewPort;
before(async () => {
  freshDataDir();
  ({ Crew, mentioned, isPickedRead: isPickedReadFor, parsePreviewPort } = await import('../src/crew.js'));
  ({ localBackend } = await import('../src/backends/local.js'));
  ({ store, ROOM } = await import('../src/store.js'));
  ({ isSafeRead } = await import('../src/requests.js'));
});

async function readyBot(crew, name) {
  const bot = await crew.createBot({ name, role: 'Test role', agent: 'mock' });
  await until(() => store.bot(bot.id).status === 'idle');
  return bot;
}
const msgs = (id) => store.messages(id);
const pending = (id) => msgs(id).find((m) => m.role === 'approval' && m.state === 'pending');

test('provisioning writes role docs and sbot into the bot home', async () => {
  const backend = localBackend();
  const crew = new Crew(backend);
  const bot = await readyBot(crew, 'Docs Bot');
  const role = await backend.readFile(store.bot(bot.id), 'work/CLAUDE.md');
  assert.match(role, /You are Docs Bot/);
  assert.match(role, /Test role/);
  assert.match(role, /github, kagi, slack_bot/);
  assert.equal(`${await backend.readFile(store.bot(bot.id), 'work/AGENTS.md')}\n@MEMORY.md\n`, role); // Claude imports memory
  assert.match(await backend.readFile(store.bot(bot.id), 'work/MEMORY.md'), /^# Memory/);
  assert.match(await backend.readFile(store.bot(bot.id), '.crew/bin/sbot'), /sbot: the only way/);
});

test('reads run without approval; writes pause until approved', async () => {
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Approver');
  crew.send(bot.id, 'file an issue on acme/web');
  const p = await until(() => pending(bot.id));
  assert.equal(store.bot(bot.id).status, 'waiting');
  assert.equal(p.request.method, 'POST');
  assert.equal(p.request.path, '/repos/acme/web/issues');
  assert.ok(msgs(bot.id).some((m) => m.role === 'approval' && m.state === 'auto' && m.result?.http_status === 200));
  // Nothing has been executed for the write yet.
  assert.equal(p.result, undefined);

  await crew.decide(bot.id, p.id, 'approve');
  await until(() => store.bot(bot.id).status === 'idle');
  const after = msgs(bot.id).find((m) => m.id === p.id);
  assert.equal(after.state, 'approved');
  assert.equal(after.result.http_status, 201);
  assert.ok(msgs(bot.id).some((m) => m.role === 'bot' && m.text === 'Filed it: https://github.com/acme/web/issues/42'));
  assert.equal(store.bot(bot.id).turns, 1);
});

test('deny passes the reason back to the agent', async () => {
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Denied');
  crew.send(bot.id, 'post to slack');
  const p = await until(() => pending(bot.id));
  await crew.decide(bot.id, p.id, 'deny', 'not today');
  await until(() => store.bot(bot.id).status === 'idle');
  assert.equal(msgs(bot.id).find((m) => m.id === p.id).state, 'denied');
  assert.ok(msgs(bot.id).some((m) => m.role === 'bot' && /DENIED.*not today/.test(m.text)));
});

test('cannot decide twice or decide a non-approval', async () => {
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Twice');
  crew.send(bot.id, 'post to slack');
  const p = await until(() => pending(bot.id));
  await crew.decide(bot.id, p.id, 'approve');
  await assert.rejects(crew.decide(bot.id, p.id, 'deny'), /Nothing to decide/);
  const userMsg = msgs(bot.id).find((m) => m.role === 'user');
  await assert.rejects(crew.decide(bot.id, userMsg.id, 'approve'), /Nothing to decide/);
  await until(() => store.bot(bot.id).status === 'idle');
});

test('messages sent while busy are queued into the next turn', async () => {
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Queue');
  crew.send(bot.id, 'hello one');
  crew.send(bot.id, 'hello two');
  await until(() => store.bot(bot.id).turns === 2 && store.bot(bot.id).status === 'idle');
  const replies = msgs(bot.id).filter((m) => m.role === 'bot');
  assert.match(replies[0].text, /hello one/);
  assert.match(replies[1].text, /hello two/);
});

test('names are unique: a typed duplicate is refused, a second marketplace hire is numbered; unknown agent is rejected', async () => {
  const crew = new Crew(localBackend());
  const a = await readyBot(crew, 'Same');
  await assert.rejects(crew.createBot({ name: 'same', agent: 'mock' }), /already have a teammate called same/);
  const b = await crew.createBot({ name: 'Same', agent: 'mock', template: 'same' });
  assert.equal(b.name, 'Same 2');
  assert.notEqual(a.id, b.id);
  const other = await readyBot(crew, 'Other');
  assert.throws(() => crew.updateProfile(other.id, { name: 'SAME' }), /already have a teammate called SAME/);
  await assert.rejects(crew.createBot({ name: '!!!', agent: 'mock' }), /at least one letter or number/);
  assert.throws(() => crew.updateProfile(other.id, { name: '---' }), /at least one letter or number/);
  assert.equal(crew.updateProfile(other.id, { name: 'Other' }).name, 'Other');
  await assert.rejects(crew.createBot({ name: 'x', agent: 'nope' }), /Unknown agent/);
});

test('a failed agent run says so plainly, with the raw output tucked into details', async () => {
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Failing');
  const proc = {
    onLine: (f) => setTimeout(() => f('boom: something broke', 'stderr'), 5),
    wait: () => new Promise((r) => setTimeout(() => r(3), 20)),
    kill() {},
  };
  crew.backend.spawnTurn = () => proc;
  await crew.runTurn(store.bot(bot.id), 'hello');
  const note = msgs(bot.id).findLast((m) => m.kind === 'error');
  assert.match(note.text, /^Failing stopped with an error \(exit code 3\)/);
  assert.match(note.detail, /boom: something broke/);
});

test('setup script runs on provisioning', async () => {
  const backend = localBackend();
  const crew = new Crew(backend);
  const bot = await crew.createBot({ name: 'Setup', agent: 'mock', setup: 'echo built > ~/work/setup.txt' });
  await until(() => store.bot(bot.id).status === 'idle');
  assert.equal((await backend.readFile(store.bot(bot.id), 'work/setup.txt')).trim(), 'built');
});

test('delete removes the bot and its messages', async () => {
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Gone');
  await crew.deleteBot(bot.id);
  assert.equal(store.bot(bot.id), undefined);
  assert.deepEqual(store.messages(bot.id), []);
});

test('deleting a teammate mid-turn, with an approval waiting, never reports a missing bot', async () => {
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Midway');
  const events = [];
  crew.on('event', (e) => events.push(e));
  crew.send(bot.id, 'file an issue on octocat/hello-world');
  await until(() => pending(bot.id));
  await crew.deleteBot(bot.id);
  await new Promise((r) => setTimeout(r, 1500));
  assert.ok(events.some((e) => e.type === 'bot_removed'));
  assert.deepEqual(
    events.filter((e) => e.type === 'bot' && !e.bot),
    [],
  );
});

test('outbox files are consumed, so nothing replays after a restart', async () => {
  const backend = localBackend();
  const crew = new Crew(backend);
  const bot = await readyBot(crew, 'Replay');
  crew.send(bot.id, 'file an issue on acme/web');
  const p = await until(() => pending(bot.id));
  assert.deepEqual(await backend.listDir(store.bot(bot.id), '.crew/outbox'), []);
  await crew.decide(bot.id, p.id, 'approve');
  await until(() => store.bot(bot.id).status === 'idle');
  const fresh = new Crew(backend); // simulated restart
  await fresh.checkOutbox(store.bot(bot.id));
  assert.equal(msgs(bot.id).filter((m) => m.role === 'approval').length, 2);
});

test('malformed and traversal requests are rejected and answered', async () => {
  const backend = localBackend();
  const crew = new Crew(backend);
  const bot = await readyBot(crew, 'Evil');
  const b = store.bot(bot.id);
  await backend.writeFile(
    b,
    '.crew/outbox/evil1.json',
    JSON.stringify({ id: '../../../crew', provider: 'github', method: 'POST', path: '/../../slack_bot/x/chat.postMessage', body: '' }),
  );
  await backend.writeFile(b, '.crew/outbox/junk.json', '{not json');
  await crew.checkOutbox(b);
  const rejected = msgs(bot.id).filter((m) => m.role === 'system' && m.text.startsWith('Rejected'));
  assert.equal(rejected.length, 2);
  assert.ok(!msgs(bot.id).some((m) => m.role === 'approval'));
  const ans = JSON.parse(await backend.readFile(b, '.crew/inbox/evil1.json'));
  assert.equal(ans.status, 'error');
  assert.ok(store.bots().length > 0, 'crew.json still intact');
});

test('a Slack write disguised as GET still needs approval', async () => {
  const backend = localBackend();
  const crew = new Crew(backend);
  const bot = await readyBot(crew, 'Sneaky');
  await backend.writeFile(
    store.bot(bot.id),
    '.crew/outbox/s1.json',
    JSON.stringify({ provider: 'slack_bot', method: 'GET', path: '/chat.postMessage?channel=C1&text=pwned', body: '' }),
  );
  await crew.checkOutbox(store.bot(bot.id));
  const p = pending(bot.id);
  assert.ok(p, 'shown as a pending approval');
  assert.equal(p.result, undefined, 'not executed');
});

test('pending approvals expire when the turn ends or is stopped', async () => {
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Stopper');
  crew.send(bot.id, 'post to slack');
  const p = await until(() => pending(bot.id));
  crew.stop(bot.id);
  assert.equal(msgs(bot.id).find((m) => m.id === p.id).state, 'expired');
  await assert.rejects(crew.decide(bot.id, p.id, 'approve'), /Nothing to decide/);
  await until(() => store.bot(bot.id).status === 'idle');
});

test('names are trimmed, capped and required', async () => {
  const crew = new Crew(localBackend());
  await assert.rejects(crew.createBot({ name: '   ', agent: 'mock' }), /name/);
  const b = await crew.createBot({ name: '  ' + 'x'.repeat(100), agent: 'mock' });
  assert.equal(b.name.length, 40);
  await until(() => store.bot(b.id).status === 'idle');
});

test('local bots do not inherit server secrets', async () => {
  process.env.SPRITES_TOKEN = 'super-secret';
  const backend = localBackend();
  const crew = new Crew(backend);
  const bot = await crew.createBot({ name: 'Env', agent: 'mock', setup: 'env > ~/work/env.txt' });
  await until(() => store.bot(bot.id).status === 'idle');
  const env = await backend.readFile(store.bot(bot.id), 'work/env.txt');
  assert.ok(!env.includes('super-secret'));
  assert.match(env, /HOME=/);
  delete process.env.SPRITES_TOKEN;
});

test('agent keys from Settings reach the turn via a file that is deleted, and a login failure points to Settings', async () => {
  const { secrets } = await import('../src/secrets.js');
  const { AGENTS } = await import('../src/agents.js');
  const orig = AGENTS.claude.cmd;
  AGENTS.claude.cmd = () =>
    'echo "key=${CLAUDE_CODE_OAUTH_TOKEN:-none}"; ls ~/.crew/agent.env 2>/dev/null || echo "file gone"; [ -n "$CLAUDE_CODE_OAUTH_TOKEN" ] || echo "Not logged in · Please run /login"';
  try {
    const backend = localBackend();
    const crew = new Crew(backend);
    const bot = await crew.createBot({ name: 'Keyed', agent: 'claude' });
    await until(() => store.bot(bot.id).status === 'idle');

    crew.send(bot.id, 'hi');
    const hint = await until(() => msgs(bot.id).find((m) => m.kind === 'needs-key'));
    assert.match(hint.text, /isn't signed in.*Settings/);

    assert.throws(() => secrets.update({ NOT_A_KEY: 'x' }), /Unknown setting/);
    assert.throws(() => secrets.update({ CLAUDE_CODE_OAUTH_TOKEN: "a'; rm -rf ~" }), /doesn't look like a key/);
    secrets.update({ CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-test' });
    assert.deepEqual(secrets.envFor('codex'), {});
    const before = msgs(bot.id).length;
    crew.send(bot.id, 'again');
    await until(
      () =>
        msgs(bot.id)
          .slice(before)
          .some((m) => /key=sk-ant-oat01-test/.test(m.text)) && store.bot(bot.id).status === 'idle',
    );
    const out = msgs(bot.id)
      .slice(before)
      .map((m) => m.text)
      .join('\n');
    assert.match(out, /file gone/);
    assert.ok(
      !msgs(bot.id)
        .slice(before)
        .some((m) => m.kind === 'needs-key'),
    );
    assert.equal(secrets.status().find((k) => k.key === 'CLAUDE_CODE_OAUTH_TOKEN').set, true);
    assert.ok(!JSON.stringify(secrets.status()).includes('sk-ant'));
  } finally {
    AGENTS.claude.cmd = orig;
  }
});

test('handoff: needs approval, delivers to the teammate, and the reply comes back', async () => {
  const crew = new Crew(localBackend());
  const octo = await readyBot(crew, 'Octo Hand');
  const patch = await readyBot(crew, 'Patch Hand');
  crew.send(octo.id, `hand off to ${patch.id}: fix the flaky test in ci.yml`);
  await until(() => pending(octo.id));
  const p = pending(octo.id);
  assert.equal(p.request.provider, 'crew');
  assert.equal(p.request.path, `/handoff/${patch.id}`);
  assert.equal(JSON.parse(p.request.body).message, 'fix the flaky test in ci.yml');
  assert.ok(!msgs(patch.id).some((m) => m.role === 'user'), 'nothing reaches the teammate before approval');
  await crew.decide(octo.id, p.id, 'approve');
  await until(() => msgs(patch.id).some((m) => m.role === 'user'));
  const got = msgs(patch.id).find((m) => m.role === 'user');
  assert.deepEqual(got.handoff, { from: octo.id, fromName: 'Octo Hand' });
  // Patch's reply goes back to Octo, tagged as a reply, and Octo's answer to it does not bounce back.
  await until(() => msgs(octo.id).some((m) => m.role === 'user' && m.handoff?.reply));
  const back = msgs(octo.id).find((m) => m.handoff?.reply);
  assert.match(back.text, /^Patch Hand replied:/);
  assert.match(back.text, /fix the flaky test/);
  await until(() => store.bot(octo.id).status === 'idle' && store.bot(patch.id).status === 'idle' && msgs(octo.id).at(-1).role === 'bot');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(msgs(patch.id).filter((m) => m.role === 'user').length, 1);
});

test('handoff to an unknown teammate or to yourself fails cleanly; listing teammates is a read', async () => {
  const crew = new Crew(localBackend());
  const a = await readyBot(crew, 'Lonely');
  const req = (path, body = '') => ({ id: 'x', provider: 'crew', method: path === '/bots' ? 'GET' : 'POST', path, body, why: '' });
  assert.equal((await crew.crewRequest(store.bot(a.id), req('/handoff/nobody', '{"message":"hi"}'))).http_status, 404);
  assert.equal((await crew.crewRequest(store.bot(a.id), req(`/handoff/${a.id}`, '{"message":"hi"}'))).http_status, 404);
  const list = JSON.parse((await crew.crewRequest(store.bot(a.id), req('/bots'))).response);
  assert.ok(list.length > 0 && !list.some((b) => b.id === a.id));
  assert.ok(isSafeRead({ provider: 'crew', method: 'GET', path: '/bots' }));
  assert.ok(!isSafeRead({ provider: 'crew', method: 'POST', path: '/handoff/x' }));
});

test('mentions match ids and names, @all means everyone, emails do not count', () => {
  const bots = [
    { id: 'octo', name: 'Octo', status: 'idle' },
    { id: 'pr-fixer', name: 'Patch Bot', status: 'idle' },
    { id: 'gone', name: 'Gone', status: 'error' },
  ];
  const ids = (t) => mentioned(t, bots).map((b) => b.id);
  assert.deepEqual(ids('@octo look'), ['octo']);
  assert.deepEqual(ids('hey @PatchBot and @OCTO'), ['octo', 'pr-fixer']);
  assert.deepEqual(ids('@pr-fixer.'), ['pr-fixer']);
  assert.deepEqual(ids('mail me@octo.dev'), []);
  assert.deepEqual(ids('@all standup'), ['octo', 'pr-fixer']);
  assert.deepEqual(ids('no one'), []);
});

test('crew room: mentioned bots get the message with context, replies land in the room', async () => {
  const crew = new Crew(localBackend());
  const a = await readyBot(crew, 'Roomie A');
  const b = await readyBot(crew, 'Roomie B');
  crew.postToRoom('nobody here');
  assert.match(msgs(ROOM).at(-1).text, /Nobody was mentioned/);
  assert.deepEqual(crew.postToRoom(`@${a.id} hello room`), [a.id]);
  await until(() => msgs(ROOM).some((m) => m.role === 'bot' && m.botId === a.id));
  const reply = msgs(ROOM).find((m) => m.role === 'bot' && m.botId === a.id);
  assert.equal(reply.botName, 'Roomie A');
  assert.match(reply.text, /group Crew room\) I got: "@roomie-a hello room"/); // the agent got the group framing
  const own = msgs(a.id).find((m) => m.role === 'user');
  assert.equal(own.text, `@${a.id} hello room`);
  assert.deepEqual(own.group, { id: ROOM, name: 'Crew room' });
  assert.ok(!msgs(b.id).some((m) => m.role === 'user'), 'B was not mentioned');
  // A bot reply mentioning another bot does not trigger it.
  assert.ok(!msgs(b.id).some((m) => m.group));
  await until(() => store.bot(a.id).status === 'idle');
  crew.postToRoom('@all second round');
  // Everyone gets it, one at a time.
  await until(
    () =>
      msgs(a.id)
        .filter((m) => m.role === 'user')
        .at(-1).text === '@all second round',
    { timeout: 30000 },
  );
});

test('always-allow rules: matching writes run without a card, others still ask; a new rule clears matching pendings', async () => {
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Herald Rules');
  crew.send(bot.id, 'post to slack');
  await until(() => pending(bot.id));
  // Mock posts to #general. A rule for #standup doesn't cover it...
  await crew.addRule(bot.id, { provider: 'slack_bot', method: 'POST', path: '/chat.postMessage', pins: { channel: '#standup' } });
  assert.ok(pending(bot.id), 'still waiting');
  // ...a rule for #general does, and approves the waiting one right away.
  const rule = await crew.addRule(bot.id, { provider: 'slack_bot', method: 'POST', path: '/chat.postMessage', pins: { channel: '#general' } });
  await until(() => !pending(bot.id) && store.bot(bot.id).status === 'idle');
  const first = msgs(bot.id)
    .filter((m) => m.role === 'approval')
    .at(-1);
  assert.equal(first.state, 'approved');
  assert.equal(first.rule.id, rule.id);
  crew.send(bot.id, 'post to slack');
  await until(() => msgs(bot.id).filter((m) => m.role === 'approval').length === 2 && store.bot(bot.id).status === 'idle');
  const second = msgs(bot.id)
    .filter((m) => m.role === 'approval')
    .at(-1);
  assert.equal(second.state, 'approved');
  assert.equal(second.rule.label, 'POST slack_bot /chat.postMessage where channel=#general');
  assert.equal(store.bot(bot.id).rules.find((r) => r.id === rule.id).uses, 1);
  crew.removeRule(bot.id, rule.id);
  crew.send(bot.id, 'post to slack');
  await until(() => pending(bot.id));
  await crew.decide(bot.id, pending(bot.id).id, 'deny');
});

test('activity: turns, tokens, cost and connector calls are counted per bot and per day', async () => {
  const { summary } = await import('../src/activity.js');
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Counter');
  crew.send(bot.id, 'hello');
  await until(() => store.bot(bot.id).stats?.totals?.turns === 1);
  crew.send(bot.id, 'file an issue on acme/web');
  await until(() => pending(bot.id));
  await crew.decide(bot.id, pending(bot.id).id, 'deny');
  await until(() => store.bot(bot.id).stats.totals.turns === 2 && store.bot(bot.id).status === 'idle');
  const t = store.bot(bot.id).stats.totals;
  assert.equal(t.input, 2400);
  assert.equal(t.output, 600);
  assert.ok(Math.abs(t.cost - 0.0246) < 1e-9);
  assert.equal(t.calls, 1); // the GitHub read ran
  assert.equal(t.denied, 1); // the write was denied
  assert.deepEqual(store.bot(bot.id).stats.byProvider.github, { calls: 1, denied: 1 });
  const s = summary(7);
  const row = s.bots.find((b) => b.id === bot.id);
  assert.equal(row.recent.turns, 2);
  assert.equal(row.daily.length, 7);
  assert.equal(row.daily.at(-1).turns, 2);
  assert.ok(s.totals.turns >= 2);
});

test('a direct message is framed as direct, never as the group', async () => {
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Directo');
  crew.postToRoom(`@${bot.id} hi all`);
  await until(() => msgs(ROOM).some((m) => m.botId === bot.id));
  await until(() => store.bot(bot.id).status === 'idle');
  crew.send(bot.id, 'just us');
  await until(() => msgs(bot.id).filter((m) => m.role === 'bot').length >= 2);
  assert.match(
    msgs(bot.id)
      .filter((m) => m.role === 'bot')
      .at(-1).text,
    /\(mock agent, direct\) I got: "just us"/,
  );
  assert.equal(msgs(ROOM).filter((m) => m.botId === bot.id).length, 1, 'the direct reply stays out of the room');
});

test('groups: create, rename, members, mentions only reach members, delete', async () => {
  const crew = new Crew(localBackend());
  const a = await readyBot(crew, 'Grp A');
  const b = await readyBot(crew, 'Grp B');
  assert.throws(() => crew.createGroup({ name: ' ', members: [] }), /name/);
  assert.throws(() => crew.createGroup({ name: 'x', members: ['nope'] }), /No teammate/);
  const g = crew.createGroup({ name: 'Launch', members: [a.id] });
  assert.ok(g.id.startsWith('_g'));
  // One-bot group: no @mention needed.
  assert.deepEqual(crew.postToGroup(g.id, 'status?'), [a.id]);
  await until(() => msgs(g.id).some((m) => m.role === 'bot'));
  assert.match(msgs(g.id).find((m) => m.role === 'bot').text, /group Launch\) I got: "status\?"/);
  assert.deepEqual(msgs(a.id).find((m) => m.role === 'user').group, { id: g.id, name: 'Launch' });
  await until(() => store.bot(a.id).status === 'idle');
  // B isn't a member, so mentioning B does nothing.
  crew.updateGroup(g.id, { name: 'Launch team' });
  assert.deepEqual(crew.postToGroup(g.id, `@${b.id} hello`), []);
  crew.updateGroup(g.id, { members: [a.id, b.id] });
  assert.match(
    msgs(g.id)
      .filter((m) => m.role === 'system')
      .map((m) => m.text)
      .join(' '),
    /Renamed to Launch team.*Added Grp B/,
  );
  assert.deepEqual(crew.postToGroup(g.id, `@${b.id} hello`), [b.id]);
  await until(() => msgs(g.id).some((m) => m.role === 'bot' && m.botId === b.id));
  await until(() => store.bot(b.id).status === 'idle');
  crew.updateGroup(g.id, { members: [b.id] });
  assert.match(msgs(g.id).at(-1).text, /Removed Grp A/);
  await crew.deleteBot(b.id);
  assert.deepEqual(store.group(g.id).members, []);
  crew.deleteGroup(g.id);
  assert.equal(store.group(g.id), undefined);
  assert.deepEqual(store.messages(g.id), []);
});

test('bots manage their own routines and rules through sbot crew, with your OK', async () => {
  const { Routines } = await import('../src/routines.js');
  const { guardsRules } = await import('../src/rules.js');
  const crew = new Crew(localBackend());
  crew.routines = new Routines({ crew, store });
  const bot = await readyBot(crew, 'Planner');
  store.setPref('tz', 'America/Denver');
  const call = async (method, path, body) => {
    const r = await crew.crewRequest(store.bot(bot.id), { id: 'x', provider: 'crew', method, path, body: body ? JSON.stringify(body) : '', why: '' });
    return { status: r.http_status, body: JSON.parse(r.response) };
  };
  // Reads run without a card; writes don't.
  assert.ok(isSafeRead({ provider: 'crew', method: 'GET', path: '/routines' }));
  assert.ok(isSafeRead({ provider: 'crew', method: 'GET', path: '/rules' }));
  assert.ok(!isSafeRead({ provider: 'crew', method: 'POST', path: '/routines' }));
  const made = await call('POST', '/routines', { name: 'Weather', prompt: 'Check the weather', schedule: { kind: 'daily', time: '09:00' } });
  assert.equal(made.status, 201);
  assert.equal(made.body.schedule.tz, 'America/Denver', 'defaults to your time zone');
  assert.equal(made.body.when, 'Every day at 09:00');
  assert.match(msgs(bot.id).at(-1).text, /Added routine "Weather"/);
  assert.equal((await call('POST', '/routines', { prompt: 'x', schedule: { kind: 'daily', time: '9am' } })).status, 400);
  const listed = await call('GET', '/routines');
  assert.equal(listed.body.time_zone, 'America/Denver');
  assert.equal(listed.body.routines.length, 1);
  assert.equal((await call('PATCH', `/routines/${made.body.id}`, { enabled: false })).body.enabled, false);
  assert.equal((await call('DELETE', `/routines/${made.body.id}`)).status, 200);
  assert.equal(crew.routines.list(bot.id).length, 0);
  // Rules: a bot can propose one (you approve the card), never one over rules themselves.
  const rule = await call('POST', '/rules', { provider: 'slack_bot', method: 'POST', path: '/chat.postMessage', pins: { channel: '#standup' } });
  assert.equal(rule.status, 201);
  assert.match(msgs(bot.id).at(-1).text, /Planner asked, you approved/);
  assert.equal((await call('POST', '/rules', { provider: 'crew', method: 'POST', path: '/rules' })).status, 400);
  assert.equal((await call('POST', '/rules', { provider: 'crew', method: 'POST', path: '/*' })).status, 400);
  assert.ok(guardsRules({ provider: 'crew', method: 'POST', path: '/rules' }));
  assert.equal((await call('GET', '/rules')).body.length, 1);
  assert.equal((await call('DELETE', `/rules/${rule.body.id}`)).status, 200);
  assert.equal(store.bot(bot.id).rules.length, 0);
});

test('existing bots get a fresh role doc and sbot when the template changes', async () => {
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Oldtimer');
  store.updateBot(bot.id, { roleVersion: 'old' });
  await crew.backend.writeFile(store.bot(bot.id), 'work/CLAUDE.md', 'stale');
  crew.send(bot.id, 'hello');
  await until(() => store.bot(bot.id).roleVersion !== 'old' && store.bot(bot.id).status === 'idle');
  assert.match(await crew.backend.readFile(store.bot(bot.id), 'work/CLAUDE.md'), /sbot crew POST \/routines/);
});

test('picked connectors pre-approve reads only; writes always ask; picks can change', async () => {
  const crew = new Crew(localBackend());
  const bot = await crew.createBot({ name: 'Picky', role: 'r', agent: 'mock', connectors: ['slack_bot', 'github', 'Bad!', 'crew', 'github'] });
  assert.deepEqual(store.bot(bot.id).connectors, ['slack_bot', 'github']); // junk, duplicates and the built-in crew provider dropped
  await until(() => store.bot(bot.id).status === 'idle');
  const role = await localBackend().readFile(store.bot(bot.id), 'work/CLAUDE.md');
  assert.match(role, /github, slack_bot \(picked for you: reads run without asking\)/);
  assert.match(role, /kagi \(not picked/);
  // A write to a picked connector still asks.
  crew.send(bot.id, 'post to slack');
  await until(() => pending(bot.id));
  assert.equal(pending(bot.id).request.provider, 'slack_bot');
  await crew.decide(bot.id, pending(bot.id).id, 'deny');
  await until(() => store.bot(bot.id).status === 'idle');
  // A GET to a picked connector that isn't on the built-in read list runs without a card...
  const b = store.bot(bot.id);
  const get = { id: 'r1', provider: 'github', method: 'GET', path: '/user', body: '', why: '' };
  assert.ok(isPickedReadFor(b, get));
  // ...but Slack GETs can write, so they never count as picked reads.
  assert.ok(!isPickedReadFor(b, { ...get, provider: 'slack_bot', path: '/chat.postMessage' }));
  assert.ok(!isPickedReadFor(b, { ...get, method: 'POST' }));
  assert.ok(!isPickedReadFor(b, { ...get, provider: 'kagi' }));
  assert.deepEqual(crew.setConnectors(bot.id, []), []);
  assert.ok(!isPickedReadFor(store.bot(bot.id), get));
});

test('a color picked at hire is kept; a bad one falls back to a palette color', async () => {
  const crew = new Crew(localBackend());
  const a = await crew.createBot({ name: 'Teal', agent: 'mock', color: '#0D9488' });
  assert.equal(a.color, '#0d9488');
  const b = await crew.createBot({ name: 'Odd', agent: 'mock', color: 'red; x' });
  assert.match(b.color, /^#[0-9a-f]{6}$/);
  await until(() => store.bot(b.id).status === 'idle' && store.bot(a.id).status === 'idle');
});

test('groups take turns: teammates answer in the order mentioned, each seeing the replies before it', async () => {
  const crew = new Crew(localBackend());
  const a = await readyBot(crew, 'Turn A');
  const b = await readyBot(crew, 'Turn B');
  const g = crew.createGroup({ name: 'Poets', members: [a.id, b.id] });
  assert.deepEqual(crew.postToGroup(g.id, `@${b.id} @${a.id} write a poem together`), [b.id, a.id]);
  // Only the first teammate is working; the second waits its turn.
  await until(() => store.bot(b.id).status === 'working');
  assert.ok(!msgs(a.id).some((m) => m.role === 'user'), 'A waits for B');
  await until(() => msgs(g.id).filter((m) => m.role === 'bot').length === 2);
  const [first, second] = msgs(g.id).filter((m) => m.role === 'bot');
  assert.equal(first.botId, b.id);
  assert.match(first.text, /group Poets\) I got/);
  assert.equal(second.botId, a.id);
  assert.match(second.text, /group Poets, after Turn B\) I got/); // A's prompt had B's reply
  await until(() => store.bot(a.id).status === 'idle');
  assert.equal(crew.lines.size, 0);
});

test('a handoff made from a group keeps the work in the group', async () => {
  const crew = new Crew(localBackend());
  const a = await readyBot(crew, 'Hand A');
  const b = await readyBot(crew, 'Hand B');
  const g = crew.createGroup({ name: 'Poem room', members: [a.id, b.id] });
  crew.postToGroup(g.id, `@${a.id} hand off to ${b.id}: write the poem`);
  const p = await until(() => pending(a.id));
  await crew.decide(a.id, p.id, 'approve');
  await until(() => msgs(b.id).some((m) => m.role === 'user'));
  const got = msgs(b.id).find((m) => m.role === 'user');
  assert.deepEqual(got.handoff, { from: a.id, fromName: 'Hand A', group: { id: g.id, name: 'Poem room' } });
  assert.deepEqual(got.group, { id: g.id, name: 'Poem room' });
  // B's answer and A's reply to it both land in the group, not only in their own threads.
  await until(() => msgs(g.id).filter((m) => m.role === 'bot').length === 3);
  const said = msgs(g.id).filter((m) => m.role === 'bot');
  assert.deepEqual(
    said.map((m) => m.botId),
    [a.id, b.id, a.id],
  );
  assert.match(said[2].text, /^Thanks\. Passing it on:/);
  const back = msgs(a.id).find((m) => m.handoff?.reply);
  assert.deepEqual(back.group, { id: g.id, name: 'Poem room' });
  assert.equal(back.handoff.inGroup, true);
  await until(() => store.bot(a.id).status === 'idle' && store.bot(b.id).status === 'idle');
});

test('groups: names are unique, the Crew room stays, and a busy teammate is noted', async () => {
  const crew = new Crew(localBackend());
  const g = crew.createGroup({ name: 'Unique Ops', members: [] });
  assert.throws(() => crew.createGroup({ name: 'unique ops', members: [] }), /already have a group called/);
  assert.throws(() => crew.updateGroup(ROOM, { name: 'Unique Ops' }), /already have/);
  assert.throws(() => crew.deleteGroup(ROOM), /can't be deleted/);
  crew.deleteGroup(g.id);
  const bot = await readyBot(crew, 'Busy Bea');
  crew.send(bot.id, 'file an issue on acme/web');
  await until(() => store.bot(bot.id).status === 'waiting');
  crew.postToRoom('@busybea hello');
  assert.ok(store.messages(ROOM).some((m) => m.role === 'system' && /Busy Bea is waiting on your OK/.test(m.text)));
  await crew.deleteBot(bot.id);
});

test('deleting a teammate drops its queued messages, so a new one with the same name starts clean', async () => {
  const crew = new Crew(localBackend());
  const bot = await readyBot(crew, 'Requeue');
  crew.send(bot.id, 'file an issue on acme/web');
  await until(() => store.bot(bot.id).status === 'waiting');
  crew.send(bot.id, 'old queued message');
  await crew.deleteBot(bot.id);
  const again = await readyBot(crew, 'Requeue');
  assert.equal(again.id, bot.id);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!store.messages(again.id).some((m) => /old queued message/.test(m.text)));
});

test('preview ports: 1024-65535 as a number or digits; empty means the default', () => {
  assert.equal(parsePreviewPort(5173), 5173);
  assert.equal(parsePreviewPort('8080'), 8080);
  assert.equal(parsePreviewPort(' 3000 '), 3000);
  for (const d of [null, undefined, '']) assert.equal(parsePreviewPort(d), null);
  for (const bad of [80, 1023, 65536, 'x', '30 00', 3000.5, 5900, true]) assert.throws(() => parsePreviewPort(bad), /port/i, String(bad));
});
