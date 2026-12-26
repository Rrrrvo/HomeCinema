// Сервер комнаты: раздаёт страницу и передаёт короткие сообщения между зрителями.
// Сам фильм через него не идёт: видео передаётся напрямую из браузера в браузер (WebRTC).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createMedia } from './media.js';
import { CHANNELS, findChannel, latestTrailers } from './trailers.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const THREE_DIR = path.join(ROOT, 'node_modules', 'three');

let config = {};
const configPath = path.join(ROOT, 'config.json');
if (fs.existsSync(configPath)) {
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    console.error('config.json не читается, беру настройки по умолчанию:', e.message);
  }
}

const PORT = Number(process.env.PORT || config.port || 8090);
const ICE = config.iceServers || [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
const OPEN_PORT = config.openPort === true || process.env.OPEN_PORT === '1'; // вход напрямую через проброшенный порт
const MAX_USERS = 12;
const HOST_KEY = crypto.randomBytes(18).toString('base64url');
const ROOM_KEY = crypto.randomBytes(9).toString('base64url');

// ---------- статика ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.bin': 'application/octet-stream',
};
const gzCache = new Map();

// Версия и контрольные суммы 3D-библиотеки: по ним браузер зрителя проверяет копию с CDN.
const threeInfo = JSON.stringify({
  version: JSON.parse(fs.readFileSync(path.join(THREE_DIR, 'package.json'), 'utf8')).version,
  files: Object.fromEntries(
    ['build/three.module.js', 'build/three.core.js'].map((f) => [
      f, `sha384-${crypto.createHash('sha384').update(fs.readFileSync(path.join(THREE_DIR, f))).digest('base64')}`,
    ]),
  ),
});

// Сколько весят модели зала: страница показывает, сколько процентов уже загружено.
const modelBytes = ['hall.bin', 'people.bin'].reduce((n, f) => n + fs.statSync(path.join(PUBLIC, 'models', f)).size, 0);

function resolveFile(urlPath) {
  let base = PUBLIC;
  let rel = urlPath === '/' ? '/index.html' : urlPath;
  if (rel.startsWith('/three/')) {
    base = THREE_DIR;
    rel = rel.slice('/three'.length);
    if (!rel.startsWith('/build/') && !rel.startsWith('/examples/jsm/')) return null;
  }
  const file = path.normalize(path.join(base, rel));
  if (!file.startsWith(base + path.sep) || !MIME[path.extname(file)]) return null;
  return file;
}

const media = createMedia({
  root: ROOT,
  onState: (m) => send(getHost(), { t: 'media', media: m }),
  onQueue: (queue) => send(getHost(), { t: 'queue', queue }),
  onSubs: (m) => send(getHost(), { t: 'subs', ...m }),
});

const server = http.createServer((req, res) => {
  if (req.url.startsWith('/media/')) return media.handle(req, res);
  let file = null;
  try {
    file = resolveFile(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  } catch { /* кривой адрес */ }
  let stat;
  try { stat = file && fs.statSync(file); } catch { /* нет файла */ }
  if (!stat?.isFile() || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Не найдено');
  }
  const stamp = `${file}:${stat.mtimeMs}`;
  let body = gzCache.get(stamp);
  if (!body) {
    let raw = fs.readFileSync(file);
    if (path.basename(file) === 'index.html') raw = raw.toString('utf8').replace('/*THREE*/null', () => threeInfo).replace('/*MODELS*/0', modelBytes);
    body = zlib.gzipSync(raw);
    gzCache.set(stamp, body);
  }
  const headers = {
    'Content-Type': MIME[path.extname(file)],
    'Cache-Control': file.startsWith(THREE_DIR) ? 'public, max-age=86400' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    Vary: 'Accept-Encoding',
  };
  if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) headers['Content-Encoding'] = 'gzip';
  else body = zlib.gunzipSync(body);
  headers['Content-Length'] = body.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
});

// ---------- комната ----------
const SEAT_ROWS = 6;
const SEAT_COLS = 11;
const SEAT_COUNT = SEAT_ROWS * SEAT_COLS;
// Сначала лучшие места: середина третьего ряда, рядом друг с другом.
const seatOrder = [...Array(SEAT_COUNT).keys()].sort((a, b) => seatScore(a) - seatScore(b));
function seatScore(i) {
  const row = Math.floor(i / SEAT_COLS);
  return Math.abs(row - 2) * 20 + Math.abs((i % SEAT_COLS) - 5) + (i % SEAT_COLS > 5 ? 0 : 0.5);
}

