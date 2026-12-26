// Сам зал: стены, кресла, занавес, звёзды на потолке. Свет просчитан заранее в Blender (art/hall.py)
// и лежит в картинках: отдельно от трёх частей экрана и отдельно от ламп, карниза и ступеней.
import * as THREE from 'three';
import { loadModels } from './models.js';
import { HALLS } from './halls.js';
import { makeSky } from './sky.js';

const SURFACES = { // цвет, блеск, ворс и рисунок поверхности
  carpet: { color: '#ffffff', map: 'carpet', scale: 0.42 },
  wood: { color: '#c9a48c', map: 'wood', scale: 0.7, gloss: 0.22 },
  arm: { color: '#a57a62', map: 'wood', scale: 1.6, gloss: 0.4 },
  stage: { color: '#8d6a55', map: 'wood', scale: 0.45, gloss: 0.7 },
  brass: { color: '#d9a552', gloss: 0.8, metal: 1 },
  gold: { color: '#c98f3c', gloss: 0.45, metal: 1 },
  plaster: { color: '#8a6f62' },
  wall: { color: '#5a2a30' },
  panel: { color: '#8f3a47', map: 'cloth', scale: 3, sheen: 0.7 },
  velvet: { color: '#b83347', map: 'cloth', scale: 4, sheen: 1.5 },
  curtain: { color: '#a81d2f', map: 'cloth', scale: 2.4, sheen: 1.2 },
  shell: { color: '#2a1a1b', gloss: 0.25 },
  black: { color: '#0c090a', gloss: 0.12 },
  night: { color: '#141a38', stars: 1 },
  lamp: { color: '#ffd9a0', glow: 0, power: 1.5 },
  spot: { color: '#ffe6c4', glow: 0, power: 2.4 },
  cove: { color: '#ffcf96', glow: 1, power: 1.6 },
  step: { color: '#ffb25e', glow: 2, power: 1.4 },
  port: { color: '#cfe0ff', glow: 3, power: 2.2 },
};

const VERTEX = `
  varying vec3 vPos; varying vec3 vLocal; varying vec3 vNor; varying vec2 vLight;
  #ifdef USE_INSTANCING
    attribute vec2 tile; uniform vec2 tiles;
  #endif
  void main() {
    vec4 p = vec4(position, 1.0);
    vLight = uv; vLocal = position;
    #ifdef USE_INSTANCING
      p = instanceMatrix * p; vLight = (uv + tile) / tiles; vLocal += vec3(tile.x * 0.37, tile.y * 0.21, tile.x * 0.13);
    #endif
    vPos = p.xyz; vNor = normal;
    gl_Position = projectionMatrix * viewMatrix * p;
  }`;

