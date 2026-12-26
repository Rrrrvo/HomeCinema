// Загрузка моделей из public/models: сделаны в Blender скриптами из папки art.
import * as THREE from 'three';

// Файл: длина заголовка, заголовок JSON, затем числа подряд (сначала все X, потом все Y и так далее).
export async function loadModels(url, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    onBytes?.(value.length);
  }
  const buf = await new Blob(chunks).arrayBuffer();
  const headLength = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headLength)));
  const base = 4 + headLength;
  const ready = new Map();

  const unpack = (Type, at, n, dims, turn) => {
    const from = new Type(buf, base + at, n * dims);
    const out = new Float32Array(n * dims);
    for (let d = 0; d < dims; d++) for (let i = 0; i < n; i++) out[i * dims + d] = turn(from[d * n + i], d);
    return new THREE.BufferAttribute(out, dims);
  };

  function geometry(name) {
    if (ready.has(name)) return ready.get(name);
    const p = head.parts[name];
    if (!p) throw new Error(`нет детали ${name}`);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', unpack(Uint16Array, p.pos, p.n, 3, (v, d) => p.lo[d] + (v / 65535) * p.span[d]));
    g.setAttribute('normal', unpack(Int8Array, p.nor, p.n, 3, (v) => v / 127));
    if (p.uv !== undefined) g.setAttribute('uv', unpack(Uint16Array, p.uv, p.n, 2, (v) => v / 65535));
    if (p.col !== undefined) g.setAttribute('color', unpack(Uint8Array, p.col, p.n, 3, (v) => v / 255));
    if (p.joint !== undefined) {
      g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(buf, base + p.joint, p.n * 4), 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(buf, base + p.weight, p.n * 4), 4, true));
    }
    g.setIndex(new THREE.BufferAttribute(new (p.wide ? Uint32Array : Uint16Array)(buf, base + p.idx, p.m), 1));
    ready.set(name, g);
    return g;
  }
  return { head, geometry, names: Object.keys(head.parts) };
}
