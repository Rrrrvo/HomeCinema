// Свежие русские трейлеры: берём открытые ленты нескольких каналов YouTube, ключ для этого не нужен.
// Сами ролики каждый зритель смотрит в проигрывателе YouTube, кинотеатр их не скачивает.
export const CHANNELS = [
  { id: 'UC6A-Z0jDKemh9-CwGbj5yog', name: 'Kinoman' },
  { id: 'UCbd7vzvz5wFe7r_KaW5tQUw', name: 'FRESH Trailers' },
  { id: 'UCuFKgy1b8H0MG-uz47-4GUg', name: 'HypeFilms' },
];
const SITE = 'https://www.youtube.com';
const FRESH = 30 * 60000; // чаще новых не ищем
const MARKS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) => (
  dec || hex ? String.fromCodePoint(parseInt(dec || hex, dec ? 10 : 16)) : MARKS[name] ?? all));

// «ОРУЖЕЙНЫЙ БАРОН 2 Русский трейлер (4K Дубляж, 2027) Николас Кейдж» -> «Оружейный барон 2»
export function filmName(title) {
  let s = title.replace(/\p{Extended_Pictographic}|\uFE0F/gu, ' ')
    .split(/\s[—–|]\s|\s-\s|\s*\((?!\d+\s*(?:й\s*)?сезон|сезон)|\s*(?:русский|официальный|финальный|новый|дублированный)?\s*(?:тизер|трейлер|official|trailer)/i)[0]
    .replace(/\s+/g, ' ').trim();
  if (s.length > 3 && s === s.toUpperCase()) s = s[0] + s.slice(1).toLowerCase();
  return s.slice(0, 80);
}

export function parseFeed(xml) {
  return xml.split('<entry>').slice(1).map((e) => {
    const get = (tag) => plain(e.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1] || '');
    const full = get('title');
    return { id: get('yt:videoId'), full, title: filmName(full), at: Date.parse(get('published')) || 0, dubbed: /дубл/i.test(full) };
  }).filter((v) => /^[\w-]{11}$/.test(v.id) && v.title && /трейлер|тизер/i.test(v.full) && !/топ[\s-]*\d|подборк|новинки|обзор|реакци/i.test(v.full));
}

// Один фильм бывает сразу на всех каналах: оставляем один ролик, лучше с дубляжом.
export function choose(all, count = 20) {
  const films = new Map();
  for (const v of [...all].sort((a, b) => b.dubbed - a.dubbed || b.at - a.at)) {
    const key = v.title.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]/gu, '');
    if (!films.has(key)) films.set(key, v);
  }
  return [...films.values()].slice(0, count).map(({ id, title }) => ({ id, title }));
}

const cache = new Map(); // канал -> {at, list}
async function feed(id) {
  const old = cache.get(id);
  if (old && Date.now() - old.at < FRESH) return old.list;
  // UULF — все обычные ролики канала, без Shorts
  const r = await fetch(`${SITE}/feeds/videos.xml?playlist_id=UULF${id.slice(2)}`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`лента трейлеров: ${r.status}`);
  const list = parseFeed(await r.text());
  cache.set(id, { at: Date.now(), list });
  return list;
}

export const isChannel = (id) => /^UC[\w-]{22}$/.test(id);

export async function latestTrailers(ids) {
  const good = Array.isArray(ids) ? [...new Set(ids)].filter(isChannel).slice(0, 10) : CHANNELS.map((c) => c.id);
  const feeds = await Promise.allSettled(good.map(feed));
  return choose(feeds.flatMap((f) => f.value || []));
}

// Адрес, который вставил ведущий -> страница канала. Ходим только на YouTube.
function channelPage(typed) {
  const s = typed.trim();
  if (isChannel(s)) return `/channel/${s}`;
  if (/^@?[\p{L}\p{N}._·-]{3,60}$/u.test(s) && !/\.(com|ru|be)$/i.test(s)) return `/@${encodeURIComponent(s.replace(/^@/, ''))}`;
  let url;
  try { url = new URL(/^https?:/i.test(s) ? s : `https://${s}`); } catch { return null; }
  const host = url.hostname.replace(/^(www|m)\./, '');
  if (host === 'youtu.be') return `/watch?v=${url.pathname.slice(1)}`;
  if (host !== 'youtube.com') return null;
  if (url.pathname === '/watch') return `/watch?v=${url.searchParams.get('v')}`;
  return url.pathname.match(/^\/(@[^/]+|(?:channel|c|user)\/[^/]+)/)?.[0] || null;
}

// Возвращает {id, name} или {error}.
export async function findChannel(typed) {
  let page = channelPage(typed);
  if (!page) return { error: 'Нужна ссылка на канал YouTube или его имя, например @KinomanTrailers.' };
  try {
    const wait = { signal: AbortSignal.timeout(10000), headers: { cookie: 'SOCS=CAI', 'accept-language': 'ru' } };
    if (page.startsWith('/watch')) { // дали ссылку на ролик: берём его автора
      const r = await fetch(`${SITE}/oembed?format=json&url=${encodeURIComponent(SITE + page)}`, wait);
      page = r.ok && channelPage((await r.json()).author_url);
      if (!page) return { error: 'Такого ролика на YouTube не нашлось.' };
    }
    const r = await fetch(SITE + page, wait);
    if (r.status === 404) return { error: 'Такого канала на YouTube не нашлось.' };
    const html = await r.text();
    const id = html.match(/"externalId":"(UC[\w-]{22})"/)?.[1] || html.match(/youtube\.com\/channel\/(UC[\w-]{22})"/)?.[1];
    if (!id) return { error: 'Не получилось распознать канал. Попробуйте вставить ссылку на него целиком.' };
    const name = plain(html.match(/<meta property="og:title" content="([^"]*)"/)?.[1] || '').slice(0, 60) || 'Канал';
    if (!(await feed(id).catch(() => [])).length) return { error: `На канале «${name}» нет свежих роликов со словом «трейлер» в названии.` };
    return { id, name };
  } catch {
    return { error: 'YouTube сейчас не отвечает. Попробуйте ещё раз.' };
  }
}
