# Наряды: костюм с бабочкой, мантия с шарфом, шляпы, тёмные очки и маска.
# Выполняется внутри avatar.py: берёт оттуда фигуры головы и тела.

def front(f, x, y, z0=-.3):   # где у фигуры передняя поверхность в точке (x, y)
    z = np.linspace(z0, .15, 600); d = f(np.stack([np.full(600, x), np.full(600, y), z], -1)); return float(z[np.argmax(d < 0)])

# ---------- костюм: пиджак, рубашка, бабочка ----------
def vneck(y): return np.clip((y - .84) * .3, 0, .092)      # половина выреза на высоте y
def jacket_raw(p):
    m = mirror(p); return su(torso(m) - .013, arm(m, .079, .067, .05), .05) + folds(p, .8)
def jacket(p):
    m = mirror(p); d = jacket_raw(p); w = vneck(p[..., 1])
    lapel = (p[..., 1] > .86) * (p[..., 2] < .1)
    edge = np.abs(m[..., 0] - w - .021) - .021
    d = d - .01 * lapel * smooth(-edge, -.004, .003)
    cut = np.maximum((m[..., 0] - w) * .95, p[..., 2] - .1); cut = np.maximum(cut, .84 - p[..., 1])
    d = ss(d, cut, .004)
    d = ss(d, cap(m, (0, 1.12, .115), (0, 1.36, .1), .083), .008)
    seam = np.exp(-((p[..., 0] - .004) / .003) ** 2) * (p[..., 1] < .84) * (p[..., 2] < 0) * .003
    d = d + seam
    for y in BUTTONS: d = np.minimum(d, ell(p, (.018, y, front(jacket_raw, .018, y) + .001), (.0095, .0095, .005)))
    return d
BUTTONS = (.80, .735)
def jacket_tint(p, n):
    c = np.ones((len(p), 3)); m = mirror(p); w = vneck(p[:, 1])
    for y in BUTTONS: c[length((p - v(.018, y, front(jacket_raw, .018, y))) * v(1, 1, .5)) < .0108] = v(.12, .1, .1)
    return c
def shirt(p):
    m = mirror(p); d = torso(m) - .006; w = vneck(p[..., 1]) + .014
    d = si(d, np.maximum(m[..., 0] - w, np.maximum(p[..., 2] - .1, .83 - p[..., 1])), .003)
    collar = torus(rotx(p, (0, 1.14, .115), .1), (0, 1.142, .115), .083, .012, sq=(1, 1.9, 1))
    d = su(d, collar, .008)
    return ss(d, cap(m, (0, 1.05, .115), (0, 1.36, .1), .074), .004)
TZ = front(lambda p: np.minimum(shirt(p), jacket(p)), 0, 1.095)
def bow(p):
    m = mirror(p) - v(0, 1.098, TZ - .006)
    wing = np.maximum(np.abs(m[..., 1]) - (.012 + m[..., 0] * .42), np.abs(m[..., 2]) - .008); wing = np.maximum(wing, m[..., 0] - .058) - .004
    wing = wing + np.sin(m[..., 1] * 260) * .0012 * smooth(m[..., 0], .05, .015)
    return su(wing, ell(m, (0, 0, -.003), (.014, .017, .015)), .004)
add('cloth', mesh('top_suit', jacket, blo, bhi, .0075, 5600, occ=occ_b(jacket), tint=jacket_tint), skin=1)
add('white', mesh('top_suit_shirt', shirt, (-.16, .8, -.12), (.16, 1.24, .26), .0065, 1500, occ=lambda p: np.minimum(shirt(p), jacket(p))), skin=1)
add('black', mesh('top_suit_bow', bow, (-.09, 1.04, TZ - .05), (.09, 1.16, TZ + .04), .0036, 900, occ=lambda p: np.ones(p.shape[:-1])), skin=1)

