import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import {
  CUES, envelope, playScanSound, primeScanSounds, setAudioContextFactoryForTests,
} from './scanSounds.js';

// A fake AudioContext that records every note it is asked to play.
function fakeContext({ state = 'running' } = {}) {
  const c = {
    state,
    currentTime: 5,
    destination: { name: 'speakers' },
    resumed: 0,
    notes: [],
    resume() { c.resumed += 1; c.state = 'running'; return Promise.resolve(); },
    createGain() {
      const ramps = [];
      return {
        gain: {
          value: 1,
          setValueAtTime: (v, t) => ramps.push(['set', v, t]),
          exponentialRampToValueAtTime: (v, t) => ramps.push(['ramp', v, t]),
        },
        ramps,
        connect() {},
      };
    },
    createOscillator() {
      const note = { type: null, freq: null, start: null, stop: null };
      c.notes.push(note);
      return {
        set type(t) { note.type = t; },
        frequency: { setValueAtTime: (f) => { note.freq = f; } },
        connect() {},
        start: (t) => { note.start = t; },
        stop: (t) => { note.stop = t; },
      };
    },
  };
  return c;
}

let ctx;
let made;
beforeEach(() => {
  made = 0;
  ctx = fakeContext();
  setAudioContextFactoryForTests(() => { made += 1; return ctx; });
});

test('a staged scan plays the bright two-note ding', () => {
  assert.equal(playScanSound('ok'), true);
  assert.deepEqual(ctx.notes.map((n) => n.freq), [1046.5, 1568]);
  assert.ok(ctx.notes.every((n) => n.type === 'sine'));
  assert.ok(ctx.notes[1].start > ctx.notes[0].start, 'second note comes after the first');
  assert.ok(ctx.notes.every((n) => n.start >= ctx.currentTime && n.stop > n.start));
});

test('a failed scan plays a low buzz, clearly unlike the ding', () => {
  assert.equal(playScanSound('error'), true);
  assert.deepEqual(ctx.notes.map((n) => n.freq), [185, 139]);
  assert.ok(ctx.notes.every((n) => n.type === 'square'));
  const highestError = Math.max(...CUES.error.notes.map(([f]) => f));
  const lowestOk = Math.min(...CUES.ok.notes.map(([f]) => f));
  assert.ok(lowestOk > highestError * 4, 'more than two octaves apart');
});

test('both cues are short enough to keep up with a scanner', () => {
  for (const cue of Object.values(CUES)) {
    const end = Math.max(...cue.notes.map(([, at, len]) => at + len));
    assert.ok(end <= 0.5, `cue lasts ${end}s`);
  }
});

test('one audio context is reused across scans', () => {
  playScanSound('ok');
  playScanSound('error');
  playScanSound('ok');
  assert.equal(made, 1);
  assert.equal(ctx.notes.length, 6);
});

test('priming wakes a context the browser started suspended', () => {
  ctx = fakeContext({ state: 'suspended' });
  assert.equal(primeScanSounds(), true);
  assert.equal(ctx.resumed, 1);
  assert.equal(ctx.state, 'running');
  primeScanSounds();
  assert.equal(ctx.resumed, 1, 'no resume once it is running');
});

test('cues are loud but never clip', () => {
  assert.ok(CUES.ok.level >= 0.7 && CUES.ok.level <= 1);
  assert.ok(CUES.error.level >= 0.3 && CUES.error.level <= 1);
  for (const len of [0.1, 0.2, 0.24]) {
    const env = envelope(len);
    assert.ok(env.every(([g]) => g > 0 && g <= 1), 'exponential ramps need 0 < gain <= 1');
    assert.deepEqual(env.map(([, t]) => t), [...env.map(([, t]) => t)].sort((a, b) => a - b));
    assert.equal(env.at(-1)[1], len, 'silent by the end of the note');
    // Still at 40% volume 60% of the way through: it holds, not just blips.
    assert.deepEqual(env[2], [0.4, len * 0.6]);
  }
});

test('an unknown cue plays nothing', () => {
  assert.equal(playScanSound('maybe'), false);
  assert.equal(ctx.notes.length, 0);
});

test('a browser without Web Audio stays quiet instead of throwing', () => {
  setAudioContextFactoryForTests(() => null);
  assert.equal(primeScanSounds(), false);
  assert.equal(playScanSound('ok'), false);
  setAudioContextFactoryForTests(() => { throw new Error('blocked'); });
  assert.equal(playScanSound('error'), false);
});

test('an audio error mid-cue is swallowed', () => {
  ctx.createOscillator = () => { throw new Error('device lost'); };
  assert.equal(playScanSound('ok'), false);
});
