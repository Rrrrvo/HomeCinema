# Другие залы: кино под открытым небом, космическая станция и гостиная.
# Выполняется внутри hall.py, когда задана переменная HALL. Места зрителей и экран те же, что в основном зале.
import random
rnd = random.Random(5)

def tube(k, m, a, b, r, seg=8):
    a, b = Vector(a), Vector(b); d = b - a; t = bmesh.new()
    bmesh.ops.create_cone(t, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=d.length)
    k.take(m, t, Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())
def ball(k, m, x, y, z, r, seg=10, sy=1.0):
    k.lathe(m, x, y, z, [(r * math.sin(math.pi * i / 6), -r * sy * math.cos(math.pi * i / 6)) for i in range(7)], seg)
def rope(k, a, b, sag, bulbs, m='lamp', r=.075, every=None):   # провод с лампочками
    a, b = Vector(a), Vector(b); P = lambda t: a.lerp(b, t) - Vector((0, sag * 4 * t * (1 - t), 0)); n = 12
    for i in range(n): tube(k, 'black', P(i / n), P((i + 1) / n), .012, 4)
    for i in range(bulbs):
        p = P((i + .5) / bulbs); k.cyl('black', p.x, p.y - .05, p.z, .028, .07, 6); ball(k, m, p.x, p.y - .08 - r, p.z, r, 8, 1.15)
def terraces(k, top, riser, trim, X=W, wide=2.9):
    z = [FRONT] + [row_z(r) for r in range(1, ROWS)] + [BACK]
    for r in range(ROWS):
        h = r * RISE; z0, z1 = z[r], z[r + 1]
        k.grid(top, lambda u, w: (-X + 2 * X * u, h, z1 + (z0 - z1) * w), 1, 1, (0, 1, 0))
        if not r: continue
        k.grid(riser, lambda u, w: (-X + 2 * X * u, h - RISE + RISE * w, z0), 1, 1, (0, 0, -1))
        for s in (-1, 1):
            k.box(top, s * 7.98, h - RISE * .75, z0 - .19, wide, RISE / 2, .38, drop=('-y', '+z'))
            for y, dz in ((h, 0), (h - RISE / 2, -.38)):
                k.box(trim, s * 7.98, y + .004, z0 + dz + .012, wide, .012, .05, .004, 1); k.box('step', s * 7.98, y - .03, z0 + dz - .006, wide - .2, .014, .012, drop=('+z',))
    return z
def frame(k, m='black', t=.3):
    for s in (-1, 1): k.box(m, s * (SCR['w'] / 2 + .17), SCR['y'], SCR['z'], t, SCR['h'] + .6, .12, .02, 2); k.box(m, 0, SCR['y'] + s * (SCR['h'] / 2 + .17), SCR['z'], SCR['w'] + .6, t, .12, .02, 2)
    k.box('black', 0, SCR['y'], SCR['z'] - .14, SCR['w'] + .4, SCR['h'] + .4, .06, 0)
def speaker(k, x, y, z, w=.9, h=1.9, d=.7):
    k.box('black', x, y + h / 2, z, w, h, d, .04, 2)
    for dy, r in ((.3, .3), (.72, .2)): k.lathe('shell', x, y + h * dy, z + d / 2 + .005, [(r, 0)], 4) if False else k.cyl('metal', x, y + h * dy, z + d / 2, r, .03, 20, axis='z', bev=.01)

# ---------- 1. под открытым небом ----------
def hill(x, z):
    h = min(1.9, max(0, (z - 1.675) * .271)); d = math.hypot(x, z * .8)
    far = max(0, min(1, (d - 26) / 30)); far = far * far * (3 - 2 * far)
    return h * max(0, 1 - max(0, abs(x) - 14) / 16) * (1 if z < 13 else max(0, 1 - (z - 13) / 14)) + far * (4.5 + 2.4 * math.sin(x * .09 + 1) + 2 * math.sin(z * .11 + x * .05)) + .06 * math.sin(x * 1.3) * math.sin(z * 1.1)
