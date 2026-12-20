import assert from 'node:assert/strict';
import test from 'node:test';

import { inviteLink, parseInvite } from '../src/invite';
import { QUIET_ZONE, qrMatrix, qrRuns } from '../src/qr';

test('an invite link is the server address plus the username', () => {
  assert.equal(inviteLink('https://call.projectline.name.ng', 'Daniel'), 'https://call.projectline.name.ng/u/Daniel');
  assert.equal(inviteLink('https://call.projectline.name.ng/', 'Daniel'), 'https://call.projectline.name.ng/u/Daniel');
});

test('both kinds of invite give back the username', () => {
  assert.equal(parseInvite('https://call.projectline.name.ng/u/Moses'), 'Moses');
  assert.equal(parseInvite('https://call.projectline.name.ng/u/Moses/'), 'Moses');
  assert.equal(parseInvite('https://line-wsrd.onrender.com/u/Moses?utm=x'), 'Moses');
  assert.equal(parseInvite('projectline://add/Moses'), 'Moses');
  assert.equal(parseInvite('  projectline://add/john_doe-2  '), 'john_doe-2');
});

test('anything else is ignored', () => {
  for (const bad of [
    null,
    undefined,
    '',
    'projectline://add/',
    'projectline://add/ab', // too short for a username
    'projectline://add/' + 'a'.repeat(25), // too long
    'projectline://add/bad name',
    'projectline://add/../etc',
    'projectline://call/Moses',
    'https://call.projectline.name.ng/u/',
    'https://call.projectline.name.ng/u/Mo ses',
    'https://call.projectline.name.ng/x/Moses',
    'javascript:alert(1)',
    'ftp://call.projectline.name.ng/u/Moses',
  ]) {
    assert.equal(parseInvite(bad as string), null, String(bad));
  }
});

test('the QR layout covers exactly the dark squares, with no overlaps', () => {
  const link = 'https://call.projectline.name.ng/u/Daniel';
  const m = qrMatrix(link);
  assert.ok(m.length >= 21 && m.length <= 41, `size ${m.length}`);
  assert.ok(m.every((row) => row.length === m.length), 'square');
  // The three finder squares are always there: top left, top right, bottom left corners are dark.
  assert.equal(m[0][0], true);
  assert.equal(m[0][m.length - 1], true);
  assert.equal(m[m.length - 1][0], true);
  const rebuilt = m.map((row) => row.map(() => false));
  for (const run of qrRuns(m)) {
    for (let c = run.col; c < run.col + run.len; c++) {
      assert.equal(rebuilt[run.row][c], false, 'overlap');
      rebuilt[run.row][c] = true;
    }
  }
  assert.deepEqual(rebuilt, m);
  assert.equal(QUIET_ZONE, 4);
});

test('a different name gives a different code', () => {
  assert.notDeepEqual(qrMatrix('https://x.ng/u/Daniel'), qrMatrix('https://x.ng/u/Moses'));
});
