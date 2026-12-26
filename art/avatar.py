# Персонажи: голова, причёски, уборы, очки, бороды, одежда, руки с костями, попкорн.
# blender --background --factory-startup --python art/avatar.py -- <папка для результата> [только эти детали]
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from sdf import *
bpy.ops.wm.read_factory_settings(use_empty=True)
OUT = sys.argv[sys.argv.index('--') + 1]
PARTS = {}
def add(kind, m, **extra): PARTS[m['name']] = {**m, 'mat': kind, **extra}

C = v(0, 1.395, 0.09)         # середина головы
NECK = v(0, 1.21, 0.13)      # вокруг этой точки голова поворачивается
SH = v(0.185, 1.06, 0.13)    # плечо
ARM = v(0.36, -0.74, -0.56); ARM /= np.linalg.norm(ARM)
THUMB = np.cross(v(1, 0, 0), ARM); THUMB /= np.linalg.norm(THUMB); PALM = np.cross(THUMB, ARM); PALM *= -np.sign(PALM[0])
L1, L2 = 0.225, 0.215        # плечо-локоть, локоть-запястье
EL = SH + ARM * L1; WR = EL + ARM * L2
hp = lambda p: p - C

# ---------- голова ----------
def cran(h, g=0.0): return ell(h, (0, .035, .012), (.186 + g, .19 + g, .196 + g))
def skull(p):
    h = mirror(hp(p))
    d = su(cran(h), ell(h, (0, -.078, -.028), (.138, .108, .142)), .09)
    return su(d, ell(h, (.07, -.06, -.1), (.062, .056, .06)), .06)
def head(p):
    h = mirror(hp(p)); d = skull(p)
    d = su(d, ell(h, (0, -.028, -.2), (.025, .021, .028)), .022)
    ear = ell(rotz(h, (.186, -.012, .02), .16), (.19, -.012, .022), (.022, .05, .036))
    ear = ss(ear, ell(h, (.212, -.008, .01), (.014, .03, .02)), .01)
    d = su(d, ear, .014)
    return su(d, cap(h, (0, -.1, .035), (0, -.31, .045), .068, .08), .04)
def head_tint(p, n):
    h = hp(p); c = np.ones((len(p), 3))
    blush = np.exp(-((np.abs(h[:, 0]) - .095) ** 2 + (h[:, 1] + .055) ** 2) / .0011) * (h[:, 2] < -.05)
    warm = np.exp(-(h[:, 0] ** 2 + (h[:, 1] + .028) ** 2) / .0007) * (h[:, 2] < -.18)
    ear = smooth(np.abs(h[:, 0]), .185, .205)
    k = np.clip(blush * .6 + warm * .35 + ear * .3, 0, 1)[:, None]
    return c * (1 - k) + k * v(1, .74, .68)
add('skin', mesh('head', head, (-.25, 1.07, -.17), (.25, 1.67, .33), .0075, 3600, tint=head_tint), bone='head')

# ---------- лицо ----------
def ball(name, c, r, scale=(1, 1, 1), rings=24, segs=24, zcolor=None, cut=None):
    """Шар с полюсом вперёд: ровные кольца радужки и зрачка."""
    pos, col, idx = [], [], []
    for i in range(rings + 1):
        a = math.pi * i / rings * (cut or 1)
        for j in range(segs + 1):
            b = 2 * math.pi * j / segs
            pos.append((math.sin(a) * math.cos(b), math.sin(a) * math.sin(b), -math.cos(a))); col.append(zcolor(a) if zcolor else (1, 1, 1))
    for i in range(rings):
        for j in range(segs):
            q = i * (segs + 1) + j; idx += [(q, q + segs + 1, q + 1), (q + 1, q + segs + 1, q + segs + 2)]
    n = np.array(pos); s = v(*scale); nor = n / s; nor /= length(nor)[:, None]
    P = n * s * r + v(*c); idx = np.array(idx)
    f = np.cross(P[idx[:, 1]] - P[idx[:, 0]], P[idx[:, 2]] - P[idx[:, 0]])
    if (f * nor[idx].mean(1)).sum() < 0: idx = idx[:, ::-1]
    return finish(None, name, P, nor, idx, np.array(col, dtype=float))
def join(name, ms):
    off = np.cumsum([0] + [len(m['pos']) for m in ms])
    r = [np.concatenate([m[k] + (off[i] if k == 'idx' else 0) for i, m in enumerate(ms)]) for k in ('pos', 'nor', 'idx', 'col')]
    for m in ms: bpy.data.objects.remove(m['ob'])
    return finish(None, name, *r)
def flip(m):
    s = v(-1, 1, 1)
    return finish(None, m['name'] + '_', m['pos'] * s, m['nor'] * s, m['idx'][:, ::-1].copy(), m['col'])

EYE = C + v(.072, .012, -.143); ER = .047
def iris(a):
    d = math.degrees(a)
    if d < 17: return (.015, .012, .012)
    if d < 36: k = (d - 17) / 19; return (.13 + .16 * k, .06 + .09 * k, .025 + .04 * k)
    if d < 40: return (.05, .025, .015)
    return (.93, .91, .88)
