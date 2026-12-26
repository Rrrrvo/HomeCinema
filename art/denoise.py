# Убирает зерно с просчитанного света: blender --background --factory-startup --python art/denoise.py -- <папка>
import sys, os, glob
import bpy, numpy as np
D = sys.argv[sys.argv.index('--') + 1]
sc = bpy.context.scene
for f in glob.glob(f'{D}/light_*.npy'):
    if f.endswith('_clean.npy'): continue
    a = np.load(f).astype(np.float32); n = a.shape[0]; out = np.empty_like(a)
    for c in range(3):   # каждый канал — отдельный источник света, чистим их порознь
        img = bpy.data.images.new('in', n, n, alpha=False, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
        img.pixels.foreach_set(np.dstack([a[..., c]] * 3 + [np.ones((n, n), np.float32)]).ravel()); p = f'{D}/_in.exr'; img.filepath_raw = p; img.file_format = 'OPEN_EXR'; img.save()
        src = bpy.data.images.load(p); src.colorspace_settings.name = 'Non-Color'
        g = bpy.data.node_groups.new('clean', 'CompositorNodeTree'); g.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
        i = g.nodes.new('CompositorNodeImage'); i.image = src; d = g.nodes.new('CompositorNodeDenoise'); o = g.nodes.new('NodeGroupOutput')
        g.links.new(i.outputs[0], d.inputs[0]); g.links.new(d.outputs[0], o.inputs[0]); sc.compositing_node_group = g
        r = sc.render; r.use_compositing = True; r.resolution_x = r.resolution_y = n; r.resolution_percentage = 100; r.engine = 'BLENDER_EEVEE'
        r.image_settings.file_format = 'OPEN_EXR'; r.image_settings.color_depth = '32'; r.filepath = f'{D}/_out.exr'; bpy.ops.render.render(write_still=True)
        res = bpy.data.images.load(f'{D}/_out.exr'); res.colorspace_settings.name = 'Non-Color'
        b = np.empty(n * n * 4, np.float32); res.pixels.foreach_get(b); out[..., c] = np.maximum(b.reshape(n, n, 4)[..., 0], 0)
        for x in (img, src, res): bpy.data.images.remove(x)
    np.save(f.replace('.npy', '_clean.npy'), out.astype(np.float16)); print('ЧИСТО', os.path.basename(f), 'среднее', a.mean((0, 1)), '->', out.mean((0, 1)))
for p in ('_in.exr', '_out.exr'): os.remove(f'{D}/{p}')
