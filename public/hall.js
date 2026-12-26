// 3D-зал: экран, кресла, свет, фигурки зрителей.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const ROWS = 6;
const COLS = 11;
const SEAT_GAP = 1.15;
const ROW_GAP = 1.55;
const ROW_RISE = 0.42;
const FIRST_ROW_Z = 1;
const EYE = 1.28;
const SCREEN = { w: 13.5, h: 7.6, y: 4.75, z: -9 };
const HALF_W = 9.5;
const BACK_Z = 11.5;
const CEIL = 10;

function seatPos(i) {
  const row = Math.floor(i / COLS);
  const col = i % COLS;
  return new THREE.Vector3((col - (COLS - 1) / 2) * SEAT_GAP, row * ROW_RISE, FIRST_ROW_Z + row * ROW_GAP);
}

export function createHall(canvas, { onSeat, onLook }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#060304');
  const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 60);
  camera.rotation.order = 'YXZ';

  buildRoom(scene);
  const seats = buildSeats(scene);

  // ----- экран -----
  const idleTexture = makeIdleTexture();
  const screenMat = new THREE.MeshBasicMaterial({ map: idleTexture, toneMapped: false });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), screenMat);
  screen.position.set(0, SCREEN.y, SCREEN.z);
  screen.scale.set(SCREEN.w, SCREEN.h, 1);
  scene.add(screen);
  // Субтитры рисуем прямо на экране зала, у нижнего края.
  const subCanvas = document.createElement('canvas');
  subCanvas.width = 1920; subCanvas.height = 320;
  const subTexture = new THREE.CanvasTexture(subCanvas);
  subTexture.colorSpace = THREE.SRGBColorSpace;
  subTexture.anisotropy = 4;
  const subPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(SCREEN.w, (SCREEN.w * 320) / 1920),
    new THREE.MeshBasicMaterial({ map: subTexture, transparent: true, depthWrite: false, toneMapped: false }),
  );
  subPlane.position.set(0, SCREEN.y - SCREEN.h / 2 + (SCREEN.w * 160) / 1920 + 0.12, SCREEN.z + 0.02);
  subPlane.visible = false;
  scene.add(subPlane);

  function setSubtitle(text) {
    subPlane.visible = !!text;
    if (!text) return;
    drawSubtitle(subCanvas, text);
    subTexture.needsUpdate = true;
  }

  const backing = new THREE.Mesh(
    new THREE.PlaneGeometry(SCREEN.w + 0.5, SCREEN.h + 0.5),
    new THREE.MeshBasicMaterial({ color: '#000' }),
  );
  backing.position.set(0, SCREEN.y, SCREEN.z - 0.03);
  scene.add(backing);

  // ----- свет -----
  const hemi = new THREE.HemisphereLight('#ffd9b0', '#3a1418', 1);
  scene.add(hemi);
  const lampMat = new THREE.MeshBasicMaterial({ color: '#ffc477' });
  const lamps = [];
  for (const x of [-1, 1]) {
    for (const z of [-3, 5]) {
      const light = new THREE.PointLight('#ffb067', 40, 16, 1.8);
      light.position.set(x * (HALF_W - 0.7), 4.6, z);
      scene.add(light);
      lamps.push(light);
    }
    for (const z of [-6, -1.5, 3, 7.5]) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.2, 0.7, 12), lampMat);
      lamp.position.set(x * (HALF_W - 0.36), 4.4, z);
      scene.add(lamp);
    }
  }
  const glow = new THREE.PointLight('#ffffff', 0, 34, 1.3);
  glow.position.set(0, SCREEN.y, SCREEN.z + 2.5);
  scene.add(glow);

  // Цвет зала следует за картинкой: усредняем маленькую копию кадра.
  const probe = document.createElement('canvas');
  probe.width = 8; probe.height = 4;
  const probeCtx = probe.getContext('2d', { willReadFrequently: true });
  const glowTarget = new THREE.Color('#8a6a50');
  let glowPower = 60;

  let video = null;
  let videoTexture = null;
  let dimmed = false;
  let houseLight = 1;

  function setVideo(el) {
    video = el;
    videoTexture?.dispose();
    videoTexture = null;
    if (el) {
      videoTexture = new THREE.VideoTexture(el);
      videoTexture.colorSpace = THREE.SRGBColorSpace;
    }
    screenMat.map = videoTexture || idleTexture;
    screenMat.needsUpdate = true;
  }

  function fitScreen() {
    const vw = video?.videoWidth || 16;
    const vh = video?.videoHeight || 9;
    const k = Math.min(SCREEN.w / vw, SCREEN.h / vh);
    screen.scale.set(vw * k, vh * k, 1);
  }

  function sampleGlow() {
    if (video && video.readyState >= 2 && video.videoWidth) {
      try {
        probeCtx.drawImage(video, 0, 0, 8, 4);
        const d = probeCtx.getImageData(0, 0, 8, 4).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
        const n = (d.length / 4) * 255;
        glowTarget.setRGB(r / n, g / n, b / n, THREE.SRGBColorSpace);
        glowPower = 150;
        return;
      } catch { /* кадр ещё не готов */ }
    }
    glowTarget.set('#8a6a50');
    glowPower = 60;
  }

  // ----- зрители -----
  const people = new Map();
  let myId = null;
  let yaw = 0;
  let pitch = 0;

  function addUser(u) {
    removeUser(u.id);
    const group = new THREE.Group();
    const head = buildPerson(group, u.color);
    const label = textSprite(u.name, { size: 30, color: '#f3e8da' });
    label.scale.multiplyScalar(0.55);
    label.position.y = 1.72;
    group.add(label);
    group.position.copy(seatPos(u.seat));
    group.visible = u.id !== myId;
    head.rotation.set(u.pitch, u.yaw, 0, 'YXZ');
    scene.add(group);
    people.set(u.id, { ...u, group, head, targetYaw: u.yaw, targetPitch: u.pitch, bubble: null });
    if (u.id === myId) sitDown(u.seat);
  }

  function removeUser(id) {
    const p = people.get(id);
    if (!p) return;
    scene.remove(p.group);
    p.group.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });
    people.delete(id);
  }

  function setMe(id) {
    myId = id;
    for (const p of people.values()) p.group.visible = p.id !== id;
  }

  function setSeat(id, seat) {
    const p = people.get(id);
    if (!p) return;
    p.seat = seat;
    p.group.position.copy(seatPos(seat));
    if (id === myId) sitDown(seat);
  }

  function sitDown(seat) {
    const pos = seatPos(seat);
    camera.position.set(pos.x, pos.y + EYE, pos.z - 0.05);
    const dx = -pos.x;
    const dz = pos.z - SCREEN.z;
    yaw = Math.atan2(-dx, dz);
    pitch = Math.atan2(SCREEN.y - 0.5 - camera.position.y, Math.hypot(dx, dz));
    lookChanged = true;
  }

  function setLook(id, y, p) {
    const u = people.get(id);
    if (u) { u.targetYaw = y; u.targetPitch = p; }
  }

  function say(id, message) {
    const p = people.get(id);
    if (!p) return;
    if (p.bubble) { p.group.remove(p.bubble); p.bubble.material.map.dispose(); p.bubble.material.dispose(); }
    const short = message.length > 60 ? `${message.slice(0, 58)}…` : message;
    const bubble = textSprite(short, { size: 30, color: '#241509', back: '#f3e8da' });
    bubble.scale.multiplyScalar(0.7);
    bubble.position.y = 1.92;
    p.group.add(bubble);
    p.bubble = bubble;
    setTimeout(() => {
      if (p.bubble !== bubble) return;
      p.group.remove(bubble);
      bubble.material.map.dispose();
      bubble.material.dispose();
      p.bubble = null;
    }, 6000);
  }

  // ----- мышь -----
  let lookChanged = true;
  let drag = null;
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  function seatUnder(e) {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObjects(seats, false)[0];
    if (!hit) return null;
    const seat = hit.instanceId;
    return [...people.values()].some((p) => p.seat === seat) ? null : seat;
  }
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: 0 };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('drag');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) {
      canvas.classList.toggle('seat', myId !== null && seatUnder(e) !== null);
      return;
    }
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    const k = (camera.fov / 48) * 0.0032;
    yaw = THREE.MathUtils.clamp(yaw + dx * k, -2.7, 2.7);
    pitch = THREE.MathUtils.clamp(pitch + dy * k, -1.1, 1.1);
    lookChanged = true;
  });
  const endDrag = (e) => {
    if (drag && drag.moved < 6 && e.type === 'pointerup' && myId !== null) {
      const seat = seatUnder(e);
      if (seat !== null) onSeat(seat);
    }
    drag = null;
    canvas.classList.remove('drag');
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom = THREE.MathUtils.clamp(zoom * Math.exp(e.deltaY * 0.0006), 0.45, 1.5);
    applyFov();
  }, { passive: false });

  // ----- кадр -----
  // zoom = 1 — экран целиком в кадре при любой форме окна.
  let zoom = 1;
  function applyFov() {
    const wide = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(32)) / camera.aspect);
    camera.fov = THREE.MathUtils.clamp(Math.max(48, THREE.MathUtils.radToDeg(wide)) * zoom, 18, 100);
    camera.updateProjectionMatrix();
  }
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    applyFov();
  }
  addEventListener('resize', resize);
  resize();
  // Вид из прохода, пока человек ещё не вошёл.
  camera.position.set(0, 4.2, 9.5);
  pitch = -0.02;

  let paused = false;
  let lastProbe = 0;
  let lastLook = 0;
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (lookChanged && myId !== null && now - lastLook > 250) {
      lastLook = now;
      lookChanged = false;
      onLook(yaw, pitch);
    }
    if (paused) return;
    if (now - lastProbe > 90) { lastProbe = now; sampleGlow(); fitScreen(); }

    const ease = 1 - Math.exp(-dt * 7);
    houseLight += ((dimmed ? 0.05 : 1) - houseLight) * (1 - Math.exp(-dt * 1.6));
    hemi.intensity = 0.12 + houseLight * 0.75;
    for (const l of lamps) l.intensity = houseLight * 40;
    lampMat.color.set('#ffc477').multiplyScalar(0.12 + houseLight * 0.88);
    glow.color.lerp(glowTarget, ease);
    glow.intensity += (glowPower - glow.intensity) * ease;

    camera.rotation.set(pitch, yaw, 0);
    for (const p of people.values()) {
      p.head.rotation.y += (p.targetYaw - p.head.rotation.y) * ease;
      p.head.rotation.x += (p.targetPitch - p.head.rotation.x) * ease;
    }
    renderer.render(scene, camera);
  });

  return {
    addUser, removeUser, setMe, setSeat, setLook, say, setVideo, setSubtitle,
    setDimmed: (v) => { dimmed = v; },
    setPaused: (v) => { paused = v; },
    clearUsers: () => { for (const id of [...people.keys()]) removeUser(id); },
  };
}

