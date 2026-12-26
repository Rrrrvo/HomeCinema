// Звуки реакций. Файлов нет: хлопки, свист и крики собираются из шума и колебаний прямо в браузере.
import { clapBeat } from './people.js';

export function createSound() {
  let ctx = null;
  let bus, clapBuffers, crowd, crowdGain;
  let level = 0.8;
  let muted = false;
  const claps = new Map(); // кто сейчас хлопает -> {start, until, rate, beat, place}

  function start() { // вызывать по щелчку, иначе браузер не даст звук
    if (ctx) { ctx.resume(); return; }
    ctx = new AudioContext();
    ctx.resume();
    bus = ctx.createGain();
    const wet = ctx.createGain();
    const hall = ctx.createConvolver();
    const limit = ctx.createDynamicsCompressor();
    hall.buffer = echo();
    wet.gain.value = 0.3;
    bus.connect(limit);
    bus.connect(hall).connect(wet).connect(limit);
    limit.connect(ctx.destination);
    clapBuffers = Array.from({ length: 9 }, () => toBuffer([clapSamples()]));
    crowdGain = ctx.createGain();
    crowdGain.gain.value = 0;
    crowdGain.connect(bus);
    apply();
  }
  const apply = () => { if (ctx) bus.gain.setTargetAtTime(muted ? 0 : level, ctx.currentTime, 0.03); };

  function toBuffer(channels) {
    const b = ctx.createBuffer(channels.length, channels[0].length, ctx.sampleRate);
    channels.forEach((c, i) => b.copyToChannel(c, i));
    return b;
  }

  function echo() {
    const n = Math.floor(ctx.sampleRate * 1.5);
    return toBuffer([0, 1].map(() => Float32Array.from({ length: n }, (_, i) => (Math.random() * 2 - 1) * Math.exp((-5.5 * i) / n) * (i < 900 ? i / 900 : 1))));
  }

  // Один хлопок: несколько частых щелчков и короткий хвост, пропущенные через «ладонь».
  function clapSamples() {
    const rate = ctx.sampleRate;
    const n = Math.floor(rate * 0.11);
    const out = new Float32Array(n);
    const tone = 950 + Math.random() * 900;
    const w = (2 * Math.PI * tone) / rate;
    const alpha = Math.sin(w) / (2 * (1.1 + Math.random() * 0.8));
    const a0 = 1 + alpha;
    const hits = [0, 0.0035 + Math.random() * 0.002, 0.008 + Math.random() * 0.003];
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, top = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      let env = 0;
      hits.forEach((h, k) => { if (t >= h) env += Math.exp(-(t - h) / (k === 2 ? 0.016 : 0.0022)); });
      const x = (Math.random() * 2 - 1) * env;
      const y = (alpha * x - alpha * x2 + 2 * Math.cos(w) * y1 - (1 - alpha) * y2) / a0;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      out[i] = y + x * 0.12;
      top = Math.max(top, Math.abs(out[i]));
    }
    return out.map((v) => v / top);
  }

  // Овация: полсотни воображаемых зрителей хлопают каждый в своём темпе. Запись закольцована без шва.
  function crowdBuffer() {
    const rate = ctx.sampleRate;
    const seconds = 6;
    const n = rate * seconds;
    const sides = [new Float32Array(n), new Float32Array(n)];
    const kinds = clapBuffers.map((b) => b.getChannelData(0));
    for (let p = 0; p < 52; p++) {
      const beats = Math.round((3.1 + Math.random() * 1.7) * seconds);
      const pan = Math.random();
      const loud = 0.25 + Math.random() ** 2 * 0.75;
      const own = kinds[p % kinds.length];
      const phase = Math.random();
      for (let b = 0; b < beats; b++) {
        const at = Math.floor(((b + phase + (Math.random() - 0.5) * 0.22) / beats) * n);
        const v = loud * (0.7 + Math.random() * 0.3);
        for (let i = 0; i < own.length; i++) {
          const k = (at + i + n) % n;
          sides[0][k] += own[i] * v * (1 - pan * 0.8);
          sides[1][k] += own[i] * v * (0.2 + pan * 0.8);
        }
      }
    }
    let top = 0;
    for (const s of sides) for (const v of s) top = Math.max(top, Math.abs(v));
    for (const s of sides) for (let i = 0; i < n; i++) s[i] /= top;
    return toBuffer(sides);
  }

  function place({ pan, far }, gain) {
    const g = ctx.createGain();
    const p = ctx.createStereoPanner();
    g.gain.value = gain / (1 + far * 0.12);
    p.pan.value = pan;
    g.connect(p).connect(bus);
    return g;
  }

  setInterval(() => {
    if (!ctx) return;
    const now = performance.now();
    for (const [id, c] of claps) {
      if (now > c.until) { claps.delete(id); continue; }
      const beat = Math.floor(clapBeat(c, now));
      if (beat === c.beat) continue;
      c.beat = beat;
      const s = ctx.createBufferSource();
      s.buffer = clapBuffers[Math.floor(Math.random() * clapBuffers.length)];
      s.playbackRate.value = 0.94 + Math.random() * 0.12;
      s.connect(place(c.place, (0.5 + Math.random() * 0.15) * (claps.size > 1 ? 0.6 : 1)));
      s.start();
    }
    // Хлопает один — слышны отдельные хлопки. Двое и больше — весь зал.
    const many = claps.size > 1;
    if (many && !crowd) {
      crowd = ctx.createBufferSource();
      crowd.buffer = crowdBuffer.ready ??= crowdBuffer();
      crowd.loop = true;
      crowd.connect(crowdGain);
      crowd.start(0, Math.random() * 5);
      crowd.on = null;
    }
    if (crowd && crowd.on !== (many ? claps.size : 0)) {
      crowd.on = many ? claps.size : 0;
      crowdGain.gain.cancelScheduledValues(ctx.currentTime);
      crowdGain.gain.setTargetAtTime(many ? Math.min(1, 0.6 + claps.size * 0.09) : 0, ctx.currentTime, many ? 0.35 : 0.7);
      crowd.quietAt = many ? Infinity : now + 4500;
    }
    if (crowd && now > crowd.quietAt) { crowd.stop(); crowd.disconnect(); crowd = null; }
  }, 20);

  function noise(seconds) {
    const s = ctx.createBufferSource();
    s.buffer = toBuffer([Float32Array.from({ length: Math.floor(ctx.sampleRate * seconds) }, () => Math.random() * 2 - 1)]);
    return s;
  }

  function whistle(where) {
    const t = ctx.currentTime + 0.12;
    const out = place(where, 0.32);
    const osc = ctx.createOscillator();
    const air = noise(1.2);
    const band = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const hiss = ctx.createGain();
    const f = 0.94 + Math.random() * 0.12;
    band.type = 'bandpass';
    band.Q.value = 9;
    hiss.gain.value = 0.35;
    for (const p of [osc.frequency, band.frequency]) {
      p.setValueAtTime(1350 * f, t);
      p.exponentialRampToValueAtTime(2750 * f, t + 0.2);
      p.setValueAtTime(1500 * f, t + 0.3);
      p.exponentialRampToValueAtTime(3050 * f, t + 0.52);
      p.exponentialRampToValueAtTime(1450 * f, t + 0.95);
    }
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + 0.03);
    g.gain.setValueAtTime(1, t + 0.18);
    g.gain.linearRampToValueAtTime(0, t + 0.24);
    g.gain.setValueAtTime(0, t + 0.3);
    g.gain.linearRampToValueAtTime(1, t + 0.34);
    g.gain.setValueAtTime(0.9, t + 0.75);
    g.gain.linearRampToValueAtTime(0, t + 0.98);
    osc.connect(g);
    air.connect(band).connect(hiss).connect(g);
    g.connect(out);
    for (const s of [osc, air]) { s.start(t); s.stop(t + 1); }
  }

  // «У-лю-лю»: голос быстро скачет между двумя нотами, а рот — между «у» и «ю».
  function hoot(where) {
    const t = ctx.currentTime + 0.1;
    const long = 1.45;
    const out = place(where, 0.6);
    const base = 270 + Math.random() * 110;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + 0.08);
    g.gain.setValueAtTime(1, t + long - 0.3);
    g.gain.linearRampToValueAtTime(0, t + long);
    g.connect(out);
    const mouths = [[380, 7, 1], [950, 9, 0.5], [2500, 10, 0.12]].map(([hz, q, v]) => {
      const f = ctx.createBiquadFilter();
      const m = ctx.createGain();
      f.type = 'bandpass'; f.frequency.value = hz; f.Q.value = q; m.gain.value = v;
      f.connect(m).connect(g);
      return f;
    });
    for (const detune of [0, 9]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.detune.value = detune;
      for (let x = 0, high = false; x < long; x += 0.075, high = !high) {
        osc.frequency.setTargetAtTime(base * (1 + 0.16 * Math.sin((x / long) * Math.PI)) * (high ? 1.26 : 1), t + x, 0.014);
        if (!detune) mouths[1].frequency.setTargetAtTime(high ? 1500 : 800, t + x, 0.018);
      }
      for (const m of mouths) osc.connect(m);
      osc.start(t);
      osc.stop(t + long);
    }
  }

  function popcorn(where) {
    const t = ctx.currentTime;
    const toss = noise(0.25);
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    f.type = 'highpass'; f.frequency.value = 2600;
    g.gain.setValueAtTime(0, t + 0.28);
    g.gain.linearRampToValueAtTime(0.35, t + 0.34);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
    toss.connect(f).connect(g).connect(place(where, 1));
    toss.start(t + 0.28);
    const screen = place({ pan: 0, far: 5 }, 0.7);
    for (let i = 0; i < 11; i++) { // дробь по экрану
      const s = ctx.createBufferSource();
      const v = ctx.createGain();
      s.buffer = clapBuffers[i % clapBuffers.length];
      s.playbackRate.value = 1.9 + Math.random() * 0.9;
      v.gain.value = 0.25 + Math.random() * 0.4;
      s.connect(v).connect(screen);
      s.start(t + 1.45 + Math.random() * 0.45);
    }
  }

  return {
    start,
    setVolume: (v) => { level = v; apply(); },
    setMuted: (v) => { muted = v; apply(); },
    play(kind, id, where, clap) {
      if (!ctx) return;
      if (kind === 'clap') claps.set(id, { ...clap, beat: claps.get(id)?.start === clap.start ? claps.get(id).beat : 0, place: where });
      else ({ whistle, hoot, popcorn })[kind]?.(where);
    },
    leave: (id) => claps.delete(id),
    state: () => ({ clapping: claps.size, crowd: !!crowd?.on, running: ctx?.state }),
  };
}
