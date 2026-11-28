import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLine, AGENTS } from '../src/agents.js';

test('claude stream-json: text and tool_use blocks', () => {
  const line = JSON.stringify({ type: 'assistant', message: { content: [
    { type: 'text', text: 'Hi' },
    { type: 'tool_use', name: 'Bash', input: { command: 'ls' } },
    { type: 'tool_use', name: 'Edit', input: { file_path: '/a.js' } },
  ] } });
  assert.deepEqual(parseLine(line), [
    { kind: 'text', text: 'Hi' },
    { kind: 'tool', text: '$ ls' },
    { kind: 'tool', text: 'Edit /a.js' },
  ]);
});

test('claude result and error result', () => {
  assert.deepEqual(parseLine('{"type":"result","result":"ok"}'), [{ kind: 'done', text: 'ok', error: undefined }]);
  assert.equal(parseLine('{"type":"result","result":"boom","is_error":true}')[0].error, true);
});

test('codex exec --json items', () => {
  assert.deepEqual(parseLine('{"type":"item.completed","item":{"type":"agent_message","text":"Done"}}'), [{ kind: 'text', text: 'Done' }]);
  assert.deepEqual(parseLine('{"type":"item.completed","item":{"type":"command_execution","command":"npm test"}}'), [{ kind: 'tool', text: '$ npm test' }]);
});

test('non-JSON lines are raw, blanks and unknown JSON are dropped', () => {
  assert.deepEqual(parseLine('plain output'), [{ kind: 'raw', text: 'plain output' }]);
  assert.deepEqual(parseLine('   '), []);
  assert.deepEqual(parseLine('{"type":"system","subtype":"init"}'), []);
  assert.deepEqual(parseLine('{"type":"assistant","message":{"content":[{"type":"text","text":"  "}]}}'), []);
});

test('claude continues the session only after the first turn', () => {
  assert.ok(!AGENTS.claude.cmd({ turns: 0 }).includes('--continue'));
  assert.ok(AGENTS.claude.cmd({ turns: 1 }).includes('--continue'));
  for (const a of Object.values(AGENTS)) assert.ok(a.cmd({ turns: 0 }).includes('~/.crew/prompt.txt'));
});
