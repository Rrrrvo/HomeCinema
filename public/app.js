import { createHall } from './hall.js';
import { createSteady } from './steady.js';
import { createSound } from './sound.js';
import { OPTIONS, SKINS, HAIR_COLORS, COLORS, cleanLook, randomLook } from './people.js';

const $ = (id) => document.getElementById(id);
const hash = new URLSearchParams(location.hash.slice(1));
const key = hash.get('host') || hash.get('k');

let ws = null;
let me = null;          // {id, host}
let profile = null;     // {name, color, look}
let ice = [];
let roomKey = null;
let source = null;      // что на экране (одинаково у всех)
let video = null;       // элемент, который сейчас показывает зал
let volume = 0.8;
let retry = 0;
const users = new Map();
// Метка этой страницы: по ней зал узнаёт зрителя после переподключения.
const cid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

let loaded = 0;
const hall = await createHall($('hall'), {
  onProgress: (bytes) => {
    loaded += bytes;
    $('joinBtn').textContent = `Загружаю зал… ${Math.min(99, Math.round((loaded / window.cinemaModelBytes) * 100))}%`;
  },
  onSeat: (seat) => send({ t: 'seat', seat }),
  onLook: (yaw, pitch) => send({ t: 'look', yaw: +yaw.toFixed(2), pitch: +pitch.toFixed(2) }),
}).catch((e) => { window.cinemaLoadFailed(); throw e; });
const sound = createSound();

// ---------- иконки ----------
const ICONS = {
  back: '<path d="M4 4v5h5"/><path d="M4.6 9A8.5 8.5 0 1 1 3.5 13"/><text x="12.2" y="15.6">10</text>',
  fwd: '<path d="M20 4v5h-5"/><path d="M19.4 9A8.5 8.5 0 1 0 20.5 13"/><text x="11.8" y="15.6">10</text>',
  play: '<path class="fill" d="M7 4.5v15l12-7.5z"/>',
  pause: '<path class="fill" d="M7 5h3v14H7zM14 5h3v14h-3z"/>',
  subs: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M6 14.5h5M14 14.5h4M6 11h2.5M11.5 11H18"/>',
  volume: '<path class="fill" d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  screen: '<rect x="2.5" y="4.5" width="19" height="12.5" rx="1.8"/><path d="M8.5 20.5h7"/>',
  seats: '<path d="M5 12V6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5V12"/><path d="M3 11.5a1.8 1.8 0 0 1 3.6 0V15h10.8v-3.5a1.8 1.8 0 0 1 3.6 0V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM6 19v2M18 19v2"/>',
  full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  small: '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>',
  dress: '<path d="M8.5 3.5 3 6.5l1.8 4.2L7 9.8V20h10V9.8l2.2.9L21 6.5l-5.5-3a3.6 3.6 0 0 1-7 0z"/>',
  loud: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 21h4"/>',
  hush: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 21h4M4 3.5l16 17"/>',
  panel: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/>',
};
const drawIcon = (el, icon) => { el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>`; };
function setIcon(id, icon, label) {
  const b = $(id);
  if (b.dataset.shown === icon) return;
  b.dataset.shown = icon;
  drawIcon(b, icon);
  b.title = label;
  b.setAttribute('aria-label', label);
}
for (const el of document.querySelectorAll('[data-icon]')) drawIcon(el, el.dataset.icon);
setIcon('back', 'back', 'Назад на 10 секунд (←)');
setIcon('toggle', 'pause', 'Пауза (пробел)');
setIcon('fwd', 'fwd', 'Вперёд на 10 секунд (→)');
setIcon('flat', 'screen', 'Только экран (F)');
setIcon('full', 'full', 'На весь монитор');
setIcon('dress', 'dress', 'Внешность');
setIcon('hostToggle', 'panel', 'Панель ведущего');
addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) setIcon('full', 'small', 'Выйти из полного экрана (Esc)');
  else setIcon('full', 'full', 'На весь монитор');
});

// Чат, смайлики и субтитры держим над нижней панелью, сколько бы строк она ни заняла.
new ResizeObserver(() => document.documentElement.style.setProperty('--bar', `${$('bar').offsetHeight || 120}px`)).observe($('bar'));

// ---------- вход ----------
const stored = JSON.parse(localStorage.getItem('cinema') || '{}');
let look = cleanLook(stored.look || { ...randomLook(), hat: 0, held: 0 });
$('name').value = stored.name || '';
const saveProfile = () => localStorage.setItem('cinema', JSON.stringify(profile));

// ---------- внешность ----------
const FIELDS = [
  ['skin', 'Кожа', SKINS], ['hair', 'Причёска'], ['hairColor', 'Цвет волос', HAIR_COLORS], ['beard', 'Борода'], ['glasses', 'Очки'],
  ['hat', 'Головной убор'], ['hatColor', 'Цвет убора', COLORS], ['top', 'Одежда'], ['color', 'Цвет одежды', COLORS], ['held', 'С собой'],
];
const fields = FIELDS.map(([name, label, colors]) => {
  const row = document.createElement('div');
  const title = document.createElement('span');
  row.className = 'field';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', label);
  title.textContent = label;
  row.append(title);
  const button = (text, act) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', text);
    b.onclick = act;
    return b;
  };
  const box = document.createElement('div');
  row.append(box);
  $('wardrobe').append(row);
  if (colors) {
    box.className = 'swatches';
    const all = colors.map((c, i) => {
      const b = button(`${label}, вариант ${i + 1}`, () => wear({ [name]: i }));
      b.style.background = c;
      return b;
    });
    box.append(...all);
    return () => {
      all.forEach((b, i) => b.setAttribute('aria-pressed', i === look[name]));
      if (name === 'hatColor') row.hidden = ![1, 2, 3].includes(look.hat); // у короны и ушек цвет свой
    };
  }
  box.className = 'stepper';
  const value = document.createElement('output');
  const step = (d) => () => wear({ [name]: (look[name] + d + OPTIONS[name].length) % OPTIONS[name].length });
  const [prev, next] = [button(`${label}: предыдущий`, step(-1)), button(`${label}: следующий`, step(1))];
  prev.textContent = '‹';
  next.textContent = '›';
  box.append(prev, value, next);
  return () => { value.textContent = OPTIONS[name][look[name]]; };
});

function wear(change) {
  look = { ...look, ...change };
  for (const show of fields) show();
  hall.fit(look, fitShift());
}
// Насколько сдвинуть картинку, чтобы персонаж был посередине свободного места.
function fitShift() {
  const r = $('join').getBoundingClientRect();
  return innerWidth < 760 ? [0, (innerHeight - r.top) / 2] : [(innerWidth - r.left) / 2, 0];
}
new ResizeObserver(() => { if (document.body.matches('.lobby, .dressing')) hall.fit(look, fitShift()); }).observe($('join'));
addEventListener('resize', () => { if (document.body.matches('.lobby, .dressing')) hall.fit(look, fitShift()); });
$('randomLook').hidden = false;
$('randomLook').onclick = () => wear(randomLook());
wear({});

$('dress').onclick = () => {
  if (document.body.classList.contains('flat')) toggleFlat();
  document.body.classList.add('dressing');
  $('join').querySelector('h1').textContent = 'Внешность';
  $('joinHint').textContent = 'Остальные увидят изменения, когда нажмёте «Готово».';
  $('joinBtn').textContent = 'Готово';
  $('joinBtn').disabled = false;
  wear({});
};
function endDressing(save) {
  if (!document.body.classList.contains('dressing')) return;
  document.body.classList.remove('dressing');
  hall.endFit();
  if (save) {
    profile = { ...profile, look, color: COLORS[look.color] };
    saveProfile();
    send({ t: 'dress', look, color: profile.color });
  } else look = profile.look;
  hall.dress(me.id, look);
}

if (!key) {
  $('joinHint').textContent = 'В этом адресе нет ключа зала. Попросите ведущего прислать ссылку целиком.';
} else {
  $('joinBtn').disabled = false;
}
$('joinBtn').textContent = 'Войти в зал';
$('join').onsubmit = (e) => {
  e.preventDefault();
  if (me) return endDressing(true);
  profile = { name: $('name').value.trim(), look, color: COLORS[look.color] };
  if (!profile.name) return;
  saveProfile();
  sound.start();
  $('joinBtn').disabled = true;
  connect();
};

// ---------- связь с комнатой ----------
function send(msg) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(msg));
}

// Адрес ссылки может смениться посреди фильма. Новый приходит от ведущего по прямому
// каналу (тому же, что и видео), и зритель переподключается к нему сам.
let linkBase = null;
let lastHeard = 0;
let ticking = false;
let reconnectTimer = null;

function lostRoom() {
  // Фильм идёт напрямую и не прерывается, даже если пропал чат.
  if (me) notice('Связь с залом пропала, переподключаюсь. Фильм может идти дальше, страницу не обновляйте.', true);
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(connect, Math.min(10000, 1000 * 2 ** retry++));
}

setInterval(() => {
  if (!ticking || Date.now() - lastHeard < 25000) return;
  ticking = false;
  const old = ws;
  old.onclose = old.onmessage = null;
  old.close();
  lostRoom();
}, 3000);

function connect() {
  clearTimeout(reconnectTimer);
  const mySeat = me && users.get(me.id)?.seat;
  // Новый адрес пробуем первым, но через раз проверяем и исходный.
  const base = new URL(linkBase && retry % 2 === 0 ? linkBase : location.href);
  ws = new WebSocket(`${base.protocol === 'https:' ? 'wss' : 'ws'}://${base.host}/ws`);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', key, cid, ...profile, seat: mySeat }));
  ws.onmessage = (e) => { lastHeard = Date.now(); handle(JSON.parse(e.data)); };
  ws.onclose = (e) => {
    const fatal = {
      4003: 'Ссылка устарела. Попросите ведущего прислать новую.',
      4008: 'В зале нет свободных мест.',
      4009: 'Зал открыт в другой вкладке. Эту можно закрыть.',
    }[e.code];
    if (fatal) {
      if (me) return notice(fatal, true);
      $('joinHint').textContent = fatal;
      $('joinBtn').disabled = false;
      return;
    }
    if (!me && retry >= 3) {
      $('joinHint').textContent = 'Зал не отвечает. Проверьте, что у ведущего запущен кинотеатр.';
      $('joinBtn').disabled = false;
      retry = 0;
      return;
    }
    ticking = false;
    lostRoom();
  };
}

