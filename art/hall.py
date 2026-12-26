# Зал: стены, ступени, потолок, занавес, кресла и просчёт света.
# blender --background --factory-startup --python art/hall.py -- <папка> build|bake [что именно] [образцов]
# Переменная HALL=open|space|home собирает другой зал из halls.py.
import sys, os, math, pickle
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh, numpy as np
from mathutils import Matrix, Vector
A = sys.argv[sys.argv.index('--') + 1:]
OUT, MODE = A[0], A[1]
os.makedirs(OUT, exist_ok=True)
ROWS, COLS, GAP, RGAP, RISE, Z1 = 6, 11, 1.15, 1.55, .42, 1.0     # как в hall.js и server.js
W, BACK, CEIL = 9.5, 11.5, 10.0
SCR = dict(w=13.5, h=7.6, y=4.75, z=-9.0)
FRONT = SCR['z'] - .6
row_z = lambda r: Z1 + r * RGAP - RGAP / 2 - .1

# ---------- построитель: всё в координатах three.js, по материалам ----------
class Kit:
    def __init__(s): s.by = {}
    def bm(s, m): return s.by.setdefault(m, bmesh.new())
    def take(s, m, tmp, mat=None):
        if mat is not None: tmp.transform(mat)
        me = bpy.data.meshes.new('t'); tmp.to_mesh(me); tmp.free(); s.bm(m).from_mesh(me); bpy.data.meshes.remove(me)
    def box(s, m, x, y, z, sx, sy, sz, bev=0, seg=2, rot=None, drop=()):
        t = bmesh.new(); bmesh.ops.create_cube(t, size=1); t.transform(Matrix.Diagonal((sx, sy, sz, 1)))
        if drop:   # не нужные (невидимые) грани
            ax = {'-x': (-1, 0, 0), '+x': (1, 0, 0), '-y': (0, -1, 0), '+y': (0, 1, 0), '-z': (0, 0, -1), '+z': (0, 0, 1)}
            t.normal_update(); bmesh.ops.delete(t, geom=[f for f in t.faces if any(f.normal.dot(Vector(ax[d])) > .9 for d in drop)], context='FACES')
        if bev: bmesh.ops.bevel(t, geom=[e for e in t.edges if len(e.link_faces) == 2], offset=min(bev, .49 * min(sx, sy, sz)), segments=seg, profile=.5, affect='EDGES', clamp_overlap=True)
        M = Matrix.Translation((x, y, z))
        s.take(m, t, M @ rot if rot else M)
    def cyl(s, m, x, y, z, r, h, seg=20, r2=None, axis='y', bev=0):
        t = bmesh.new(); bmesh.ops.create_cone(t, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
        if bev: bmesh.ops.bevel(t, geom=[e for e in t.edges if any(len(f.verts) > 4 for f in e.link_faces)], offset=bev, segments=2, profile=.5, affect='EDGES')
        R = {'y': Matrix.Rotation(-math.pi / 2, 4, 'X'), 'z': Matrix.Identity(4), 'x': Matrix.Rotation(math.pi / 2, 4, 'Y')}[axis]
        s.take(m, t, Matrix.Translation((x, y, z)) @ R)
    def grid(s, m, f, nu, nv, to=None):   # лист: f(u, v) -> точка; to — куда он смотрит
        t = bmesh.new(); V = [[t.verts.new(f(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
        for i in range(nu):
            for j in range(nv): t.faces.new((V[i][j], V[i + 1][j], V[i + 1][j + 1], V[i][j + 1]))
        t.normal_update()
        if to and sum(f.normal.dot(Vector(to)) * f.calc_area() for f in t.faces) < 0: bmesh.ops.reverse_faces(t, faces=t.faces[:])
        s.take(m, t)
    def lathe(s, m, x, y, z, prof, seg=20, a0=0, a1=2 * math.pi):
        s.grid(m, lambda u, w: _lathe(prof, u, w, x, y, z, a0, a1), seg, len(prof) - 1)
def _lathe(prof, u, w, x, y, z, a0, a1):
    r, h = prof[round(w * (len(prof) - 1))]; a = a0 + (a1 - a0) * u
    return (x + r * math.sin(a), y + h, z + r * math.cos(a))

def room():
    k = Kit(); D = BACK - FRONT; mid = (BACK + FRONT) / 2
    # пол и ступени рядов
    z = [FRONT] + [row_z(r) for r in range(1, ROWS)] + [BACK]
    for r in range(ROWS):
        h = r * RISE; z0, z1 = z[r], z[r + 1]
        k.grid('carpet', lambda u, w: (-W + 2 * W * u, h, z1 + (z0 - z1) * w), 1, 1, (0, 1, 0))
        if r:
            k.grid('carpet', lambda u, w: (-W + 2 * W * u, h - RISE + RISE * w, z0), 1, 1, (0, 0, -1))
            for x in (-1, 1):
                k.box('carpet', x * 7.98, h - RISE * .75, z0 - .19, 2.9, RISE / 2, .38, drop=('-y', '+z'))
                for y, dz in ((h, 0), (h - RISE / 2, -.38)):
                    k.box('brass', x * 7.98, y + .004, z0 + dz + .012, 2.9, .012, .05, .004, 1)
                    k.box('step', x * 7.98, y - .03, z0 + dz - .006, 2.7, .014, .012, drop=('+z',))
    # сцена под экраном
    def stage(u, w):
        a = (u - .5) * 2; zf = -7.55 - .55 * a * a; return (a * 9.3, .5, FRONT + (zf - FRONT) * w)
    k.grid('stage', stage, 24, 1, (0, 1, 0))
    k.grid('wood', lambda u, w: (*(lambda p: (p[0], .46 * (1 - w), p[2]))(stage(u, 1)),), 24, 1, (0, 0, 1))
    k.grid('brass', lambda u, w: (lambda p: (p[0], .46 + .05 * w, p[2] + .03 * math.sin(math.pi * w)))(stage(u, 1)), 24, 3, (0, 0, 1))
    # потолок: бортик со скрытой подсветкой и углубление со звёздами
    IN = 2.1; cz0, cz1 = FRONT + 1.9, BACK - 1.9; low = 9.25
    k.grid('night', lambda u, w: (-(W - IN) * 1.03 + 2.06 * (W - IN) * u, CEIL, cz0 - .2 + (cz1 - cz0 + .4) * w), 8, 8, (0, -1, 0))
    k.box('plaster', -W + IN / 2, low, mid, IN, .22, D, .05, 2); k.box('plaster', W - IN / 2, low, mid, IN, .22, D, .05, 2)
    k.box('plaster', 0, low, (FRONT + cz0) / 2, 2 * (W - IN) + .1, .22, cz0 - FRONT, .05, 2); k.box('plaster', 0, low, (cz1 + BACK) / 2, 2 * (W - IN) + .1, .22, BACK - cz1, .05, 2)
    for x in (-1, 1):
        k.box('cove', x * (W - IN + .16), low + .2, (cz0 + cz1) / 2, .05, .05, cz1 - cz0 + .3)
        k.box('plaster', x * (W - IN + .04), low + .16, (cz0 + cz1) / 2, .06, .16, cz1 - cz0, .02, 2)
        k.box('brass', x * (W - IN - .005), low - .02, (cz0 + cz1) / 2, .03, .05, cz1 - cz0, .012, 2)
        k.box('plaster', x * (W - .16), low - .28, mid, .32, .36, D, .1, 3); k.box('plaster', x * (W - .08), low - .55, mid, .16, .2, D, .06, 3)
    # точечные светильники в бортике потолка
    spots = [(x * (W - 1.15), z0) for x in (-1, 1) for z0 in [Z1 + RGAP * i - .1 for i in range(-4, 7, 2)]] + [(x, BACK - 1.0) for x in (-4.6, -1.55, 1.55, 4.6)]
    for x, z0 in spots:
        k.cyl('brass', x, low - .115, z0, .15, .02, 24, bev=.006); k.cyl('spot', x, low - .122, z0, .105, .012, 20)
    for z0, s in ((cz0, 1), (cz1, -1)):
        k.box('cove', 0, low + .2, z0 - s * .16, 2 * (W - IN) + .3, .05, .05)
        k.box('plaster', 0, low + .16, z0 - s * .04, 2 * (W - IN), .16, .06, .02, 2); k.box('brass', 0, low - .02, z0 + s * .005, 2 * (W - IN), .05, .03, .012, 2)
    # боковые стены: деревянный низ, мягкие рифлёные панели, латунные рейки, светильники
    lamps = []
    for x in (-1, 1):
        X = x * W
        k.grid('wall', lambda u, w: (X, CEIL * w, FRONT + D * u), 1, 1, (-x, 0, 0))
        for i in range(-6, 7):
            zc = Z1 + RGAP * i - .1; r = max(0, i); y0 = r * RISE; zz = min(RGAP, 2 * (BACK - zc)) - .0
            if zc - .5 < FRONT + .9: continue
            k.box('wood', X - x * .05, y0 + .5, zc, .1, 1.16, zz - .02, .015, 1); k.box('wood', X - x * .085, y0 + .56, zc, .06, .66, zz - .34, .02, 2)
            k.box('brass', X - x * .07, y0 + 1.1, zc, .1, .035, zz, .01, 1)
            lo, hi = y0 + 1.2, 8.55; wd = zz - .13
            if (i + 6) % 3 == 2:   # простенок со светильником
                k.box('wood', X - x * .08, (lo + hi) / 2, zc, .16, hi - lo, .62, .03, 2)
                for s in (-1, 1): k.box('panel', X - x * .05, (lo + hi) / 2, zc + s * .54, .1, hi - lo, .34, .045, 3)
                y = max(4.3, y0 + 3.0) if i > 3 else 4.3; lamps.append((X - x * .3, y, zc))
                k.lathe('lamp', X - x * .16, y - .42, zc, [(.0, 0), (.1, .02), (.14, .1), (.155, .3), (.155, .54), (.14, .74), (.1, .82), (.0, .84)], 18)
                for dy, rr in ((-.44, .11), (-.3, .165), (0, .172), (.3, .165), (.44, .11)): k.cyl('brass', X - x * .16, y + dy, zc, rr, .035, 22, bev=.008)
                k.box('brass', X - x * .165, y - .85, zc, .03, .5, .05, .012, 2); k.box('brass', X - x * .165, y + .85, zc, .03, .5, .05, .012, 2)
            else:
                n = 7
                for j in range(n): k.box('panel', X - x * .06, (lo + hi) / 2, zc + (j - (n - 1) / 2) * wd / n, .12, hi - lo, wd / n * .985, .05, 3, drop=())
            k.box('brass', X - x * .06, (lo + hi) / 2, zc + zz / 2, .1, hi - lo, .022, .008, 1)
    # задняя стена: панели, двери, окно проектора
    Y = (ROWS - 1) * RISE
    k.grid('wall', lambda u, w: (-W + 2 * W * u, CEIL * w, BACK), 1, 1, (0, 0, -1))
    k.box('wood', 0, Y + .5, BACK - .05, 13.6, 1.16, .1, .015, 1); k.box('brass', 0, Y + 1.1, BACK - .07, 13.6, .035, .1, .01, 1)
    for i in range(18):
        x = (i - 8.5) * .755; lo, hi = Y + 1.2, 8.5
        if abs(x) < 1.2:
            for a, b in ((lo, 5.95), (7.35, hi)): k.box('panel', x, (a + b) / 2, BACK - .06, .74, b - a, .12, .05, 3)
        else: k.box('panel', x, (lo + hi) / 2, BACK - .06, .74, hi - lo, .12, .05, 3)
    k.box('black', 0, 6.65, BACK - .04, 2.2, 1.3, .06, .01, 1)
    for s in (-1, 1): k.box('brass', 0, 6.65 + s * .66, BACK - .1, 2.32, .05, .12, .015, 2); k.box('brass', s * 1.14, 6.65, BACK - .1, .05, 1.36, .12, .015, 2)
    k.box('port', 0, 6.65, BACK - .085, .5, .34, .03, .01, 1)
    for x in (-8.05, 8.05):
        for s in (-1, 1):
            k.box('wood', x + s * .52, Y + 1.2, BACK - .07, 1.02, 2.4, .12, .02, 2)
            for y, hh in ((Y + .62, .8), (Y + 1.68, 1.05)): k.box('wood', x + s * .52, y, BACK - .13, .72, hh, .05, .025, 2)
            k.cyl('brass', x + s * .12, Y + 1.12, BACK - .2, .018, .5, 10)
        k.box('brass', x, Y + 2.44, BACK - .08, 2.24, .07, .16, .02, 2)
        for s in (-1, 1): k.box('brass', x + s * 1.09, Y + 1.2, BACK - .08, .06, 2.44, .16, .02, 2)
        k.box('black', x, Y + 2.78, BACK - .08, .95, .34, .1, .02, 2)
        k.box('panel', x, (Y + 3.1 + 8.5) / 2, BACK - .06, 2.2, 8.5 - Y - 3.1, .12, .05, 3)
    # передняя стена, рама экрана, занавес
    k.grid('black', lambda u, w: (W - 2 * W * u, CEIL * w, FRONT), 1, 1, (0, 0, 1))
    for s in (-1, 1):
        k.box('black', s * (SCR['w'] / 2 + .17), SCR['y'], SCR['z'], .3, SCR['h'] + .6, .12, .02, 2); k.box('black', 0, SCR['y'] + s * (SCR['h'] / 2 + .17), SCR['z'], SCR['w'] + .6, .3, .12, .02, 2)
    def drape(side):
        def f(u, w):
            x = 7.02 + 2.3 * u; tie = math.exp(-((w - .36) / .13) ** 2)
            x += tie * (.72 * (1 - u)) * 1.0; y = .5 + 8.6 * w
            fold = math.sin(u * 2 * math.pi * 9.5 + .5 * math.sin(w * 5)) * (.13 - .05 * tie) + math.sin(u * 2 * math.pi * 4.2 + 1) * .05
            return (side * x, y, -8.72 + fold + .1 * w * 0)
        return f
    for s in (-1, 1):
        k.grid('curtain', drape(s), 120, 28, (0, 0, 1))
        k.box('gold', s * 8.52, .5 + 8.6 * .36, -8.72, 1.55, .13, .44, .06, 3)
        k.grid('gold', lambda u, w: (lambda p: (p[0], .5 + .12 * w, p[2] + .012))(drape(s)(u, 0)), 120, 1, (0, 0, 1))
    def swag(i, n=5):   # фестоны наверху
        x0 = -9.35 + i * 18.7 / n; ww = 18.7 / n
        def f(u, w):
            sag = 1 - (2 * u - 1) ** 2; y = 9.2 - w * (.42 + .42 * sag); zz = -8.42 + .16 * sag * math.sin(w * math.pi) + .035 * math.sin(w * (18 + 0 * u)) * sag
            return (x0 + ww * u, y, zz)
        return f
    for i in range(5):
        k.grid('curtain', swag(i), 28, 22, (0, 0, 1)); k.grid('gold', lambda u, w: (lambda p: (p[0], p[1] - .11 * w, p[2] + .015))(swag(i)(u, 1)), 60, 1, (0, 0, 1))
    k.box('gold', 0, 9.16, -8.36, 18.9, .16, .16, .05, 3)
    return k, lamps

def seat():
    k = Kit()
    # подушка из трёх мягких полос и край
    for i, wd in ((-1, .27), (0, .3), (1, .27)): k.box('velvet', i * .278, .465, -.015, wd, .17, .66, .062, 3)
    k.box('velvet', 0, .43, -.335, .845, .15, .1, .048, 3)
    k.box('shell', 0, .365, .02, .82, .06, .64, .02, 1)
    # спинка: пять вертикальных валиков, подголовник, корпус
    T = Matrix.Translation((0, .52, .33)) @ Matrix.Rotation(.16, 4, 'X')
    def b(m, x, y, z, sx, sy, sz, bev, seg=3):
        t = Kit(); t.box(m, x, y, z, sx, sy, sz, bev, seg); q = t.by[m]; q.transform(T); me = bpy.data.meshes.new('t'); q.to_mesh(me); k.bm(m).from_mesh(me); q.free(); bpy.data.meshes.remove(me)
    for i in range(5): b('velvet', (i - 2) * .166, .275, -.005, .172, .53, .13, .055, 3)
    b('velvet', 0, .645, -.018, .84, .24, .15, .068, 4)
    for s in (-1, 1): b('velvet', s * .4, .6, -.045, .085, .3, .16, .04, 2)
    b('shell', 0, .33, .075, .85, .86, .05, .024, 2)
    b('brass', 0, .69, .102, .13, .06, .008, .004, 1)
    # подлокотники: каждый — половина общего с соседом
    for s in (-1, 1):
        k.box('shell', s * .515, .42, .02, .112, .5, .5, .03, 2); k.box('arm', s * .515, .695, -.02, .118, .055, .6, .024, 3)
        k.cyl('brass', s * .515, .727, -.22, .047, .008, 14); k.cyl('black', s * .515, .729, -.22, .039, .008, 14)
        k.box('shell', s * .515, .09, .02, .08, .18, .36, .02, 1); k.box('shell', s * .515, .012, .02, .112, .024, .46, .008, 1)
    return k

# ---------- материалы: здесь только отражающая способность для просчёта света ----------
ALB = dict(carpet=.1, wood=.16, brass=.45, step=.1, stage=.12, night=.05, plaster=.42, cove=.5, wall=.12, panel=.16, lamp=.7, spot=.7, black=.015, port=.3, curtain=.16, gold=.45, velvet=.14, shell=.05, arm=.12, screen=.6)
ROOM, SEAT, GLOW, HALL = room, seat, None, os.environ.get('HALL', '')
if HALL: exec(compile(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'halls.py'), encoding='utf8').read(), 'halls.py', 'exec'))
def to_objects(k, name):
    obs = []
    for m, bm in k.by.items():
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        if m in ('curtain', 'gold', 'lamp', 'brass', 'stage'): pass
        bm.transform(Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))   # Y вверх -> Z вверх
        me = bpy.data.meshes.new(f'{name}_{m}'); bm.to_mesh(me); bm.free()
        me.materials.append(bpy.data.materials.get(m) or bpy.data.materials.new(m))
        ob = bpy.data.objects.new(f'{name}_{m}', me); bpy.context.collection.objects.link(ob); obs.append(ob)
    for o in bpy.data.objects: o.select_set(False)
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]; bpy.ops.object.join(); ob = bpy.context.object; ob.name = name; ob.data.name = name
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38)) if name != 'x' else None
    return ob

