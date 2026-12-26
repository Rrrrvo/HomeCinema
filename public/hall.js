// 3D-зал: экран, кресла, свет, зрители и летающий попкорн.
import * as THREE from 'three';
import { loadModels } from './models.js';
import { createPeople } from './people.js';
import { buildInterior } from './interior.js';
import { createPopcorn } from './popcorn.js';

const ROWS = 6;
const COLS = 11;
const SEAT_GAP = 1.15;
const ROW_GAP = 1.55;
const ROW_RISE = 0.42;
const FIRST_ROW_Z = 1;
const EYE = 1.36;
const SCREEN = { w: 13.5, h: 7.6, y: 4.75, z: -9 };

export function seatPos(i) {
  const row = Math.floor(i / COLS);
  const col = i % COLS;
  return new THREE.Vector3((col - (COLS - 1) / 2) * SEAT_GAP, row * ROW_RISE, FIRST_ROW_Z + row * ROW_GAP);
}

export async function createHall(canvas, { onSeat, onLook, onThrow, onSlow, onProgress, lite: startLite }) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !startLite, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#060304');
  const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 160);
  camera.rotation.order = 'YXZ';

  const [hallModels, peopleModels] = await Promise.all(['hall', 'people'].map((n) => loadModels(`/models/${n}.bin`, onProgress)));
  const interior = await buildInterior(scene, hallModels, {
    seats: Array.from({ length: ROWS * COLS }, (_, i) => seatPos(i)), screen: SCREEN, maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
  });
  const { seats } = interior;
  const makers = createPeople(peopleModels);
  const popcorn = createPopcorn(scene, makers.kernel, { screen: SCREEN, floor: floorAt });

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

  // ----- свет -----
  // Сам зал освещён заранее просчитанным светом, эти лампы только для людей и попкорна.
  const hemi = new THREE.HemisphereLight('#ffd9b0', '#3a1418', 1);
  scene.add(hemi);
  const lamps = [-1, 1].map((x) => {
    const light = new THREE.PointLight('#ffb067', 40, 18, 1.6);
    light.position.set(x * 8, 5.2, 4.5);
    scene.add(light);
    return light;
  });
  let mood = { low: 0.2, power: 1 };
  async function setScene(i) {
    const now = await interior.setScene(i);
    mood = now.spec.people;
    hemi.color.set(mood.sky);
    hemi.groundColor.set(mood.ground);
    for (const l of lamps) l.color.set(mood.lamp);
    scene.background.set(now.spec.background || '#060304');
    slow.reset();
  }
  const glow = new THREE.PointLight('#ffffff', 0, 34, 1.3);
  glow.position.set(0, SCREEN.y, SCREEN.z + 2.5);
  scene.add(glow);

  // Цвет зала следует за картинкой: усредняем маленькую копию кадра.
  const probe = document.createElement('canvas');
  probe.width = 8; probe.height = 4;
  const probeCtx = probe.getContext('2d', { willReadFrequently: true });
  // Три зоны: левая, средняя и правая трети экрана светят каждая своим цветом.
  const zoneTarget = [0, 1, 2].map(() => new THREE.Color('#5a4030'));
  const glowTarget = new THREE.Color();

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
    showOnScreen();
  }
  // Трейлер — это страница YouTube, в 3D её не нарисовать. Она лежит под залом, а экран становится прозрачным окном:
  // так головы и попкорн остаются впереди картинки.
  const holeMat = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0, blending: THREE.NoBlending, toneMapped: false });
  const PAGE = { w: 1280, h: 720 };
  let page = null;
  const toScreen = new THREE.Matrix4();
  const fromPage = new THREE.Matrix4().set(1 / PAGE.w, 0, 0, -0.5, 0, -1 / PAGE.h, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 1);
  const toWindow = new THREE.Matrix4();
  function setPage(el) {
    if (page === el) return;
    page = el;
    showOnScreen();
  }
  function placePage() {
    camera.updateMatrixWorld();
    screen.updateMatrixWorld();
    const [w, h] = [innerWidth / 2, innerHeight / 2];
    toWindow.set(w, 0, 0, w, 0, -h, 0, h, 0, 0, 0, 0, 0, 0, 0, 1);
    toScreen.copy(toWindow).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse).multiply(screen.matrixWorld).multiply(fromPage);
    const e = toScreen.elements;
    e[2] = e[6] = e[14] = 0; e[10] = 1; e[8] = e[9] = e[11] = 0;
    page.style.transform = `matrix3d(${e.map((v) => v.toFixed(9)).join(',')})`;
  }
  function showOnScreen() {
    screen.material = page && !card ? holeMat : screenMat;
    screen.renderOrder = page && !card ? -1 : 0; // сначала окно, потом луч проектора поверх него
    screenMat.map = card || videoTexture || idleTexture;
    screenMat.needsUpdate = true;
  }

  // Надпись вместо фильма: «все готовы?», отсчёт, антракт.
  let card = null;
  function setCard(c) {
    if (!c) {
      if (!card) return;
      card.dispose();
      card = null;
      return showOnScreen();
    }
    if (card) { drawCard(card.image, c); card.needsUpdate = true; return; }
    const canvas = document.createElement('canvas');
    canvas.width = 1600; canvas.height = 900;
    drawCard(canvas, c);
    card = new THREE.CanvasTexture(canvas);
    card.colorSpace = THREE.SRGBColorSpace;
    showOnScreen();
  }

  function fitScreen() {
    const vw = (!card && video?.videoWidth) || 16;
    const vh = (!card && video?.videoHeight) || 9;
    const k = Math.min(SCREEN.w / vw, SCREEN.h / vh);
    screen.scale.set(vw * k, vh * k, 1);
  }

  function sampleGlow() {
    if (!card && video && video.readyState >= 2 && video.videoWidth) {
      try {
        probeCtx.drawImage(video, 0, 0, 8, 4);
        const d = probeCtx.getImageData(0, 0, 8, 4).data;
        zoneTarget.forEach((zone, z) => {
          let r = 0, g = 0, b = 0, n = 0;
          for (let i = 0; i < d.length; i += 4) {
            const x = (((i / 4) % 8) + 0.5) / 8 * 3 - z; // 0..1 внутри своей зоны
            const w = Math.max(0, 1 - Math.abs(x - 0.5));
            r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; n += w * 255;
          }
          zone.setRGB(r / n, g / n, b / n, THREE.SRGBColorSpace);
        });
        return;
      } catch { /* кадр ещё не готов */ }
    }
    if (page && !card) { // цвета чужой страницы прочитать нельзя, поэтому зал мягко мерцает сам
      const t = performance.now() / 1000;
      zoneTarget.forEach((zone, i) => {
        const v = 0.2 + 0.1 * Math.sin(t * 1.7 + i * 1.3) * Math.sin(t * 0.6 + i) + 0.05 * Math.sin(t * 5.1 + i * 2.1);
        zone.setHSL(0.6 + 0.08 * Math.sin(t * 0.23 + i), 0.35, Math.max(0.05, v), THREE.SRGBColorSpace);
      });
      return;
    }
    for (const zone of zoneTarget) zone.set('#5a4030');
  }

  // ----- зрители -----
  const people = new Map();
  let myId = null;
  let yaw = 0;
  let pitch = 0;

  function addUser(u) {
    removeUser(u.id);
    const person = makers.make(u.look);
    const group = person.root;
    const label = textSprite(u.name, { size: 30, color: '#f3e8da' });
    label.scale.multiplyScalar(0.55);
    label.position.y = 1.86;
    group.add(label);
    group.position.copy(seatPos(u.seat));
    group.visible = u.id !== myId;
    scene.add(group);
    people.set(u.id, { ...u, person, group, label, yaw: u.yaw, pitch: u.pitch, targetYaw: u.yaw, targetPitch: u.pitch, bubble: null });
    if (u.id === myId) sitDown(u.seat);
  }

  function removeUser(id) {
    const p = people.get(id);
    if (!p) return;
    scene.remove(p.group);
    for (const s of [p.label, p.bubble, p.mark]) { s?.material.map.dispose(); s?.material.dispose(); }
    p.person.dispose();
    people.delete(id);
  }

  // Галочки над головами, пока ждём «все готовы».
  function setMarks(ids) {
    for (const p of people.values()) {
      const on = !!ids?.includes(p.id);
      if (on === !!p.mark) continue;
      if (on) {
        p.mark = textSprite('✓ готов', { size: 30, color: '#12240f', back: '#8fe08a' });
        p.mark.scale.multiplyScalar(0.6);
        p.mark.position.y = 2.02;
        p.group.add(p.mark);
        p.person.play('raise');
      } else {
        p.group.remove(p.mark);
        p.mark.material.map.dispose();
        p.mark.material.dispose();
        p.mark = null;
      }
    }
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
    bubble.position.y = 2.06;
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

  // ----- примерка: камера смотрит на своего персонажа -----
  let fitting = null; // {person, own, orbit, shift}
  function startFitting(look) {
    const mine = people.get(myId);
    fitting ??= { person: mine?.person || makers.make(look), own: !!mine, seat: mine?.seat ?? 27, orbit: 0.25, shift: [0, 0] };
    if (!fitting.own) {
      fitting.person.root.position.copy(seatPos(fitting.seat));
      scene.add(fitting.person.root);
    }
    fitting.person.root.visible = true;
    fitting.look = look;
    fitting.person.dress(look);
    if (mine) mine.label.visible = false;
  }
  function stopFitting() {
    if (!fitting) return;
    if (!fitting.own) { scene.remove(fitting.person.root); fitting.person.dispose(); }
    const mine = people.get(myId);
    if (mine) { mine.group.visible = false; mine.label.visible = true; }
    fitting = null;
    camera.clearViewOffset();
    if (mine) sitDown(mine.seat);
    applyFov();
  }
  function placeFittingCamera() {
    const at = seatPos(fitting.seat);
    const far = 1.72;
    camera.position.set(at.x - Math.sin(fitting.orbit) * far, at.y + 1.5, at.z - Math.cos(fitting.orbit) * far);
    camera.lookAt(at.x, at.y + 1.17, at.z);
    camera.fov = innerWidth < 760 ? 74 : 46;
    // Сдвигаем картинку, чтобы персонаж не прятался под окном настроек.
    const [x, y] = fitting.shift;
    camera.setViewOffset(innerWidth, innerHeight, x, y, innerWidth, innerHeight);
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
  // В кого из зрителей показывает мышь: голова и грудь каждого — простые шары.
  let throwable = false;
  const ball = new THREE.Sphere();
  function personUnder(e) {
    if (!throwable || fitting || myId === null) return null;
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    let best = null;
    let near = Infinity;
    for (const p of people.values()) {
      if (p.id === myId) continue;
      for (const [y, size] of [[1.43, 0.24], [0.98, 0.26]]) {
        ball.center.copy(p.group.position);
        ball.center.y += y;
        ball.radius = size;
        const d = ball.center.distanceTo(camera.position);
        if (d < near && ray.ray.intersectsSphere(ball)) { near = d; best = p.id; }
      }
    }
    return best;
  }
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: 0 };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('drag');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) {
      const who = personUnder(e);
      canvas.classList.toggle('throw', who !== null);
      canvas.classList.toggle('seat', who === null && !fitting && myId !== null && seatUnder(e) !== null);
      return;
    }
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    if (fitting) {
      fitting.orbit = THREE.MathUtils.clamp(fitting.orbit + dx * 0.008, -1.15, 1.15);
      return;
    }
    const k = (camera.fov / 48) * 0.0032;
    yaw = THREE.MathUtils.clamp(yaw + dx * k, -2.7, 2.7);
    pitch = THREE.MathUtils.clamp(pitch + dy * k, -1.1, 1.1);
    lookChanged = true;
  });
  const endDrag = (e) => {
    if (drag && drag.moved < 6 && e.type === 'pointerup' && myId !== null && !fitting) {
      const who = personUnder(e);
      const seat = who === null ? seatUnder(e) : null;
      if (who !== null) onThrow(who);
      else if (seat !== null) onSeat(seat);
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
  let lite = false; // простая графика для слабых компьютеров и телефонов
  function setLite(v) {
    if (lite === v) return;
    lite = v;
    interior.setLite(v);
    makers.setLite(v);
    for (const p of people.values()) p.person.dress(p.look);
    if (fitting && !fitting.own) fitting.person.dress(fitting.look);
    slow.reset();
    resize();
  }
  // Если кадров стабильно мало, предлагаем простую графику.
  const slow = {
    n: 0, from: 0, bad: 0,
    reset() { this.n = 0; this.from = performance.now() + 4000; this.bad = 0; },
    tick(now) {
      if (lite || document.hidden || now < this.from) { this.n = 0; return; }
      if (!this.n++) { this.at = now; return; }
      if (now - this.at < 2000) return;
      const fps = (this.n * 1000) / (now - this.at);
      this.n = 0;
      if (now - this.at > 3500) return; // вкладку будили: замер негодный
      this.bad = fps < 27 ? this.bad + 1 : 0;
      if (this.bad === 3) onSlow(Math.round(fps));
    },
  };
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, lite ? 1 : 2));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    applyFov();
  }
  addEventListener('resize', resize);
  resize();
  if (startLite) setLite(true);
  // Вид из прохода, пока человек ещё не вошёл.
  camera.position.set(0, 4.2, 9.5);
  pitch = -0.02;

  // ----- шумные реакции -----
  const from = new THREE.Vector3();
  function act(id, kind, seed = 0, to = null) {
    const p = people.get(id);
    if (!p) return null;
    const played = p.person.play(kind);
    if (kind !== 'popcorn') return played;
    const wait = 330; // рука успевает замахнуться
    setTimeout(() => {
      if (people.get(id) !== p) return;
      from.copy(p.group.position).add(new THREE.Vector3(id === myId ? 0.3 : 0.2, id === myId ? 1.15 : 1.4, -0.35));
      if (paused) return;
      const target = people.get(to);
      if (!target) { popcorn.toss(from, seed); return; }
      const mine = to === myId;
      const point = mine ? camera.position.clone() : target.group.position.clone().add(new THREE.Vector3(0, 1.5, -0.05));
      popcorn.tossAt(from, seed, { point, head: mine ? null : target.person.head });
      setTimeout(() => { if (people.get(to) === target) target.person.play('flinch'); }, 380 + from.distanceTo(point) * 45);
    }, wait);
    return played;
  }

  let paused = false;
  let lastProbe = 0;
  let lastLook = 0;
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    if (lite && now - last < 30) return; // простой графике хватает 30 кадров в секунду
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (lookChanged && myId !== null && now - lastLook > 250) {
      lastLook = now;
      lookChanged = false;
      onLook(yaw, pitch);
    }
    if (paused) return;
    slow.tick(now);
    if (now - lastProbe > 90) { lastProbe = now; sampleGlow(); fitScreen(); }

    const ease = 1 - Math.exp(-dt * 7);
    houseLight += ((fitting ? 1 : dimmed ? 0.05 : page ? 0.22 : 1) - houseLight) * (1 - Math.exp(-dt * 1.6));
    hemi.intensity = mood.low + houseLight * 1.6 * mood.power;
    for (const l of lamps) l.intensity = houseLight * 55 * mood.power;
    glowTarget.setRGB(0, 0, 0);
    zoneTarget.forEach((zone, i) => {
      interior.zones[i].lerp(zone, ease);
      glowTarget.add(interior.zones[i]);
    });
    glow.color.copy(glowTarget).multiplyScalar(1 / 3);
    glow.intensity = 330;
    interior.update(now, houseLight, (!!videoTexture && dimmed) || (!!page && !card), camera.position);
    popcorn.update(dt);

    camera.rotation.set(pitch, yaw, 0);
    for (const p of people.values()) {
      p.yaw += (p.targetYaw - p.yaw) * ease;
      p.pitch += (p.targetPitch - p.pitch) * ease;
      p.label.material.opacity = THREE.MathUtils.clamp(houseLight * 1.6 - 0.35, 0, 1); // во время фильма имена не заслоняют экран
      if (p.group.visible) p.person.update(now, dt, fitting?.person === p.person ? fitting.orbit * 0.6 : p.yaw, fitting?.person === p.person ? 0.05 : p.pitch);
    }
    if (fitting) {
      if (!fitting.own) fitting.person.update(now, dt, fitting.orbit * 0.6, 0.05);
      placeFittingCamera();
      camera.updateProjectionMatrix();
    }
    if (page) placePage();
    renderer.render(scene, camera);
  });

  return {
    addUser, removeUser, setMe, setSeat, setLook, say, setVideo, setSubtitle, act, setCard, setMarks, setLite, setScene, setPage,
    setTalking: (id, on) => people.get(id)?.person.talk(on),
    setThrowable: (v) => { throwable = v; },
    dress(id, look) {
      const p = people.get(id);
      if (!p) return;
      p.look = look;
      p.person.dress(look);
    },
    fit: (look, shift) => { startFitting(look); if (shift) fitting.shift = shift; },
    fitPlay: (kind) => fitting?.person.play(kind),
    endFit: stopFitting,
    // Где относительно меня сидит зритель: -1 слева, 1 справа, и насколько далеко.
    whereIs(id, listener = myId) {
      const a = people.get(id);
      const b = people.get(listener);
      const turn = listener === myId ? yaw : b?.targetYaw;
      if (!a || !b || a === b) return { pan: 0, far: 0 };
      const d = seatPos(a.seat).sub(seatPos(b.seat));
      const far = d.length();
      return { pan: THREE.MathUtils.clamp((d.x * Math.cos(turn) - d.z * Math.sin(turn)) / 4, -0.9, 0.9), far };
    },
    setDimmed: (v) => { dimmed = v; },
    setPaused: (v) => { paused = v; },
    clearUsers: () => { for (const id of [...people.keys()]) removeUser(id); },
  };
}