function handle(m) {
  switch (m.t) {
    case 'tick': ticking = true; break;
    case 'welcome': {
      const again = !!me;
      me = { id: m.id, host: m.host };
      ice = m.ice;
      retry = 0;
      if (again) endDressing(true);
      else hall.endFit();
      users.clear();
      hall.clearUsers();
      hall.setMe(me.id);
      for (const u of m.users) { users.set(u.id, u); hall.addUser(u); }
      document.body.classList.remove('lobby');
      document.activeElement?.blur();
      if (again) notice(null);
      if (me.host) {
        roomKey = m.roomKey;
        $('hostPanel').hidden = false;
        $('hostToggle').hidden = false;
        renderTunnel(m.tunnel);
        renderDirect(m.direct);
        hasFfmpeg = !!m.ffmpeg;
        if (m.media && !local) renderMedia(m.media);
        send({ t: 'newcomers', can: $('newcomers').checked });
        send({ t: 'noise', on: $('noise').checked });
        if (local) publishSource();
        openAllPeers();
      } else {
        // Прямой канал пережил обрыв: сообщаем ведущему свой новый номер, чтобы видео не перезапускалось.
        if (rx?.ctl?.readyState === 'open') rx.ctl.send(JSON.stringify({ t: 'iam', id: me.id }));
        applySource(m.source);
      }
      noise = !!m.noise;
      renderNoise();
      renderViewers();
      renderRights();
      break;
    }
    case 'join':
      users.set(m.user.id, m.user);
      hall.addUser(m.user);
      logLine(null, `${m.user.name} в зале`);
      // Пауза даёт вернувшемуся зрителю время назваться по прямому каналу.
      if (me.host) setTimeout(() => { if (users.has(m.user.id) && !peers.has(m.user.id)) openPeer(m.user.id); }, 1200);
      renderViewers();
      break;
    case 'leave': {
      const u = users.get(m.id);
      users.delete(m.id);
      hall.removeUser(m.id);
      sound.leave(m.id);
      if (u) logLine(null, `${u.name} вне зала`);
      // Если видео ещё идёт, не рвём его: у зрителя мог пропасть только чат.
      const p = peers.get(m.id);
      if (p && p.pc.connectionState !== 'connected') closePeer(m.id);
      renderViewers();
      break;
    }
    case 'seat':
      if (users.has(m.id)) users.get(m.id).seat = m.seat;
      hall.setSeat(m.id, m.seat);
      break;
    case 'look': hall.setLook(m.id, m.yaw, m.pitch); break;
    case 'can':
      if (!users.has(m.id)) break;
      users.get(m.id).can = m.can;
      if (m.id === me.id) {
        logLine(null, m.can ? 'Ведущий разрешил вам паузу и перемотку' : 'Паузой и перемоткой теперь управляет ведущий');
        renderRights();
      }
      renderViewers();
      break;
    case 'subs':
      subsByFilm.set(m.film, m);
      if (!m.tracks.length && mediaInfo.film === m.film && mediaInfo.pictureSubs) {
        notice('Субтитры в этом файле сделаны картинками, показать их не получится. Можно положить рядом с фильмом файл .srt с таким же названием.');
      }
      if (local?.film === m.film) announceSubs();
      break;
    case 'chat':
      logLine(users.get(m.id), m.text);
      hall.say(m.id, m.text);
      break;
    case 'react':
      floatEmoji(users.get(m.id), m.emoji);
      if (MOVES[m.emoji]) hall.act(m.id, MOVES[m.emoji]);
      break;
    case 'dress':
      if (!users.has(m.id)) break;
      Object.assign(users.get(m.id), { look: m.look, color: m.color });
      if (m.id !== me.id) hall.dress(m.id, m.look);
      break;
    case 'noise':
      noise = m.on;
      if (!me.host) logLine(null, noise ? 'Ведущий разрешил шуметь: хлопайте, свистите, кидайте попкорн' : 'Ведущий попросил тишины');
      renderNoise();
      break;
    case 'fx': noisy(m); break;
    case 'source': applySource(m.source); break;
    case 'signal': (me.host ? hostSignal(m) : viewerSignal(m)).catch((e) => console.error('signal', e)); break;
    case 'ready': openPeer(m.from); break;
    case 'control': {
      const who = users.get(m.from)?.name || 'Зритель';
      if (control(m.action, m.value) && m.action === 'toggle') {
        logLine(null, `${who}: ${local.video.paused ? 'пауза' : 'продолжаем'}`);
      }
      break;
    }
    case 'tunnel': renderTunnel(m.tunnel); break;
    case 'media': renderMedia(m.media); break;
  }
}