const users = new Map(); // id -> {id, ws, name, color, seat, yaw, pitch, host}
let nextId = 1;
let source = null; // что сейчас на экране, сообщает ведущий

// Кому можно ставить на паузу и перематывать. Помним по метке страницы (cid): номер зрителя
// меняется, когда он переподключается. Метку никому не пересылаем.
const rights = new Map();
let newcomersCan = true;
let noise = false; // разрешил ли ведущий зрителям хлопать, свистеть и кидать попкорн
let voice = false; // …и говорить голосом
let scene = 0; // какой зал выбрал ведущий (номер из halls.js)

const pub = ({ id, name, color, look, seat, yaw, pitch, host, can, talking }) => ({ id, name, color, look, seat, yaw, pitch, host, can, talking });

// Внешность — это номера вариантов из people.js. Пропускаем только знакомые поля и небольшие целые числа.
const LOOK = ['skin', 'hair', 'hairColor', 'hat', 'hatColor', 'glasses', 'beard', 'top', 'color', 'held', 'stickers'];
const cleanLook = (l) => Object.fromEntries(LOOK.filter((k) => Number.isInteger(l?.[k]) && l[k] >= 0 && l[k] < 32).map((k) => [k, l[k]]));
const cleanColor = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#e0a458');

// Как часто один зритель может шуметь, мс.
const NOISE = { clap: 700, whistle: 1200, boo: 1600, popcorn: 600 };
const send = (u, msg) => { if (u?.ws.readyState === 1) u.ws.send(JSON.stringify(msg)); };
const broadcast = (msg, exceptId) => { for (const u of users.values()) if (u.id !== exceptId) send(u, msg); };
const getHost = () => [...users.values()].find((u) => u.host);
const seatTaken = (seat) => [...users.values()].some((u) => u.seat === seat);
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const num = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);
const sameKey = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });
wss.on('error', () => {}); // ошибки порта обрабатывает server.on('error')