const FRAGMENT = `
  varying vec3 vPos; varying vec3 vLocal; varying vec3 vNor; varying vec2 vLight;
  uniform vec3 tint[3], low, dark, fill;
  uniform sampler2D lightScreen, lightHouse, map;
  uniform vec3 scaleScreen, scaleHouse, color, zone[3], screenBox;
  uniform float house, time, playing, mapScale, gloss, metal, sheen, power;
  uniform int glowKind;

  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

  #ifdef LITE
  vec3 picture(vec3 p, vec3 n) {
    vec3 a = abs(n);
    return texture2D(map, (a.y > a.x && a.y > a.z ? p.xz : a.x > a.z ? p.zy : p.xy) * mapScale).rgb;
  }
  #else
  vec3 picture(vec3 p, vec3 n) { // рисунок ложится по той оси, куда смотрит поверхность
    vec3 a = abs(n), dx = dFdx(p), dy = dFdy(p);
    if (a.y > a.x && a.y > a.z) return textureGrad(map, p.xz * mapScale, dx.xz * mapScale, dy.xz * mapScale).rgb;
    if (a.x > a.z) return textureGrad(map, p.zy * mapScale, dx.zy * mapScale, dy.zy * mapScale).rgb;
    return textureGrad(map, p.xy * mapScale, dx.xy * mapScale, dy.xy * mapScale).rgb;
  }
  #endif

  void main() {
    vec3 n = normalize(vNor) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 look = normalize(cameraPosition - vPos);
    #ifdef FAR
      // Деревья и поле вокруг площадки: луна и отсвет экрана считаются на ходу.
      vec3 to = vec3(0.0, screenBox.z, -9.0) - vPos; float away = dot(to, to); to /= sqrt(away);
      float moon = 0.3 + 0.7 * max(dot(n, vec3(-0.55, 0.69, -0.47)), 0.0);
      vec3 light = (zone[0] + zone[1] + zone[2]) * 270.0 * max(-to.z, 0.0) * (0.25 + 0.75 * max(dot(n, to), 0.0)) / (away + 20.0);
      light += tint[1] * mix(low.y, 1.0, house) * 0.055 * moon;
      light += tint[0] * mix(low.x, 1.0, house) * 0.5 * (0.5 + 0.5 * max(dot(n, normalize(vec3(0.0, 5.0, 3.0) - vPos)), 0.0)) / (1.0 + 0.012 * dot(vPos.xz - vec2(0.0, 3.0), vPos.xz - vec2(0.0, 3.0)));
      light += dark;
    #else
      vec3 s = texture2D(lightScreen, vLight).rgb; s = s * s * s * scaleScreen;
      vec3 h = texture2D(lightHouse, vLight).rgb; h = h * h * h * scaleHouse;
      vec3 light = (s.r * zone[0] + s.g * zone[1] + s.b * zone[2]) * 26.0;
      light += h.r * tint[0] * mix(low.x, 1.0, house) + h.g * tint[1] * mix(low.y, 1.0, house) + h.b * tint[2] * mix(low.z, 1.0, house);
      light += dark + fill * house;
    #endif
    vec3 base = color;
    #ifdef PICTURE
      base *= picture(vLocal, n);
    #endif
    #ifdef FAR
      base *= 1.0 + 0.28 * sin(vPos.x * 1.9 + sin(vPos.z * 2.3)) * sin(vPos.y * 2.7 + vPos.z * 1.3) + 0.12 * sin(vPos.x * 5.1 + vPos.y * 6.3) * sin(vPos.z * 5.7);
    #endif
    vec3 c = base * light * (1.0 - 0.5 * metal);
    float facing = max(dot(n, look), 0.0);
    if (sheen > 0.0) c += (base * 1.6 + 0.02) * light * sheen * pow(1.0 - facing, 2.5);
    #ifndef LITE
    if (gloss > 0.0) {
      // Отражение экрана: пускаем луч и смотрим, попал ли он в прямоугольник экрана.
      vec3 r = reflect(-look, n);
      float fres = mix(0.05 + 0.5 * pow(1.0 - facing, 5.0), 1.0, metal);
      vec3 own = mix(vec3(1.0), base * 1.6, metal);
      if (r.z < -0.01) {
        float t = (-9.0 - vPos.z) / r.z;
        vec3 q = vPos + r * t;
        float soft = 0.25 + t * 0.12 * (1.15 - gloss);
        vec2 e = smoothstep(vec2(soft), vec2(-soft), abs(q.xy - vec2(0.0, screenBox.z)) - screenBox.xy * 0.5);
        float k = clamp(q.x / screenBox.x + 0.5, 0.0, 1.0) * 2.0;
        vec3 shine = k < 1.0 ? mix(zone[0], zone[1], k) : mix(zone[1], zone[2], k - 1.0);
        c += shine * own * e.x * e.y * fres * gloss * step(0.0, t);
      }
      // Мягкий блик от ламп и карниза.
      c += own * light * (0.35 + 1.4 * pow(max(r.y * 0.5 + 0.5, 0.0), 3.0)) * fres * gloss * 1.3;
    }
    #endif
    if (glowKind == 0) c = color * power * mix(0.02, 1.0, house) * (0.45 + 0.75 * facing);
    if (glowKind == 1) c = color * power * mix(low.y, 1.0, house);
    if (glowKind == 2) c = color * power * mix(0.28, 1.0, house);
    if (glowKind == 3) c = color * power * mix(0.05, 1.0, playing);
    if (glowKind == 5) c = mix(color, vec3(1.0, 0.75, 0.3), smoothstep(1.2, 0.4, vLocal.y)) * power * (0.75 + 0.25 * sin(time * 9.0 + vLocal.z * 14.0) * sin(time * 5.3 + vLocal.y * 9.0));
    #ifdef STARS
      vec2 g = vPos.xz * 2.6; vec2 id = floor(g); vec2 f = fract(g) - 0.5;
      float a = hash(id), b = hash(id + 7.7);
      float d = length(f - (vec2(a, b) - 0.5) * 0.7);
      float size = mix(0.025, 0.075, b * b * b);
      float px = fwidth(g.x) + fwidth(g.y);
      float star = smoothstep(size + px, size * 0.3, d) * step(0.45, a) * min(1.0, size / (px * 0.5 + 0.001));
      star *= 0.65 + 0.35 * sin(time * (0.6 + a * 1.7) + b * 40.0);
      c += mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.85, 0.65), b) * star * mix(0.5, 1.5, house);
    #endif
    c += (hash(gl_FragCoord.xy + fract(time)) - 0.5) / 400.0 * (0.2 + sqrt(max(c, 0.0))); // прячет полосы в темноте
    gl_FragColor = vec4(max(c, 0.0), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const PICTURES = ['carpet', 'cloth', 'wood', 'grass', 'plate'];
const LIGHTS = ['room_screen', 'room_house', 'seats_screen', 'seats_house'];

export async function buildInterior(scene, mainModels, { seats, screen, maxAnisotropy }) {
  const loader = new THREE.TextureLoader();
  const load = (name) => loader.loadAsync(`/models/${name}.webp`);
  const pictures = Object.fromEntries(await Promise.all(PICTURES.map(async (n) => {
    const t = await load(n);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(8, maxAnisotropy);
    return [n, t];
  })));

  const zones = [0, 1, 2].map(() => new THREE.Color('#5a4030'));
  const shared = {
    zone: { value: zones }, house: { value: 1 }, time: { value: 0 }, playing: { value: 0 },
    screenBox: { value: new THREE.Vector3(screen.w, screen.h, screen.y) },
  };
  let lite = false;

  // Собирает один зал. Бархатный и «Старый театр» — одна геометрия в разных цветах.
  async function build(spec) {
    const files = spec.files ? `${spec.files}_` : '';
    const [models, ...lights] = await Promise.all([spec.files ? loadModels(`/models/${spec.files}.bin`) : mainModels, ...LIGHTS.map((n) => load(files + n))]);
    const tex = Object.fromEntries(LIGHTS.map((n, i) => [n, lights[i]]));
    for (const t of lights) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
    const group = new THREE.Group();
    const materials = [];
    const { light, tiles: grid } = models.head;
    const own = {
      ...shared, tiles: { value: new THREE.Vector2(...grid) },
      tint: { value: spec.tint.map((c) => new THREE.Vector3(...c)) }, low: { value: new THREE.Vector3(...spec.low) },
      dark: { value: new THREE.Vector3(...spec.dark) }, fill: { value: new THREE.Vector3(...spec.fill) },
    };
    const material = (name, part) => {
      const s = spec.surfaces?.[name] || SURFACES[name];
      const m = new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        side: ['curtain', 'gold', 'leaf', 'hull', 'lamp', 'trim'].includes(name) ? THREE.DoubleSide : THREE.FrontSide,
        defines: { ...(s.map && { PICTURE: 1 }), ...(s.stars && { STARS: 1 }), ...(s.far && { FAR: 1 }), ...(lite && { LITE: 1 }) },
        uniforms: {
          ...own,
          lightScreen: { value: tex[`${part}_screen`] }, lightHouse: { value: tex[`${part}_house`] },
          scaleScreen: { value: new THREE.Vector3(...light[`${part}_screen`]) }, scaleHouse: { value: new THREE.Vector3(...light[`${part}_house`]) },
          color: { value: new THREE.Color(s.color) }, map: { value: pictures[s.map] || null }, mapScale: { value: s.scale || 1 },
          gloss: { value: s.gloss || 0 }, metal: { value: s.metal || 0 }, sheen: { value: s.sheen || 0 },
          glowKind: { value: s.glow ?? -1 }, power: { value: s.power || 1 },
        },
      });
      materials.push(m);
      return m;
    };

    const tiles = new THREE.InstancedBufferAttribute(new Float32Array(seats.flatMap((_, i) => [i % grid[0], Math.floor(i / grid[0])])), 2);
    const seatMeshes = [];
    const at = new THREE.Matrix4();
    for (const full of models.names) {
      const [part, name] = full.split(':');
      const geo = models.geometry(full);
      if (part !== 'seat') {
        const mesh = new THREE.Mesh(geo, material(name, 'room'));
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
        continue;
      }
      geo.setAttribute('tile', tiles);
      const mesh = new THREE.InstancedMesh(geo, material(name, 'seats'), seats.length);
      seats.forEach((p, i) => mesh.setMatrixAt(i, at.makeTranslation(p)));
      mesh.computeBoundingSphere();
      group.add(mesh);
      seatMeshes.push(mesh);
    }
    if (spec.exits) for (const x of [-8.05, 8.05]) group.add(exitSign(x));
    const sky = spec.sky ? makeSky(spec.sky, shared, lite) : null;
    if (sky) { group.add(sky.mesh); materials.push(sky.mesh.material); }
    group.visible = false;
    scene.add(group);
    return { spec, group, materials, seats: seatMeshes, sky };
  }

  const built = new Map(); // собираем зал, только когда его включили
  const ready = (i) => {
    if (!built.has(i)) {
      const job = build(HALLS[i]);
      built.set(i, job);
      job.catch(() => built.delete(i));
    }
    return built.get(i);
  };
  const beam = projectorBeam(screen);
  scene.add(beam);
  const seatList = []; // тот же массив для всех залов: по нему ищут кресло под курсором
  let current = null;
  let wanted = 0;
  async function setScene(i) {
    wanted = i;
    const next = await ready(i);
    if (wanted !== i || current === next) return current;
    if (current) current.group.visible = false;
    current = next;
    next.group.visible = true;
    for (const m of next.materials) applyLite(m);
    seatList.splice(0, seatList.length, ...next.seats);
    return next;
  }
  function applyLite(m) {
    if (!!m.defines.LITE === lite) return;
    if (lite) m.defines.LITE = 1; else delete m.defines.LITE;
    m.needsUpdate = true;
  }
  await setScene(0);

  return {
    zones,
    seats: seatList,
    setScene,
    update(now, house, playing, eye) {
      shared.house.value = house;
      shared.time.value = (now / 1000) % 1000;
      shared.playing.value += ((playing ? 1 : 0) - shared.playing.value) * 0.05;
      current.sky?.mesh.position.copy(eye);
      const u = beam.material.uniforms;
      u.time.value = shared.time.value;
      u.color.value.copy(zones[0]).add(zones[1]).add(zones[2]).multiplyScalar(1 / 3);
      u.power.value = shared.playing.value * (1 - house * 0.6);
      beam.visible = !lite && shared.playing.value > 0.02;
    },
    setLite(v) {
      lite = v;
      for (const m of current.materials) applyLite(m);
    },
  };
}

function exitSign(x) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 88;
  const g = c.getContext('2d');
  g.fillStyle = '#04140a';
  g.fillRect(0, 0, 256, 88);
  g.fillStyle = '#59f08c';
  g.font = '700 54px "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('ВЫХОД', 128, 47);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.28), new THREE.MeshBasicMaterial({ map, color: '#9a9a9a' }));
  sign.position.set(x, 2.1 + 2.78, 11.36);
  sign.rotation.y = Math.PI;
  return sign;
}

// Луч проектора над головами: четыре грани от окошка на задней стене к углам экрана.
function projectorBeam({ w, h, y, z }) {
  const from = new THREE.Vector3(0, 6.65, 11.35);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => new THREE.Vector3((a * w) / 2, y + (b * h) / 2, z + 0.05));
  const pos = [];
  const along = [];
  for (let i = 0; i < 4; i++) {
    for (const [p, t] of [[from, 0], [corners[i], 1], [corners[(i + 1) % 4], 1]]) { pos.push(p.x, p.y, p.z); along.push(t); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  return new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, color: { value: new THREE.Color() }, power: { value: 0 } },
    vertexShader: 'attribute float along; varying float t; varying vec3 p; void main() { t = along; p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying float t; varying vec3 p; uniform float time, power; uniform vec3 color;
      void main() {
        float dust = 0.8 + 0.2 * sin(p.x * 1.3 + p.y * 2.1 + time * 0.5) * sin(p.z * 0.9 - time * 0.35);
        float a = pow(1.0 - t, 1.6) * 0.16 * dust * smoothstep(0.6, 3.0, distance(cameraPosition, p));
        gl_FragColor = vec4(color * a * power, 0.0);
        #include <colorspace_fragment>
      }`,
  }));
}