// ---------- ведущий: источник ----------
let local = null; // {session, kind, title, video, stream, stop}
let audioCtx = null;
let gain = null;
const peers = new Map(); // id зрителя -> {pc, session, queue, stats}
let peerCounter = 0;

$('pickFile').onclick = () => {
  if (!hasFfmpeg) return $('file').click();
  $('sourceInfo').textContent = 'Выберите фильм в окне Windows. Если его не видно, оно позади браузера.';
  send({ t: 'mediaPick' });
};
$('file').onchange = () => {
  const f = $('file').files[0];
  $('file').value = '';
  if (f) playFile(URL.createObjectURL(f), f.name);
};
$('pickScreen').onclick = openScreen;
$('stopSource').onclick = () => stopLocal();

function makeVideo() {
  const v = document.createElement('video');
  v.playsInline = true;
  v.disablePictureInPicture = true;
  return v;
}

// ---------- ведущий: подготовка фильма (ffmpeg на стороне сервера) ----------
let hasFfmpeg = false;
let mediaInfo = { state: 'idle' };
const LANGS = { rus: 'русский', ru: 'русский', eng: 'английский', en: 'английский', ukr: 'украинский', uk: 'украинский', jpn: 'японский', ger: 'немецкий', deu: 'немецкий', fre: 'французский', fra: 'французский', spa: 'испанский', ita: 'итальянский', kor: 'корейский', chi: 'китайский', zho: 'китайский', pol: 'польский' };

// «rus» + «Russian (Forced)» -> «русский» + «только надписи»
function trackName({ lang = '', title = '' }) {
  let english = '';
  try { if (lang && lang !== 'und') english = new Intl.DisplayNames('en', { type: 'language' }).of(lang); } catch { /* странный код языка */ }
  const own = english && title.toLowerCase().startsWith(english.toLowerCase()) ? title.slice(english.length) : title;
  const plain = own.replace(/^[\s([,:-]*forced[\s)\]]*$/i, 'только надписи').trim();
  return { lang: LANGS[lang] || (lang !== 'und' && lang) || '', title: plain };
}

function prepareMedia(force = false) {
  send({ t: 'mediaPrepare', track: Number($('track').value), force });
}
$('mediaGo').onclick = () => (mediaInfo.state === 'ready' ? showPrepared(mediaInfo) : prepareMedia());
$('mediaCancel').onclick = () => send({ t: 'mediaCancel' });

function renderMedia(m) {
  const fresh = m.state === 'choose' && !m.again && mediaInfo.state === 'probing';
  mediaInfo = m;
  const busy = m.state === 'preparing';
  const choose = m.state === 'choose' || (m.state === 'error' && !!m.video);
  $('media').hidden = !busy && !choose;
  $('trackWrap').hidden = busy || !(m.audio?.length > 1);
  $('mediaGo').hidden = busy;
  $('mediaCancel').hidden = !busy;
  $('mediaProgress').hidden = !busy;
  $('pickFile').disabled = m.state === 'probing';
  if (choose) {
    $('track').replaceChildren(...m.audio.map((a, i) => {
      const o = document.createElement('option');
      const { lang, title } = trackName(a);
      const layout = { 1: 'моно', 2: 'стерео', 6: '5.1', 8: '7.1' }[a.channels];
      o.value = a.index;
      o.selected = a.main;
      o.textContent = [`${i + 1}.`, lang, title, layout].filter(Boolean).join(' ');
      return o;
    }));
  }
  if (m.state === 'idle') $('sourceInfo').textContent = local ? `На экране: ${local.title}` : 'Экран пока пуст.';
  if (m.state === 'probing') $('sourceInfo').textContent = 'Смотрю, что внутри файла…';
  if (m.state === 'error') $('sourceInfo').textContent = m.text;
  if (m.state === 'choose') $('sourceInfo').textContent = `Выбран фильм: ${m.title}`;
  if (busy) {
    $('mediaProgress').value = m.percent;
    const left = m.left == null ? '' : m.left < 60 ? ', осталось меньше минуты' : `, осталось около ${Math.ceil(m.left / 60)} мин`;
    $('sourceInfo').textContent = `${m.encode ? 'Перекодирую видео' : 'Готовлю фильм'}: ${m.percent}%${left}`;
  }
  // Если выбирать не из чего, сразу показываем.
  if (fresh && m.audio.length < 2) prepareMedia();
  if (m.state === 'ready' && local) {
    // На экране уже что-то идёт: не перебиваем, а ждём команды.
    $('media').hidden = $('mediaGo').hidden = false;
    $('trackWrap').hidden = true;
    $('sourceInfo').textContent = `Готово к показу: ${m.title}`;
  } else if (m.state === 'ready') showPrepared(m);
}

function showPrepared(m) {
  $('media').hidden = true;
  playFile(m.url, m.title, () => {
    if (m.encoded) return false;
    prepareMedia(true); // браузер не справился с исходным видео
    return true;
  }, m.film);
}

