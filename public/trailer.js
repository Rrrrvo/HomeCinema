// Один трейлер на экране: проигрыватель YouTube внутри страницы и команды ему.
// Работает по тому же обмену сообщениями, что и официальный IFrame API, но чужой код на страницу не загружаем.
const HOME = 'https://www.youtube-nocookie.com';
const PLAYING = 1;
const PAUSED = 2;
const ENDED = 0;

export function createTrailer(box, { onEnd, onFail, onMuted, onPlay }) {
  let now = null; // {frame, id, time, at, state, alive}
  let volume = 0.8;
  let lead = 1; // на сколько секунд вперёд перематывать, чтобы попасть вровень

  const tell = (msg) => now?.frame.contentWindow?.postMessage(JSON.stringify({ id: 'cinema', channel: 'widget', ...msg }), HOME);
  const command = (func, ...args) => tell({ event: 'command', func, args });

  addEventListener('message', (e) => {
    if (!now || e.origin !== HOME || e.source !== now.frame.contentWindow) return;
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (!now.alive) {
      now.alive = true;
      command('addEventListener', 'onError');
      command('addEventListener', 'onStateChange');
      command('setVolume', Math.round(volume * 100));
    }
    if (m.event === 'onError') return finish(onFail, 'error');
    const info = m.event === 'onStateChange' ? { playerState: m.info } : m.info;
    if (!info || typeof info !== 'object') return;
    if (Number.isFinite(info.currentTime)) { now.time = info.currentTime; now.at = performance.now(); }
    if (Number.isFinite(info.playerState) && info.playerState !== now.state) {
      now.state = info.playerState;
      if (now.state === PLAYING) {
        if (!now.played) { now.played = true; noCaptions(); setTimeout(noCaptions, 1500); onPlay(); }
        if (now.wantPause) command('pauseVideo');
        else if (now.muted && !now.tried) { now.tried = performance.now(); command('unMute'); } // вдруг он просто долго грузился
      }
      // Включили звук, а браузер в ответ остановил ролик: играем молча, пока человек не щёлкнет.
      if (now.state === PAUSED && now.muted && !now.wantPause && performance.now() - now.tried < 3000) {
        command('mute');
        command('playVideo');
        onMuted();
      }
      if (now.state === ENDED && now.played) finish(onEnd);
    }
  });

  // У зрителя могут быть включены автоматические субтитры YouTube: на экране зала они лишние.
  function noCaptions() {
    command('setOption', 'captions', 'track', {});
    command('unloadModule', 'captions');
  }

  function finish(done, why) {
    const { id } = now;
    now.over = true;
    done(id, why);
  }

  function show(id, start = 0, playing = true) {
    hide();
    const frame = document.createElement('iframe');
    frame.allow = 'autoplay; encrypted-media';
    frame.referrerPolicy = 'strict-origin-when-cross-origin'; // без этого YouTube отказывается показывать ролик
    frame.title = 'Трейлер';
    frame.tabIndex = -1;
    const q = new URLSearchParams({
      enablejsapi: 1, autoplay: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, iv_load_policy: 3, hl: 'ru',
      origin: location.origin, ...(start > 3 && { start: Math.floor(start) }),
    });
    frame.src = `${HOME}/embed/${id}?${q}`;
    const mine = now = { frame, id, time: start, at: performance.now(), state: -1, since: performance.now(), wantPause: !playing };
    box.replaceChildren(frame);
    box.hidden = false;
    mine.timer = setInterval(() => {
      const age = performance.now() - mine.since;
      if (mine.over) return;
      if (!mine.alive) {
        tell({ event: 'listening' });
        if (age > 14000) finish(onFail, 'silent'); // YouTube не открывается
        return;
      }
      if (mine.played) {
        // Ролик встал сам: подталкиваем, потом открываем заново с того же места, а если и это не помогло — пропускаем.
        if (mine.state === PLAYING || mine.wantPause) { mine.stuck = 0; return; }
        const still = performance.now() - (mine.stuck ||= performance.now());
        if (still > 5000 && !mine.pushed) { mine.pushed = true; command('playVideo'); }
        if (still > 10000 && !mine.again) { show(mine.id, mine.time); now.again = true; } else if (still > 15000) finish(onFail, 'error');
        return;
      }
      // Браузер иногда не разрешает начать со звуком: начинаем без него.
      if (age > 5000 && !mine.muted) { mine.muted = true; command('mute'); command('playVideo'); }
      if (age > 25000) finish(onFail, mine.again ? 'error' : 'stuck'); // страница открылась, а само видео не идёт
    }, 300);
  }

  function hide() {
    if (!now) return;
    clearInterval(now.timer);
    clearInterval(now.fade);
    now.faded?.();
    now = null;
    box.style.opacity = '';
    box.replaceChildren();
    box.hidden = true;
  }

  // Картинка темнеет, звук стихает, потом ролик убирается.
  function fade(ms) {
    if (!now) return Promise.resolve();
    const mine = now;
    mine.fading ??= new Promise((done) => {
      const from = performance.now();
      mine.faded = done;
      mine.fade = setInterval(() => {
        const left = Math.max(0, 1 - (performance.now() - from) / ms);
        box.style.opacity = left;
        command('setVolume', Math.round(volume * left * 100));
        if (!left) hide();
      }, 40);
    });
    return mine.fading;
  }

  const time = () => (now ? now.time + (now.state === PLAYING ? (performance.now() - now.at) / 1000 : 0) : 0);
  return {
    show, hide, fade, time,
    fading: () => !!now?.fading,
    id: () => now?.id,
    playing: () => now?.state === PLAYING,
    pause(on) {
      if (!now || now.wantPause === on) return;
      now.wantPause = on;
      command(on ? 'pauseVideo' : 'playVideo');
    },
    // Догоняем ведущего, если разошлись заметно; чаще раза в шесть секунд не дёргаем.
    follow(target) {
      const gap = Math.abs(time() - target);
      if (!now?.played || now.over || gap < 1.5 || performance.now() - (now.moved || 0) < 6000) return;
      // Перемотка сама занимает время. Если после неё всё равно отстали, в следующий раз целимся дальше.
      if (performance.now() - (now.moved || -1e6) < 15000) lead = Math.min(4, Math.max(0, lead + target - time()));
      if (now.state === PLAYING && gap < 5) command('seekTo', target + lead, true);
      else show(now.id, target + lead); // далёкая перемотка у YouTube может застрять, а новый запуск с нужного места — нет
      now.moved = performance.now();
    },
    setVolume(v) { volume = v; if (!now?.fading) command('setVolume', Math.round(v * 100)); },
    unmute() { if (now?.muted) { now.muted = false; command('unMute'); } },
  };
}