wss.on('connection', (ws) => {
  let me = null;
  let budget = 200; // защита от флуда
  const refill = setInterval(() => { budget = Math.min(200, budget + 60); }, 1000);
  const authTimer = setTimeout(() => { if (!me) ws.close(4001, 'auth'); }, 10000);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error', () => {});

  ws.on('message', (raw) => {
    if (budget-- <= 0) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;

    if (!me) {
      if (m.t !== 'hello') return;
      const host = sameKey(m.key, HOST_KEY);
      if (!host && !sameKey(m.key, ROOM_KEY)) return ws.close(4003, 'key');
      if (host) {
        const old = getHost();
        if (old) { drop(old); old.ws.close(4009, 'replaced'); }
      }
      if (users.size >= MAX_USERS) return ws.close(4008, 'full');
      clearTimeout(authTimer);
      const wanted = Number.isInteger(m.seat) && m.seat >= 0 && m.seat < SEAT_COUNT && !seatTaken(m.seat);
      const cid = text(m.cid, 40);
      me = {
        id: nextId++, ws, host, cid,
        can: host || (rights.get(cid) ?? newcomersCan),
        name: text(m.name, 24) || (host ? 'Ведущий' : 'Гость'),
        color: cleanColor(m.color),
        look: cleanLook(m.look),
        noisy: {},
        talking: false,
        seat: wanted ? m.seat : seatOrder.find((s) => !seatTaken(s)),
        yaw: 0, pitch: 0,
      };
      users.set(me.id, me);
      send(me, {
        t: 'welcome', id: me.id, host, ice: ICE, source, noise, voice, scene, stage: stageView(), trailer: trailerView(),
        users: [...users.values()].map(pub),
        ...(host ? { roomKey: ROOM_KEY, tunnel: tunnelState, ffmpeg: media.available, trailerChannels: CHANNELS, media: media.current(), queue: media.queue(), direct: OPEN_PORT ? { ip: publicIp, port: PORT } : null } : {}),
      });
      broadcast({ t: 'join', user: pub(me) }, me.id);
      if (stage?.kind === 'check') showStage();
      console.log(`+ ${me.name}${host ? ' (ведущий)' : ''}, в зале: ${users.size}`);
      return;
    }
    if (!users.has(me.id)) return;

    switch (m.t) {
      case 'look':
        me.yaw = num(m.yaw, -Math.PI, Math.PI);
        me.pitch = num(m.pitch, -1.5, 1.5);
        broadcast({ t: 'look', id: me.id, yaw: me.yaw, pitch: me.pitch }, me.id);
        break;
      case 'seat':
        if (Number.isInteger(m.seat) && m.seat >= 0 && m.seat < SEAT_COUNT && !seatTaken(m.seat)) {
          me.seat = m.seat;
          broadcast({ t: 'seat', id: me.id, seat: me.seat });
        }
        break;
      case 'chat': {
        const msg = text(m.text, 400);
        if (msg) broadcast({ t: 'chat', id: me.id, text: msg });
        break;
      }
      case 'react': {
        const emoji = text(m.emoji, 8);
        if (emoji) broadcast({ t: 'react', id: me.id, emoji });
        break;
      }
      case 'dress': // переоделся
        me.look = cleanLook(m.look);
        me.color = cleanColor(m.color);
        broadcast({ t: 'dress', id: me.id, look: me.look, color: me.color });
        break;
      case 'noise': // ведущий включает шумные реакции зрителям
        if (!me.host || noise === (m.on === true)) break;
        noise = m.on === true;
        broadcast({ t: 'noise', on: noise });
        break;
      case 'fx': {
        const pause = Object.hasOwn(NOISE, m.kind) && NOISE[m.kind];
        const now = Date.now();
        if (!pause || !(me.host || noise) || now - (me.noisy[m.kind] || 0) < pause) break;
        me.noisy[m.kind] = now;
        const to = m.kind === 'popcorn' && m.to !== me.id && users.has(m.to) ? m.to : undefined; // попкорн можно кинуть и в соседа
        broadcast({ t: 'fx', id: me.id, kind: m.kind, to, seed: crypto.randomInt(2 ** 31) });
        break;
      }
      case 'voice': // ведущий разрешает голосовой чат
        if (!me.host || voice === (m.on === true)) break;
        voice = m.on === true;
        for (const u of users.values()) u.talking = false;
        broadcast({ t: 'voice', on: voice });
        break;
      case 'talk': // кто сейчас говорит; сам голос идёт напрямую через ведущего
        if (m.on === true && !voice) break;
        if (me.talking === (m.on === true)) break;
        me.talking = m.on === true;
        broadcast({ t: 'talk', id: me.id, on: me.talking });
        break;
      case 'scene':
        if (!me.host || !Number.isInteger(m.scene) || m.scene < 0 || m.scene > 15 || m.scene === scene) break;
        scene = m.scene;
        broadcast({ t: 'scene', scene });
        break;
      case 'stage':
        if (me.host) hostStage(m);
        break;
      case 'imready':
        if (stage?.kind !== 'check') break;
        stage.ready.add(me.id);
        checkReady();
        break;
      case 'signal': { // переговоры WebRTC: только между ведущим и зрителем
        const to = users.get(m.to);
        if (to && to.host !== me.host) send(to, { t: 'signal', from: me.id, session: m.session, data: m.data });
        break;
      }
      case 'ready': // зритель готов принимать видео
        if (!me.host) send(getHost(), { t: 'ready', from: me.id });
        break;
      case 'control': // зритель просит паузу или перемотку
        if (!me.host && me.can && ['toggle', 'seek', 'skip'].includes(m.action)) {
          send(getHost(), { t: 'control', from: me.id, action: m.action, value: num(m.value, -1e6, 1e6) });
        }
        break;
      case 'rights': { // ведущий разрешает или запрещает паузу одному зрителю
        const to = users.get(m.id);
        if (!me.host || !to || to.host) break;
        if (to.cid) rights.set(to.cid, m.can === true);
        setCan(to, m.can === true);
        break;
      }
      case 'newcomers': // …и всем, кому отдельно ничего не назначал
        if (!me.host) break;
        newcomersCan = m.can === true;
        for (const u of users.values()) if (!u.host && !rights.has(u.cid)) setCan(u, newcomersCan);
        break;
      case 'source':
        if (me.host) {
          source = m.source && {
            session: text(m.source.session, 40),
            kind: m.source.kind === 'file' ? 'file' : 'screen',
            title: text(m.source.title, 200),
            playing: !!m.source.playing,
            time: num(m.source.time, 0, 1e6),
            duration: num(m.source.duration, 0, 1e6),
          };
          if (source && trailer) setTrailer(null);
          broadcast({ t: 'source', source }, me.id);
        }
        break;
      case 'trailerList':
        if (me.host) latestTrailers(m.channels).catch(() => []).then((list) => send(me, { t: 'trailerList', list }));
        break;
      case 'trailerChannel':
        if (me.host) findChannel(text(m.q, 200)).then((found) => send(me, { t: 'trailerChannel', ...found }));
        break;
      case 'trailer': // что сейчас идёт перед фильмом; ведёт показ страница ведущего
        if (!me.host) break;
        if (m.off) setTrailer(null);
        else if (/^[\w-]{11}$/.test(m.id)) {
          setTrailer({ id: m.id, title: text(m.title, 100), n: num(m.n, 1, 99), of: num(m.of, 1, 99), time: num(m.time, 0, 3600), playing: true, wait: null, at: Date.now() });
        } else if (trailer) setTrailer({ ...trailer, time: num(m.time, 0, 3600), playing: m.playing === true, wait: Number.isFinite(m.wait) ? num(m.wait, 0, 100) : null, at: Date.now() });
        break;
      case 'mediaPick':
        if (me.host && media.available) media.pick({ add: m.add === true });
        break;
      case 'mediaPrepare':
        if (me.host && media.available) media.prepare({ track: m.track, force: m.force === true });
        break;
      case 'mediaNext':
        if (me.host) media.next();
        break;
      case 'mediaDrop':
        if (me.host) media.drop(m.id);
        break;
      case 'mediaCancel':
        if (me.host) media.cancel();
        break;
      case 'tunnel':
        if (me.host) (m.other ? switchTunnel() : m.on ? startTunnel() : stopTunnel());
        break;
    }
  });

  ws.on('close', () => {
    clearInterval(refill);
    clearTimeout(authTimer);
    if (me) drop(me);
  });
});