async function playFile(url, title, onFail, film) {
  stopLocal();
  if (!HTMLVideoElement.prototype.captureStream) {
    return notice('Для показа файла откройте кинотеатр в Chrome или Edge.');
  }
  $('sourceInfo').textContent = 'Открываю файл…';
  const v = makeVideo();
  v.src = url;
  v.preload = 'auto';
  const ok = await new Promise((done) => {
    v.onloadeddata = () => done(true);
    v.onerror = () => done(false);
  });
  if (!ok || !v.videoWidth) {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    if (onFail?.()) return;
    $('sourceInfo').textContent = 'Браузер не смог показать этот файл. Откройте его в плеере (например, VLC), нажмите «Мой экран» и выберите весь экран со звуком.';
    return;
  }
  // Звук ведём через WebAudio: громкость у себя не меняет громкость у зрителей.
  audioCtx ??= new AudioContext();
  await audioCtx.resume();
  gain = audioCtx.createGain();
  gain.gain.value = volume;
  const node = audioCtx.createMediaElementSource(v);
  const out = audioCtx.createMediaStreamDestination();
  node.connect(gain).connect(audioCtx.destination);
  const outGain = audioCtx.createGain();
  node.connect(outGain).connect(out);
  const stream = new MediaStream([v.captureStream().getVideoTracks()[0], out.stream.getAudioTracks()[0]]);

  const timer = setInterval(publishSource, 1000);
  for (const ev of ['play', 'pause', 'seeked', 'ended']) v.addEventListener(ev, publishSource);
  begin({
    kind: 'file', title, film, video: v, stream, outGain,
    stop() { clearInterval(timer); v.pause(); node.disconnect(); v.removeAttribute('src'); v.load(); if (url.startsWith('blob:')) URL.revokeObjectURL(url); gain = null; },
  });
  setTimeout(() => {
    if (local?.video === v && !v.paused && v.webkitAudioDecodedByteCount === 0) {
      notice('В файле не слышно звука: браузер не понимает эту дорожку (часто AC3 или DTS). Откройте файл в плеере, нажмите «Мой экран» и выберите весь экран со звуком.');
    }
  }, 6000);
  v.play().catch(() => {});
}

async function openScreen() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30, max: 60 }, width: { max: 1920 }, height: { max: 1080 } },
      // restrictOwnAudio: хлопки и свист у каждого звучат свои, второй раз из трансляции они не нужны.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, restrictOwnAudio: true },
      systemAudio: 'include',
      windowAudio: 'window',
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
    });
  } catch (e) {
    if (e.name !== 'NotAllowedError') notice(`Не удалось показать экран: ${e.message}`);
    return;
  }
  stopLocal();
  const v = makeVideo();
  v.muted = true; // звук ведущий слышит из самого окна
  v.srcObject = stream;
  const track = stream.getVideoTracks()[0];
  track.onended = () => { if (local?.stream === stream) stopLocal(); };
  begin({
    kind: 'screen', title: 'Экран ведущего', video: v, stream,
    stop() { for (const t of stream.getTracks()) t.stop(); v.srcObject = null; },
  });
  if (!stream.getAudioTracks().length) {
    notice('Картинка идёт без звука. Чтобы зрители слышали фильм, выберите вкладку или весь экран и включите передачу звука.');
  }
  v.play().catch(() => {});
}

function begin(src) {
  const vt = src.stream.getVideoTracks()[0];
  vt.contentHint = 'motion';
  const at = src.stream.getAudioTracks()[0];
  if (at) at.contentHint = 'music';
  local = { ...src, session: crypto.randomUUID() };
  showVideo(src.video);
  $('stopSource').hidden = false;
  $('sourceInfo').textContent = `На экране: ${src.title}`;
  publishSource();
  openAllPeers();
  announceSubs();
}

function stopLocal() {
  if (!local) return;
  const old = local;
  clearTimeout(old.nudge?.timer);
  local = null;
  for (const id of [...peers.keys()]) closePeer(id);
  old.stop();
  showVideo(null);
  $('stopSource').hidden = true;
  $('sourceInfo').textContent = 'Экран пока пуст.';
  announceSubs();
  publishSource();
  openAllPeers();
  renderViewers();
}

// На паузе браузер не отдаёт кадры, и вошедший зритель видел бы чёрный экран.
// Поэтому на долю секунды беззвучно включаем фильм и возвращаемся на то же место.
function showPausedFrame() {
  const v = local?.video;
  if (local?.kind !== 'file' || !v.paused || local.nudge) return;
  if (v.ended || v.duration - v.currentTime < 1) v.currentTime = Math.max(0, v.currentTime - 1);
  local.nudge = { time: v.currentTime, timer: setTimeout(() => endNudge(false), 700) };
  gain.gain.value = 0;
  local.outGain.gain.value = 0;
  v.play().catch(() => {});
}

function endNudge(keepPlaying) {
  const { time, timer } = local.nudge;
  clearTimeout(timer);
  local.nudge = null;
  if (!keepPlaying) local.video.pause();
  local.video.currentTime = time;
  gain.gain.value = volume;
  local.outGain.gain.value = 1;
  publishSource();
}

function publishSource() {
  if (local?.nudge) return;
  const v = local?.video;
  const s = local && {
    session: local.session, kind: local.kind, title: local.title,
    playing: local.kind === 'screen' || !v.paused,
    time: v.currentTime,
    duration: Number.isFinite(v.duration) ? v.duration : 0,
  };
  send({ t: 'source', source: s });
  applySource(s);
}

// Возвращает true, если действие выполнено.
function control(action, value) {
  if (!me?.host) {
    if (canControl()) send({ t: 'control', action, value });
    else notice('Паузой и перемоткой управляет ведущий. Он может разрешить их вам в своей панели.');
    return false;
  }
  if (local?.kind !== 'file') return false;
  const v = local.video;
  if (action === 'toggle') {
    if (local.nudge) endNudge(true);
    else if (v.paused) v.play().catch(() => {});
    else v.pause();
  } else {
    if (local.nudge) endNudge(false);
    const t = action === 'skip' ? v.currentTime + value : value;
    v.currentTime = Math.max(0, Math.min((v.duration || 1e6) - 0.1, t));
  }
  return true;
}

// ---------- ведущий: передача видео ----------
const bitrate = () => Number($('quality').value) * 1e6;

function openAllPeers() {
  for (const u of users.values()) if (!u.host) openPeer(u.id);
}

function sendLink(peer) {
  if (linkUrl && peer.ctl.readyState === 'open') peer.ctl.send(JSON.stringify({ t: 'link', url: linkUrl }));
}