e = ball('e', EYE, ER, (1, 1.12, .92), 45, 28, iris, .62)
add('eye', join('eyes', [e, flip(e)]), bone='head')
g = ball('g', EYE + v(-.0125, .0185, -ER * .845), .0072, rings=6, segs=10)
g2 = ball('g', EYE + v(.0125, .0185, -ER * .845) * v(-1, 1, 1) * v(-1, 1, 1), .0072, rings=6, segs=10)
add('glint', join('glints', [g, flip(g2)]), bone='head')
def lid(p):
    q = (p - EYE) / v(1, 1.12, .95)
    d = np.abs(length(q) - ER * 1.055) - .0035
    return si(d, -(q[..., 1] * .9 + q[..., 2] * .25 - .012), .004)
lm = mesh('lidR', lid, EYE - .06, EYE + .06, .0035, 420, occ=lambda p: np.ones(p.shape[:-1]))
for n, m in (('lidR', lm), ('lidL', flip(lm))): m['name'] = n; add('skin', m, bone='head', pivot=[float(x) for x in EYE * (v(1, 1, 1) if n == 'lidR' else v(-1, 1, 1))])
def brow(p):
    h = mirror(hp(p))
    return su(cap(h, (.045, .094, -.178), (.078, .103, -.168), .0085, .0095), cap(h, (.078, .103, -.168), (.112, .087, -.147), .0095, .005), .01)
add('hair', mesh('brows', brow, C + v(-.14, .06, -.21), C + v(.14, .13, -.13), .004, 500, occ=lambda p: np.ones(p.shape[:-1])), bone='head')
def mouth(p):
    h = mirror(hp(p))
    a = cap(h, (0, -.103, -.177), (.03, -.095, -.172), .0056)
    return su(a, cap(h, (.03, -.095, -.172), (.054, -.074, -.158), .0056, .0042), .012)
add('mouth', mesh('mouth_smile', mouth, C + v(-.06, -.12, -.2), C + v(.06, -.06, -.14), .003, 360, occ=lambda p: np.ones(p.shape[:-1])), bone='head')
def openm(p):
    h = hp(p); d = ell(h, (0, -.093, -.158), (.043, .034, .03))
    return si(d, h[..., 1] + .078, .008)
def openm_tint(p, n):
    h = hp(p); c = np.tile(v(.32, .05, .05), (len(p), 1))
    c[(h[:, 1] > -.0865)] = v(.95, .93, .9)
    t = (h[:, 1] < -.108) & (np.abs(h[:, 0]) < .03); c[t] = v(.85, .32, .32)
    return c
add('plain', mesh('mouth_open', openm, C + v(-.06, -.14, -.21), C + v(.06, -.06, -.1), .0028, 900, occ=lambda p: np.ones(p.shape[:-1]), tint=openm_tint), bone='head')

# ---------- причёски ----------
def face_cut(h, y=.105, w=.135, k=.03):  # вырез под лицо: лоб, щёки, уши остаются открытыми
    f = ell(h, (0, y - .17, -.2), (w, .17, .2))
    return f
def strands(h, n=26, amp=.0045, swirl=0.0):
    a = np.arctan2(h[..., 0], -(h[..., 2] - .05)) + swirl * h[..., 1]
    return np.sin(a * n) * amp * smooth(length(h[..., [0, 2]]), .02, .12)
def comb(h, freq=95, amp=.004, dirx=.35):
    return np.sin(h[..., 0] * freq + h[..., 2] * freq * dirx + np.sin(h[..., 1] * 30) * .6) * amp
def h_short(p):
    h = hp(p); m = mirror(h)
    d = cran(m, .02) + comb(h, 110, .0028, .2) * smooth(h[..., 1], .02, .12)
    top = ell(m, (0, .165, -.03), (.15, .07, .17)) + comb(h, 85, .006, .45)
    d = su(d, top, .05)
    d = ss(d, face_cut(m, .115, .15), .02)
    d = ss(d, ell(m, (.215, -.03, .0), (.06, .085, .062)), .012)
    return si(d, -(h[..., 1] + .085 + .25 * np.minimum(h[..., 2], 0)), .015)
def h_quiff(p):
    h = hp(p); m = mirror(h)
    d = ss(cran(m, .014), face_cut(m, .12, .15), .015)
    d = ss(d, ell(m, (.215, -.03, .0), (.06, .085, .062)), .012)
    d = si(d, -(h[..., 1] + .09), .012)
    q = rotz(h, (0, .17, 0), -.12)
    w = ell(q, (.0, .19, -.1), (.145, .075, .105))
    w = su(w, ell(q, (.02, .19, .05), (.14, .06, .13)), .06)
    w = su(w, ell(q, (-.07, .235, -.13), (.075, .05, .06)), .05)
    return su(d, w + np.sin(q[..., 0] * 75 + q[..., 2] * 28 + q[..., 1] * 40) * .0055, .03)
def scalp(n, seed=1):
    r = np.random.default_rng(seed); i = np.arange(n) + .5
    ph = np.arccos(1 - 2 * i / n); th = np.pi * (1 + 5 ** .5) * i
    return np.stack([np.sin(ph) * np.cos(th), np.cos(ph), np.sin(ph) * np.sin(th)], -1), r