# ---------- мантия и полосатый шарф ----------
def robe(p):
    m = mirror(p); t = armt(p); inarm = smooth(t, .05, .12) * (m[..., 0] > .17)
    bell = cap(m, SH, EL, .083, .08); bell = su(bell, cap(m, EL, WR - ARM * .02, .08, .098), .03)
    bell = ss(bell, cap(m, WR - ARM * .1, WR + ARM * .12, .045, .088), .008)
    d = su(torso(m) - .02, bell, .05)
    # полы лежат на коленях и спадают с них
    lap = su(ell(m, (0, .655, .12), (.198, .125, .175)), cap(m, (.095, .655, .08), (.135, .645, -.3), .118, .104), .07)
    lap = su(lap, cap(m, (.13, .645, -.3), (.15, .34, -.375), .1, .112), .05)
    lap = si(lap, .345 - m[..., 1] + np.sin(m[..., 0] * 60) * .006, .012)
    d = su(d, lap, .06)
    fold = np.sin(np.arctan2(m[..., 0] - .13, -(m[..., 2] + .36)) * 7) * .006 * smooth(-m[..., 1], -.6, -.42) * (m[..., 2] < -.2)
    gap = np.exp(-(p[..., 0] / .0045) ** 2) * .007 * (p[..., 2] < .05) * (p[..., 1] < 1.1)
    d = d + folds(p, 1.6) * (1 - .5 * inarm) + fold + gap
    return ss(d, cap(m, (0, 1.13, .11), (0, 1.36, .1), .08), .01)
def robe_tint(p, n):
    c = np.ones((len(p), 3)); t = armt(p); m = mirror(p)
    c[(t > L1 + L2 - .045) & (m[:, 0] > .22) & (p[:, 1] < 1.0) & (p[:, 1] > .6)] *= .72
    c[(np.abs(p[:, 0]) < .012) & (p[:, 2] < .05)] *= .7
    return c
SZ = [front(robe, .055, y) for y in (1.06, .95, .84)]
def scarf(p):
    ring = torus(rotx(p, (0, 1.15, .13), -.12), (0, 1.15, .125), .092, .034, sq=(1, 1.15, 1)) + np.sin(np.arctan2(p[..., 0], p[..., 2] - .12) * 9 + p[..., 1] * 50) * .003
    q = p * v(1, 1, 2.3); k = lambda x, y, z: (x, y, z * 2.3)
    tail = su(cap(q, k(.03, 1.12, SZ[0] - .02), k(.055, .95, SZ[1] - .012), .034, .037), cap(q, k(.055, .95, SZ[1] - .012), k(.06, .83, SZ[2] - .012), .037, .04), .01) * .6
    knot = ell(p, (.022, 1.105, SZ[0] - .02), (.04, .034, .03))
    return su(su(ring, tail, .015), knot, .015)
def scarf_tint(p, n):
    tail = (p[:, 1] < 1.085) & (p[:, 2] < SZ[0] + .03); a = np.arctan2(p[:, 0], p[:, 2] - .12)
    k = np.where(tail, (p[:, 1] / .062) % 1, (a * 14 / (2 * np.pi)) % 1) < .5
    return np.where(k[:, None], v(.5, .03, .06), v(.93, .62, .13))
add('cloth', mesh('top_robe', robe, (-.52, .3, -.56), (.52, 1.3, .42), .0095, 6200, occ=occ_b(robe), tint=robe_tint), skin=1)
add('plain', mesh('top_robe_scarf', scarf, (-.18, .74, -.2), (.18, 1.26, .3), .005, 5000, occ=lambda p: np.minimum(np.minimum(scarf(p), robe(p)), head(p)), tint=scarf_tint), skin=1)