// Соединение открываем сразу, ещё до фильма: по нему зритель узнаёт о смене адреса.
async function openPeer(id) {
  closePeer(id);
  const pc = new RTCPeerConnection({ iceServers: ice });
  const peer = { id, pc, ctl: pc.createDataChannel('ctl'), session: `${local?.session || 'wait'}:${++peerCounter}`, queue: [], text: 'соединяю…', bytes: 0, at: 0, steady: createSteady(), level: bitrate() };
  peers.set(id, peer);
  peer.ctl.onopen = () => { sendLink(peer); sendSubs(peer); };
  peer.ctl.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.t !== 'iam' || !Number.isInteger(m.id) || peers.get(peer.id) !== peer) return;
    if (peers.get(m.id) !== peer) closePeer(m.id);
    peers.delete(peer.id);
    peer.id = m.id;
    peers.set(m.id, peer);
    renderViewers();
  };
  pc.onicecandidate = (e) => {
    if (e.candidate) send({ t: 'signal', to: peer.id, session: peer.session, data: { candidate: e.candidate } });
  };
  pc.onconnectionstatechange = () => {
    if (peers.get(peer.id) !== peer) return;
    const s = pc.connectionState;
    if (s === 'failed') peer.text = 'прямая связь не проходит';
    if (s === 'disconnected') peer.text = 'связь прервалась';
    if (s === 'connected') {
      peer.text = pc.getSenders().some((x) => x.track) ? 'смотрит' : 'в зале, связь есть';
      showPausedFrame();
    }
    if ((s === 'failed' || s === 'closed') && !users.has(peer.id)) closePeer(peer.id);
    renderViewers();
  };
  if (local) addMedia(pc);
  renderViewers();
  try {
    await pc.setLocalDescription(await pc.createOffer());
    send({ t: 'signal', to: peer.id, session: peer.session, data: { description: pc.localDescription } });
  } catch (e) { console.error('offer', e); }
}

function addMedia(pc) {
  const [vt] = local.stream.getVideoTracks();
  const height = local.video.videoHeight || vt.getSettings().height || 1080;
  const tx = pc.addTransceiver(vt, {
    direction: 'sendonly',
    streams: [local.stream],
    sendEncodings: [{ maxBitrate: bitrate(), maxFramerate: 60, scaleResolutionDownBy: Math.max(1, height / 1080) }],
  });
  const codecs = RTCRtpSender.getCapabilities('video')?.codecs;
  if (codecs && tx.setCodecPreferences) {
    // H.264 обычно кодируется видеокартой, поэтому компьютер ведущего не тормозит.
    const h264 = (c) => c.mimeType === 'video/H264';
    tx.setCodecPreferences([...codecs.filter(h264), ...codecs.filter((c) => !h264(c))]);
  }
  const [at] = local.stream.getAudioTracks();
  if (at) pc.addTransceiver(at, { direction: 'sendonly', streams: [local.stream], sendEncodings: [{ maxBitrate: 256000 }] });
}

function closePeer(id) {
  const p = peers.get(id);
  if (!p) return;
  peers.delete(id);
  p.pc.close();
}

async function hostSignal({ from, session, data }) {
  const p = peers.get(from);
  if (!p || p.session !== session) return;
  if (data.description) {
    p.answer = data.description.sdp;
    data.description.sdp = tuneAnswer(p.answer, p.level / 2);
  }
  await acceptSignal(p, data);
}

async function acceptSignal(p, data) {
  if (data.description) {
    await p.pc.setRemoteDescription(data.description);
    for (const c of p.queue.splice(0)) await p.pc.addIceCandidate(c);
  } else if (data.candidate) {
    if (p.pc.remoteDescription) await p.pc.addIceCandidate(data.candidate);
    else p.queue.push(data.candidate);
  }
}

// Подсказываем браузеру, с какой скорости начинать: тогда картинка сразу хорошая,
// а не мутная, которая улучшается полминуты.
function tuneAnswer(sdp, bits) {
  return sdp.replace(/(a=fmtp:\d+ [^\r\n]*packetization-mode[^\r\n]*)/g, `$1;x-google-start-bitrate=${Math.round(bits / 1000)}`);
}

async function setLevel(p, { level, hint }) {
  if (p.pc.signalingState !== 'stable' || !p.answer) return;
  try {
    if (Math.abs(level - p.level) > 1000) {
      const sender = p.pc.getSenders().find((s) => s.track?.kind === 'video');
      const params = sender.getParameters();
      params.encodings[0].maxBitrate = Math.round(level);
      p.level = level;
      await sender.setParameters(params);
    }
    if (!hint) return;
    // Ту же подсказку можно дать и посреди фильма, но только через описание соединения.
    // Зрителя это не касается: применяем его прежний ответ с новым числом. Повтор того же
    // числа браузер не замечает, поэтому оно каждый раз чуть другое.
    await p.pc.setLocalDescription(await p.pc.createOffer());
    p.hints = (p.hints || 0) + 1;
    await p.pc.setRemoteDescription({ type: 'answer', sdp: tuneAnswer(p.answer, hint + (p.hints % 50) * 1000) });
  } catch (e) { if (peers.get(p.id) === p) console.error('level', e); }
}
$('quality').value = localStorage.getItem('cinemaQuality') || '8';
if (!$('quality').value) $('quality').value = '8';
$('quality').onchange = () => localStorage.setItem('cinemaQuality', $('quality').value); // применится при ближайшей проверке

setInterval(async () => {
  if (!me?.host || !peers.size) return;
  for (const p of peers.values()) {
    if (p.pc.connectionState !== 'connected') continue;
    const stats = await p.pc.getStats();
    const all = [...stats.values()];
    const r = all.find((x) => x.type === 'outbound-rtp' && x.kind === 'video');
    if (!r) continue;
    const back = all.find((x) => x.type === 'remote-inbound-rtp' && x.kind === 'video');
    const sent = p.at ? ((r.bytesSent - p.bytes) * 8000) / (r.timestamp - p.at) : 0;
    p.bytes = r.bytesSent; p.at = r.timestamp;
    const pair = stats.get(all.find((x) => x.type === 'transport')?.selectedCandidatePairId);
    if (r.framesSent && source?.playing) {
      setLevel(p, p.steady.update({
        now: performance.now() / 1000, limit: bitrate(), estimate: pair?.availableOutgoingBitrate,
        loss: back?.fractionLost || 0, rtt: back?.roundTripTime || 0,
      }));
    }
    p.shown = p.shown ? p.shown * 0.6 + sent * 0.4 : sent;
    p.slow = r.qualityLimitationReason === 'cpu' ? (p.slow || 0) + 1 : 0;
    const why = p.slow >= 15 ? ', не успевает процессор'
      : p.steady.limited() ? `, интернет тянет до ${(p.level / 1e6).toFixed(1)}` : '';
    p.text = r.frameHeight ? `${r.frameHeight}p, ${(p.shown / 1e6).toFixed(1)} Мбит/с${why}` : 'смотрит';
  }
  renderViewers();
}, 1000);