def h_curly(p):
    h = hp(p); m = mirror(h)
    d = ss(cran(m, .022), face_cut(m, .13, .15), .02)
    pts, r = scalp(210)
    for u in pts:
        c = v(0, .045, .02) + u * v(.205, .21, .215)
        if c[1] < -.1 or (c[2] < -.02 and c[1] < .125) or (c[2] < .06 and c[1] < .03): continue
        s = r.uniform(.03, .044)
        d = su(d, ell(h, c, s), .014)
    q = h * 105
    return d + np.sin(q[..., 0]) * np.sin(q[..., 1]) * np.sin(q[..., 2]) * .0035
def h_bob(p):
    h = hp(p); m = mirror(h)
    d = su(ell(m, (0, .045, .02), (.216, .205, .222)), ell(m, (.09, -.09, .05), (.13, .12, .165)), .08)
    d = d + strands(h, 34, .004, 1.5)
    d = ss(d, ell(m, (0, -.085, -.215), (.128, .185, .2)), .018)
    fr = ell(m, (0, .1, -.125), (.15, .06, .105)) + np.sin(h[..., 0] * 95) * .004   # чёлка
    d = su(d, fr, .02)
    d = ss(d, ell(m, (0, -.2, -.08), (.085, .16, .15)), .02)
    return si(d, -(h[..., 1] + .165), .03)
def h_long(p):
    h = hp(p); m = mirror(h)
    d = ell(m, (0, .045, .02), (.21, .2, .218))
    d = su(d, ell(m, (.08, -.15, .1), (.125, .24, .1)), .09)
    d = su(d, cap(m, (.175, -.02, -.02), (.18, -.26, -.03), .05, .034), .06)
    wave = np.sin(h[..., 1] * 34 + np.arctan2(h[..., 0], h[..., 2]) * 2) * .006 * smooth(-h[..., 1], -.02, .1)
    d = d + strands(h, 30, .0045, 2.2) + wave
    d = ss(d, ell(m, (0, -.07, -.215), (.136, .185, .19)), .02)
    part = np.exp(-(h[..., 0] / .012) ** 2) * .008 * (h[..., 1] > .1) * smooth(-h[..., 2], -.1, .0)
    return ss(d, ell(m, (0, -.22, -.03), (.088, .22, .13)), .02) + part
def h_bun(p):
    h = hp(p); m = mirror(h)
    d = ss(cran(m, .016) + np.sin(np.arctan2(h[..., 0], h[..., 1] - .1) * 34) * .0028, face_cut(m, .13, .152), .015)
    d = ss(d, ell(m, (.215, -.03, .0), (.06, .085, .062)), .012)
    d = si(d, -(h[..., 1] + .1), .012)
    b = ell(h, (0, .255, .06), (.088, .078, .088)) + np.sin(np.arctan2(h[..., 0], h[..., 2] - .06) * 7 + h[..., 1] * 60) * .0055
    lock = cap(m, (.165, .05, -.085), (.178, -.085, -.075), .014, .005)
    return su(su(d, b, .012), lock, .012)
def h_mohawk(p):
    h = hp(p); m = mirror(h)
    d = ss(cran(m, .006), face_cut(m, .13, .15), .01)
    d = ss(d, ell(m, (.215, -.03, .0), (.06, .085, .062)), .01); d = si(d, -(h[..., 1] + .09), .01)
    a = np.arctan2(h[..., 1] - .03, -(h[..., 2] - .01)); r = np.hypot(h[..., 1] - .03, h[..., 2] - .01)
    tip = .285 + .02 * np.abs(np.sin(a * 5.5)) * 1.6
    w = np.clip(.036 * (1 - (r - .17) / .16), .006, .036)
    c = np.maximum(np.abs(h[..., 0]) - w, r - tip) * .7
    c = si(c, a - 2.75, .03); c = si(c, .72 - a, .03)
    return su(d, c + np.sin(a * 44) * .0025, .012)
HAIR = {'short': h_short, 'quiff': h_quiff, 'curly': h_curly, 'bob': h_bob, 'long': h_long, 'bun': h_bun, 'mohawk': h_mohawk}
body_occ = lambda f: (lambda p: np.minimum(f(p), head(p)))
def hatline(h): return h[..., 1] - .088 + h[..., 2] * .16    # выше этой линии волосы прячутся под шапку
for n, f in HAIR.items():
    lo, hi = C + v(-.29, -.45 if n == 'long' else -.25, -.27), C + v(.29, .36, .29)
    add('hair', mesh('hair_' + n, f, lo, hi, .0078, 4200 if n == 'curly' else 3000, occ=body_occ(f)), bone='head')
    def under(p, f=f):
        h = hp(p); return si(si(f(p), hatline(h), .012), cran(mirror(h), .045) if n != 'long' and n != 'bob' else f(p) - 1 + 1, .01)
    if n == 'mohawk': under = lambda p: si(h_bun(p), hatline(hp(p)), .012)
    add('hair', mesh('hair_' + n + '_hat', under, lo, hi, .0078, 2200, occ=body_occ(under)), bone='head')

