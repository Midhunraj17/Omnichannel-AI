import test from 'node:test';
import assert from 'node:assert/strict';
import { titleCase, initials, slaState } from '../src/lib/format.js';

test('titleCase formats enum-like values', () => {
  assert.equal(titleCase('in_progress'), 'In Progress');
});

test('initials returns up to two initials', () => {
  assert.equal(initials('Support Agent'), 'SA');
});

test('slaState identifies breached flags', () => {
  assert.equal(slaState({ first_response_breached: true }), 'breached');
});

test('slaState handles tickets without SLA timestamps', () => {
  assert.equal(slaState({}), '—');
});