// ---------- зритель: приём видео ----------
let rx = null; // {pc, session, queue}
let failures = 0;

async function viewerSignal({ from, session, data }) {
  if (data.description?.type === 'offer') {
    rx?.pc.close();
    setSubTracks([]);
    const pc = new RTCPeerConnection({ iceServers: ice });
    const peer = rx = { pc, session, queue: [] };
    pc.ondatachannel = ({ channel }) => {
      peer.ctl = channel;
      channel.onmessage = (e) => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'subs') return setSubTracks(m.tracks);
        if (m.t === 'sub') return laterSub(m.i, m.text);
        if (m.t !== 'link' || !/^https:\/\/(?:[a-z0-9-]+\.)+(?:lhr\.life|trycloudflare\.com)$/i.test(m.url)) return;
        linkBase = m.url;
        if (ws.readyState > 1) { retry = 0; connect(); }
      };
    };
    const stream = new MediaStream();
    const v = makeVideo();
    v.autoplay = true;
    v.volume = volume;
    v.srcObject = stream;
    pc.ontrack = (e) => {
      stream.addTrack(e.track);
      // Запас почти в секунду прячет рывки сети; для фильма такая задержка незаметна.
      if ('jitterBufferTarget' in e.receiver) e.receiver.jitterBufferTarget = 800;
      if (e.track.kind === 'video') showVideo(v);
      v.play().then(() => { $('unblock').hidden = true; }, (err) => {
        if (err.name === 'NotAllowedError' && rx === peer) $('unblock').hidden = false;
      });
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) send({ t: 'signal', to: from, session, data: { candidate: e.candidate } });
    };
    pc.onconnectionstatechange = () => {
      if (rx !== peer) return;
      if (pc.connectionState === 'connected') { failures = 0; notice(null); }
      if (pc.connectionState === 'disconnected') notice('Связь с ведущим прервалась, жду восстановления…', true);
      if (pc.connectionState === 'failed') {
        if (++failures <= 3) {
          notice('Пробую соединиться с ведущим ещё раз…', true);
          setTimeout(() => { if (rx === peer) send({ t: 'ready' }); }, 1500);
        } else {
          notice('Прямое соединение с ведущим не проходит. Попробуйте другую сеть (например, раздать интернет с телефона) или отключить VPN.', true);
        }
      }
    };
    await acceptSignal(peer, data);
    const answer = await pc.createAnswer();
    // Без этого браузер принимает звук в моно.
    answer.sdp = answer.sdp.replace(/(a=fmtp:\d+ [^\r\n]*useinbandfec=1)(?![^\r\n]*stereo=1)/g, '$1;stereo=1;maxaveragebitrate=256000');
    await pc.setLocalDescription(answer);
    send({ t: 'signal', to: from, session, data: { description: pc.localDescription } });
  } else if (rx?.session === session) {
    await acceptSignal(rx, data);
  }
}

$('unblock').onclick = () => {
  $('unblock').hidden = true;
  video?.play().catch(() => {});
};

// ---------- общее состояние экрана ----------
function showVideo(v) {
  video = v;
  $('stage').replaceChildren(...(v ? [v] : []));
  hall.setVideo(v);
}

function applySource(s) {
  source = s;
  hall.setDimmed(!!s?.playing);
  if (!s && !me?.host && rx && video) {
    rx.pc.close();
    rx = null;
    showVideo(null);
    setSubTracks([]);
    $('unblock').hidden = true;
  }
  const file = s?.kind === 'file';
  $('transport').hidden = !file;
  // Собственный звук ведущего при показе экрана идёт мимо кинотеатра.
  $('volumeWrap').style.visibility = me?.host && s?.kind === 'screen' ? 'hidden' : '';
  if (file) {
    if (s.playing) setIcon('toggle', 'pause', 'Пауза (пробел)');
    else setIcon('toggle', 'play', 'Смотреть (пробел)');
    $('duration').textContent = clock(s.duration);
    if (!seeking) {
      $('time').textContent = clock(s.time);
      $('seek').value = s.duration ? (s.time / s.duration) * 1000 : 0;
    }
  }
}

function clock(sec) {
  const s = Math.floor(sec || 0);
  const h = Math.floor(s / 3600);
  const mm = Math.floor(s / 60) % 60;
  return `${h ? `${h}:${String(mm).padStart(2, '0')}` : mm}:${String(s % 60).padStart(2, '0')}`;
}

// ---------- управление ----------
let seeking = false;
$('toggle').onclick = () => control('toggle', 0);
$('back').onclick = () => control('skip', -10);
$('fwd').onclick = () => control('skip', 10);
$('seek').oninput = () => {
  seeking = true;
  $('time').textContent = clock(($('seek').value / 1000) * (source?.duration || 0));
};
$('seek').onchange = () => {
  seeking = false;
  control('seek', ($('seek').value / 1000) * (source?.duration || 0));
  $('seek').blur();
};
$('volume').oninput = () => {
  volume = $('volume').value / 100;
  sound.setVolume(volume);
  if (me?.host) { if (gain && !local?.nudge) gain.gain.value = volume; } else if (video) video.volume = volume;
};
$('flat').onclick = toggleFlat;
$('full').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
};
$('hostToggle').onclick = () => { $('hostPanel').hidden = !$('hostPanel').hidden; };

function toggleFlat() {
  const flat = document.body.classList.toggle('flat');
  if (flat) setIcon('flat', 'seats', 'Вернуться в зал (F)');
  else setIcon('flat', 'screen', 'Только экран (F)');
  hall.setPaused(flat);
  wake();
}

const canControl = () => !!me && (me.host || users.get(me.id)?.can !== false);

function renderRights() {
  const can = canControl();
  for (const id of ['toggle', 'back', 'fwd', 'seek']) $(id).disabled = !can;
  $('transport').title = can ? '' : 'Паузой и перемоткой управляет ведущий';
}

let idleTimer;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!document.activeElement?.matches('input:not([type=range]), select')) document.body.classList.add('idle');
  }, 3000);
}
for (const ev of ['pointermove', 'pointerdown', 'keydown']) addEventListener(ev, wake);

addEventListener('keydown', (e) => {
  if (!me || e.ctrlKey || e.altKey || e.metaKey) return;
  if (document.body.classList.contains('dressing')) {
    if (e.key === 'Escape') endDressing(false);
    return;
  }
  const typing = e.target.matches('input:not([type=range]), select');
  if (e.key === 'Escape' && typing) return e.target.blur();
  if (typing) return;
  if (e.code === 'Space') {
    if (e.target.matches('button')) return;
    e.preventDefault();
    if (source?.kind === 'file') control('toggle', 0);
  } else if (e.code === 'KeyF') toggleFlat();
  else if (/^Digit[1-4]$/.test(e.code)) makeNoise(NOISES[e.code.at(-1) - 1][0]);
  else if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && source?.kind === 'file') {
    e.preventDefault();
    control('skip', e.code === 'ArrowLeft' ? -10 : 10);
  } else if (e.key === 'Enter' && !e.target.matches('button')) {
    e.preventDefault();
    $('chatInput').focus();
  }
});