# ---------- головные уборы ----------
def dome(h, g=.032, line=0.0):
    return si(si(cran(h, g), -(hatline(h) - line), .008), -cran(h, .008), .004)
def cap_hat(p):
    h = hp(p); d = dome(h, .034, -.012)
    b = ell(rotx(h, (0, .1, -.19), -.16), (0, .098, -.215), (.15, .027, .2))
    bi = ell(rotx(h, (0, .1, -.19), -.16), (0, .076, -.215), (.156, .031, .206))
    b = si(ss(b, bi, .006), h[..., 2] + .12, .02)
    return su(su(d, b, .012), ell(h, (0, .272, .012), (.017, .011, .017)), .008)
def cap_tint(p, n):
    h = hp(p); a = np.arctan2(h[:, 0], h[:, 2]); c = np.ones((len(p), 3))
    seam = (np.abs(((a / (np.pi / 3) + .5) % 1) - .5) < .02) & (h[:, 1] > .13); c[seam] *= .72
    return c
def beanie(p):
    h = hp(p); a = np.arctan2(h[..., 0], h[..., 2] - .01)
    d = si(cran(h, .036), -(hatline(h) - .02), .01); d = su(d, ell(h, (0, .2, .04), (.12, .1, .12)), .06) + np.sin(a * 36) * .0035
    cuff = si(cran(h, .05), np.abs(hatline(h) - .012) - .034, .016) + np.sin(a * 36) * .003
    return ss(su(d, cuff, .008), cran(h, .008), .004)
def pompon(p):
    h = hp(p); q = h * 120
    return ell(h, (0, .315, .04), .052) + np.sin(q[..., 0]) * np.sin(q[..., 1]) * np.sin(q[..., 2]) * .006
def phones(p):
    h = mirror(hp(p)); arc = torus(h, (0, .005, .02), .222, .013, axis=2, sq=(1, 1.13, 1.3))
    arc = si(arc, -(h[..., 1] - .03), .01)
    q = rotz(h, (.215, 0, .02), 0); r = np.hypot(q[..., 1] + .005, q[..., 2] - .02)
    cup = np.maximum(r - .062, np.abs(q[..., 0] - .218) - .022); cup = length(np.maximum(np.stack([r - .046, np.abs(q[..., 0] - .218) - .008], -1), 0)) - .016
    return su(arc, cup, .012)
def phones_tint(p, n):
    h = np.abs(hp(p)); r = np.hypot(h[:, 1] + .005, h[:, 2] - .02); c = np.ones((len(p), 3)) * .16
    c[(h[:, 0] > .236) & (r < .04)] = v(1, 1, 1); c[(h[:, 1] > .1) & (np.abs(hp(p)[:, 2] - .02) < .02) & (h[:, 0] < .11)] = v(.8, .8, .8)
    return c
def crown(p):
    h = rotx(hp(p), (0, .2, 0), -.1); a = np.arctan2(h[..., 0], h[..., 2] - .01); r = np.hypot(h[..., 0], h[..., 2] - .01)
    top = .235 + .062 * (np.abs(((a * 7 / (2 * np.pi)) % 1) - .5) * 2) ** 1.1
    rad = .152 + (h[..., 1] - .15) * .12
    d = np.maximum(np.abs(r - rad) - .007, np.maximum(.15 - h[..., 1], (h[..., 1] - top) * .55))
    d = su(d, np.hypot(r - rad, h[..., 1] - .162) - .0115, .005)
    for i in range(7):
        t = (i + 0) * 2 * np.pi / 7; R = .152 + .15 * .12
        d = np.minimum(d, ell(h, (np.sin(t) * R, .305, np.cos(t) * R + .01), .0135))
    return d
def crown_tint(p, n):
    h = rotx(hp(p), (0, .2, 0), -.1); a = np.arctan2(h[:, 0], h[:, 2] - .01); c = np.tile(v(1, .72, .22), (len(p), 1))
    k = np.abs(((a * 7 / (2 * np.pi)) % 1) - .5) * 2
    c[(h[:, 1] > .292)] = v(1, .93, .8); c[(np.abs(h[:, 1] - .205) < .017) & (k > .8)] = v(.85, .06, .12)
    return c
def ears(p):
    h = mirror(hp(p)); q = h * v(1, 1, 1.9)
    cone = cap(q, (.112, .16, .01), (.158, .292, .0), .062, .008) * .7
    inner = cap(q, (.112, .175, -.075), (.148, .268, -.03), .036, .004) * .7
    band = si(torus(h, (0, .02, .02), .207, .009, axis=2, sq=(1, 1.02, 1.4)), -(h[..., 1] - .02), .01)
    return su(ss(cone, inner, .008), band, .01)
def ears_tint(p, n):
    h = mirror(hp(p)); q = h * v(1, 1, 1.9); c = np.ones((len(p), 3))
    c[cap(q, (.112, .175, -.075), (.148, .268, -.03), .036, .004) < .006] = v(1.9, 1.15, 1.2); return c