function setCan(u, can) {
  if (u.can === can) return;
  u.can = can;
  broadcast({ t: 'can', id: u.id, can });
}

// ---------- перед фильмом и в перерыве ----------
// Что происходит вместо фильма: «все готовы?», отсчёт или антракт. Время считает сервер,
// чтобы цифры у всех совпадали, а команду начать получает ведущий.
let stage = null; // {kind: 'check', ready} | {kind: 'count', until, why, title} | {kind: 'break', until}
let stageTimer = null;
const stageView = () => stage && {
  kind: stage.kind, why: stage.why, title: stage.title,
  ready: stage.ready && [...stage.ready].filter((id) => users.has(id)),
  left: stage.until && Math.max(0, stage.until - Date.now()),
};
const showStage = (extra) => broadcast({ t: 'stage', stage: stageView(), ...extra });

function setStage(next, extra) {
  clearTimeout(stageTimer);
  stage = next;
  if (stage?.until) stageTimer = setTimeout(stageOver, stage.until - Date.now());
  showStage(extra);
}

function stageOver() {
  const { kind, why } = stage;
  if (kind === 'break') { setStage({ kind: 'check', ready: new Set() }, { bell: true }); return; }
  setStage(null);
  send(getHost(), { t: 'go', why });
}

function startCount() {
  if (trailer && trailer.wait !== 100) { // начинать ещё нечего: пусть трейлеры идут дальше
    setStage(null);
    broadcast({ t: 'soon' });
  } else setStage({ kind: 'count', why: 'start', until: Date.now() + 3900 });
}

function checkReady() {
  if (stage?.kind !== 'check') return;
  if (users.size && [...users.keys()].every((id) => stage.ready.has(id))) startCount();
  else showStage();
}

// ---------- трейлеры ----------
let trailer = null; // {id, title, n, of, time, playing, wait, at}
const trailerView = () => {
  if (!trailer) return null;
  const { at, ...t } = trailer;
  return { ...t, time: t.time + (t.playing ? (Date.now() - at) / 1000 : 0) };
};
function setTrailer(next) {
  if (!next && !trailer) return;
  trailer = next;
  for (const u of users.values()) if (!u.host) send(u, { t: 'trailer', trailer: trailerView() });
}

function hostStage({ kind, minutes, title }) {
  if (kind === 'check') { setStage({ kind, ready: new Set([getHost().id]) }); checkReady(); }
  if (kind === 'go') startCount();
  if (kind === 'next') setStage({ kind: 'count', why: 'next', title: text(title, 200), until: Date.now() + 10000 });
  if (kind === 'break') setStage({ kind, until: Date.now() + num(minutes, 1, 60) * 60000 });
  if (kind === 'more' && stage?.kind === 'break') setStage({ ...stage, until: Math.min(stage.until + 5 * 60000, Date.now() + 3600000) });
  if (kind === 'off' && stage) setStage(null);
}