def unwrap(ob, margin, angle=66):
    bpy.context.view_layer.objects.active = ob
    for o in bpy.data.objects: o.select_set(o is ob)
    ob.data.uv_layers.new(name='light'); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, area_weight=0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')

SGX, SGY = 8, 9
def seat_pos(i): r, c = divmod(i, COLS); return ((c - (COLS - 1) / 2) * GAP, r * RISE, Z1 + r * RGAP)

def export(ob):
    """Вершины с нормалями, координатами света и материалами, в осях three.js."""
    me = ob.data; me.calc_loop_triangles(); nl = len(me.loops); g = lambda c, a, n, t=np.float32: (lambda x: (c.foreach_get(a, x), x)[1])(np.empty(n, t))
    vi = g(me.loops, 'vertex_index', nl, np.int32); co = g(me.vertices, 'co', len(me.vertices) * 3).reshape(-1, 3)[vi]
    nr = np.empty(nl * 3, np.float32); me.corner_normals.foreach_get('vector', nr); nr = nr.reshape(-1, 3)
    uv = g(me.uv_layers['light'].uv, 'vector', nl * 2).reshape(-1, 2); nt = len(me.loop_triangles)
    tri = g(me.loop_triangles, 'loops', nt * 3, np.int32).reshape(-1, 3); mi = g(me.loop_triangles, 'material_index', nt, np.int32)
    T = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], -1)
    P, N = T(co), T(nr); out = {}
    for i, m in enumerate(me.materials):
        t = tri[mi == i]
        if not len(t): continue
        l = t.ravel(); key = np.round(np.c_[P[l] * 2000, N[l] * 100, uv[l] * 16384]).astype(np.int64)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        out[m.name] = {'pos': P[l][first], 'nor': N[l][first], 'uv': uv[l][first], 'idx': inv.reshape(-1, 3)}
    return out