// ---------- постройка ----------
function buildRoom(scene) {
  const wall = new THREE.MeshStandardMaterial({ color: '#4a1b22', roughness: 0.95 });
  const floor = new THREE.MeshStandardMaterial({ color: '#2a1316', roughness: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: '#1a0e10', roughness: 1 });
  const add = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    scene.add(m);
    return m;
  };
  const depth = BACK_Z - SCREEN.z + 0.6;
  const midZ = (BACK_Z + SCREEN.z - 0.6) / 2;
  add(new THREE.BoxGeometry(HALF_W * 2, 0.2, depth), floor, 0, -0.1, midZ);
  add(new THREE.BoxGeometry(HALF_W * 2, 0.2, depth), dark, 0, CEIL, midZ);
  add(new THREE.BoxGeometry(HALF_W * 2, CEIL, 0.2), dark, 0, CEIL / 2, SCREEN.z - 0.6);
  add(new THREE.BoxGeometry(HALF_W * 2, CEIL, 0.2), wall, 0, CEIL / 2, BACK_Z);
  for (const x of [-1, 1]) {
    add(new THREE.BoxGeometry(0.2, CEIL, depth), wall, x * HALF_W, CEIL / 2, midZ);
    // Вертикальные панели на стенах.
    for (let z = SCREEN.z + 1.2; z < BACK_Z - 0.5; z += 1.5) {
      add(new THREE.BoxGeometry(0.16, CEIL - 1.6, 0.9), wall, x * (HALF_W - 0.14), CEIL / 2, z);
    }
    // Занавес по бокам экрана.
    for (let i = 0; i < 6; i++) {
      add(new THREE.CylinderGeometry(0.24, 0.27, CEIL - 0.6, 10), new THREE.MeshStandardMaterial({ color: '#8c1f30', roughness: 0.85 }),
        x * (HALF_W - 0.5 - i * 0.36), CEIL / 2, SCREEN.z - 0.1 + (i % 2) * 0.12);
    }
  }
  add(new THREE.BoxGeometry(HALF_W * 2 - 1, 0.5, 1.6), dark, 0, 0.25, SCREEN.z + 0.4);
  const stepLight = new THREE.MeshBasicMaterial({ color: '#7a4a1c' });
  for (let r = 1; r < ROWS; r++) {
    const z0 = FIRST_ROW_Z + r * ROW_GAP - ROW_GAP / 2 - 0.1;
    const h = r * ROW_RISE;
    add(new THREE.BoxGeometry(HALF_W * 2 - 0.2, h, BACK_Z - z0), floor, 0, h / 2 - 0.001 * r, (z0 + BACK_Z) / 2);
    for (const x of [-7.6, 7.6]) add(new THREE.BoxGeometry(1.6, 0.04, 0.03), stepLight, x, h - 0.05, z0 - 0.015);
  }
}

