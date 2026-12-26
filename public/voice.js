// Голосовой чат. Каждый зритель соединён только с ведущим, а тот собирает для каждого свой звук:
// всех, кроме него самого, и каждого с той стороны, где он сидит. Так голос проходит везде, где проходит фильм.
const IDLE_MIC = 60000; // столько микрофон остаётся включённым после последней фразы

export function createVoice({ send, ice, isHost, place, onState, onError, device = '' }) {
  let ctx = null;
  let allowed = false;
  let mic = null;       // {stream, track, meter}
  let micPending = null;
  let testing = false;  // открыто окошко выбора: микрофон слушаем, но никому не передаём
  let pressed = false;  // кнопку держат или закрепили
  let locked = false;
  let speaking = false; // сейчас действительно слышен голос
  let heardAt = 0;
  let idleTimer = null;
  let counter = 0;

  // ---------- у ведущего ----------
  const lines = new Map();    // зритель -> {pc, session, queue, out, el}
  const speakers = new Map(); // кто говорит -> узел с его голосом
  const pairs = new Map();    // «кто>кому» -> {gain, pan}
  const HOST = 'host';
  let ears = null;            // что слышит сам ведущий

  // ---------- у зрителя ----------
  let line = null; // {pc, session, queue, sender}
  const player = new Audio();
  player.autoplay = true;

  function start() { // по щелчку
    ctx ??= new AudioContext({ latencyHint: 'interactive' });
    ctx.resume();
    if (!ears && isHost()) {
      ears = ctx.createDynamicsCompressor();
      ears.connect(ctx.destination);
    }
  }

  function route(from, to) {
    const name = `${from}>${to}`;
    const source = speakers.get(from);
    const target = to === HOST ? ears : lines.get(to)?.out;
    if (from === to || !source || !target || pairs.has(name)) return;
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    source.connect(gain).connect(pan).connect(target);
    pairs.set(name, { source, gain, pan, from, to });
    aim();
  }
  function unroute(test) {
    for (const [name, p] of pairs) {
      if (!test(p)) continue;
      try { p.source.disconnect(p.gain); } catch { /* уже отключён */ }
      p.pan.disconnect();
      pairs.delete(name);
    }
  }
  // Голос слышен оттуда, где сидит человек, с учётом того, куда смотрит слушатель.
  function aim() {
    for (const p of pairs.values()) {
      const { pan, far } = place(p.to === HOST ? null : p.to, p.from === HOST ? null : p.from);
      p.pan.pan.setTargetAtTime(pan * 0.75, ctx.currentTime, 0.12);
      p.gain.gain.setTargetAtTime(1.15 / (1 + far * 0.06), ctx.currentTime, 0.12);
    }
  }
  setInterval(() => { if (pairs.size) aim(); }, 300);

  function setSpeaker(id, node) {
    unroute((p) => p.from === id);
    speakers.set(id, node);
    route(id, HOST);
    for (const other of lines.keys()) route(id, other);
  }

  async function openLine(id, tries = 0) {
    closeLine(id);
    if (!allowed || !ctx) return;
    const pc = new RTCPeerConnection({ iceServers: ice() });
    const out = ctx.createMediaStreamDestination();
    const l = { pc, out, queue: [], session: `voice:${++counter}:${Math.random().toString(36).slice(2)}` };
    lines.set(id, l);
    pc.addTransceiver(out.stream.getAudioTracks()[0], { direction: 'sendrecv', sendEncodings: [{ maxBitrate: 64000 }] });
    for (const from of speakers.keys()) route(from, id);
    pc.ontrack = ({ track }) => {
      const stream = new MediaStream([track]);
      // Без беззвучного проигрывателя Chrome не отдаёт чужой звук в обработку.
      l.el = new Audio();
      l.el.muted = true;
      l.el.srcObject = stream;
      l.el.play().catch(() => {});
      setSpeaker(id, ctx.createMediaStreamSource(stream));
    };
    pc.onicecandidate = (e) => { if (e.candidate) send({ t: 'signal', to: id, session: l.session, data: { candidate: e.candidate } }); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') tries = 0;
      if (pc.connectionState === 'failed' && lines.get(id) === l && tries < 3) setTimeout(() => { if (lines.get(id) === l) openLine(id, tries + 1); }, 1500);
    };
    try {
      await pc.setLocalDescription(await pc.createOffer());
      send({ t: 'signal', to: id, session: l.session, data: { description: pc.localDescription } });
    } catch (e) { console.error('voice offer', e); }
  }

  function closeLine(id) {
    const l = lines.get(id);
    unroute((p) => p.from === id || p.to === id);
    speakers.delete(id);
    if (!l) return;
    lines.delete(id);
    l.pc.close();
    if (l.el) l.el.srcObject = null;
  }

  async function accept(l, data) {
    if (data.description) {
      await l.pc.setRemoteDescription(data.description);
      for (const c of l.queue.splice(0)) await l.pc.addIceCandidate(c);
    } else if (data.candidate) {
      if (l.pc.remoteDescription) await l.pc.addIceCandidate(data.candidate);
      else l.queue.push(data.candidate);
    }
  }

  async function signal({ from, session, data }) {
    if (isHost()) {
      const l = lines.get(from);
      if (l?.session === session) await accept(l, data);
      return;
    }
    if (data.description?.type !== 'offer') {
      if (line?.session === session) await accept(line, data);
      return;
    }
    line?.pc.close();
    const pc = new RTCPeerConnection({ iceServers: ice() });
    const l = line = { pc, session, queue: [] };
    pc.ontrack = ({ track }) => {
      player.srcObject = new MediaStream([track]);
      player.play().catch(() => {});
    };
    pc.onicecandidate = (e) => { if (e.candidate) send({ t: 'signal', to: from, session, data: { candidate: e.candidate } }); };
    await accept(l, data);
    const [tx] = pc.getTransceivers();
    tx.direction = 'sendrecv'; // свой голос отдаём по этому же соединению, когда нажмут кнопку
    l.sender = tx.sender;
    if (mic) await l.sender.replaceTrack(mic.track);
    const answer = await pc.createAnswer();
    answer.sdp = answer.sdp.replace(/(a=fmtp:\d+ [^\r\n]*useinbandfec=1)(?![^\r\n]*stereo=1)/g, '$1;stereo=1');
    await pc.setLocalDescription(answer);
    send({ t: 'signal', to: from, session, data: { description: pc.localDescription } });
  }

  // ---------- микрофон ----------
  async function capture(id) {
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (!id) return navigator.mediaDevices.getUserMedia({ audio });
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: { exact: id } } });
    } catch (e) {
      if (!['OverconstrainedError', 'NotFoundError'].includes(e.name)) throw e;
      return navigator.mediaDevices.getUserMedia({ audio }); // выбранный микрофон отключили: берём обычный
    }
  }
  function loudness() {
    if (!mic) return 0;
    mic.meter.getFloatTimeDomainData(mic.data);
    let sum = 0;
    for (const v of mic.data) sum += v * v;
    return Math.sqrt(sum / mic.data.length);
  }

  async function openMic() {
    if (mic) return mic;
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'Insecure' });
    const wanted = device;
    micPending ??= capture(wanted);
    try {
      const stream = await micPending;
      if (mic) return mic;
      if (wanted !== device) { // пока ждали, выбрали другой
        for (const t of stream.getTracks()) t.stop();
        micPending = null;
        return await openMic();
      }
      const [track] = stream.getAudioTracks();
      track.enabled = false;
      const meter = ctx.createAnalyser();
      meter.fftSize = 1024;
      const node = ctx.createMediaStreamSource(stream);
      // Громкость меряем по копии: она слышна и тогда, когда голос никому не передаётся.
      const copy = track.clone();
      copy.enabled = true;
      ctx.createMediaStreamSource(new MediaStream([copy])).connect(meter);
      mic = { stream, track, copy, meter, data: new Float32Array(1024) };
      track.onended = () => { closeMic(); release(); };
      if (isHost()) setSpeaker(HOST, node);
      else await line?.sender?.replaceTrack(track);
      return mic;
    } finally { micPending = null; }
  }

  function closeMic() {
    if (!mic) return;
    for (const t of [...mic.stream.getTracks(), mic.copy]) t.stop();
    mic = null;
    if (isHost()) { unroute((p) => p.from === HOST); speakers.delete(HOST); } else line?.sender?.replaceTrack(null).catch(() => {});
  }

  const tell = () => onState({ allowed, pressed, locked, speaking });
  function setSpeaking(on) {
    if (speaking === on) return;
    speaking = on;
    send({ t: 'talk', on });
    tell();
  }

  async function press() {
    if (!allowed) return;
    start();
    pressed = true;
    clearTimeout(idleTimer);
    tell();
    try {
      const m = await openMic();
      if (pressed) m.track.enabled = true;
    } catch (e) {
      release();
      onError(e.name);
    }
  }
  function release() {
    pressed = locked = false;
    tell();
    clearTimeout(idleTimer);
    // Конец последнего слова не обрезаем.
    setTimeout(() => { if (!pressed && mic) mic.track.enabled = false; }, 250);
    idleTimer = setTimeout(() => { if (!testing) closeMic(); }, IDLE_MIC);
  }

  // «Говорит» — это когда слышен голос, а не просто нажата кнопка: иначе фильм зря стал бы тише.
  setInterval(() => {
    const loud = !!mic?.track.enabled && loudness() > 0.012;
    const now = performance.now();
    if (loud) heardAt = now;
    setSpeaking(!!mic?.track.enabled && now - heardAt < 700);
  }, 60);

  return {
    start, signal,
    // Короткое нажатие закрепляет микрофон, долгое работает как рация.
    down() { if (locked) { release(); return; } if (!pressed) { this.at = performance.now(); press(); } },
    up() {
      if (!pressed || locked || !this.at) return;
      if (performance.now() - this.at < 350) { locked = true; tell(); } else release();
      this.at = 0;
    },
    // Окошко выбора микрофона.
    async test(on) {
      testing = on;
      if (!on) { if (mic && !pressed) release(); return; }
      start();
      clearTimeout(idleTimer);
      await openMic();
    },
    async choose(id) {
      device = id;
      closeMic();
      if (!pressed && !testing) return;
      const m = await openMic();
      if (pressed) m.track.enabled = true;
    },
    level: loudness,
    current: () => mic?.track.getSettings().deviceId || '',
    blur() { if (pressed && !locked) release(); },
    allow(on, ids = []) {
      allowed = on;
      if (!on) {
        release();
        closeMic();
        for (const id of [...lines.keys()]) closeLine(id);
        line?.pc.close();
        line = null;
      } else if (isHost()) { start(); for (const id of ids) if (!lines.has(id)) openLine(id); }
      tell();
    },
    join: (id) => { if (allowed && isHost()) openLine(id); },
    leave: (id) => closeLine(id),
    reset() { // связь с залом восстановилась, номера зрителей новые
      for (const id of [...lines.keys()]) closeLine(id);
      speaking = false;
    },
    state: () => ({ allowed, pressed, locked, speaking, mic: !!mic, lines: [...lines.values()].map((l) => l.pc.connectionState), line: line?.pc.connectionState, pairs: pairs.size }),
  };
}