if MODE == 'build':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    k, lamps, *far = ROOM(); R = to_objects(k, 'room'); S = to_objects(SEAT(), 'seat'); far = to_objects(far[0], 'far') if far and far[0] else None
    unwrap(R, .0012); unwrap(S, .012, 50)
    parts = {'room': export(R), 'seat': export(S), 'lamps': lamps, 'tiles': (SGX, SGY)}
    if far:   # дальним деревьям просчитанный свет не нужен
        far.data.uv_layers.new(name='light'); parts['far'] = export(far); bpy.data.objects.remove(far)
        for m in parts['far'].values(): del m['uv']
    pickle.dump(parts, open(f'{OUT}/hall.pkl', 'wb'))
    # все кресла одной сеткой: у каждого своё место на картинке со светом
    obs = []
    for i in range(ROWS * COLS):
        o = S.copy(); o.data = S.data.copy(); x, y, z = seat_pos(i); o.location = (x, -z, y); bpy.context.collection.objects.link(o)
        u = o.data.uv_layers['light'].uv; a = np.empty(len(u) * 2, np.float32); u.foreach_get('vector', a); a = a.reshape(-1, 2)
        a = (a + (i % SGX, i // SGX)) / (SGX, SGY); u.foreach_set('vector', a.astype(np.float32).ravel()); obs.append(o)
    S.hide_render = True
    for o in bpy.data.objects: o.select_set(o in obs)
    bpy.context.view_layer.objects.active = obs[0]; bpy.ops.object.join(); bpy.context.object.name = 'seats'
    me = bpy.data.meshes.new('screen'); w, h, y, z = SCR['w'] / 2, SCR['h'] / 2, SCR['y'], -SCR['z'] - .07
    vs, fs = [], []
    for i in range(3):   # три зоны экрана: слева, середина, справа
        a, b = -w + i * 2 * w / 3, -w + (i + 1) * 2 * w / 3; n = len(vs); vs += [(a, z, y - h), (b, z, y - h), (b, z, y + h), (a, z, y + h)]; fs.append((n, n + 1, n + 2, n + 3))
    me.from_pydata(vs, [], fs)
    for i in range(3): me.materials.append(bpy.data.materials.new(f'screen{i}')); me.polygons[i].material_index = i
    bpy.context.collection.objects.link(bpy.data.objects.new('screen', me))
    bpy.ops.wm.save_as_mainfile(filepath=f'{OUT}/hall.blend', compress=True)
    t = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons); print('ЗАЛ треугольников', t(R), 'кресло', t(S), 'светильников', len(lamps))

def setup_light(which):
    """which: screen — три зоны экрана в каналах R, G, B; house — бра, карниз и ступени."""
    C3 = ((1, 0, 0), (0, 1, 0), (0, 0, 1))
    glow = {'screen0': (0, 1.0), 'screen1': (1, 1.0), 'screen2': (2, 1.0)} if which == 'screen' else {'lamp': (0, 7.0), 'spot': (0, 40.0), 'cove': (1, 9.0), 'step': (2, 14.0), 'port': (2, 1.0)}
    if GLOW and which == 'house': glow = GLOW
    for m in bpy.data.materials:
        m.use_nodes = True; n = m.node_tree; n.nodes.clear(); o = n.nodes.new('ShaderNodeOutputMaterial')
        if m.name in glow:
            c, s = glow[m.name]; e = n.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*C3[c], 1); e.inputs[1].default_value = s
        else:
            e = n.nodes.new('ShaderNodeBsdfDiffuse'); a = ALB.get(m.name, .3); e.inputs[0].default_value = (a, a, a, 1)
        n.links.new(e.outputs[0], o.inputs[0])

