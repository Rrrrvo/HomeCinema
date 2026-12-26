// Подготовка фильмов: выбор файла, разбор дорожек и переделка в вид, понятный браузеру.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { TEXT_SUBS, loadSubs } from './subs.js';

const KEEP_FILMS = 4; // сколько подготовленных фильмов хранить на диске
const COPY_AUDIO = new Set(['aac', 'mp3', 'opus', 'flac']);
const PICK_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.Opacity = 0
$owner.StartPosition = 'CenterScreen'; $owner.Show(); $owner.Activate()
$d = New-Object System.Windows.Forms.OpenFileDialog
$d.Title = 'Какой фильм показать? Можно выбрать сразу несколько серий'
$d.Multiselect = $true
$d.Filter = 'Видео|*.mkv;*.mp4;*.avi;*.mov;*.m4v;*.webm;*.ts;*.m2ts;*.wmv;*.mpg;*.mpeg;*.flv|Все файлы|*.*'
if ($d.ShowDialog($owner) -eq 'OK') {
  [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($d.FileNames -join [string][char]10)))
}
$owner.Close()`;

const run = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, { windowsHide: true, maxBuffer: 16e6, encoding: 'utf8' },
    (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve(stdout)));
});

const UNREADABLE = 'Не получилось прочитать этот файл. Возможно, он повреждён или скачан не до конца.';

export function createMedia({ root, onState, onQueue, onSubs }) {
  const exe = (name) => path.join(root, 'ffmpeg', `${name}.exe`);
  const available = process.platform === 'win32' && fs.existsSync(exe('ffmpeg')) && fs.existsSync(exe('ffprobe'));
  const cacheDir = path.join(root, '.cache');

  let state = { state: 'idle' };
  let film = null;   // {file, size, mtime, info, video, audio}
  let queue = [];    // что показать потом: {id, file, title, status, percent, film, ready}
  let taste = null;  // какую озвучку выбрали в прошлый раз: для следующей серии берём такую же
  const served = new Map(); // ключ в адресе -> файл; старые ключи живут, чтобы не оборвать текущий показ
  let job = null;    // {proc, part, cancelled}
  let picking = false;
  let encoder = null;
  const helpers = new Set(); // ffmpeg, достающие субтитры

  const queueView = () => queue.map(({ id, title, status, percent }) => ({ id, title, status, percent }));
  // auto — «показать сразу, даже если на экране что-то есть». Это команда на один раз, поэтому её не запоминаем.
  const set = ({ auto, ...s }) => { state = s; onState({ ...s, auto }); };
  const tell = () => onQueue(queueView());
  const fail = (text) => set({ ...(film ? film.info : {}), state: 'error', text });

  async function pick({ add } = {}) {
    if (picking) return;
    picking = true;
    try {
      let file = process.env.CINEMA_TEST && fs.readFileSync(process.env.CINEMA_PICK, 'utf8').trim();
      if (!file) {
        const code = Buffer.from(PICK_SCRIPT, 'utf16le').toString('base64');
        const out = await run('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', code]);
        file = Buffer.from(out.trim(), 'base64').toString('utf8');
      }
      if (!file) return onState({ ...state, back: true });
      const files = file.split(/\r?\n/).map((f) => f.trim()).filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'ru', { numeric: true, sensitivity: 'base' }));
      const later = add ? files : files.slice(1);
      if (!add && later.length) clearQueue();
      if (later.length) setTimeout(tell);
      queue.push(...later.map((f) => ({ id: crypto.randomUUID(), file: f, title: path.parse(f).name, status: 'wait', percent: 0 })));
      queue.splice(60);
      if (add) { tell(); prepareNext(); return; }
      cancel();
      film = null;
      set({ state: 'probing', title: path.parse(files[0]).name });
      film = await probe(files[0]);
      set({ ...film.info, state: 'choose' });
    } catch (e) {
      console.error('Выбор фильма:', e.stderr || e.message);
      fail(e.plain || UNREADABLE);
    } finally { picking = false; }
  }

  async function probe(file) {
    const stat = fs.statSync(file);
    const data = JSON.parse(await run(exe('ffprobe'),
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]));
    const video = data.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
    if (!video) throw Object.assign(new Error('нет видео'), { plain: 'В этом файле нет видео.' });
    const audio = data.streams.filter((s) => s.codec_type === 'audio');
    const main = audio.find((s) => s.disposition?.default) || audio[0];
    const hdr = ['smpte2084', 'arib-std-b67'].includes(video.color_transfer);
    const id = crypto.createHash('sha1').update(JSON.stringify([file, stat.size, stat.mtimeMs])).digest('hex').slice(0, 16);
    const allSubs = data.streams.filter((s) => s.codec_type === 'subtitle');
    return {
      id,
      subs: allSubs.filter((s) => TEXT_SUBS.has(s.codec_name))
        .map((s) => ({ index: s.index, lang: s.tags?.language || '', title: s.tags?.title || (s.disposition?.forced ? 'только надписи' : '') })),
      file, size: stat.size, mtime: stat.mtimeMs, video, audio, hdr,
      container: data.format.format_name,
      duration: Number(data.format.duration) || 0,
      info: {
        film: id,
        pictureSubs: allSubs.some((s) => !TEXT_SUBS.has(s.codec_name)),
        title: path.parse(file).name,
        video: { codec: video.codec_name, width: video.width, height: video.height, hdr, bit10: /10/.test(video.pix_fmt || '') },
        audio: audio.map((s) => ({
          index: s.index, codec: s.codec_name, channels: s.channels || 0,
          lang: s.tags?.language || '', title: s.tags?.title || '', main: s === main,
        })),
      },
    };
  }

  // Субтитры достаём параллельно с подготовкой: показ их не ждёт.
  async function sendSubs(f) {
    f.subsJob ??= loadSubs(f, { cacheDir, ffmpeg: helper }).catch((e) => {
      console.error('Субтитры не достались:', e.message);
      return null;
    });
    const tracks = await f.subsJob;
    onSubs({ film: f.id, tracks: tracks || [], failed: !tracks });
  }

  function helper(args) {
    return new Promise((resolve, reject) => {
      const proc = execFile(exe('ffmpeg'), ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', ...args], { windowsHide: true, maxBuffer: 4e6 },
        (err) => { helpers.delete(proc); if (err) reject(err); else resolve(); });
      helpers.add(proc);
      try { os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* не страшно */ }
    });
  }

  // Что придётся сделать с видео: ничего, переложить как есть или перекодировать.
  // HEVC и 10 бит перекодируем всегда: браузер такое видео открывает, но при показе
  // зрителям вкладка падает целиком (проверено на Chromium с NVIDIA).
  function mustEncode(f, force) {
    const { codec_name: codec, pix_fmt: pix = '' } = f.video;
    return force || f.hdr || !/^yuvj?420p$/.test(pix) || !['h264', 'vp9', 'av1'].includes(codec);
  }

  // Возвращает {file, encoded} — что отдавать браузеру, или null, если подготовку отменили.
  async function makeReady(f, my, { track: wanted, force, report }) {
    if (!fs.existsSync(f.file)) throw Object.assign(new Error('файл пропал'), { plain: 'Файл больше не находится на своём месте. Выберите его заново.' });
    sendSubs(f);
    const track = f.audio.find((s) => s.index === wanted) || f.audio[0];
    const encode = mustEncode(f, force);
    const audioOk = !track || (COPY_AUDIO.has(track.codec_name) && track.channels <= 2);
    if (!encode && audioOk && f.audio.length <= 1 && /matroska|webm|mp4/.test(f.container)) return { file: f.file, encoded: false };

    const id = crypto.createHash('sha1')
      .update(JSON.stringify([f.file, f.size, f.mtime, track?.index, encode])).digest('hex').slice(0, 16);
    const ready = path.join(cacheDir, `${id}.mp4`);
    fs.mkdirSync(cacheDir, { recursive: true });
    if (fs.existsSync(ready)) return { file: ready, encoded: encode };
    tidyCache();

    const space = fs.statfsSync(cacheDir);
    const need = encode ? Math.max(f.duration * 1.5e6, 1e9) : f.size * 1.05;
    if (space.bavail * space.bsize < need) {
      throw Object.assign(new Error('мало места'), { plain: `Не хватает места на диске: для подготовки нужно около ${Math.ceil(need / 1e9)} ГБ.` });
    }
    my.part = `${ready}.${crypto.randomBytes(3).toString('hex')}.part`;
    report({ encode, percent: 0, left: null });
    const enc = encode ? await findEncoder() : null;
    if (my.cancelled) return null;
    await convert(f, my, { track, enc, report });
    if (my.cancelled) return null;
    fs.renameSync(my.part, ready);
    return { file: ready, encoded: encode };
  }

  async function prepare(opts) {
    if (!film) return;
    cancel();
    const f = film;
    const chosen = f.audio.findIndex((s) => s.index === opts.track);
    if (chosen >= 0) taste = { at: chosen, count: f.audio.length, ...f.info.audio[chosen] };
    const my = job = { proc: null, cancelled: false };
    try {
      const done = await makeReady(f, my, { ...opts, report: (p) => set({ ...f.info, state: 'preparing', ...p }) });
      if (!done || my.cancelled) return;
      job = null;
      set({ ...f.info, state: 'ready', encoded: done.encoded, url: serve(done.file), auto: opts.auto });
      prepareNext();
    } catch (e) {
      if (my.cancelled) return;
      console.error('Подготовка фильма:', e.message);
      job = null;
      fail(e.plain || 'Не получилось подготовить фильм. Подробности в окне кинотеатра.');
    }
  }

  // ---------- очередь серий ----------
  // Следующую серию готовим заранее, пока идёт текущая: тогда между ними нет ожидания.
  function sameTrack(f) {
    const all = f.info.audio;
    const found = taste && (all.find((a) => a.lang === taste.lang && a.title === taste.title)
      || all.find((a) => a.lang && a.lang === taste.lang)
      || (all.length === taste.count && all[taste.at]));
    return (found || all.find((a) => a.main))?.index;
  }

  async function prepareNext() {
    const item = queue[0];
    if (!item || item.status !== 'wait' || job) return;
    const my = job = { proc: null, cancelled: false, item };
    item.status = 'preparing';
    tell();
    try {
      item.film ??= await probe(item.file);
      const done = my.cancelled ? null : await makeReady(item.film, my, {
        track: sameTrack(item.film), report: ({ percent }) => { item.percent = percent; tell(); },
      });
      if (!done || my.cancelled) return;
      Object.assign(item, { status: 'ready', ready: done });
    } catch (e) {
      if (my.cancelled) return;
      console.error(`Следующая серия «${item.title}»:`, e.stderr || e.message);
      item.status = 'error';
    }
    if (job === my) job = null;
    tell();
  }

  async function next() {
    while (queue[0]?.status === 'error') queue.shift();
    const item = queue.shift();
    if (!item || picking) return tell();
    if (item.ready) {
      cancel();
      film = item.film;
      set({ ...film.info, state: 'ready', encoded: item.ready.encoded, url: serve(item.ready.file), auto: true });
      sendSubs(film);
      tell();
      return prepareNext();
    }
    // Не успела подготовиться: готовим как обычный фильм и показываем, как только будет можно.
    cancel();
    film = null;
    tell();
    set({ state: 'probing', title: item.title });
    try {
      film = item.film || await probe(item.file);
    } catch (e) {
      console.error('Следующая серия:', e.stderr || e.message);
      return fail(e.plain || UNREADABLE);
    }
    await prepare({ track: sameTrack(film), auto: true });
  }

  function dropItem(id) {
    const item = queue.find((q) => q.id === id);
    if (!item) return;
    if (job?.item === item) cancel();
    queue = queue.filter((q) => q !== item);
    tell();
    if (state.state === 'ready') prepareNext();
  }

  function clearQueue() {
    if (job?.item) cancel();
    queue = [];
  }

  // Оставляем место новому фильму: лишние старые и недоделанные файлы убираем.
  function tidyCache() {
    const inUse = new Set([...served.values()].slice(-3)); // на экране и следующая серия
    for (const q of queue) if (q.ready) inUse.add(q.ready.file);
    const files = fs.readdirSync(cacheDir).filter((n) => /^[0-9a-f]{16}\.mp4(\.[0-9a-f]+\.part)?$/.test(n))
      .map((n) => path.join(cacheDir, n)).map((file) => ({ file, time: fs.statSync(file).mtimeMs }))
      .sort((a, b) => b.time - a.time);
    let kept = 0;
    for (const { file } of files) {
      if (inUse.has(file) || (file.endsWith('.mp4') && ++kept < KEEP_FILMS)) continue;
      try { fs.rmSync(file, { force: true }); } catch { /* файл занят, уберём в другой раз */ }
    }
  }

  // Видеокарта NVIDIA читает и уменьшает 4K быстрее процессора. Проверяем на первом кадре этого файла.
  async function canUseCuda(f, scale) {
    try {
      await run(exe('ffmpeg'), ['-nostdin', '-loglevel', 'error', '-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda',
        '-i', f.file, '-map', `0:${f.video.index}`, '-vf', scale, '-frames:v', '1', '-f', 'null', '-']);
      return true;
    } catch { return false; }
  }

  async function convert(f, my, { track, enc, report }) {
    const pq = f.video.color_transfer === 'smpte2084';
    const k = Math.min(1, 1920 / f.video.width, 1080 / f.video.height);
    const size = [f.video.width, f.video.height].map((v) => Math.round((v * k) / 2) * 2).join(':');
    const pix = f.hdr ? 'p010le' : 'nv12';
    const cudaScale = `scale_cuda=${size}:format=${pix},hwdownload,format=${pix}`;
    const cuda = enc && await canUseCuda(f, cudaScale);
    if (my.cancelled) return;
    const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-progress', 'pipe:1', '-nostats'];
    if (enc) args.push(...(cuda ? ['-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda'] : ['-hwaccel', 'auto']));
    args.push('-fflags', '+genpts', '-i', f.file, '-map', `0:${f.video.index}`);
    if (track) args.push('-map', `0:${track.index}`);
    if (enc) {
      const filters = [cuda ? cudaScale : `scale=${size}`];
      if (pq) {
        // HDR10: готовая таблица цветов втрое быстрее точного пересчёта, а на глаз почти не отличается.
        filters.push('scale=in_color_matrix=bt2020:in_range=tv', 'format=gbrp10le',
          'lut3d=assets/hdr-to-sdr.cube', 'scale=out_color_matrix=bt709:out_range=tv');
      } else if (f.hdr) {
        filters.push('zscale=t=linear:npl=100', 'format=gbrpf32le', 'zscale=p=bt709', 'tonemap=hable:desat=0', 'zscale=t=bt709:m=bt709:r=tv');
      }
      filters.push('format=nv12');
      args.push('-vf', filters.join(','), ...enc, '-g', '120');
      if (f.hdr) args.push('-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709');
    } else {
      args.push('-c:v', 'copy');
    }
    if (track) {
      if (COPY_AUDIO.has(track.codec_name) && track.channels <= 2) args.push('-c:a', 'copy');
      else args.push('-c:a', 'aac', '-b:a', '256k', '-ac', '2', '-af', 'aresample=async=1:first_pts=0');
    }
    args.push('-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1', '-f', 'mp4', my.part);

    return new Promise((resolve, reject) => {
      const proc = my.proc = spawn(exe('ffmpeg'), args, { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      try { os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* не страшно */ }
      const t0 = Date.now();
      let shown = 0;
      let errors = '';
      proc.stdout.on('data', (d) => {
        const us = [...String(d).matchAll(/out_time_us=(\d+)/g)].at(-1)?.[1];
        if (!us || !f.duration || my.cancelled || Date.now() - shown < 700) return;
        shown = Date.now();
        const done = Math.min(0.999, us / 1e6 / f.duration);
        const spent = (Date.now() - t0) / 1000;
        report({
          encode: !!enc, percent: Math.floor(done * 100),
          left: spent > 3 && done > 0.005 ? Math.round((spent * (1 - done)) / done) : null,
        });
      });
      proc.stderr.on('data', (d) => { errors = (errors + d).slice(-3000); });
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (my.cancelled) { fs.rm(my.part, { force: true }, () => {}); resolve(); }
        else if (code === 0) resolve();
        else { fs.rm(my.part, { force: true }, () => {}); reject(new Error(errors || `ffmpeg: код ${code}`)); }
      });
    });
  }

  // Видеокарта кодирует в разы быстрее процессора, поэтому сначала пробуем её.
  async function findEncoder() {
    if (encoder) return encoder;
    const variants = [
      ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '21', '-b:v', '0'],
      ['-c:v', 'h264_qsv', '-global_quality', '21'],
      ['-c:v', 'h264_amf', '-rc', 'cqp', '-qp_i', '20', '-qp_p', '22'],
    ];
    for (const v of variants) {
      try {
        await run(exe('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=0.3', '-pix_fmt', 'nv12', ...v, '-f', 'null', '-']);
        return (encoder = v);
      } catch { /* этой видеокарты нет */ }
    }
    // Быстрый режим даёт файл крупнее, но картинка та же, а ждать вдвое меньше.
    return (encoder = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '19', '-maxrate', '25M', '-bufsize', '50M']);
  }

  function serve(file) {
    const token = crypto.randomBytes(18).toString('base64url');
    served.set(token, file);
    return `/media/${token}`;
  }

  function cancel() {
    if (job) {
      job.cancelled = true;
      job.proc?.kill();
      if (job.item) { job.item.status = 'wait'; job.item.percent = 0; }
      job = null;
    }
  }

  // Отдаёт фильм странице ведущего кусками, чтобы работала перемотка.
  function handle(req, res) {
    const token = req.url.slice('/media/'.length).split('?')[0];
    let size;
    const file = served.get(token);
    try { if (file) size = fs.statSync(file).size; } catch { /* файл убрали */ }
    if (size === undefined || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(404);
      return res.end();
    }
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let start = 0;
    let end = size - 1;
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); }
      else start = Math.max(0, size - Number(m[2]));
      if (start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` });
        return res.end();
      }
    }
    const type = { '.mkv': 'video/x-matroska', '.webm': 'video/webm' }[path.extname(file).toLowerCase()] || 'video/mp4';
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Cache-Control': 'no-store' };
    if (m) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    res.writeHead(m ? 206 : 200, headers);
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(file, { start, end });
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }

  return {
    available, pick, prepare, handle, next, drop: dropItem,
    cancel() {
      cancel();
      set(film ? { ...film.info, state: 'choose' } : { state: 'idle' });
    },
    // После обновления страницы фильм можно включить снова одной кнопкой.
    current: () => ({ ...(state.state === 'ready' ? { ...film.info, state: 'choose', again: true } : state) }),
    queue: queueView,
    shutdown() { cancel(); for (const p of helpers) p.kill(); },
  };
}