function buildSeats(scene) {
  const count = ROWS * COLS;
  const velvet = new THREE.MeshStandardMaterial({ color: '#8e2233', roughness: 0.9 });
  const frame = new THREE.MeshStandardMaterial({ color: '#241518', roughness: 0.7 });
  const parts = [
    [new RoundedBoxGeometry(0.86, 0.2, 0.72, 3, 0.07), velvet, [0, 0.46, 0], 0],
    [new RoundedBoxGeometry(0.86, 0.82, 0.18, 3, 0.07), velvet, [0, 0.86, 0.4], 0.14],
    [new RoundedBoxGeometry(0.11, 0.1, 0.66, 2, 0.04), frame, [-0.52, 0.7, 0.04], 0],
    [new RoundedBoxGeometry(0.11, 0.1, 0.66, 2, 0.04), frame, [0.52, 0.7, 0.04], 0],
    [new THREE.BoxGeometry(0.7, 0.36, 0.5), frame, [0, 0.18, 0.05], 0],
  ];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  return parts.map(([geo, mat, offset, tilt]) => {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    q.setFromEuler(new THREE.Euler(tilt, 0, 0));
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, m.compose(seatPos(i).add(new THREE.Vector3(...offset)), q, one));
    scene.add(mesh);
    return mesh;
  });
}