def room_open():
    k, far = Kit(), Kit(); z = terraces(k, 'deck', 'deck', 'metal')
    for r in range(ROWS):   # брёвна по краям
        h = r * RISE; z0, z1 = z[r], z[r + 1]
        for s in (-1, 1): k.box('deck', s * (W + .1), h - .32, (z0 + z1) / 2, .2, .8, z1 - z0 + .03, .05, 2)
    k.box('deck', 0, 1.9, BACK + .06, 2 * W + .4, .9, .12, .03, 2)
    for i in range(13): k.box('deck', (i - 6) * 1.55, 2.62, BACK - .02, .1, 1.1, .1, .02, 1)
    for y in (2.55, 2.85, 3.14): k.box('deck', 0, y, BACK - .06, 2 * W, .13, .035, .012, 1)
    for s in (-1, 1): k.grid('grass', lambda u, w: (s * (W + 5 * u), hill(s * (W + 5 * u), FRONT - 3 + 27 * w) - .1, FRONT - 3 + 27 * w), 8, 34, (0, 1, 0))
    k.grid('grass', lambda u, w: (-W + 2 * W * u, -.1, FRONT - 3 + 3 * w), 8, 2, (0, 1, 0))
    # экран на фермах
    def truss(a, b, w=.34):
        a, b = Vector(a), Vector(b); d = (b - a).normalized(); q = d.to_track_quat('Z', 'Y'); n = max(2, round((b - a).length / .62))
        c = [q @ Vector((x * w / 2, y * w / 2, 0)) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for o in c: tube(k, 'metal', a + o, b + o, .028, 6)
        for i in range(n):
            p, s = a.lerp(b, i / n), a.lerp(b, (i + 1) / n)
            for j in range(4): tube(k, 'metal', p + c[(j + i) % 4 if j % 2 else j], s + c[(j + 1) % 4], .013, 4)
    for s in (-1, 1):
        truss((s * 7.45, -.1, -9.15), (s * 7.45, 9.5, -9.15)); k.box('metal', s * 7.45, .02, -9.0, 1.3, .1, 1.5, .02, 1)
        tube(k, 'black', (s * 7.6, 9.3, -9.2), (s * 11.6, -.1, -11.8), .014, 4); speaker(k, s * 8.45, 0, -8.5)
    truss((-7.7, 9.35, -9.15), (7.7, 9.35, -9.15)); frame(k)
    k.box('deck', 0, .22, -8.75, 13.6, .44, 1.5, .03, 2)
    for i in range(9): k.cyl('lamp', (i - 4) * 1.55, .3, -7.98, .07, .03, 12, axis='z')
    # столбы с гирляндами
    P = [-7.4, -1.2, 4.6, 11.2]; tops = {}
    for s in (-1, 1):
        for i, zc in enumerate(P):
            y0 = hill(s * 10.1, zc); tops[s, i] = (s * 10.1, 7.6, zc); tube(k, 'deck', (s * 10.1, y0 - .3, zc), (s * 10.1, 7.8, zc), .085, 10)
        for i in range(3): rope(k, tops[s, i], tops[s, i + 1], .9, 9)
    for i in (1, 2, 3): rope(k, tops[-1, i], tops[1, i], .75, 19)
    rope(k, tops[-1, 2], tops[1, 3], .95, 19)
    # будка киномеханика
    for x in (-1.1, 1.1):
        for zc in (BACK + .3, BACK + 2.1): k.box('deck', x, 4.0, zc, .16, 4.4, .16, .02, 1)
    k.box('deck', 0, 5.75, BACK + 1.2, 2.9, .14, 2.5, .02, 1); k.box('paint', 0, 6.65, BACK + 1.2, 2.5, 1.7, 2.1, .04, 2); k.box('deck', 0, 7.6, BACK + 1.1, 3.0, .12, 2.7, .03, 1)
    k.box('black', 0, 6.65, BACK + .14, 1.1, .7, .04, .01, 1); k.box('port', 0, 6.65, BACK + .11, .5, .34, .03, .01, 1)
    # вдали: земля, деревья, кусты; света от Blender им не нужно
    far.grid('land', lambda u, w: (lambda x, zz: (x, hill(x, zz) - .16 - (.5 if abs(x) < W and zz < BACK else 0), zz))(-70 + 140 * u, -75 + 140 * w), 70, 70, (0, 1, 0))
    def pine(x, zc, s):
        y = hill(x, zc) - .3; far.cyl('bark', x, y + .8 * s, zc, .16 * s, 1.8 * s, 6)
        for j in range(5):
            r = (1.75 - j * .32) * s; h0 = (1.0 + j * 1.05) * s; a0 = rnd.random() * 6
            far.grid('leaf', lambda u, w: (lambda a, q: (x + q * math.sin(a), y + h0 + (1 - w) * 1.75 * s - (.18 * s * (round(u * 14) % 2) if w == 1 else 0), zc + q * math.cos(a)))(a0 + u * 2 * math.pi, r * w * (1 if round(u * 14) % 2 else .8)), 14, 2, None)
    def tree(x, zc, s):
        y = hill(x, zc) - .3; far.cyl('bark', x, y + 1.1 * s, zc, .2 * s, 2.6 * s, 7, r2=.13 * s)
        for j in range(4):
            c = Vector((x + rnd.uniform(-.9, .9) * s, y + (2.9 + rnd.uniform(-.4, 1.2)) * s, zc + rnd.uniform(-.9, .9) * s)); blob(c, rnd.uniform(1.0, 1.5) * s)
    def blob(c, r):
        t = bmesh.new(); bmesh.ops.create_icosphere(t, subdivisions=2, radius=r); f = rnd.random() * 9
        for q in t.verts: q.co *= 1 + .1 * math.sin(q.co.x * 5 / r + f) * math.sin(q.co.y * 4 / r + f) + .06 * math.sin(q.co.z * 9 / r); q.co.y *= .85
        far.take('leaf', t, Matrix.Translation(c))
    for i in range(64):
        s = rnd.choice((-1, 1)); zone = i % 4
        x, zc = [(s * rnd.uniform(15.5, 30), rnd.uniform(-32, 20)), (rnd.uniform(-34, 34), rnd.uniform(-44, -19)), (s * rnd.uniform(15, 22), rnd.uniform(-20, 14)), (rnd.uniform(-26, 26), rnd.uniform(18, 32))][zone]
        (pine if rnd.random() < .62 else tree)(x, zc, rnd.uniform(1.0, 1.75))
    for s in (-1, 1):
        for i in range(15): zc = -13 + i * 1.9 + rnd.uniform(-.4, .4); blob(Vector((s * rnd.uniform(13.6, 14.8), hill(s * 14, zc) + .25, zc)), rnd.uniform(.6, 1.1))
    return k, [], far

# ---------- 2. космическая станция ----------
def arch(t):
    a = t * math.pi / 2; f = lambda q: math.copysign(abs(q) ** .7, q); return 9.7 * f(math.sin(a)), 2.5 + 8.1 * f(max(0, math.cos(a)))
def room_space():
    k = Kit(); D = BACK - FRONT; mid = (BACK + FRONT) / 2; z = terraces(k, 'plate', 'hull', 'metal', 9.7, 3.2)
    for r in range(1, ROWS): k.box('cove', 0, r * RISE - .07, z[r] - .008, 12.7, .022, .014, drop=('+z',))
    ribs = [FRONT + .2 + i * (D - .4) / 7 for i in range(8)]
    sec = [(-.2, 0), (-.2, .26), (-.12, .36), (.12, .36), (.2, .26), (.2, 0)]
    def nrm(t):
        (x0, y0), (x1, y1) = arch(max(-1, t - .004)), arch(min(1, t + .004)); d = Vector((y1 - y0, -(x1 - x0))).normalized(); return -d if d.dot(Vector((arch(t)[0], arch(t)[1] - 4))) > 0 else d
    for zc in ribs:
        def f(u, w, s=sec):
            t = -1 + 2 * u; x, y = arch(t); n = nrm(t); dz, q = s[round(w * (len(s) - 1))]; return (x + n.x * q, y + n.y * q, zc + dz)
        k.grid('hull', f, 64, 5, None)
        k.grid('cove', lambda u, w: f(u * .9 + .05, w, [(-.03, .366), (.03, .366)]), 60, 1, None)
        for s in (-1, 1): k.box('hull', s * 9.55, 1.25, zc, .5, 2.6, .52, .06, 2)
    for t in (-.8, -.52, -.25, 0, .25, .52, .8): x, y = arch(t); tube(k, 'hull', (x, y, FRONT), (x, y, BACK), .085, 8)
    for i in range(7):   # борта: панели, поручень, трубы, светильники
        zc = (ribs[i] + ribs[i + 1]) / 2; ww = ribs[1] - ribs[0]
        for s in (-1, 1):
            k.grid('hull', lambda u, w: (s * 9.7, 2.5 * w, zc - ww / 2 + ww * u), 1, 1, (-s, 0, 0)); k.box('panel', s * 9.64, 1.55, zc, .1, 1.3, ww - .75, .05, 3); k.box('hull', s * 9.56, 2.42, zc, .3, .16, ww, .04, 2)
            tube(k, 'metal', (s * 9.42, 2.62, zc - ww / 2), (s * 9.42, 2.62, zc + ww / 2), .035, 8)
            if ribs[i + 1] < 2:
                for y, r in ((.2, .09), (.42, .06)): tube(k, 'metal', (s * 9.5, y, zc - ww / 2), (s * 9.5, y, zc + ww / 2), r, 10)
            x, y = arch(s * .8); k.box('lamp', x - s * .16, y - .06, zc, .1, .09, 1.5, .03, 2)
    for zz, to in ((FRONT, 1), (BACK, -1)):
        k.grid('dark' if to > 0 else 'hull', lambda u, w: (arch(-1 + 2 * u)[0], arch(-1 + 2 * u)[1] * w, zz), 48, 1, (0, 0, to))
    frame(k, 'metal', .22)
    for s in (-1, 1):   # свет вокруг экрана
        k.box('cove', s * 7.2, SCR['y'], -9.1, .05, 7.7, .05); k.box('hull', s * 7.5, SCR['y'] - .4, -9.3, .34, 8.6, .5, .06, 2)
        k.box('panel', s * 8.45, 1.6, -9.3, 1.3, 2.6, .4, .08, 3); speaker(k, s * 8.5, 0, -8.6, .8, 1.5, .6)
    k.box('hull', 0, .3, -8.9, 14.6, .6, 1.2, .1, 3); k.box('cove', 0, .1, -8.27, 14, .03, .02)
    Y = (ROWS - 1) * RISE   # задняя переборка с люками
    for x in (-6.2, 6.2):
        k.lathe('metal', x, 0, 0, [(0, 0)], 3) if False else None
        for i, (r, d, m) in enumerate(((1.32, .16, 'hull'), (1.12, .24, 'metal'), (1.0, .28, 'panel'))): k.cyl(m, x, Y + 1.35, BACK - d / 2, r, d, 40, axis='z', bev=.03)
        k.box('metal', x, Y + 1.35, BACK - .31, .06, 1.96, .03, .01, 1); k.cyl('step', x, Y + 2.95, BACK - .05, .1, .06, 16, axis='z')
    for i in range(5): k.box('panel', (i - 2) * 1.75, Y + 1.5, BACK - .06, 1.6, 2.5, .12, .06, 3)
    k.box('cove', 0, Y + 2.95, BACK - .06, 8.8, .05, .05); k.box('black', 0, 6.65, BACK - .04, 2.2, 1.3, .06, .1, 3); k.box('port', 0, 6.65, BACK - .085, .5, .34, .03, .01, 1)
    return k, [], None

# ---------- 3. гостиная ----------
def room_home():
    k = Kit(); D = BACK - FRONT; mid = (BACK + FRONT) / 2; H = 9.4; terraces(k, 'floor', 'wood', 'brass')
    for r in range(ROWS): zc = Z1 + r * RGAP; k.box('carpet', 0, r * RISE + .012, zc - .3, 12.4, .024, 1.15 if r else 1.6, .01, 1)
    k.box('carpet', 0, .015, -4.4, 11.5, .03, 5.2, .012, 1)
    k.grid('plaster', lambda u, w: (-W + 2 * W * u, H, FRONT + D * w), 1, 1, (0, -1, 0))
    for i in range(8): zc = FRONT + 1.2 + i * 2.75; k.box('wood', 0, H - .2, zc, 2 * W, .4, .34, .03, 2)
    k.box('wood', 0, H - .32, mid, .4, .3, D, .03, 2)
    # левая стена: окна в ночной город
    wins = [(-5.9, .9), (-1.9, .9), (2.1, 2.0), (6.1, 3.0)]; ww, wt = 2.9, 7.3; edge = FRONT
    def wall(z0, z1, y0, y1, x=-W, to=1): k.grid('wall', lambda u, w: (x, y0 + (y1 - y0) * w, z0 + (z1 - z0) * u), 1, 1, (to, 0, 0))
    for zc, sill in wins:
        a, b = zc - ww / 2, zc + ww / 2; wall(edge, a, 0, H); wall(a, b, 0, sill); wall(a, b, wt, H); edge = b
        for zz in (a, b): k.box('trim', -W - .05, (sill + wt) / 2, zz, .3, wt - sill + .1, .12, .02, 1)
        k.box('trim', -W - .05, (sill + wt) / 2, zc, .16, wt - sill, .07, .015, 1); k.box('trim', -W - .05, wt, zc, .3, .12, ww + .1, .02, 1); k.box('trim', -W - .02, sill, zc, .5, .1, ww + .3, .03, 2); k.box('trim', -W - .05, sill + (wt - sill) * .68, zc, .14, .06, ww, .012, 1)
        for s in (-1, 1):
            k.grid('curtain', lambda u, w: (-W + .2 + .055 * math.sin(u * 2 * math.pi * 5 + w), sill - .75 + (wt + 1.05 - sill) * w, zc + s * (ww / 2 - .12 + .72 * u)), 60, 8, (1, 0, 0))
        tube(k, 'brass', (-W + .2, wt + .36, a - .8), (-W + .2, wt + .36, b + .8), .03, 8)
    wall(edge, BACK, 0, H)
    # правая стена: камин и книги
    wall(FRONT, BACK, 0, H, W, -1); fz = -5.6
    for dz in (-1.15, 1.15): k.box('brick', W - .45, 1.0, fz + dz, .9, 2.0, .7, .03, 2)
    k.box('brick', W - .45, 2.35, fz, .9, .75, 3.0, .03, 2); k.box('brick', W - .38, 6.0, fz, .76, 6.8, 2.2, .04, 2); k.box('wood', W - .5, 2.8, fz, 1.15, .16, 3.4, .03, 2); k.box('black', W - .12, 1.0, fz, .1, 2.0, 1.7, 0); k.box('stone', W - .7, .05, fz, 1.6, .1, 3.2, .03, 2)
    for i in range(3): tube(k, 'bark', (W - .5 + .12 * (i % 2), .22 + .1 * (i == 2), fz - .5), (W - .42, .24 + .12 * (i == 2), fz + .5), .085, 8)
    for i, (dz, hh, r) in enumerate(((-.38, .62, .13), (-.14, .95, .17), (.12, .8, .16), (.36, .55, .12))): k.lathe('fire', W - .46, .25, fz + dz, [(0, 0), (r, .1 * hh), (r * 1.05, .3 * hh), (r * .6, .65 * hh), (.0, hh)], 9)
    k.box('brass', W - .8, 4.6, fz, .06, 1.7, 2.3 * .62, .02, 2) if False else k.box('wood', W - .74, 4.7, fz, .08, 1.5, 1.8, .02, 2); k.box('paint', W - .785, 4.7, fz, .03, 1.24, 1.54, 0)
    s0, s1, X = -2.6, 10.4, W - .24
    for i in range(6): zc = s0 + i * (s1 - s0) / 5; k.box('wood', X, 3.95, zc, .5, 7.9, .08, .015, 1)
    for i in range(5):
        a, b = s0 + i * (s1 - s0) / 5 + .06, s0 + (i + 1) * (s1 - s0) / 5 - .06; base = max(0, math.ceil((b - 1.675) / RGAP)) * RISE
        ys = [y for y in (.12, 1.3, 2.35, 3.4, 4.45, 5.5, 6.55, 7.6) if y > base - .2]
        for y in ys: k.box('wood', X, y, (a + b) / 2, .48, .06, b - a + .06, .012, 1)
        for y in ys[:-1]:
            p = a + .03; lamp = rnd.random() < .3
            while p < b - .16:
                if rnd.random() < .07:
                    ball(k, rnd.choice(('brass', 'paint', 'plaster')), X - .02, y + .2, p + .2, .16, 10); p += .46; continue
                t = rnd.uniform(.07, .15); h = rnd.uniform(.5, .84); k.box(rnd.choice(('book1', 'book2', 'book3', 'book4')), X - .02 + rnd.uniform(-.03, .03), y + .03 + h / 2, p + t / 2, .34, h, t - .008, 0, drop=('-y', '+x')); p += t
                if rnd.random() < .06: p += rnd.uniform(.1, .4)
    k.box('cove', X - .26, 7.72, (s0 + s1) / 2, .04, .04, s1 - s0)
    # передняя стена: рейки, тумба, торшеры, цветы
    k.grid('wall', lambda u, w: (W - 2 * W * u, H * w, FRONT), 1, 1, (0, 0, 1))
    for i in range(63): x = (i - 31) * .3; k.box('wood', x, H / 2, FRONT + .06, .2, H, .1, .02, 1)
    frame(k, 'black', .16); k.box('cove', 0, .75, -9.15, 12.5, .04, .04)
    k.box('trim', 0, .38, -8.7, 9.6, .5, .9, .04, 2)
    for i in range(6): k.box('wood', (i - 2.5) * 1.58, .38, -8.24, 1.5, .42, .04, .015, 1)
    def torch(x, zc, y0=0):
        k.cyl('brass', x, y0 + .03, zc, .26, .05, 24, bev=.015); tube(k, 'brass', (x, y0, zc), (x, y0 + 2.3, zc), .025, 8); k.lathe('lamp', x, y0 + 2.1, zc, [(.42, 0), (.3, .55)], 24); k.lathe('lamp', x, y0 + 2.12, zc, [(.0, .1), (.38, .1)], 24)
    def plant(x, zc, y0=0, s=1.0):
        k.lathe('paint', x, y0, zc, [(0, 0), (.22 * s, 0), (.3 * s, .5 * s), (.26 * s, .5 * s), (.0, .44 * s)], 18)
        for j in range(13):
            a = j * 2.4; l = s * rnd.uniform(.9, 1.5); lean = rnd.uniform(.25, .75)
            def f(u, w):
                r = l * w * lean * (1 + w * .4); wd = .13 * s * math.sin(math.pi * min(1, .06 + w * .95)) * (2 * u - 1)
                return (x + math.sin(a) * r + math.cos(a) * wd, y0 + .45 * s + l * w * (1 - .45 * w * lean * 1.4), zc + math.cos(a) * r - math.sin(a) * wd)
            k.grid('leaf', f, 2, 6, (0, 1, 0))
    for s in (-1, 1): torch(s * 7.6, -7.6)
    plant(-8.7, -8.6, 0, 1.25); plant(8.6, -8.7, 0, 1.0); plant(-8.7, .4, 0, .9)
    for x in (-8.7, 8.4): torch(x, BACK - .7, 5 * RISE)
    for x in (-5.2, 0, 5.2):   # подвесные лампы над задними рядами
        for zc in (4.2, 8.9): tube(k, 'black', (x, 7.9, zc), (x, H, zc), .012, 5); k.lathe('trim', x, 7.45, zc, [(.46, 0), (.4, .16), (.2, .38), (.05, .46)], 24); ball(k, 'spot', x, 7.52, zc, .13, 12)
    for i in range(3): zc = FRONT + 1.2 + (3 + 2 * i) * 2.75 - .2; rope(k, (-W + .1, H - .45, zc), (W - .1, H - .45, zc), .5, 26, 'step', .045)
    # задняя стена
    Y = (ROWS - 1) * RISE; k.grid('wall', lambda u, w: (-W + 2 * W * u, H * w, BACK), 1, 1, (0, 0, -1)); k.box('trim', 0, Y + .1, BACK - .04, 2 * W, .2, .06, .015, 1)
    for x in (-6.3, 6.3):
        k.box('trim', x, Y + 1.25, BACK - .06, 1.5, 2.5, .12, .02, 2); k.box('wood', x, Y + 1.2, BACK - .1, 1.26, 2.36, .1, .02, 2); k.cyl('brass', x + .48, Y + 1.15, BACK - .2, .045, .06, 14, axis='z', bev=.01)
    for x, y, w, h in ((-3.3, 4.5, 1.5, 1.1), (-1.6, 4.9, 1.0, 1.4), (-1.75, 3.45, 1.1, .8), (1.7, 4.4, 1.3, 1.7), (3.3, 4.9, 1.1, 1.1), (3.4, 3.5, 1.3, .9)): k.box('wood', x, y, BACK - .04, w, h, .07, .015, 1); k.box(rnd.choice(('book1', 'book2', 'book3', 'paint')), x, y, BACK - .085, w - .2, h - .2, .02, 0)
    k.box('wood', 0, 6.35, BACK - .3, 1.3, .08, .6, .02, 1); k.box('trim', 0, 6.62, BACK - .3, .8, .42, .5, .06, 3); k.cyl('black', 0, 6.65, BACK - .56, .14, .06, 20, axis='z'); k.box('port', 0, 6.65, BACK - .6, .16, .16, .02, .01, 1)
    for r in range(ROWS):   # подлокотники по краям диванов
        for s in (-1, 1): k.box('velvet', s * 6.43, r * RISE + .42, Z1 + r * RGAP + .05, .24, .78, .95, .09, 4)
    return k, [], None

def seat_sofa():
    k = Kit(); T = Matrix.Translation((0, .5, .33)) @ Matrix.Rotation(.2, 4, 'X')
    def b(m, x, y, z, sx, sy, sz, bev, seg=3):
        t = Kit(); t.box(m, x, y, z, sx, sy, sz, bev, seg); q = t.by[m]; q.transform(T); me = bpy.data.meshes.new('t'); q.to_mesh(me); k.bm(m).from_mesh(me); q.free(); bpy.data.meshes.remove(me)
    k.box('velvet', 0, .46, -.02, 1.0, .19, .74, .08, 5); k.box('velvet', 0, .26, .04, 1.15, .24, .78, .03, 2, drop=('-x', '+x'))
    b('velvet', 0, .33, .0, 1.0, .66, .19, .09, 5); b('velvet', 0, .27, .13, 1.15, .82, .14, .05, 3)
    b('pillow', 0, .57, -.07, .56, .27, .13, .06, 4)
    for s in (-1, 1):
        k.box('velvet', s * .54, .55, .02, .075, .3, .66, .03, 3, drop=('-y',)); k.box('arm', s * .538, .705, -.1, .075, .03, .42, .012, 2)
        for zz in (-.28, .36): k.cyl('arm', s * .45, .07, zz, .025, .14, 10)
    return k

ALB.update(deck=.2, metal=.3, grass=.06, paint=.3, plate=.12, hull=.45, dark=.05, floor=.22, trim=.6, brick=.25, stone=.3, bark=.1, fire=.6, book1=.2, book2=.2, book3=.2, book4=.35, leaf=.12, pillow=.4)
if HALL == 'space': ALB.update(panel=.35, velvet=.2, shell=.5)
if HALL == 'home': ALB.update(wall=.5, plaster=.65, velvet=.32, curtain=.4, wood=.2, carpet=.35)
ROOM, SEAT = {'open': (room_open, seat), 'space': (room_space, seat), 'home': (room_home, seat_sofa)}[HALL]
GLOW = {'open': {'lamp': (0, 22.0), 'step': (2, 14.0), 'port': (2, 1.0)}, 'space': {'lamp': (0, 9.0), 'cove': (1, 9.0), 'step': (2, 14.0), 'port': (2, 1.0)},
        'home': {'lamp': (0, 6.0), 'spot': (0, 26.0), 'cove': (1, 8.0), 'step': (2, 12.0), 'fire': (2, 22.0), 'port': (2, .5)}}[HALL]
def sky_light(w):   # свет с улицы, идёт вместе с каналом G
    s = {'open': (.055, (-.5, .62, -.42), .35), 'space': (.03, (.62, .62, -.35), .9), 'home': (.05, None, 0)}[HALL]
    w.node_tree.nodes['Background'].inputs[0].default_value = (0, 1, 0, 1); w.node_tree.nodes['Background'].inputs[1].default_value = s[0]
    if s[1]:
        l = bpy.data.lights.new('moon', 'SUN'); l.color = (0, 1, 0); l.energy = s[2]; l.angle = .12 if HALL == 'open' else .5; o = bpy.data.objects.new('moon', l); bpy.context.scene.collection.objects.link(o)
        x, y, z = s[1]; o.rotation_euler = Vector((x, -z, y)).to_track_quat('Z', 'Y').to_euler()