function drop(u) {
  if (!users.delete(u.id)) return;
  broadcast({ t: 'leave', id: u.id });
  if (u.host) {
    source = null;
    broadcast({ t: 'source', source: null });
    if (stage) setStage(null);
    if (trailer) setTrailer(null);
  } else checkReady();
  console.log(`- ${u.name}, в зале: ${users.size}`);
}

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);
// По этому сигналу страница понимает, что связь жива, и сама переподключается, если он пропал.
setInterval(() => broadcast({ t: 'tick' }), 8000);

// ---------- ссылка для зрителей ----------
// Основной сервис — Cloudflare, запасной — localhost.run через встроенный в Windows ssh.
const CLOUDFLARED = path.join(ROOT, 'cloudflared', 'cloudflared.exe');
const SERVICES = [
  fs.existsSync(CLOUDFLARED) && {
    name: 'Cloudflare',
    command: CLOUDFLARED,
    args: ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`],
    // Адрес печатается раньше, чем начинает работать, поэтому ждём ещё и соединения.
    findUrl: (out) => /Registered tunnel connection/.test(out)
      && out.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/i)?.[0],
  },
  {
    name: 'localhost.run',
    command: 'ssh',
    args: [
      '-T',
      '-o', 'StrictHostKeyChecking=accept-new',
      '-o', 'UserKnownHostsFile=.tunnel_known_hosts',
      '-o', 'PubkeyAuthentication=no', // личные ssh-ключи наружу не предлагаем
      '-o', 'ServerAliveInterval=30',
      '-o', 'ExitOnForwardFailure=yes',
      '-o', 'ConnectTimeout=15',
      '-R', `80:127.0.0.1:${PORT}`,
      'nokey@localhost.run',
    ],
    findUrl: (out) => {
      const host = out.match(/\b(?:[a-z0-9-]+\.)+lhr\.life\b/gi)?.at(-1);
      return host && `https://${host}`;
    },
  },
].filter(Boolean);
let serviceIndex = 0;

let tunnelProc = null;
let tunnelState = { status: 'off', url: null, service: SERVICES[0].name };
let tunnelWanted = false; // ведущий хочет ссылку: если она оборвётся, создаём новую сами
let tunnelFails = 0;
let tunnelRetry = null;
let tunnelCheck = null;

function setTunnel(state) {
  tunnelState = { ...state, service: SERVICES[serviceIndex].name, other: SERVICES[(serviceIndex + 1) % SERVICES.length].name };
  send(getHost(), { t: 'tunnel', tunnel: tunnelState });
}

function tunnelLost(reason) {
  clearInterval(tunnelCheck);
  const proc = tunnelProc;
  tunnelProc = null;
  proc?.kill();
  if (!tunnelWanted) return;
  if (++tunnelFails > 6) {
    tunnelWanted = false;
    return setTunnel({ status: 'error', url: null, reason });
  }
  // Сервис не отвечает второй раз подряд — пробуем другой.
  if (tunnelFails % 2 === 0) serviceIndex = (serviceIndex + 1) % SERVICES.length;
  console.log(`${reason} Создаю новую ссылку…`);
  setTunnel({ status: 'starting', url: null });
  clearTimeout(tunnelRetry);
  tunnelRetry = setTimeout(startTunnel, Math.min(15000, 1000 * 2 ** (tunnelFails - 1)));
}

// Раз в 20 секунд открываем собственную ссылку снаружи: сервис может отключить адрес молча.
function watchTunnel(proc, url) {
  clearInterval(tunnelCheck);
  let dead = 0;   // сервис ответил, что такого адреса нет
  let silent = 0; // ответа не было: возможно, просто медленная сеть, поэтому терпим дольше
  tunnelCheck = setInterval(async () => {
    let ok = false;
    let answered = false;
    try {
      const r = await fetch(`${url}/icon.svg`, { signal: AbortSignal.timeout(18000), cache: 'no-store' });
      ok = r.ok && (await r.text()).startsWith('<svg');
      answered = r.status !== 429;
    } catch { /* не ответила */ }
    if (tunnelProc !== proc || tunnelState.url !== url) return;
    if (ok) { dead = silent = tunnelFails = 0; return; }
    if (answered) dead++; else silent++;
    if (dead >= 3 || silent >= 9) tunnelLost('Ссылка перестала открываться.');
  }, 20000);
}

