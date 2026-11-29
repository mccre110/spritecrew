#!/usr/bin/env node
// A stand-in "coding agent" for local mock mode. It speaks the same
// stream-json lines as `claude -p --output-format stream-json`, and it
// really calls `sbot`, so the approval flow is exercised end to end.
import { spawnSync, spawn } from 'node:child_process';
import { readFileSync, appendFileSync, existsSync } from 'node:fs';

const full = readFileSync(process.argv[2], 'utf8');
// Prompts open with where the message came from, then "Message:". The mock acts on the message at the end.
const group = /^\[Group chat "([^"]*)"\]/.exec(full)?.[1];
// In a group, teammates answer in turn; say whose replies this one saw.
const after = /Teammates answer one at a time\. (.+?) already answered this message/.exec(full)?.[1];
const source = /^\[([^\]]+)\]/.exec(full)?.[1] || '';
const prompt = full.includes('\n\nMessage:\n\n') ? full.split('\n\nMessage:\n\n').at(-1) : full;
const emit = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const say = (text) => emit({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const tool = (command) => emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sbot = (args) => {
  tool('sbot ' + args.map((a) => (/\s|"/.test(a) ? `'${a}'` : a)).join(' '));
  const r = spawnSync('sbot', args, { encoding: 'utf8' });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    /* not JSON */
  }
  return { code: r.status, out: (r.stdout || '').trim(), json };
};

await sleep(400);
const p = prompt.toLowerCase();
const repo = (prompt.match(/([\w.-]+\/[\w.-]+)/) || [])[1] || 'octocat/hello-world';
if (/^[^\n]{1,60} replied:/.test(prompt)) {
  say(`Thanks. Passing it on: ${prompt.split('\n').filter(Boolean).slice(1).join(' ').slice(0, 300)}`);
} else if (p.includes('issue')) {
  say(`Looking at open issues on ${repo} first.`);
  sbot(['github', 'GET', `/repos/${repo}/issues?state=open`]);
  await sleep(300);
  say('Drafted an issue. Asking you before I file it.');
  const r = sbot([
    'github',
    'POST',
    `/repos/${repo}/issues`,
    JSON.stringify({ title: 'Flaky test in CI', body: 'Filed by a Spritecrew bot.' }),
    '--why',
    `Open a new issue on ${repo}`,
  ]);
  say(r.code === 0 ? `Filed it: ${r.json?.html_url || 'done'}` : `Didn't file it. ${r.out}`);
} else if (p.includes('research') || p.includes('search')) {
  const q = prompt.replace(/^.*?(research|search)( for)?/i, '').trim() || 'fly.io sprites';
  const r = sbot(['kagi', 'POST', '/search', JSON.stringify({ query: q, limit: 3, format: 'json', workflow: 'search' })]);
  say(r.code === 0 ? `Here's what Kagi found for "${q}". (mock results)` : `Search failed. ${r.out}`);
} else if (/\b(serve|preview)\b/i.test(prompt)) {
  // Start a tiny page on $PORT in the background (it exits on its own after 10 minutes).
  const port = process.env.PORT || '8080';
  const page = `<!doctype html><title>Mock app</title><body style="font-family:system-ui;background:#fff8e7;padding:40px"><h1>Hello from the mock agent</h1><p>Served on port ${port}.</p></body>`;
  tool(`nohup node -e '<tiny http server>' &  # port ${port}`);
  spawn(
    process.execPath,
    [
      '-e',
      `require('http').createServer((q,s)=>{s.setHeader('content-type','text/html');s.end(${JSON.stringify(page)})}).on('error',()=>process.exit(0)).listen(${port},'0.0.0.0');setTimeout(()=>process.exit(0),600000)`,
    ],
    { detached: true, stdio: 'ignore' },
  ).unref();
  await sleep(300);
  say(`Serving a page on port ${port}. Open the Preview tab to see it.`);
} else if (/^\s*(@[\w-]+\s+)?hand ?off to /i.test(prompt)) {
  const [, to, msg] = prompt.match(/^\s*(?:@[\w-]+\s+)?hand ?off to ([\w-]+):?\s*([\s\S]*)/i);
  const r = sbot(['handoff', to.toLowerCase(), msg.trim() || 'Please take a look.', '--why', `Ask ${to} to take this`]);
  say(r.code === 0 ? `Handed it to ${to}. I'll pass on the reply.` : `Couldn't hand off. ${r.out}`);
} else if (/^\s*remember\b/i.test(prompt)) {
  // Real agents keep notes in ~/work/MEMORY.md (see ROLE_TEMPLATE.md); the mock does too.
  const fact = prompt.replace(/^\s*remember( that)?/i, '').trim();
  appendFileSync('MEMORY.md', `- ${fact}\n`);
  say(`Noted in MEMORY.md: ${fact}`);
} else if (p.includes('what do you remember')) {
  const notes = existsSync('MEMORY.md')
    ? readFileSync('MEMORY.md', 'utf8')
        .split('\n')
        .filter((l) => l.startsWith('- '))
    : [];
  say(notes.length ? `From my memory: ${notes.map((l) => l.slice(2)).join('; ')}` : 'My memory is empty.');
} else if (/every day at (\d{2}:\d{2})/i.test(prompt)) {
  // Recurring work becomes a Spritecrew routine (with the human's OK), not an in-session timer.
  const time = prompt.match(/every day at (\d{2}:\d{2})/i)[1];
  const task =
    prompt
      .replace(/every day at \d{2}:\d{2}/i, '')
      .replace(/^[\s,]*(please|can you)?\s*/i, '')
      .trim() || 'Check in';
  const r = sbot([
    'crew',
    'POST',
    '/routines',
    JSON.stringify({ name: task.slice(0, 40), prompt: task, schedule: { kind: 'daily', time } }),
    '--why',
    `Do "${task.slice(0, 60)}" every day at ${time}`,
  ]);
  say(
    r.code === 0
      ? `Done. **${r.json?.name}** runs ${r.json?.when?.toLowerCase()} (${r.json?.schedule?.tz}). You'll find it under ⚙ › Routines.`
      : `I didn't add the routine. ${r.out}`,
  );
} else if (p.includes('markdown')) {
  // A reply with the formatting real agents use, so the chat's rendering can be checked.
  tool('ToolSearch-like lookup');
  emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'WebSearch', input: { query: 'denver weather' } }] } });
  say(
    "Partly. Here's how it would work:\n\n- **Scheduling:** a routine in the app, every day at 9am.\n- **Weather:** searched through `kagi`.\n  - falls back to *any* forecast page\n\n1. First step\n2. Second step\n\n```\nsbot crew GET /routines\n```\n\nShould I go ahead?",
  );
} else if (p.includes('slack')) {
  const r = sbot([
    'slack_bot',
    'POST',
    '/chat.postMessage',
    JSON.stringify({ channel: '#general', text: 'Hello from a Spritecrew bot' }),
    '--why',
    'Post a hello in #general',
  ]);
  say(r.code === 0 ? 'Posted to #general.' : `Didn't post. ${r.out}`);
} else {
  say(
    `(mock agent${group ? `, group ${group}` : source === 'Direct message' ? ', direct' : ''}${after ? `, after ${after}` : ''}) I got: "${prompt.trim().slice(0, 200)}". Ask me to "file an issue on owner/repo" or "post to slack" to see an approval.`,
  );
}
// Made-up usage so the Activity view has numbers in local mode.
emit({ type: 'result', subtype: 'success', result: 'done', total_cost_usd: 0.0123, usage: { input_tokens: 1200, output_tokens: 300 } });