def santa(p):
    h = hp(p); d = si(cran(h, .036), -(hatline(h) - .01), .01)
    d = su(d, cap(h, (0, .17, .03), (.09, .31, .06), .135, .07), .08); d = su(d, cap(h, (.09, .31, .06), (.225, .22, .075), .066, .028), .05)
    return ss(d, cran(h, .008), .004)
def santa_fur(p):
    h = hp(p); q = h * 95; fuzz = np.sin(q[..., 0]) * np.sin(q[..., 1]) * np.sin(q[..., 2]) * .006
    cuff = si(cran(h, .058), np.abs(hatline(h) - .008) - .03, .022); cuff = ss(cuff, cran(h, .008), .004)
    return np.minimum(cuff, ell(h, (.245, .185, .077), .045)) + fuzz
lo, hi = C + v(-.3, -.12, -.46), C + v(.3, .4, .3)
add('hat', mesh('hat_cap', cap_hat, lo, hi, .0075, 2600, occ=body_occ(cap_hat), tint=cap_tint), bone='head')
add('hat', mesh('hat_beanie', beanie, lo, hi, .0075, 4000, occ=body_occ(beanie)), bone='head')
add('white', mesh('hat_beanie_pom', pompon, lo, hi, .008, 1100), bone='head')
add('accent', mesh('hat_phones', phones, lo, hi, .0065, 2400, occ=body_occ(phones), tint=phones_tint), bone='head')
add('gold', mesh('hat_crown', crown, lo, hi, .005, 5200, tint=crown_tint), bone='head')
add('hair', mesh('hat_ears', ears, lo, hi, .006, 1700, occ=body_occ(ears), tint=ears_tint), bone='head')
add('red', mesh('hat_santa', santa, lo, hi, .0075, 2200, occ=body_occ(santa)), bone='head')
add('white', mesh('hat_santa_fur', santa_fur, lo, hi, .0075, 3200), bone='head')

# ---------- очки и борода ----------
GZ = -.212
def temples(h): return cap(h, (.132, .03, GZ + .02), (.198, .02, .03), .0055)
def g_round(p):
    h = mirror(hp(p))
    d = np.hypot(np.hypot(h[..., 0] - .072, h[..., 1] - .008) - .054, h[..., 2] - GZ - .25 * np.maximum(h[..., 0] - .07, 0)) - .0055
    return np.minimum(np.minimum(d, cap(h, (0, .022, GZ - .004), (.02, .018, GZ), .005)), temples(h))
def sq(h, w, ht): 
    q = np.stack([np.abs(h[..., 0] - .073) - w, np.abs(h[..., 1] - .006) - ht], -1) + .016
    return length(np.maximum(q, 0)) + np.minimum(q.max(-1), 0) - .016
def g_square(p):
    h = mirror(hp(p)); z = np.abs(h[..., 2] - GZ - .25 * np.maximum(h[..., 0] - .07, 0)) - .005
    d = np.maximum(np.abs(sq(h, .057, .044)) - .0075, z) - .002
    return np.minimum(np.minimum(d, cap(h, (0, .024, GZ), (.018, .022, GZ), .007)), temples(h))
def g_3d(p):
    h = mirror(hp(p)); z = np.abs(h[..., 2] - GZ - .2 * np.maximum(h[..., 0] - .07, 0)) - .004
    fr = np.maximum(np.stack([h[..., 0] - .142, np.abs(h[..., 1] - .008) - .056], -1).max(-1), z) - .002
    fr = np.maximum(fr, -np.maximum(sq(h, .05, .036), -1)); nose = ell(h, (0, -.055, GZ), (.024, .035, .05))
    return np.minimum(ss(fr, nose, .004), temples(h))
def l_3d(p):
    h = mirror(hp(p)); return np.maximum(sq(h, .052, .038), np.abs(h[..., 2] - GZ - .2 * np.maximum(h[..., 0] - .07, 0)) - .0015)
def l_3d_tint(p, n): return np.where((p[:, 0] < 0)[:, None], v(1, .06, .1), v(.05, .55, 1))
lo, hi = C + v(-.22, -.08, -.24), C + v(.22, .09, .06)
one = lambda p: np.ones(p.shape[:-1])
add('black', mesh('glasses_round', g_round, lo, hi, .0042, 2000, occ=one), bone='head')
add('black', mesh('glasses_square', g_square, lo, hi, .0045, 2000, occ=one), bone='head')
add('white', mesh('glasses_3d', g_3d, lo, hi, .0045, 1800, occ=one), bone='head')
add('lens', mesh('glasses_3d_lens', l_3d, lo, hi, .0032, 700, occ=one, tint=l_3d_tint), bone='head')
def b_must(p):
    h = mirror(hp(p)); d = su(cap(h, (.004, -.064, -.196), (.04, -.068, -.182), .0155, .013), cap(h, (.04, -.068, -.182), (.072, -.052, -.155), .013, .004), .012)
    return d + np.sin(h[..., 0] * 210 + h[..., 1] * 60) * .0015
