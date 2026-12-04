// Scan cues for Quick add, made with Web Audio (no sound files to load): a
// bright two-note ding when a scan staged the plant, a low double buzz when it
// didn't, so whoever is scanning a stack of plants knows without looking.

// One note per entry: [frequency Hz, starts at s, lasts s]. Levels are near
// the top of the range (1 = full scale; a square wave sounds about twice as
// loud as a sine at the same level) so a cue carries across a busy room.
export const CUES = {
  ok:    { wave: 'sine',   level: 0.8,  notes: [[1046.5, 0, 0.1], [1568, 0.08, 0.2]] },  // C6 → G6
  error: { wave: 'square', level: 0.35, notes: [[185, 0, 0.14], [139, 0.18, 0.24]] },   // F#3 → C#3
};

// A note's volume over time, as [gain, seconds after the note starts]: 8 ms
// attack, hold most of the volume for 60% of the note, then fade out. Holding
// instead of fading straight away is what makes it sound loud.
const FLOOR = 0.0001; // exponential ramps can't reach 0
export function envelope(len) {
  return [[FLOOR, 0], [1, 0.008], [0.4, len * 0.6], [FLOOR, len]];
}

let ctx = null;
let makeContext = () => {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  return AC ? new AC() : null;
};

function context() {
  if (!ctx) {
    try { ctx = makeContext(); } catch { ctx = null; }
  }
  return ctx;
}

// Browsers only let a page start audio from a click or a key press. Call this
// inside one (the scan's Enter, a row click, ticking Quick add) so the cue that
// plays after the save finishes is allowed to sound.
export function primeScanSounds() {
  const c = context();
  if (c?.state === 'suspended') c.resume().catch(() => {});
  return !!c;
}

// Play 'ok' or 'error'. Never throws: a browser without audio just stays quiet.
export function playScanSound(kind) {
  const cue = CUES[kind];
  const c = cue && context();
  if (!c) return false;
  try {
    if (c.state === 'suspended') c.resume().catch(() => {});
    const t0 = c.currentTime + 0.01;
    const out = c.createGain();
    out.gain.value = cue.level;
    out.connect(c.destination);
    for (const [freq, at, len] of cue.notes) {
      const start = t0 + at;
      const osc = c.createOscillator();
      const env = c.createGain();
      osc.type = cue.wave;
      osc.frequency.setValueAtTime(freq, start);
      const [[first], ...rest] = envelope(len);
      env.gain.setValueAtTime(first, start);
      for (const [gain, t] of rest) env.gain.exponentialRampToValueAtTime(gain, start + t);
      osc.connect(env);
      env.connect(out);
      osc.start(start);
      osc.stop(start + len + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}

// Tests swap in a fake AudioContext.
export function setAudioContextFactoryForTests(factory) {
  makeContext = factory;
  ctx = null;
}
