// audio.js — every sound in Aurora Rescue Run, synthesised in WebAudio.
//
// No audio files: a puttering piston engine whose note follows the throttle,
// wind that rises with airspeed, and one-shot voices for the ring chime, the
// crate whistle, touchdown thud, stall horn and the rescue fanfare. The
// context starts on the first user gesture, as browsers require, and M
// mutes the master gain.

export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null, engineOsc2 = null, engineGain = null, engineFilter = null;
  let windSource = null, windGain = null, windFilter = null;
  let muted = false;
  let putterPhase = 0;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, amplitude-chopped in
    // update() to imitate individual cylinder firings.
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    const sub = ctx.createGain(); sub.gain.value = 0.45;
    engineOsc.connect(engineFilter);
    engineOsc2.connect(sub); sub.connect(engineFilter);
    engineFilter.connect(engineGain); engineGain.connect(master);
    engineOsc.start(); engineOsc2.start();

    // Wind: looped filtered noise.
    const noiseLen = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < noiseLen; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04; // brownish
      data[i] = last * 3.2;
    }
    windSource = ctx.createBufferSource();
    windSource.buffer = buffer;
    windSource.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 520;
    windFilter.Q.value = 0.55;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSource.connect(windFilter); windFilter.connect(windGain); windGain.connect(master);
    windSource.start();
    return true;
  }

  function tone(freq, dur, { type = 'sine', gain = 0.2, slideTo = null, delay = 0 } = {}) {
    if (!ensure()) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  function noiseBurst(dur, { freq = 300, gain = 0.3, type = 'lowpass' } = {}) {
    if (!ensure()) return;
    const t0 = ctx.currentTime;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type; filter.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(filter); filter.connect(g); g.connect(master);
    src.start(t0);
  }

  return {
    start: ensure,
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.9;
      return muted;
    },
    // Continuous voices follow the flight state.
    update(s, dt, flying) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const rpm = flying && !s.engineOut ? 0.25 + s.throttle * 0.95 : 0;
      const baseFreq = 34 + rpm * 62;
      engineOsc.frequency.setTargetAtTime(baseFreq, t, 0.08);
      engineOsc2.frequency.setTargetAtTime(baseFreq * 1.5 + 2, t, 0.08);
      engineFilter.frequency.setTargetAtTime(300 + rpm * 950, t, 0.1);
      // Putter: chop the gain at firing frequency.
      putterPhase += dt * (9 + rpm * 26);
      const chop = 0.62 + 0.38 * Math.sign(Math.sin(putterPhase * Math.PI * 2));
      engineGain.gain.setTargetAtTime((flying ? 0.028 + rpm * 0.075 : 0) * chop, t, 0.03);
      const wind = flying ? Math.min(1, s.speed / 58) : 0;
      windGain.gain.setTargetAtTime(wind * wind * 0.16, t, 0.15);
      windFilter.frequency.setTargetAtTime(340 + wind * 780, t, 0.2);
    },
    ring(centre) {
      tone(centre ? 1318 : 1046, 0.5, { gain: 0.16 });
      tone(centre ? 1975 : 1568, 0.65, { gain: 0.11, delay: 0.07 });
    },
    dropWhistle() { tone(1500, 1.15, { gain: 0.07, slideTo: 620 }); },
    touchdown(quality) {
      noiseBurst(quality === 'hard' ? 0.5 : 0.32, {
        freq: quality === 'smooth' ? 240 : 420,
        gain: quality === 'smooth' ? 0.16 : 0.3,
      });
      tone(64, 0.34, { type: 'sine', gain: 0.22, slideTo: 42 });
    },
    scrape() { noiseBurst(0.4, { freq: 1400, gain: 0.14, type: 'bandpass' }); },
    stallHorn(on) {
      if (on) tone(392, 0.22, { type: 'square', gain: 0.045 });
    },
    splash() { noiseBurst(0.9, { freq: 700, gain: 0.34 }); },
    crash() {
      noiseBurst(1.1, { freq: 260, gain: 0.5 });
      tone(52, 0.9, { gain: 0.3, slideTo: 30 });
    },
    fanfare() {
      [523, 659, 784, 1046].forEach((f, i) =>
        tone(f, 0.55, { type: 'triangle', gain: 0.17, delay: i * 0.14 }));
      tone(1318, 0.95, { type: 'triangle', gain: 0.15, delay: 0.58 });
    },
    click() { tone(880, 0.08, { gain: 0.08 }); },
  };
}