// ---------- чат и реакции ----------
$('chatForm').onsubmit = (e) => {
  e.preventDefault();
  const value = $('chatInput').value.trim();
  if (value) send({ t: 'chat', text: value });
  $('chatInput').value = '';
  $('chatInput').blur();
};

function logLine(user, message) {
  const li = document.createElement('li');
  if (user) {
    const b = document.createElement('b');
    b.textContent = user.name;
    b.style.color = user.color;
    li.append(b);
  } else li.className = 'sys';
  li.append(message);
  $('log').append(li);
  while ($('log').children.length > 40) $('log').firstChild.remove();
  setTimeout(() => li.classList.add('old'), 12000);
}

for (const emoji of ['😂', '😱', '🤨', '🤷', '❤️', '👏', '🍿', '😴']) {
  const b = document.createElement('button');
  b.textContent = emoji;
  b.title = 'Отправить реакцию';
  b.onclick = () => { send({ t: 'react', emoji }); b.blur(); };
  $('reactions').append(b);
}

// Тихие смайлики персонаж ещё и показывает.
const MOVES = { '😂': 'laugh', '😱': 'fear', '😴': 'sleep', '🤷': 'shrug', '👏': 'clap', '🍿': 'bite' };

// ---------- шумные реакции: только если разрешил ведущий ----------
const NOISES = [['clap', '👏', 'Хлопать'], ['whistle', '😗', 'Свистеть'], ['boo', '👎', 'Фууу'], ['popcorn', '🍿', 'Кинуть попкорн в экран']];
let noise = false;
let hushed = localStorage.getItem('cinemaHush') === 'yes';
const shown = new Map(); // когда последний раз всплывал смайлик этого человека
const canNoise = () => !!me && (me.host || noise);
function makeNoise(kind) { if (canNoise()) send({ t: 'fx', kind }); }

NOISES.forEach(([kind, emoji, label], i) => {
  const b = document.createElement('button');
  b.textContent = emoji;
  b.title = `${label} (${i + 1})`;
  b.setAttribute('aria-label', label);
  b.onclick = () => { makeNoise(kind); b.blur(); };
  $('fx').append(b);
});
{
  const b = document.createElement('button');
  b.id = 'hush';
  b.className = 'icon';
  $('fx').append(b);
  b.onclick = () => {
    hushed = !hushed;
    localStorage.setItem('cinemaHush', hushed ? 'yes' : 'no');
    renderNoise();
    b.blur();
  };
}

function renderNoise() {
  $('fx').hidden = !canNoise();
  // Те же хлопки и попкорн среди тихих смайликов уже не нужны.
  for (const b of $('reactions').children) b.hidden = canNoise() && ['👏', '🍿'].includes(b.textContent);
  if (hushed) setIcon('hush', 'hush', 'Звук реакций у вас выключен');
  else setIcon('hush', 'loud', 'Звук реакций у вас включён');
  sound.setMuted(hushed);
}

function noisy({ id, kind, seed }) {
  const user = users.get(id);
  if (!user) return;
  const flat = document.body.classList.contains('flat');
  const clap = hall.act(id, kind, seed);
  sound.play(kind, id, hall.whereIs(id), clap);
  if (kind === 'popcorn' && flat) flyPopcorn();
  // Кто долго хлопает, того показываем изредка, а не на каждый щелчок.
  const mark = `${id}:${kind}`;
  if ((kind === 'popcorn' && !flat) || performance.now() - (shown.get(mark) || -1e9) < 6000) return;
  shown.set(mark, performance.now());
  floatEmoji(user, NOISES.find((n) => n[0] === kind)[1]);
}

// В режиме «только экран» зала не видно, поэтому попкорн летит поверх картинки.
function flyPopcorn() {
  const [x, y] = [25 + Math.random() * 50, 20 + Math.random() * 40];
  for (let i = 0; i < 9; i++) {
    const d = document.createElement('div');
    d.className = 'corn';
    d.style.setProperty('--x', `${x + (Math.random() - 0.5) * 16}vw`);
    d.style.setProperty('--y', `${y + (Math.random() - 0.5) * 16}vh`);
    d.style.setProperty('--turn', `${Math.random() * 900 - 450}deg`);
    d.style.animationDelay = `${330 + Math.random() * 160}ms`;
    $('floaters').append(d);
    setTimeout(() => d.remove(), 3200);
  }
}

$('noise').checked = localStorage.getItem('cinemaNoise') === 'yes';
$('noise').onchange = () => {
  localStorage.setItem('cinemaNoise', $('noise').checked ? 'yes' : 'no');
  send({ t: 'noise', on: $('noise').checked });
};

function floatEmoji(user, emoji) {
  const d = document.createElement('div');
  d.className = 'floater';
  d.style.left = `${1 + Math.random() * 13}%`;
  const small = document.createElement('small');
  small.textContent = user?.name || '';
  d.append(emoji, small);
  $('floaters').append(d);
  setTimeout(() => d.remove(), 3300);
}

let noticeTimer;
function notice(message, sticky = false) {
  clearTimeout(noticeTimer);
  $('notice').hidden = !message;
  $('notice').textContent = message || '';
  if (message && !sticky) noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 12000);
}

// ---------- панель ведущего ----------
function renderViewers() {
  if (!me?.host) return;
  // Строки не пересоздаём: список обновляется каждые две секунды, и клик по галочке мог бы пропасть.
  for (const [id, row] of viewerRows) if (!users.has(id)) { row.li.remove(); viewerRows.delete(id); }
  for (const u of users.values()) {
    if (u.host) continue;
    let row = viewerRows.get(u.id);
    if (!row) {
      const [li, name, state, label, box] = ['li', 'span', 'span', 'label', 'input'].map((t) => document.createElement(t));
      state.className = 'state';
      label.className = 'check';
      box.type = 'checkbox';
      box.onchange = () => send({ t: 'rights', id: u.id, can: box.checked });
      label.append(box, 'Может ставить на паузу и перематывать');
      li.append(name, state, label);
      $('viewers').append(li);
      viewerRows.set(u.id, row = { li, name, state, box });
    }
    row.name.textContent = u.name;
    row.state.textContent = peers.get(u.id)?.text || 'в зале';
    row.box.checked = u.can !== false;
  }
  $('noViewers').hidden = viewerRows.size > 0;
}
const viewerRows = new Map();

