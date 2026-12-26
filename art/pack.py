# Собирает из результатов Blender файлы для браузера: public/models/*.bin и картинки .webp
# blender --background --factory-startup --python art/pack.py -- <папка с результатами>
import sys, os, json, pickle, struct, subprocess, math
import numpy as np
SRC = sys.argv[sys.argv.index('--') + 1]; HERE = os.path.dirname(os.path.abspath(__file__)); DST = os.path.join(HERE, '..', 'public', 'models'); os.makedirs(DST, exist_ok=True)
FF = os.path.join(HERE, '..', 'ffmpeg', 'ffmpeg.exe')

class Bin:   # заголовок JSON, затем массивы подряд
    def __init__(s): s.data = bytearray(); s.parts = {}
    def put(s, a):
        while len(s.data) % 4: s.data.append(0)
        o = len(s.data); s.data += a.tobytes(); return o
    def mesh(s, name, m, **extra):
        idx = m['idx'].ravel(); order = np.full(len(m['pos']), -1, np.int64); used, first = np.unique(idx, return_index=True)
        used = used[np.argsort(first)]; order[used] = np.arange(len(used)); idx = order[idx]; g = lambda k: m[k][used]
        pos = g('pos'); lo = pos.min(0); span = np.maximum(pos.max(0) - lo, 1e-6)
        d = {'n': len(pos), 'lo': [round(float(x), 5) for x in lo], 'span': [round(float(x), 5) for x in span], 'pos': s.put(np.round((pos - lo) / span * 65535).astype('<u2').T.copy())}
        d['nor'] = s.put(np.round(g('nor') * 127).astype('i1').T.copy())
        if 'uv' in m: d['uv'] = s.put(np.round(np.clip(g('uv'), 0, 1) * 65535).astype('<u2').T.copy())
        if 'col' in m: d['col'] = s.put(np.round(np.clip(g('col'), 0, 1) * 255).astype('u1').T.copy())
        if 'W' in m:
            w = g('W'); k = np.argsort(-w, 1)[:, :4]; v = np.take_along_axis(w, k, 1); v /= v.sum(1, keepdims=True)
            d['joint'] = s.put(k.astype('u1')); d['weight'] = s.put(np.round(v * 255).astype('u1'))
        wide = len(pos) > 65535; d['idx'] = s.put(idx.astype('<u4' if wide else '<u2')); d['m'] = len(idx); d['wide'] = wide
        s.parts[name] = {**d, **extra}
    def save(s, name, **head):
        h = json.dumps({**head, 'parts': s.parts}, ensure_ascii=False, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
        with open(os.path.join(DST, name), 'wb') as f: f.write(struct.pack('<I', len(h)) + h + s.data)

def webp(name, a, q):
    h, w = a.shape[:2]
    subprocess.run([FF, '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-i', '-', '-c:v', 'libwebp', '-quality', str(q), '-compression_level', '6', os.path.join(DST, name)], input=a.astype('u1').tobytes(), check=True)

# ---------- персонажи ----------
if os.path.exists(f'{SRC}/avatar.pkl'):
    D = pickle.load(open(f'{SRC}/avatar.pkl', 'rb')); b = Bin()
    for n, m in D['parts'].items():
        e = {'mat': m['mat']}
        if m.get('bone'): e['bone'] = m['bone']
        if m.get('pivot'): e['pivot'] = m['pivot']
        b.mesh(n, m, **e)
    b.save('people.bin', rig=D['rig'], bones=D['bones'])
# ---------- зал ----------
def blur(a):   # остатки зерна
    p = np.pad(a, ((1, 1), (1, 1), (0, 0)), 'edge'); return (p[1:-1, 1:-1] * 4 + p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 8
def hall(src, name, prefix='', q=86):
    H = pickle.load(open(f'{src}/hall.pkl', 'rb')); b = Bin(); scale = {}
    for g in ('room', 'seat', 'far'):
        for n, m in H.get(g, {}).items(): b.mesh(f'{g}:{n}', m)
    for t in ('room', 'seats'):
        for w in ('screen', 'house'):
            p = f'{src}/light_{t}_{w}_clean.npy'
            if not os.path.exists(p): continue
            a = np.load(p).astype(np.float32); s = np.array([max(np.percentile(a[..., i], 99.9), 1e-4) for i in range(3)])
            scale[f'{t}_{w}'] = [round(float(x), 5) for x in s]
            webp(f'{prefix}{t}_{w}.webp', np.round(np.clip(blur(a) / s, 0, 1)[::-1] ** (1 / 3) * 255), q)
    b.save(name, lamps=[[round(float(c), 3) for c in l] for l in H['lamps']], tiles=H['tiles'], light=scale)
hall(SRC, 'hall.bin')
for h in ('open', 'space', 'home'):
    if os.path.exists(f'{SRC}/{h}/light_seats_house_clean.npy'): hall(f'{SRC}/{h}', f'{h}.bin', f'{h}_', 80)

# ---------- рисунки поверхностей, бесшовные ----------
rng = np.random.default_rng(7)
def noise(n, cells, seed):
    r = np.random.default_rng(seed); g = r.random((cells, cells)); x = np.arange(n) * cells / n; i = x.astype(int); f = x - i; f = f * f * (3 - 2 * f); j = (i + 1) % cells
    a = g[np.ix_(i, i)] * (1 - f)[None] + g[np.ix_(i, j)] * f[None]; c = g[np.ix_(j, i)] * (1 - f)[None] + g[np.ix_(j, j)] * f[None]
    return a * (1 - f)[:, None] + c * f[:, None]
def hexc(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)
n = 512; y, x = np.mgrid[0:n, 0:n] / n
# ковёр: веера ар-деко
def fans(x, y):
    out = np.zeros((n, n)); best = np.full((n, n), 9.)
    for row in range(-1, 6):          # верхние веера перекрывают нижние
        cy = row * .25
        for cx in (np.array([0, .5, 1]) if row % 2 == 0 else np.array([-.25, .25, .75, 1.25])):
            d = np.hypot(x - cx, (y - cy)) / .285; m = (d < 1) & (y >= cy - 1e-9)
            a = np.arctan2(x - cx, y - cy); ray = np.abs(((a / (math.pi / 11)) % 1) - .5)
            v = np.where((d > .93) | ((d > .8) & (d < .84)), 1., np.where((ray < .075) & (d > .25) & (d < .8), .8, np.where(d < .2, .9, 0)))
            out = np.where(m, v, out)
    return out
fan = fans(x, y); pile = .82 + .36 * rng.random((n, n)) * .6 + .1 * (noise(n, 16, 3) - .5)
c = (hexc('#4a1420')[None, None] * (1 - fan[..., None]) + hexc('#a8793f')[None, None] * fan[..., None]) * pile[..., None]
c = c * (1 - .25 * noise(n, 6, 9)[..., None]); webp('carpet.webp', np.clip(c, 0, 255), 78)
# ткань: переплетение нитей, серая — цвет даёт материал
n = 256; y, x = np.mgrid[0:n, 0:n] / n
w = .5 + .5 * np.sin(x * 2 * np.pi * 64) * np.sin(y * 2 * np.pi * 64); f = .76 + .15 * w + .12 * rng.random((n, n)) + .05 * (noise(n, 32, 5) - .5)
webp('cloth.webp', np.clip(np.repeat(f[..., None], 3, 2) * 235, 0, 255), 70)
# дерево: тёплые волокна вдоль Y
n = 512; y, x = np.mgrid[0:n, 0:n] / n
wob = noise(n, 5, 21) * .5 + noise(n, 9, 22) * .2; gx = x + .045 * np.sin(2 * np.pi * (y + wob * .4)) * .6
ring = .5 + .5 * np.sin(2 * np.pi * (gx * 9 + wob * 1.6 * np.sin(2 * np.pi * x) ** 2)); fib = noise(n, 256, 23)[:1].repeat(n, 0) * .5 + .5 * noise(n, 128, 24)[:1].repeat(n, 0)
t = np.clip(.45 * ring + .4 * fib + .15 * noise(n, 40, 25), 0, 1)[..., None]
webp('wood.webp', np.clip(hexc('#4c2614') * (1 - t) + hexc('#93552b') * t, 0, 255), 74)
# трава и обшивка станции
n = 256; y, x = np.mgrid[0:n, 0:n] / n
g = .55 * rng.random((n, n)) + .45 * noise(n, 64, 31); g = (g + np.roll(g, 1, 0) + np.roll(g, 2, 0) + np.roll(g, 3, 0)) / 4; t = np.clip(g * 1.5 - .25 + .5 * (noise(n, 6, 32) - .5), 0, 1)[..., None]
webp('grass.webp', hexc('#1d3516') * (1 - t) + hexc('#6d9446') * t, 72)
line = lambda q, k, w: np.abs(((q * k + .5) % 1) - .5) < w * k
p = .8 + .1 * noise(n, 24, 41) + .06 * rng.random((n, n)); p = np.where(line(x, 2, .008) | line(y, 1, .008) | (line(x, 4, .004) & (y > .5)), .42, p); p = np.where((np.hypot((x * 4 % 1) - .12, (y * 4 % 1) - .12) < .035), .5, p)
webp('plate.webp', np.repeat(p[..., None], 3, 2) * 255, 74)
import gzip
for f in sorted(os.listdir(DST)):
    raw = open(os.path.join(DST, f), 'rb').read(); print(f'{f:22} {len(raw) / 1024:7.0f} КБ, сжатый {len(gzip.compress(raw)) / 1024:7.0f} КБ')
