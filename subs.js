// Субтитры: достаём текстовые дорожки из фильма и берём файлы, лежащие рядом с ним.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const TEXT_SUBS = new Set(['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text']);
const SIDECAR = /\.(srt|vtt|ass|ssa)$/i;

const seconds = (t) => t.replace(',', '.').split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

const clean = (s) => s
  .replace(/\{\\[^}]*\}/g, '')
  .replace(/<\/?(?:b|i|u|s|c|v|font|span|ruby|rt|lang)\b[^>]*>/gi, '')
  .replace(/\\h|&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .trim();

// Понимает SRT и WebVTT. Возвращает [[начало, конец, текст], …] по порядку.
export function parseCues(text) {
  const time = '((?:\\d+:)?\\d{1,2}:\\d{1,2}[.,]\\d{1,3})';
  const line = new RegExp(`^\\s*${time}\\s*-->\\s*${time}`);
  const cues = [];
  let cue = null;
  for (const row of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const m = line.exec(row);
    if (m) cues.push(cue = [seconds(m[1]), seconds(m[2]), []]);
    else if (!row.trim()) cue = null;
    else cue?.[2].push(row);
  }
  return cues.map(([a, b, rows]) => [a, b, clean(rows.join('\n')).slice(0, 500)])
    .filter(([a, b, t]) => t && b > a)
    .sort((x, y) => x[0] - y[0]);
}

// Старые русские субтитры часто сохранены не в UTF-8, а в кодировке Windows.
export function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1251').decode(buf); }
}

// «Фильм.srt», «Фильм.rus.srt» рядом с «Фильм.mkv».
function findSidecars(film) {
  const { dir, name } = path.parse(film);
  const base = name.toLowerCase();
  return fs.readdirSync(dir).filter((n) => {
    const rest = n.toLowerCase();
    return SIDECAR.test(n) && rest.startsWith(base) && /^[ ._\-[(]/.test(rest.slice(base.length));
  }).slice(0, 12).map((n) => {
    const label = n.slice(name.length).replace(SIDECAR, '').replace(/^[ ._\-[(]+|[\])]+$/g, '');
    const isLang = /^[a-z]{2,3}$/i.test(label);
    return { file: path.join(dir, n), lang: isLang ? label.toLowerCase() : '', title: isLang ? '' : label || 'из файла' };
  });
}

// ffmpeg(args) запускает программу и ждёт её завершения.
export async function loadSubs(film, { cacheDir, ffmpeg }) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const temp = (n) => path.join(cacheDir, `${film.id}-${crypto.randomBytes(3).toString('hex')}-${n}.srt`);
  const cache = path.join(cacheDir, `${film.id}.subs.json`);
  let tracks = null;
  try { tracks = JSON.parse(fs.readFileSync(cache, 'utf8')); } catch { /* ещё не доставали */ }

  if (!tracks) {
    const jobs = film.subs.map((s) => ({ s, out: temp(s.index) }));
    try {
      // За один проход по файлу достаём все дорожки сразу.
      if (jobs.length) await ffmpeg(['-i', film.file, ...jobs.flatMap(({ s, out }) => ['-map', `0:${s.index}`, '-c:s', 'srt', '-f', 'srt', out])]);
      tracks = jobs.map(({ s, out }) => ({ lang: s.lang, title: s.title, cues: parseCues(fs.readFileSync(out, 'utf8')) })).filter((t) => t.cues.length);
      fs.writeFileSync(cache, JSON.stringify(tracks));
    } finally {
      for (const { out } of jobs) fs.rmSync(out, { force: true });
    }
  }

  for (const s of findSidecars(film.file)) {
    const plain = temp('in');
    const out = temp('out');
    try {
      if (fs.statSync(s.file).size > 10e6) continue;
      let text = decodeText(fs.readFileSync(s.file));
      if (/\.(ass|ssa)$/i.test(s.file)) {
        fs.writeFileSync(plain, text);
        await ffmpeg(['-f', 'ass', '-i', plain, '-f', 'srt', out]);
        text = fs.readFileSync(out, 'utf8');
      }
      const cues = parseCues(text);
      if (cues.length) tracks.push({ lang: s.lang, title: s.title, cues });
    } catch (e) {
      console.error(`Субтитры «${path.basename(s.file)}» не прочитались:`, e.message);
    } finally {
      for (const f of [plain, out]) fs.rmSync(f, { force: true });
    }
  }
  return tracks;
}