$('newcomers').checked = localStorage.getItem('cinemaNewcomers') !== 'no';
$('newcomers').onchange = () => {
  localStorage.setItem('cinemaNewcomers', $('newcomers').checked ? 'yes' : 'no');
  send({ t: 'newcomers', can: $('newcomers').checked });
};

// ---------- субтитры ----------
// Ведущий рассылает текущую реплику каждой дорожки, а какую показывать, каждый решает у себя.
const subsByFilm = new Map(); // у ведущего: фильм -> {tracks: [{lang, title, cues}]}
let subTracks = [];           // [{label, lang}]
let subNow = [];              // что сейчас говорят на каждой дорожке
let subChoice = JSON.parse(localStorage.getItem('cinemaSubs') || 'null');
let subShift = 850;           // на сколько видео у зрителя отстаёт от сообщений ведущего, мс
let subLast = 0;

const localSubs = () => (local?.film && subsByFilm.get(local.film)?.tracks) || [];
const subLabels = () => localSubs().map((t) => ({ lang: t.lang, label: Object.values(trackName(t)).filter(Boolean).join(', ').slice(0, 80) || 'без названия' }));

function cueText(cues, time) {
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (cues[mid][0] <= time) lo = mid + 1; else hi = mid; }
  const found = new Set();
  for (let i = lo - 1; i >= Math.max(0, lo - 20); i--) if (cues[i][1] > time) found.add(cues[i][2]);
  return [...found].reverse().join('\n');
}

function sendSubs(peer) {
  if (peer.ctl.readyState !== 'open') return;
  peer.ctl.send(JSON.stringify({ t: 'subs', tracks: subLabels() }));
  if (local?.film) subNow.forEach((text, i) => { if (text) peer.ctl.send(JSON.stringify({ t: 'sub', i, text })); });
}

function announceSubs() {
  setSubTracks(subLabels());
  for (const p of peers.values()) sendSubs(p);
}

setInterval(() => {
  if (!local?.film || local.nudge) return;
  localSubs().forEach(({ cues }, i) => {
    const text = cueText(cues, local.video.currentTime);
    if (text === (subNow[i] || '')) return;
    setSub(i, text);
    for (const { ctl } of peers.values()) if (ctl.readyState === 'open') ctl.send(JSON.stringify({ t: 'sub', i, text }));
  });
}, 100);

setInterval(async () => {
  if (rx?.pc.connectionState !== 'connected') return;
  for (const r of (await rx.pc.getStats()).values()) {
    if (r.type !== 'inbound-rtp' || r.kind !== 'video' || !r.jitterBufferEmittedCount) continue;
    const { delay = 0, count = 0 } = rx.jitter || {};
    const frames = r.jitterBufferEmittedCount - count;
    if (frames > 0) subShift = Math.min(4000, ((r.jitterBufferDelay - delay) / frames) * 1000 + 50);
    rx.jitter = { delay: r.jitterBufferDelay, count: r.jitterBufferEmittedCount };
  }
}, 3000);

function laterSub(i, text) {
  const tracks = subTracks;
  subLast = Math.max(subLast, performance.now() + subShift); // порядок реплик не должен сбиться
  setTimeout(() => { if (tracks === subTracks) setSub(i, text); }, subLast - performance.now());
}

function setSub(i, text) {
  subNow[i] = text;
  if (String(i) === $('subs').value) showSub(text);
}

function showSub(text) {
  $('subText').textContent = text || '';
  hall.setSubtitle(text || '');
}

function setSubTracks(tracks) {
  subTracks = tracks;
  subNow = [];
  const options = [{ label: 'выключены' }, ...tracks].map(({ label }, i) => {
    const o = document.createElement('option');
    o.value = i ? i - 1 : '';
    o.textContent = label;
    return o;
  });
  $('subs').replaceChildren(...options);
  const same = subChoice ? tracks.findIndex((t) => t.label === subChoice.label) : -1;
  const wanted = same >= 0 || !subChoice ? same : tracks.findIndex((t) => t.lang && t.lang === subChoice.lang);
  $('subs').value = wanted >= 0 ? wanted : '';
  $('subsWrap').hidden = !tracks.length;
  showSub('');
}

$('subs').onchange = () => {
  subChoice = subTracks[$('subs').value] || null;
  localStorage.setItem('cinemaSubs', JSON.stringify(subChoice));
  showSub(subNow[$('subs').value]);
  $('subs').blur();
};

let tunnelOn = false;
let linkUrl = null;
function renderTunnel({ status, url, reason, service, other }) {
  if (url && url !== linkUrl) {
    if (linkUrl) notice('Адрес ссылки сменился. Кто уже в зале, останется. Для входа заново отправьте новую ссылку.', true);
    linkUrl = url;
    for (const p of peers.values()) sendLink(p);
  }
  tunnelOn = status === 'on' || status === 'starting';
  $('tunnelInfo').textContent = {
    off: 'Создайте ссылку и отправьте её зрителям. Она работает, пока запущен кинотеатр.',
    starting: 'Создаю ссылку…',
    on: 'Отправьте эту ссылку зрителям. По ней войдёт любой, кому она попадёт.',
    error: `Ссылка не работает. ${reason || ''} Попробуйте создать ещё раз.`,
  }[status];
  $('linkRow').hidden = status !== 'on';
  $('tunnelOther').hidden = status === 'off' || !other || other === service;
  $('link').value = url ? `${url}/#k=${roomKey}` : '';
  $('tunnelBtn').textContent = { on: 'Отключить ссылку', starting: 'Отменить' }[status] || 'Создать ссылку';
}
$('tunnelBtn').onclick = () => send({ t: 'tunnel', on: !tunnelOn });
$('tunnelOther').onclick = () => send({ t: 'tunnel', on: true, other: true });
function renderDirect(d) {
  $('directWrap').hidden = !d;
  if (!d) return;
  $('directInfo').textContent = d.ip
    ? `Или прямая ссылка. Нужен проброс TCP-порта ${d.port} на роутере.`
    : `Порт ${d.port} открыт, но внешний адрес узнать не удалось. Замените АДРЕС на свой внешний IP.`;
  $('direct').value = `http://${d.ip || 'АДРЕС'}:${d.port}/#k=${roomKey}`;
}
for (const [field, button] of [['link', 'copyLink'], ['direct', 'copyDirect']]) {
  $(field).onfocus = () => $(field).select();
  $(button).onclick = async () => {
    await navigator.clipboard.writeText($(field).value).catch(() => { $(field).select(); document.execCommand('copy'); });
    $(button).textContent = 'Скопировано';
    setTimeout(() => { $(button).textContent = 'Копировать'; }, 1500);
  };
}

addEventListener('beforeunload', (e) => { if (me?.host && local && users.size > 1) e.preventDefault(); });