// Высота пола под точкой: сцена у экрана, дальше ступени рядов.
function floorAt(z) {
  if (z < -7.7) return 0.5;
  const row = Math.floor((z - FIRST_ROW_Z + ROW_GAP / 2 + 0.1) / ROW_GAP);
  return THREE.MathUtils.clamp(row, 0, ROWS - 1) * ROW_RISE;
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

function drawCard(canvas, { title = '', big = '', small = '' }) {
  const x = canvas.getContext('2d');
  const g = x.createRadialGradient(800, 430, 80, 800, 450, 950);
  g.addColorStop(0, '#5b3140');
  g.addColorStop(1, '#170b10');
  x.fillStyle = g;
  x.fillRect(0, 0, 1600, 900);
  x.textAlign = 'center';
  const line = (text, y, sizes, family, color, weight = 600) => {
    for (const size of sizes) {
      x.font = `${weight} ${size}px ${family}`;
      if (x.measureText(text).width < 1420) break;
    }
    x.fillStyle = color;
    x.fillText(text, 800, y);
  };
  const sans = '"Segoe UI", sans-serif';
  if (big) {
    line(title, 230, [76, 60, 46, 36], 'Georgia, serif', '#f3e8da');
    line(big, 590, [330, 260], sans, '#f0c37a');
    line(small, 770, [44, 36, 28], sans, '#d9bd98', 400);
  } else {
    line(title, 440, [110, 84, 64, 48], 'Georgia, serif', '#f3e8da');
    line(small, 560, [46, 38, 30], sans, '#d9bd98', 400);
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