def b_beard(p):
    h = hp(p); m = mirror(h); d = skull(p) - .02
    lo = m[..., 1] + .05 - np.clip(m[..., 0] - .1, 0, 1) * .75     # верхний край поднимается к ушам
    d = si(d, lo, .015); d = si(d, h[..., 2] + .012, .03)
    d = su(d, ell(m, (0, -.165, -.1), (.075, .05, .06)), .05) + np.sin(h[..., 0] * 100 + np.sin(h[..., 1] * 60) * .8) * .003
    d = ss(d, ell(h, (0, -.092, -.19), (.05, .024, .06)), .012)
    return su(d, b_must(p), .012)
lo, hi = C + v(-.22, -.25, -.25), C + v(.22, .06, .06)
add('hair', mesh('beard_mustache', b_must, lo, hi, .004, 900, occ=one), bone='head')
add('hair', mesh('beard_full', b_beard, lo, hi, .0065, 2400, occ=body_occ(b_beard)), bone='head')

# ---------- тело ----------
def torso(m):
    d = su(ell(m, (0, .74, .14), (.185, .17, .155)), ell(m, (0, .95, .15), (.19, .185, .135)), .1)
    return su(d, cap(m, (.05, 1.1, .14), tuple(SH - v(.03, .005, 0)), .07, .072), .08)
def arm(m, r0, r1, r2):
    return su(cap(m, SH, EL, r0, r1), cap(m, EL, WR, r1, r2), .02)
def armt(p): return (mirror(p) - SH) @ ARM
def folds(p, k=1.0):
    t = armt(p); inarm = smooth(t, .05, .12)
    f = np.sin(t * 95 + p[..., 2] * 40) * .0028 * inarm * np.exp(-((t - L1) / .06) ** 2)
    belly = np.sin(p[..., 1] * 70 + np.sin(p[..., 0] * 14) * 1.3) * .003 * np.exp(-((p[..., 1] - .72) / .07) ** 2) * (1 - inarm)
    return (f + belly) * k
def tee(p):
    m = mirror(p); d = su(torso(m), si(cap(m, SH, EL, .074, .07), armt(p) - .165, .008), .05)
    d = ss(d, cap(m, (0, 1.17, .11), (0, 1.3, .1), .083), .01)
    return d + folds(p)
def tee_tint(p, n):
    t = armt(p); c = np.ones((len(p), 3)); m = mirror(p)
    r = length((p - v(0, 1.185, .11)) * v(1, 1.0, 1)); c[(r < .1) & (p[:, 1] > 1.12)] *= .82
    c[(t > .147) & (m[:, 0] > .2)] *= .85
    return c
def bare(p):
    m = mirror(p); return si(arm(m, .05, .044, .036), -(armt(p) - .1), .01)
def hoodie(p):
    m = mirror(p); d = su(torso(m) - .012, arm(m, .082, .071, .056), .05)
    t = armt(p); far = np.where((m[..., 0] > .2) & (p[..., 1] < 1.05), 1, 0)
    cuff = np.where(t > L1 + L2 - .045, .004 + np.sin(np.arctan2(p[..., 1], p[..., 0]) * 1) * 0, 0) * far
    d = d + folds(p, 1.5) + cuff
    hood = torus(rotx(p, (0, 1.15, .16), -.38), (0, 1.155, .155), .118, .05, axis=1, sq=(1.0, .85, 1.0))
    back = ell(p, (0, 1.12, .24), (.13, .09, .06))
    d = su(d, su(hood, back, .04), .025)
    d = ss(d, cap(m, (0, 1.14, .1), (0, 1.36, .09), .076, .085), .012)
    pocket = si(torso(m) - .024, box(p, (0, .755, -.03), (.125, .068, .1), .02), .008)
    d = su(d, pocket, .004)
    s = cap(m, (.04, 1.1, -.012), (.045, .96, -.022), .0055); return np.minimum(d, np.minimum(s, ell(m, (.045, .955, -.022), .0085)))
def hoodie_tint(p, n):
    m = mirror(p); c = np.ones((len(p), 3)); s = np.minimum(cap(m, (.04, 1.1, -.012), (.045, .96, -.022), .0055), ell(m, (.045, .955, -.022), .0085))
    c[np.abs(s) < .0025] = v(1.6, 1.6, 1.6); c[(armt(p) > L1 + L2 - .045) & (m[:, 0] > .2) & (p[:, 1] < 1.05)] *= .8
    return c
def sweater(p):
    m = mirror(p); t = armt(p); inarm = smooth(t, .03, .1) * (m[..., 0] > .17)
    d = su(torso(m) - .01, arm(m, .08, .07, .055), .05)
    knit = np.sin(p[..., 0] * 150) * .0022 * (1 - inarm) + np.sin(np.arctan2(*(np.moveaxis((m - SH)[..., [0, 1]], -1, 0))) * 0 + t * 150) * .0016 * inarm
    d = d + knit + folds(p, .8)
    roll = torus(p, (0, 1.15, .122), .084, .03, sq=(1, 1.35, 1)) + np.sin(np.arctan2(p[..., 0], p[..., 2] - .118) * 32) * .0022
    return ss(su(d, roll, .015), cap(m, (0, 1.17, .115), (0, 1.36, .1), .07), .008)