function buildPerson(group, color) {
  const cloth = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
  const skin = new THREE.MeshStandardMaterial({ color: '#e3b08c', roughness: 0.7 });
  const hair = new THREE.MeshStandardMaterial({ color: '#33211a', roughness: 0.9 });
  const jeans = new THREE.MeshStandardMaterial({ color: '#2c3a55', roughness: 0.9 });
  const black = new THREE.MeshStandardMaterial({ color: '#17100e', roughness: 0.3 });
  const put = (parent, geo, mat, x, y, z, rx = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, 0, rz);
    parent.add(mesh);
    return mesh;
  };
  put(group, new THREE.CapsuleGeometry(0.23, 0.34, 6, 16), cloth, 0, 0.88, 0.14);
  for (const s of [-1, 1]) {
    put(group, new THREE.CapsuleGeometry(0.1, 0.4, 4, 10), jeans, s * 0.13, 0.62, -0.12, Math.PI / 2);
    put(group, new THREE.CapsuleGeometry(0.085, 0.36, 4, 10), jeans, s * 0.13, 0.33, -0.4);
    put(group, new THREE.CapsuleGeometry(0.07, 0.36, 4, 10), cloth, s * 0.29, 0.88, -0.02, 0.9, s * 0.12);
    put(group, new THREE.SphereGeometry(0.075, 10, 8), skin, s * 0.24, 0.74, -0.22);
  }
  const bucket = new THREE.MeshStandardMaterial({ color: '#f1e7d8', roughness: 0.8 });
  put(group, new THREE.CylinderGeometry(0.13, 0.09, 0.22, 14), bucket, 0, 0.82, -0.24);
  const corn = new THREE.MeshStandardMaterial({ color: '#f6dc8a', roughness: 1 });
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9;
    put(group, new THREE.SphereGeometry(0.045, 7, 6), corn, i ? Math.cos(a) * 0.075 : 0, i ? 0.94 : 0.97, -0.24 + (i ? Math.sin(a) * 0.075 : 0));
  }
  const head = new THREE.Group();
  head.position.set(0, 1.34, 0.1);
  put(head, new THREE.SphereGeometry(0.2, 24, 18), skin, 0, 0.06, 0);
  put(head, new THREE.SphereGeometry(0.212, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), hair, 0, 0.075, 0.025, 0.35);
  for (const s of [-1, 1]) put(head, new THREE.SphereGeometry(0.027, 10, 8), black, s * 0.075, 0.07, -0.185);
  put(head, new THREE.SphereGeometry(0.028, 8, 8), skin, 0, 0.025, -0.2);
  group.add(head);
  return head;
}

