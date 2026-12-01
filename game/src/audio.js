// All the game's sound, synthesised with WebAudio — no asset files. An AudioContext can only
// start after a user gesture, so it is created lazily on the first key or click; every sound is
// a short one-shot built from oscillators and noise, which keeps the game a few source files.
export function createAudio() {
  let context = null;
  let master = null;
  let noiseBuffer = null;

  function ensure() {
    if (context !== null) return;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    context = new AudioCtor();
    master = context.createGain();
    master.gain.value = 0.5;
    master.connect(context.destination);
    // A single second of white noise, replayed in slices for the percussive sounds.
    noiseBuffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  }

  /** A decaying tone: an oscillator (and optionally noise) from `freq` to `freq * slide`, for `dur`. */
  function tone(freq, dur, type, gain, slide = 1, noise = 0) {
    if (context === null) return;
    const t0 = context.currentTime;
    const osc = context.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide !== 1) osc.frequency.exponentialRampToValueAtTime(Math.max(1, freq * slide), t0 + dur);
    const g = context.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
    if (noise > 0) {
      const src = context.createBufferSource();
      src.buffer = noiseBuffer;
      const ng = context.createGain();
      ng.gain.setValueAtTime(noise, t0);
      ng.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1800;
      src.connect(filter);
      filter.connect(ng);
      ng.connect(master);
      src.start(t0, Math.random());
      src.stop(t0 + dur + 0.02);
    }
  }

  /** A short noise thump: the percussive base of hits, chops and steps. */
  function thump(dur, gain, cutoff) {
    if (context === null) return;
    const t0 = context.currentTime;
    const src = context.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t0);
    filter.frequency.exponentialRampToValueAtTime(120, t0 + dur);
    const g = context.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t0, Math.random());
    src.stop(t0 + dur + 0.02);
  }

  // The sounds the world reports, one function each so main.js stays a thin map.
  return {
    /** Call on the first user gesture so the context can start. */
    unlock() {
      ensure();
      if (context !== null && context.state === 'suspended') context.resume();
    },
    gatherWood() { thump(0.16, 0.5, 900); },
    gatherStone() { thump(0.1, 0.6, 2400); tone(240, 0.12, 'triangle', 0.2, 0.5); },
    gatherPlant() { tone(660, 0.09, 'sine', 0.18, 1.4); },
    swing() { thump(0.14, 0.35, 3200); },
    enemyHit() { thump(0.12, 0.45, 1400); tone(180, 0.1, 'square', 0.16, 0.6); },
    enemyDie() { tone(300, 0.4, 'sawtooth', 0.22, 0.2); thump(0.2, 0.4, 800); },
    hurt() { tone(110, 0.3, 'sawtooth', 0.4, 0.4, 0.3); },
    eat() { tone(220, 0.08, 'square', 0.18); tone(320, 0.08, 'square', 0.16); },
    craft() { tone(520, 0.1, 'sine', 0.2); tone(780, 0.14, 'sine', 0.2); },
    place() { thump(0.18, 0.5, 700); },
    cook() { tone(440, 0.16, 'triangle', 0.2, 1.3); },
    night() { tone(80, 1.2, 'sine', 0.14, 0.6, 0.1); },
    dawn() { tone(300, 0.8, 'sine', 0.14, 1.8); },
    starve() { tone(140, 0.3, 'sine', 0.2, 0.7); },
    deny() { tone(160, 0.12, 'square', 0.14, 0.8); },
  };
}