def sweater_tint(p, n):
    c = np.ones((len(p), 3)); t = armt(p); m = mirror(p); y = p[:, 1]; a = (t > .1) & (m[:, 0] > .22)
    for lo, hi in ((.985, 1.005), (.905, .925)): c[(y > lo) & (y < hi) & ~a] = v(1.5, 1.45, 1.35)
    z = np.abs(((p[:, 0] / .05) % 1) - .5) * 2; c[(np.abs(y - .955 - (z - .5) * .03) < .009) & ~a] = v(1.5, 1.45, 1.35)
    return c
occ_b = lambda f: (lambda p: np.minimum(np.minimum(f(p), head(p)), legs(p)))
def legs(p):
    m = mirror(p)
    d = su(ell(m, (0, .655, .12), (.18, .105, .155)), cap(m, (.095, .655, .08), (.13, .645, -.3), .1, .083), .06)
    d = su(d, cap(m, (.13, .645, -.3), (.135, .17, -.385), .08, .066), .035)
    d = si(d, -(m[..., 1] - .125), .01)
    wr = np.sin((m[..., 2] + m[..., 1]) * 75) * .0028 * np.exp(-(((m[..., 2] + .3) ** 2 + (m[..., 1] - .6) ** 2) / .012))
    hem = np.where(m[..., 1] < .155, .005, 0); return d + wr - hem
def shoes(p):
    m = mirror(p); d = su(ell(m, (.135, .075, -.46), (.062, .058, .115)), ell(m, (.135, .1, -.385), (.057, .07, .065)), .04)
    d = si(d, -(m[..., 1] - .006), .008); sole = si(ell(m, (.135, .02, -.44), (.072, .05, .15)), m[..., 1] - .036, .006)
    return su(d, si(sole, -(m[..., 1] - .004), .006), .004)
def shoes_tint(p, n):
    m = mirror(p); c = np.tile(v(.16, .17, .2), (len(p), 1)); c[m[:, 1] < .037] = v(.92, .9, .86)
    lace = (np.abs(((m[:, 2] / .024) % 1) - .5) < .2) & (np.abs(m[:, 0] - .135) < .026) & (m[:, 2] > -.515) & (m[:, 2] < -.43) & (n[:, 1] > .3); c[lace] = v(.92, .9, .86)
    return c
def hand(p):  # правая кисть вытянута вдоль руки, ладонью внутрь
    m = mirror(p); q = m - WR; L = np.stack([q @ PALM, q @ THUMB, q @ ARM], -1)   # к ладони, к большому пальцу, вдоль
    d = su(cap(L, (0, 0, -.03), (0, 0, .015), .03, .03), ell(L, (.0, .0, .05), (.022, .04, .046)), .02)
    for i, y in enumerate((.03, .0105, -.0095, -.028)):
        ln = (.062, .07, .066, .052)[i]
        d = su(d, su(cap(L, (0, y, .07), (.006, y * 1.08, .07 + ln * .55), .0118, .0112), cap(L, (.006, y * 1.08, .07 + ln * .55), (.02, y * 1.08, .07 + ln), .0112, .0098), .004), .006)
    return su(d, su(cap(L, (.004, .03, .025), (.018, .058, .052), .0145, .0125), cap(L, (.018, .058, .052), (.024, .062, .08), .0125, .0105), .005), .014)
blo, bhi = (-.5, .5, -.42), (.5, 1.3, .42)
add('cloth', mesh('top_tee', tee, blo, bhi, .0095, 3600, occ=occ_b(tee), tint=tee_tint), skin=1)
add('skin', mesh('top_tee_arms', bare, blo, bhi, .0085, 1500, occ=lambda p: np.minimum(tee(p), bare(p))), skin=1)
add('cloth', mesh('top_hoodie', hoodie, blo, bhi, .0085, 5200, occ=occ_b(hoodie), tint=hoodie_tint), skin=1)
add('cloth', mesh('top_sweater', sweater, blo, bhi, .0085, 5200, occ=occ_b(sweater), tint=sweater_tint), skin=1)
hm = mesh('hands', hand, v(-.5, .5, -.42), v(.5, .85, -.02), .0055, 3400); add('skin', hm, skin=1)
add('jeans', mesh('legs', legs, (-.32, .1, -.52), (.32, .82, .36), .0095, 3000, occ=lambda p: np.minimum(np.minimum(legs(p), shoes(p)), torso(mirror(p)))))
add('plain', mesh('shoes', shoes, (-.26, -.02, -.64), (.26, .22, -.28), .008, 1700, occ=lambda p: np.minimum(legs(p), shoes(p)), tint=shoes_tint))

# ---------- попкорн и стакан: начало координат в середине дна ----------
def lathe(name, prof, segs, color):
    pos, nor, idx, col = [], [], [], []
    for (r0, y0), (r1, y1) in zip(prof, prof[1:]):
        n = v(y1 - y0, -(r1 - r0)); n /= np.linalg.norm(n) + 1e-9
        for j in range(segs):
            a = [2 * math.pi * (j + k) / segs for k in (0, 1)]; b = len(pos)
            for (r, y), t in (((r0, y0), a[0]), ((r1, y1), a[0]), ((r1, y1), a[1]), ((r0, y0), a[1])):
                pos.append((r * math.sin(t), y, r * math.cos(t))); nor.append((n[0] * math.sin(t), n[1], n[0] * math.cos(t))); col.append(color(j / segs, y, r, n))
            idx += [(b, b + 2, b + 1), (b, b + 3, b + 2)]
    P, N, I = np.array(pos), np.array(nor), np.array(idx)
    f = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
    if (f * N[I].mean(1)).sum() < 0: I = I[:, ::-1]
    return finish(None, name, P, N, I, np.array(col, dtype=float))
