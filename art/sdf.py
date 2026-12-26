# Лепка из гладких форм: фигуры задаются расстоянием до поверхности, поэтому стыки получаются мягкими.
# Координаты как в three.js: X вправо, Y вверх, взгляд в сторону -Z.
import bpy, numpy as np, openvdb
from mathutils import Vector

def v(*a): return np.array(a, dtype=np.float64)
def length(p): return np.sqrt((p * p).sum(-1))

def ell(p, c, r):
    q = p - v(*c); r = v(*r) if np.ndim(r) else v(r, r, r)
    k0 = length(q / r); k1 = length(q / (r * r))
    return k0 * (k0 - 1) / np.maximum(k1, 1e-9)

def cap(p, a, b, ra, rb=None):
    rb = ra if rb is None else rb
    a, b = v(*a), v(*b); ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return length(p - a - t[..., None] * ab) - (ra + (rb - ra) * t)

def box(p, c, s, r=0.0):
    q = np.abs(p - v(*c)) - (v(*s) - r)
    return length(np.maximum(q, 0)) + np.minimum(q.max(-1), 0) - r

def cyl(p, c, rad, h, r=0.0):  # вдоль Y
    q = p - v(*c)
    d = np.stack([np.hypot(q[..., 0], q[..., 2]) - rad + r, np.abs(q[..., 1]) - h + r], -1)
    return np.minimum(d.max(-1), 0) + length(np.maximum(d, 0)) - r

def torus(p, c, R, r, axis=1, sq=(1, 1, 1)):
    q = (p - v(*c)) / v(*sq)
    o = [i for i in range(3) if i != axis]
    return np.hypot(np.hypot(q[..., o[0]], q[..., o[1]]) - R, q[..., axis]) - r

def rotx(p, c, a):
    q = p - v(*c); s, co = np.sin(a), np.cos(a)
    return np.stack([q[..., 0], co * q[..., 1] + s * q[..., 2], -s * q[..., 1] + co * q[..., 2]], -1) + v(*c)

def rotz(p, c, a):
    q = p - v(*c); s, co = np.sin(a), np.cos(a)
    return np.stack([co * q[..., 0] + s * q[..., 1], -s * q[..., 0] + co * q[..., 1], q[..., 2]], -1) + v(*c)

def su(a, b, k):  # мягкое объединение
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k / 4
def ss(a, b, k): return -su(-a, b, k)      # вырезать b из a
def si(a, b, k): return -su(-a, -b, k)     # пересечение
def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mirror(p): q = p.copy(); q[..., 0] = np.abs(q[..., 0]); return q

def grad(f, p, e=0.0015):
    g = np.stack([f(p + v(*d)) - f(p - v(*d)) for d in ((e, 0, 0), (0, e, 0), (0, 0, e))], -1)
    return g / np.maximum(length(g)[..., None], 1e-9)

def mesh(name, f, lo, hi, step=0.008, tris=2500, occ=None, tint=None):
    """Превращает фигуру f в сетку: вершины, нормали, треугольники и цвет с тенями в углублениях."""
    lo, hi = v(*lo), v(*hi)
    n = np.ceil((hi - lo) / step).astype(int) + 1
    ax = [lo[i] + np.arange(n[i]) * step for i in range(3)]
    P = np.stack(np.meshgrid(*ax, indexing='ij'), -1)
    D = np.stack([f(P[i]) for i in range(n[0])]).astype(np.float32)
    g = openvdb.FloatGrid(); g.background = 1.0
    g.copyFromArray(D)
    pts, tri, quads = g.convertToPolygons(isovalue=0.0, adaptivity=0.0)
    pts = pts * step + lo
    me = bpy.data.meshes.new(name)
    faces = [tuple(int(i) for i in q) for q in quads] + [tuple(int(i) for i in t) for t in tri]
    me.from_pydata([(x, -z, y) for x, y, z in pts], [], faces)
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    total = sum(len(q) - 2 for q in faces)
    if total > tris:
        m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = tris / total; m.use_collapse_triangulate = True
        dg = bpy.context.evaluated_depsgraph_get()
        new = bpy.data.meshes.new_from_object(ob.evaluated_get(dg)); ob.modifiers.clear(); ob.data = new; new.name = name
    me = ob.data
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    pos = np.stack([co[:, 0], co[:, 2], -co[:, 1]], -1)
    for _ in range(2):  # возвращаем вершины точно на поверхность
        pos -= grad(f, pos) * np.clip(f(pos), -step, step)[:, None]
    nor = grad(f, pos)
    me.calc_loop_triangles()
    idx = np.empty(len(me.loop_triangles) * 3, dtype=np.int32); me.loop_triangles.foreach_get('vertices', idx); idx = idx.reshape(-1, 3)
    fn = np.cross(pos[idx[:, 1]] - pos[idx[:, 0]], pos[idx[:, 2]] - pos[idx[:, 0]])
    if (fn * nor[idx].mean(1)).sum() < 0: idx = idx[:, ::-1]
    ao = np.ones(len(pos)); o = occ or f
    for i, d in enumerate((0.012, 0.03, 0.06, 0.11)):
        ao -= np.clip(d - o(pos + nor * d), 0, None) / d * (0.34 * 0.72 ** i)
    ao = np.clip(ao, 0.22, 1)[:, None]
    col = ao * (tint(pos, nor) if tint else np.ones((len(pos), 3)))
    return finish(ob, name, pos, nor, idx, np.clip(col, 0, 1))

def finish(ob, name, pos, nor, idx, col):
    """Кладёт готовые данные обратно в объект Blender, чтобы .blend можно было открыть и поправить."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([(x, -z, y) for x, y, z in pos], [], idx.tolist())
    a = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', np.c_[col, np.ones(len(col))].ravel())
    me.shade_smooth(); me.normals_split_custom_set_from_vertices([(x, -z, y) for x, y, z in nor])
    if ob is None:
        ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    else: ob.data = me
    ob['part'] = name
    return {'name': name, 'ob': ob, 'pos': pos, 'nor': nor, 'idx': idx, 'col': col}