# ---------- шляпы: верх причёски под ними прячется ----------
HL = lambda h: hatline(h) * .987
def brim(h, r, t=.007, y=0.0): return np.maximum(np.hypot(h[..., 0], h[..., 2] - .012) - r, np.abs(HL(h) - y) - t) - .004
def hollow(d, h): return ss(d, si(cran(mirror(h), .01), -(HL(h) + .3), .01), .004)
def wizard(p):
    h = hp(p); d = si(cran(h, .036), -HL(h), .01)
    cone = su(cap(h, (0, .12, .015), (.012, .27, .035), .178, .105), cap(h, (.012, .27, .035), (.05, .4, .075), .105, .048), .05)
    cone = su(cone, cap(h, (.05, .4, .075), (.115, .45, .115), .048, .012), .03)
    crease = np.sin(h[..., 1] * 60 + h[..., 0] * 18) * .004 * smooth(h[..., 1], .2, .3)
    d = si(su(d, cone, .04), -HL(h), .006) + crease
    a = np.arctan2(h[..., 0], h[..., 2]); b = brim(h, .292, .006, .012 * np.sin(a * 3 + 1))
    return hollow(su(d, b, .02), h)
STARS = [(-.075, .2, .034), (.06, .255, .028), (-.02, .315, .022), (.1, .17, .024), (-.13, .15, .022), (.0, .19, .02)]
def wizard_trim(p):
    h = hp(p); band = si(si(cran(h, .043), np.abs(HL(h) - .024) - .016, .005), -cran(h, .02), .003)
    shell = np.abs(wizard(p)) - .0045; st = np.full(p.shape[:-1], 1.0)
    for x, y, r in STARS:
        a = np.arctan2(h[..., 0] - x, h[..., 1] - y); st = np.minimum(st, np.hypot(h[..., 0] - x, h[..., 1] - y) - r * (.66 + .34 * np.cos(a * 5)))
    return np.minimum(band, np.maximum(st * .6, shell))
def tophat(p):
    h = hp(p); y = HL(h); r = np.hypot(h[..., 0], h[..., 2] - .012)
    wall = .186 + .018 * smooth(h[..., 1], .22, .4)
    d = np.maximum(r - wall, np.maximum(-y, h[..., 1] - .4)) - .004
    a = np.arctan2(h[..., 0], h[..., 2]); lift = .034 * np.abs(np.sin(a)) ** 3
    d = su(d, brim(h, .265, .006, lift), .008); d = su(d, si(cran(h, .036), -y, .01), .01)
    return hollow(d, h)
def tophat_band(p):
    h = hp(p); r = np.hypot(h[..., 0], h[..., 2] - .012); return np.maximum(np.abs(r - .186 - .003) - .006, np.abs(HL(h) - .036) - .026) - .001
def cowboy(p):
    h = hp(p); y = HL(h); m = mirror(h)
    top = ell(h, (0, .15, .015), (.178, .165, .2)); top = ss(top, ell(h, (0, .345, .0), (.045, .075, .16)), .05)
    top = ss(top, ell(m, (.15, .3, -.14), (.07, .08, .08)), .05)
    d = su(si(cran(h, .036), -y, .01), si(top, -y, .006), .02)
    curl = .085 * smooth(m[..., 0], .15, .31) ** 1.3 - .03 * smooth(np.abs(h[..., 2]), .17, .33)
    e = np.maximum(np.hypot(h[..., 0] / 1.0, (h[..., 2] - .012) / 1.12) - .3, np.abs(y - curl) - .006) * .8 - .003
    return hollow(su(d, e, .02), h)
def cowboy_band(p):
    h = hp(p); body = np.minimum(cran(h, .036), ell(h, (0, .15, .015), (.178, .165, .2)))
    return np.maximum(np.abs(body - .003) - .006, np.abs(HL(h) - .03) - .015) - .001
def pwall(h):   # поля загнуты вверх с трёх сторон: спереди и по бокам сзади
    y = HL(h); a = np.arctan2(h[..., 0], -(h[..., 2] - .012)); r = np.hypot(h[..., 0], h[..., 2] - .012); k = np.cos(a * 1.5) ** 2
    return y, r - (.212 + .075 * (1 - k)) - .12 * np.clip(y, 0, .2), .12 + .075 * k
