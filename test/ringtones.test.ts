// The ringtone list, and the sound files behind it.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  callChannelId,
  channelSound,
  DEFAULT_RINGTONE,
  isRingtone,
  PHONE_RINGTONE_URI,
  RINGTONES,
  RINGTONE_IDS,
  ringtoneLabel,
} from '../src/ringtones';

const ROOT = join(__dirname, '..');

test('every ringtone has a unique id, a label and a note, and the default is in the list', () => {
  assert.equal(new Set(RINGTONE_IDS).size, RINGTONES.length);
  for (const r of RINGTONES) {
    assert.ok(r.label.length > 0 && r.note.length > 0, r.id);
  }
  assert.ok(isRingtone(DEFAULT_RINGTONE));
  assert.equal(isRingtone('siren'), false);
  assert.equal(isRingtone(3), false);
  assert.equal(ringtoneLabel('phone'), "My phone's ringtone");
});

test('each ringtone has its own notification channel, and the original keeps the id it always had', () => {
  const ids = RINGTONE_IDS.map(callChannelId);
  assert.equal(new Set(ids).size, ids.length, 'channel ids are unique');
  assert.equal(callChannelId('line'), 'line-calls-v1', 'existing installs keep their channel');
  assert.equal(callChannelId('brass'), 'line-calls-brass-v1');
});

test('the lock-screen sound is a file name in res/raw, or the address of the phone ringtone', () => {
  assert.equal(channelSound('phone'), PHONE_RINGTONE_URI);
  assert.equal(PHONE_RINGTONE_URI, 'content://settings/system/ringtone');
  assert.equal(channelSound('line'), 'ringtone');
  for (const id of RINGTONE_IDS.filter((i) => i !== 'phone' && i !== 'line')) {
    const name = channelSound(id);
    // Android resource names: lower case letters, digits and underscores only.
    assert.match(name, /^[a-z0-9_]+$/, id);
  }
});

function wavInfo(file: string) {
  const b = readFileSync(file);
  assert.equal(b.toString('ascii', 0, 4), 'RIFF', file);
  assert.equal(b.toString('ascii', 8, 12), 'WAVE', file);
  const channels = b.readUInt16LE(22);
  const rate = b.readUInt32LE(24);
  const bits = b.readUInt16LE(34);
  const dataAt = b.indexOf('data', 12, 'ascii');
  const bytes = b.readUInt32LE(dataAt + 4);
  const samples = new Int16Array(b.buffer.slice(b.byteOffset + dataAt + 8, b.byteOffset + dataAt + 8 + bytes));
  return { channels, rate, bits, seconds: bytes / (rate * channels * (bits / 8)), samples };
}

test('every bundled tone is a real, loop-friendly sound file the plugin can copy into the app', () => {
  const dir = join(ROOT, 'assets', 'sounds', 'ringtones');
  const files = readdirSync(dir).filter((f) => f.endsWith('.wav'));
  const bundled = RINGTONE_IDS.filter((i) => i !== 'phone' && i !== 'line');
  assert.deepEqual(files.sort(), bundled.map((i) => `tone_${i}.wav`).sort(), 'one file per bundled tone, nothing extra');

  for (const f of files) {
    assert.match(f, /^[a-z0-9_]+\.wav$/, 'a valid Android resource name');
    const w = wavInfo(join(dir, f));
    assert.equal(w.channels, 1, f);
    assert.equal(w.bits, 16, f);
    assert.ok(w.seconds >= 3 && w.seconds <= 5, `${f} is ${w.seconds.toFixed(1)} s`);
    const peak = Math.max(...Array.from(w.samples, Math.abs)) / 32768;
    assert.ok(peak > 0.4 && peak < 0.8, `${f} peak ${peak.toFixed(2)}`);
    // Ends in silence, so the sound repeats cleanly while a call rings.
    const tail = w.samples.slice(-Math.floor(w.rate * 0.4));
    assert.ok(Math.max(...Array.from(tail, Math.abs)) < 64, `${f} ends in silence`);
  }
  // The original ring is still there too.
  assert.ok(readFileSync(join(ROOT, 'assets', 'sounds', 'ringtone.wav')).length > 1000);
});