function textSprite(message, { size, color, back }) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `600 ${size}px "Segoe UI", sans-serif`;
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(message).width) + 36;
  canvas.height = size + 26;
  ctx.font = font;
  ctx.textBaseline = 'middle';
  if (back) {
    ctx.fillStyle = back;
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, 14);
    ctx.fill();
  } else { ctx.shadowColor = '#000'; ctx.shadowBlur = 8; }
  ctx.fillStyle = color;
  ctx.fillText(message, 18, canvas.height / 2 + 1);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
  sprite.scale.set(canvas.width * 0.0042, canvas.height * 0.0042, 1);
  return sprite;
}

function drawSubtitle(canvas, text) {
  const x = canvas.getContext('2d');
  x.clearRect(0, 0, canvas.width, canvas.height);
  x.textAlign = 'center';
  x.textBaseline = 'bottom';
  x.lineJoin = 'round';
  x.strokeStyle = '#000';
  x.fillStyle = '#fff';
  // Обычно хватает крупного шрифта, но длинную реплику уменьшаем, чтобы поместилась целиком.
  for (const size of [72, 60, 48, 36, 28]) {
    x.font = `600 ${size}px "Segoe UI", sans-serif`;
    const lines = text.split('\n').flatMap((row) => {
      const out = [''];
      for (const word of row.split(' ')) {
        const longer = out.at(-1) ? `${out.at(-1)} ${word}` : word;
        if (!out.at(-1) || x.measureText(longer).width < canvas.width - 80) out[out.length - 1] = longer;
        else out.push(word);
      }
      return out;
    });
    const step = size * 1.22;
    if (lines.length * step > canvas.height - 8 && size > 28) continue;
    x.lineWidth = size / 6;
    lines.forEach((line, i) => {
      const y = canvas.height - 4 - (lines.length - 1 - i) * step;
      x.strokeText(line, canvas.width / 2, y);
      x.fillText(line, canvas.width / 2, y);
    });
    return;
  }
}

function makeIdleTexture() {
  const c = document.createElement('canvas');
  c.width = 1600; c.height = 900;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(800, 430, 80, 800, 450, 950);
  g.addColorStop(0, '#6e4a34');
  g.addColorStop(1, '#1c0f10');
  x.fillStyle = g;
  x.fillRect(0, 0, 1600, 900);
  x.textAlign = 'center';
  x.fillStyle = '#f3e8da';
  x.font = '600 92px Georgia, serif';
  x.fillText('Скоро начнём', 800, 455);
  x.fillStyle = '#d9bd98';
  x.font = '38px "Segoe UI", sans-serif';
  x.fillText('Рассаживайтесь: щёлкните по свободному креслу', 800, 535);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