if MODE == 'bake':
    which, target, samples = A[2], A[3], int(A[4]); size = int(A[5]) if len(A) > 5 else 2048
    bpy.ops.wm.open_mainfile(filepath=f'{OUT}/hall.blend'); sc = bpy.context.scene
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'GPU'; sc.cycles.samples = samples; sc.cycles.max_bounces = 6; sc.cycles.diffuse_bounces = 6; sc.cycles.use_adaptive_sampling = False; sc.cycles.sample_clamp_indirect = 4
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 0
    if HALL and which == 'house': sky_light(w)
    setup_light(which); ob = bpy.data.objects[target]; img = bpy.data.images.new('L', size, size, alpha=False, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
    for m in ob.data.materials:
        t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img; m.node_tree.nodes.active = t
        for l in m.node_tree.nodes: l.select = False
        t.select = True
    for o in bpy.data.objects: o.select_set(o is ob)
    bpy.context.view_layer.objects.active = ob; ob.data.uv_layers.active = ob.data.uv_layers['light']
    b = sc.render.bake; b.use_pass_direct = True; b.use_pass_indirect = True; b.use_pass_color = False; b.margin = 6; b.margin_type = 'EXTEND'
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})
    a = np.empty(size * size * 4, np.float32); img.pixels.foreach_get(a); a = a.reshape(size, size, 4)[..., :3]
    np.save(f'{OUT}/light_{target}_{which}.npy', a.astype(np.float16)); print('СВЕТ', target, which, 'макс', a.max((0, 1)), 'среднее', a.mean((0, 1)))
