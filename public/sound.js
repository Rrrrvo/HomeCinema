// Звуки реакций. Файлов нет: хлопки, свист и «фууу» собираются из шума и колебаний прямо в браузере.
import { clapBeat } from './people.js';

export function createSound() {
  let ctx = null;
  let bus, clapBuffers, clapCrowdBuffer, airBuffer, booBuffer;
  let level = 0.8;
  let muted = false;
  const claps = new Map(); // кто сейчас хлопает -> {start, until, rate, beat, place}
  const booing = new Map(); // кто сейчас фукает -> до какого времени
  const ovation = crowd(() => clapCrowdBuffer ??= crowdBuffer(), (n) => Math.min(1, 0.6 + n * 0.09));
  const grumble = crowd(() => booBuffer, (n) => Math.min(1, 0.6 + n * 0.09));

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
    airBuffer = noise(2.6).buffer;
    apply();
    booCrowd().catch((e) => console.error('гул', e));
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

  // Шумит один — слышно его одного. Двое и больше — подхватывает весь зал.
  function crowd(buffer, loud) {
    let src = null;
    let gain;
    let on = 0;
    let quietAt = Infinity;
    return {
      get on() { return on; },
      tick(count, now) {
        const many = count > 1 ? count : 0;
        if (many && !src) {
          const b = buffer();
          if (!b) return; // запись ещё готовится
          gain = ctx.createGain();
          gain.gain.value = 0;
          src = ctx.createBufferSource();
          src.buffer = b;
          src.loop = true;
          src.connect(gain).connect(bus);
          src.start(0, Math.random() * b.duration);
        }
        if (src && on !== many) {
          on = many;
          gain.gain.cancelScheduledValues(ctx.currentTime);
          gain.gain.setTargetAtTime(many && loud(many), ctx.currentTime, many ? 0.35 : 0.7);
          quietAt = many ? Infinity : now + 4500;
        }
        if (src && now > quietAt) { src.stop(); gain.disconnect(); src = null; }
      },
    };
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
    for (const [id, until] of booing) if (now > until) booing.delete(id);
    ovation.tick(claps.size, now);
    grumble.tick(booing.size, now);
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

  // «Фууу»: сначала воздух через губы, потом низкое тянущееся «у», которое сползает вниз.
  // Работает и вживую, и при записи гула, поэтому получает свой AudioContext.
  function fuu(c, out, t, { base, long, loud }) {
    const g = c.createGain();
    g.gain.value = loud;
    g.connect(out);
    const air = c.createBufferSource();
    const lips = c.createBiquadFilter();
    const puff = c.createGain();
    air.buffer = airBuffer;
    lips.type = 'bandpass'; lips.frequency.value = 3400; lips.Q.value = 0.5;
    puff.gain.setValueAtTime(0, t);
    puff.gain.linearRampToValueAtTime(0.5, t + 0.05);
    puff.gain.setValueAtTime(0.5, t + 0.15);
    puff.gain.linearRampToValueAtTime(0.02, t + 0.27);
    puff.gain.linearRampToValueAtTime(0, t + long);
    air.connect(lips).connect(puff).connect(g);
    air.start(t, Math.random() * 0.4);
    air.stop(t + long);

    const v = t + 0.17;
    const end = t + long;
    const voice = c.createGain();
    voice.gain.setValueAtTime(0, v);
    voice.gain.linearRampToValueAtTime(1, v + 0.12);
    voice.gain.setValueAtTime(1, end - 0.45);
    voice.gain.linearRampToValueAtTime(0, end);
    voice.connect(g);
    const mouths = [[340, 3.5, 1.5], [720, 6, 0.6], [2300, 8, 0.07]].map(([hz, q, k]) => {
      const f = c.createBiquadFilter();
      const m = c.createGain();
      f.type = 'bandpass'; f.frequency.value = hz * (0.94 + Math.random() * 0.12); f.Q.value = q; m.gain.value = k;
      f.connect(m).connect(voice);
      return f;
    });
    for (const detune of [-6, 7]) {
      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.detune.value = detune;
      osc.frequency.setValueAtTime(base * 0.92, v);
      for (let x = 0.06; x < long - 0.17; x += 0.09) {
        const fall = 1.1 - 0.3 * (x / long) ** 1.5;
        osc.frequency.linearRampToValueAtTime(base * fall * (1 + (Math.random() - 0.5) * 0.025), v + x);
      }
      for (const m of mouths) osc.connect(m);
      osc.start(v);
      osc.stop(end);
    }
  }
  const boo = (where) => fuu(ctx, place(where, booing.size > 1 ? 0.45 : 0.75), ctx.currentTime + 0.12, { base: 125 + Math.random() * 90, long: 1.8, loud: 1 });

  // Недовольный гул: четыре десятка голосов тянут «фууу» вразнобой. Хвост записи ложится на её начало, шва нет.
  async function booCrowd() {
    const seconds = 6;
    const tail = 2;
    const rate = ctx.sampleRate;
    const c = new OfflineAudioContext(2, (seconds + tail) * rate, rate);
    for (let p = 0; p < 40; p++) {
      const pan = c.createStereoPanner();
      pan.pan.value = Math.random() * 1.6 - 0.8;
      pan.connect(c.destination);
      const base = p % 3 ? 95 + Math.random() * 65 : 180 + Math.random() * 80;
      const loud = 0.3 + Math.random() ** 2 * 0.7;
      let t = Math.random() * 1.2;
      while (t < seconds) {
        const long = 1.3 + Math.random() * 0.7;
        fuu(c, pan, t, { base: base * (0.95 + Math.random() * 0.1), long, loud });
        t += long + Math.random() * 0.35;
      }
    }
    const raw = await c.startRendering();
    const n = seconds * rate;
    const sides = [0, 1].map((i) => {
      const from = raw.getChannelData(i);
      const to = from.slice(0, n);
      for (let k = n; k < from.length; k++) to[k - n] += from[k];
      return to;
    });
    let top = 0;
    for (const x of sides) for (const y of x) top = Math.max(top, Math.abs(y));
    for (const x of sides) for (let i = 0; i < n; i++) x[i] /= top;
    booBuffer = toBuffer(sides);
  }

  function popcorn(where, _id, at) {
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
    const screen = at ? place(at, 0.3) : place({ pan: 0, far: 5 }, 0.7); // в голову соседу попадает мягче, чем в экран
    for (let i = 0; i < 11; i++) { // дробь по экрану
      const s = ctx.createBufferSource();
      const v = ctx.createGain();
      s.buffer = clapBuffers[i % clapBuffers.length];
      s.playbackRate.value = (at ? 1.1 : 1.9) + Math.random() * 0.9;
      v.gain.value = 0.25 + Math.random() * 0.4;
      s.connect(v).connect(screen);
      s.start(t + (at ? 0.9 : 1.45) + Math.random() * (at ? 0.3 : 0.45));
    }
  }

  // Звонок к началу: три мягких удара колокольчика.
  function bell() {
    if (!ctx) return;
    const out = place({ pan: 0, far: 2 }, 0.5);
    [0, 0.55, 1.1].forEach((at, i) => {
      const t = ctx.currentTime + 0.05 + at;
      for (const [k, v] of [[1, 1], [2.76, 0.4], [5.4, 0.16]]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.value = [659, 523, 784][i] * k;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(v * 0.5, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 1.9 / k ** 0.6);
        osc.connect(g).connect(out);
        osc.start(t);
        osc.stop(t + 2);
      }
    });
  }

  return {
    start, bell,
    setVolume: (v) => { level = v; apply(); },
    setMuted: (v) => { muted = v; apply(); },
    play(kind, id, where, clap, at) {
      if (!ctx) return;
      if (kind === 'clap') claps.set(id, { ...clap, beat: claps.get(id)?.start === clap.start ? claps.get(id).beat : 0, place: where });
      else {
        if (kind === 'boo') booing.set(id, performance.now() + 2600);
        ({ whistle, boo, popcorn })[kind]?.(where, id, at);
      }
    },
    leave: (id) => { claps.delete(id); booing.delete(id); },
    state: () => ({ clapping: claps.size, ovation: !!ovation.on, booing: booing.size, grumble: !!grumble.on, running: ctx?.state }),
  };
}