// «Другой адрес»: у зрителя мог быть заблокирован именно этот сервис.
function switchTunnel() {
  stopTunnel();
  serviceIndex = (serviceIndex + 1) % SERVICES.length;
  startTunnel();
}

function startTunnel() {
  clearTimeout(tunnelRetry);
  tunnelWanted = true;
  if (tunnelProc) return;
  setTunnel({ status: 'starting', url: null });
  let output = '';
  const service = SERVICES[serviceIndex];
  const proc = spawn(service.command, service.args, { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  tunnelProc = proc;
  const timer = setTimeout(() => {
    if (tunnelProc === proc && tunnelState.status === 'starting') {
      tunnelLost('Сервис ссылок не ответил за 40 секунд.');
    }
  }, 40000);
  const onData = (d) => {
    if (tunnelProc !== proc) return;
    // Вместе с адресом сервис рисует большой QR-код, поэтому запас большой.
    output = (output + d).slice(-100000);
    const url = service.findUrl(output);
    if (url && url !== tunnelState.url) {
      setTunnel({ status: 'on', url });
      watchTunnel(proc, url);
      console.log(`Ссылка для зрителей: ${url}/#k=${ROOM_KEY} (${service.name})`);
    }
  };
  proc.stdout.on('data', onData);
  proc.stderr.on('data', onData);
  proc.on('error', (e) => finish(`Не удалось запустить ${service.name}: ${e.message}`));
  proc.on('exit', () => finish('Соединение с сервисом ссылок закрылось.'));
  function finish(reason) {
    clearTimeout(timer);
    if (tunnelProc === proc) tunnelLost(reason);
  }
}

function stopTunnel() {
  tunnelWanted = false;
  tunnelFails = 0;
  clearTimeout(tunnelRetry);
  clearInterval(tunnelCheck);
  const proc = tunnelProc;
  tunnelProc = null;
  proc?.kill();
  setTunnel({ status: 'off', url: null });
}

process.on('exit', () => { tunnelProc?.kill(); media.shutdown(); });
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(0));

// ---------- внешний адрес для прямой ссылки (STUN) ----------
let publicIp = null;
function findPublicIp() {
  const socket = dgram.createSocket('udp4');
  const query = Buffer.alloc(20);
  query.writeUInt16BE(1, 0);
  query.writeUInt32BE(0x2112a442, 4);
  crypto.randomFillSync(query, 8, 12);
  return new Promise((resolve) => {
    const done = (ip) => { clearTimeout(timer); socket.close(); resolve(ip); };
    const timer = setTimeout(() => done(null), 3000);
    socket.on('error', () => done(null));
    socket.on('message', (b) => {
      if (b.length < 20 || !b.subarray(4, 20).equals(query.subarray(4, 20))) return;
      for (let o = 20; o + 12 <= b.length;) {
        const type = b.readUInt16BE(o);
        const len = b.readUInt16BE(o + 2);
        if (type === 0x20 && b[o + 5] === 1) {
          return done([...b.subarray(o + 8, o + 12)].map((v, i) => v ^ query[4 + i]).join('.'));
        }
        o += 4 + len + ((4 - (len % 4)) % 4);
      }
    });
    for (let i = 0; i < 3; i++) socket.send(query, 19302, 'stun.l.google.com', () => {});
  });
}
if (OPEN_PORT) publicIp = await findPublicIp();

// ---------- запуск ----------
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`Порт ${PORT} занят. Возможно, кинотеатр уже запущен в другом окне.`);
  } else console.error(e.message);
  process.exit(1);
});

// По умолчанию слушаем только этот компьютер: снаружи в зал можно попасть лишь через созданную ссылку.
server.listen(PORT, OPEN_PORT ? '0.0.0.0' : '127.0.0.1', () => {
  const hostUrl = `http://localhost:${PORT}/#host=${HOST_KEY}`;
  console.log('\n  КИНОТЕАТР ЗАПУЩЕН');
  console.log(`  Ваш вход (никому не отправляйте): ${hostUrl}`);
  console.log('  Не закрывайте это окно до конца фильма.\n');
  if (process.env.CINEMA_TEST) console.log(`ROOM_KEY=${ROOM_KEY}`);
  if (process.platform === 'win32' && !process.env.CINEMA_TEST) {
    spawn('rundll32', ['url.dll,FileProtocolHandler', hostUrl], { detached: true, stdio: 'ignore' }).unref();
  }
});