red, cream = v(.78, .06, .09), v(.97, .93, .86)
bucket = lathe('b', [(.0, .0), (.078, .0), (.112, .2), (.118, .204), (.112, .206), (.1, .15), (0, .15)], 40, lambda t, y, r, n: (red if int(t * 20 + 1e-6) % 2 else cream) * min(1, .72 + 1.5 * y) if n[0] > .9 else cream * (.55 if y < .17 else 1))
def kernel(p, c, s, seed):
    r = np.random.default_rng(seed); d = np.full(p.shape[:-1], 9.)
    for _ in range(5): d = su(d, ell(p, v(*c) + r.uniform(-1, 1, 3) * s * .55, s * r.uniform(.45, .7)), s * .25)
    return d
def corn(p):
    r = np.random.default_rng(4); d = np.full(p.shape[:-1], 9.)
    for i in range(46):
        a, q = r.uniform(0, 6.28), math.sqrt(r.uniform(0, 1)) * .092
        d = np.minimum(d, kernel(p, (q * math.cos(a), .2 + (.092 - q) * .55 + r.uniform(-.008, .008), q * math.sin(a)), .026, i))
    return d
def corn_tint(p, n): return np.where((np.sin(p[:, 0] * 190) * np.sin(p[:, 1] * 170) * np.sin(p[:, 2] * 180) > .28)[:, None], v(1, .7, .22), v(1, .93, .7))
cm = mesh('c', corn, (-.14, .15, -.14), (.14, .3, .14), .0055, 3000, tint=corn_tint)
add('plain', join('prop_popcorn', [bucket, cm]), bone='prop')
kf = lambda p: kernel(p, (0, 0, 0), .03, 11)
add('plain', mesh('kernel', kf, (-.06, -.06, -.06), (.06, .06, .06), .006, 160, tint=corn_tint), bone='prop')
cup = lathe('b', [(0, 0), (.046, 0), (.062, .16), (.068, .162), (.068, .174), (.055, .18), (0, .18)], 32, lambda t, y, r, n: cream if y > .1605 or n[0] < .9 else red * (.75 + y * 1.5))
st = mesh('s', lambda p: np.minimum(cap(p, (.012, .17, 0), (.018, .25, 0), .006), cap(p, (.018, .25, 0), (.055, .275, 0), .006)), (-.02, .15, -.02), (.08, .3, .02), .0035, 260, occ=one, tint=lambda p, n: np.tile(v(.9, .1, .12), (len(p), 1)))
add('plain', join('prop_cola', [cup, st]), bone='prop')

exec(compile(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wardrobe.py'), encoding='utf8').read(), 'wardrobe.py', 'exec'))

# ---------- кости: у каждой вершины одежды две ближайшие ----------
BONES = ['chest', 'armR', 'foreR', 'handR', 'armL', 'foreL', 'handL']
for m in PARTS.values():
    if not m.get('skin'): continue
    p = m['pos']; t = armt(p); right = p[:, 0] > 0; off = np.where(right, 0, 3)
    d_arm = length(mirror(p) - SH - np.clip(t, 0, None)[:, None] * ARM)
    onarm = smooth(t, -.02, .085) * (1 - smooth(d_arm, .1, .15))
    if m['name'] in ('hands', 'top_tee_arms'): onarm[:] = 1
    fore = smooth(t, L1 - .035, L1 + .035); hnd = np.full(len(p), 1.) if m['name'] == 'hands' else np.zeros(len(p))
    W = np.zeros((len(p), 7)); r = np.arange(len(p))
    W[:, 0] = 1 - onarm; W[r, 1 + off] = onarm * (1 - fore); W[r, 2 + off] = onarm * fore * (1 - hnd); W[r, 3 + off] = onarm * hnd * fore
    m['W'] = W / W.sum(1, keepdims=True)

rig = {'neck': NECK.tolist(), 'shoulder': SH.tolist(), 'elbow': EL.tolist(), 'wrist': WR.tolist(), 'arm': ARM.tolist(), 'palm': PALM.tolist(), 'l1': L1, 'l2': L2, 'eye': EYE.tolist()}
os.makedirs(OUT, exist_ok=True)
import pickle
pickle.dump({'parts': {k: {a: b for a, b in m.items() if a != 'ob'} for k, m in PARTS.items()}, 'rig': rig, 'bones': BONES}, open(os.path.join(OUT, 'avatar.pkl'), 'wb'))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'avatar.blend'), compress=True)
print('ДЕТАЛЕЙ', len(PARTS), 'треугольников', sum(len(m['idx']) for m in PARTS.values()))
for k, m in PARTS.items(): print(f"  {k}: {len(m['pos'])} в, {len(m['idx'])} т")