def pirate(p):
    h = hp(p); y, w, H = pwall(h); d = si(cran(h, .04), -y, .01)
    wall = np.maximum(np.abs(w) - .008, np.maximum(-y - .004, y - H)) * .8 - .003
    floor = np.maximum(w, np.abs(y) - .006) - .003
    return hollow(su(np.minimum(su(d, floor, .015), wall), floor, .012), h)
def pirate_trim(p):
    y, w, H = pwall(hp(p)); return (np.hypot(w, y - H) - .0125) * .8
def pirate_skull(p):
    h = hp(p); y, w, H = pwall(h); x = h[..., 0]; q = y - .1; ax = np.abs(x)
    sk = su(np.hypot(x, q - .014) - .032, np.maximum(ax - .018, np.abs(q + .02) - .014), .012)
    sk = np.maximum(sk, -np.minimum(np.hypot(ax - .0135, q - .01) - .0095, np.hypot(x, q + .008) - .0045))
    bone = np.minimum(*[np.maximum(np.abs(x * .45 + s * (q + .04)) - .0065, ax - .06) for s in (-1, 1)])
    for s in (-1, 1): bone = np.minimum(bone, np.hypot(ax - .06, q + .04 - s * .028) - .0105)
    return np.maximum(np.minimum(sk, bone) * .9, np.maximum(np.abs(w - .012) - .006, h[..., 2]))
lo, hi = C + v(-.36, -.02, -.4), C + v(.36, .52, .42)
add('hat', mesh('hat_wizard', wizard, lo, hi, .0075, 4600, occ=body_occ(wizard)), bone='head')
add('hat', mesh('hat_top', tophat, lo, hi, .0075, 3400, occ=body_occ(tophat)), bone='head')
add('hat', mesh('hat_cowboy', cowboy, lo, hi, .0075, 4200, occ=body_occ(cowboy)), bone='head')
add('plain', mesh('hat_pirate', pirate, lo, hi, .0075, 5200, occ=body_occ(pirate), tint=lambda p, n: np.full((len(p), 3), .13)), bone='head')
for n, f, m, st, tr in (('hat_wizard_trim', wizard_trim, 'gold', .005, 3600), ('hat_top_band', tophat_band, 'black', .005, 1200), ('hat_cowboy_band', cowboy_band, 'black', .005, 1400),
                         ('hat_pirate_trim', pirate_trim, 'gold', .0055, 2600), ('hat_pirate_skull', pirate_skull, 'white', .0032, 2600)):
    add(m, mesh(n, f, lo, hi, st, tr, occ=one), bone='head')

# ---------- тёмные очки и маска ----------
def g_dark(p):
    h = mirror(hp(p)); z = np.abs(h[..., 2] - GZ - .25 * np.maximum(h[..., 0] - .07, 0)) - .004
    q = h - v(.074, .004, 0); a = np.arctan2(q[..., 1], q[..., 0])
    lens = np.hypot(q[..., 0] / 1.12, (q[..., 1] + .004) / .9 + np.abs(q[..., 0]) * .12) - .05
    d = np.maximum(lens, z) * .85 - .0025
    return np.minimum(np.minimum(d, cap(h, (0, .024, GZ), (.026, .026, GZ), .0055)), temples(h))
def mask(p):
    h = mirror(hp(p)); d = np.abs(skull(p) - .012) - .0045
    top = h[..., 1] - .066 - .25 * np.maximum(h[..., 0] - .06, 0); low = -.046 + .5 * np.maximum(h[..., 0] - .1, 0) + .045 * np.exp(-(h[..., 0] / .028) ** 2) - h[..., 1]
    d = np.maximum(d, np.maximum(np.maximum(top, low), h[..., 2] + .02)) * .9
    return ss(d, ell(h, (.072, .012, -.17), (.05, .037, .12)), .006)
lo, hi = C + v(-.23, -.09, -.26), C + v(.23, .14, .08)
add('black', mesh('glasses_dark', g_dark, lo, hi, .0042, 1700, occ=one), bone='head')
add('black', mesh('glasses_mask', mask, lo, hi, .0045, 2600, occ=one), bone='head')
