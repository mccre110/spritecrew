import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRule, ruleMatches, newRule } from '../src/rules.js';

const req = (o) => ({ provider: 'slack_bot', method: 'POST', path: '/chat.postMessage', body: '{"channel":"#standup","text":"hi"}', ...o });

test('a pinned rule matches only its channel', () => {
  const r = newRule({ provider: 'slack_bot', method: 'POST', path: '/chat.postMessage', pins: { channel: '#standup' } });
  assert.equal(r.label, 'POST slack_bot /chat.postMessage where channel=#standup');
  assert.ok(ruleMatches(r, req()));
  assert.ok(!ruleMatches(r, req({ body: '{"channel":"#general","text":"hi"}' })));
  assert.ok(!ruleMatches(r, req({ body: '{"text":"hi"}' })));
  assert.ok(!ruleMatches(r, req({ body: '[1]' })));
  assert.ok(!ruleMatches(r, req({ method: 'GET' })));
  assert.ok(!ruleMatches(r, req({ provider: 'github' })));
  assert.ok(!ruleMatches(r, req({ path: '/chat.delete' })));
});

test('wildcards: * is one segment, ** is the rest, lengths must line up', () => {
  const one = newRule({ provider: 'github', method: 'POST', path: '/repos/acme/*/issues' });
  const gh = (path) => ({ provider: 'github', method: 'POST', path, body: '{}' });
  assert.ok(ruleMatches(one, gh('/repos/acme/web/issues')));
  assert.ok(ruleMatches(one, gh('/repos/acme/web/issues?x=1')));
  assert.ok(!ruleMatches(one, gh('/repos/evil/web/issues')));
  assert.ok(!ruleMatches(one, gh('/repos/acme/web/issues/1/comments')));
  assert.ok(!ruleMatches(one, gh('/repos/acme/issues')));
  const rest = newRule({ provider: 'github', method: 'POST', path: '/repos/acme/web/**' });
  assert.ok(ruleMatches(rest, gh('/repos/acme/web/issues/1/comments')));
  assert.ok(!ruleMatches(rest, gh('/repos/acme/web')));
});

test('rules that are too broad or malformed are refused', () => {
  const bad = (o) => assert.throws(() => normalizeRule({ provider: 'github', method: 'POST', path: '/x', ...o }));
  bad({ path: '/*' });
  bad({ path: '/**' });
  bad({ path: '/*/*' });
  bad({ path: 'nope' });
  bad({ path: '/a/../b' });
  bad({ path: '/a/**/b' });
  bad({ path: '/a/b c' });
  bad({ method: 'TRACE' });
  bad({ provider: 'Bad!' });
  bad({ pins: { channel: { $ne: 1 } } });
  bad({ pins: { 'a.b': 'x' } });
  assert.equal(normalizeRule({ provider: 'github', method: 'post', path: '/a?b=1' }).path, '/a');
});
