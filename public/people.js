// Персонажи: из каких деталей собраны и как двигаются.
import * as THREE from 'three';

export const SKINS = ['#f7d3b5', '#eebb95', '#d99d72', '#b5754a', '#7f4d2e', '#53301f'];
export const HAIR_COLORS = ['#1b1412', '#4a2b1a', '#8a5226', '#d8a24a', '#b0441c', '#cfc8bd', '#3f74c9', '#d8578f'];
export const COLORS = ['#d9574a', '#e0a458', '#5f9e6e', '#4b83b8', '#8b6bb5', '#d8cfc0', '#2f7f86', '#3a3a44'];

// Порядок вариантов менять нельзя: по сети ходят их номера.
export const OPTIONS = {
  hair: ['Без волос', 'Короткая', 'Чубчик', 'Кудри', 'Каре', 'Длинные', 'Пучок', 'Ирокез'],
  hat: ['Нет', 'Кепка', 'Шапка', 'Наушники', 'Корона', 'Ушки', 'Новогодний колпак', 'Шляпа волшебника', 'Цилиндр', 'Ковбойская шляпа', 'Пиратская шляпа'],
  glasses: ['Нет', 'Круглые', 'Квадратные', '3D-очки', 'Тёмные', 'Маска героя'],
  beard: ['Нет', 'Усы', 'Борода'],
  top: ['Футболка', 'Худи', 'Свитер', 'Костюм', 'Мантия'],
  held: ['Попкорн', 'Газировка', 'Ничего'],
  stickers: ['Обычные', 'Котики', 'Собачки', 'Обезьянки'],
};
const HAIR = [null, 'hair_short', 'hair_quiff', 'hair_curly', 'hair_bob', 'hair_long', 'hair_bun', 'hair_mohawk'];
const HAT = [[], ['hat_cap'], ['hat_beanie', 'hat_beanie_pom'], ['hat_phones'], ['hat_crown'], ['hat_ears'], ['hat_santa', 'hat_santa_fur'],
  ['hat_wizard', 'hat_wizard_trim'], ['hat_top', 'hat_top_band'], ['hat_cowboy', 'hat_cowboy_band'], ['hat_pirate', 'hat_pirate_trim', 'hat_pirate_skull']];
const HAT_COVERS = [0, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1]; // под этими уборами верх причёски убираем
const GLASSES = [[], ['glasses_round'], ['glasses_square'], ['glasses_3d', 'glasses_3d_lens'], ['glasses_dark'], ['glasses_mask']];
const BEARD = [[], ['beard_mustache'], ['beard_full']];
const TOP = [['top_tee', 'top_tee_arms'], ['top_hoodie'], ['top_sweater'], ['top_suit', 'top_suit_shirt', 'top_suit_bow'], ['top_robe', 'top_robe_scarf']];
const HELD = ['prop_popcorn', 'prop_cola', null];

const SIZES = { skin: SKINS.length, hairColor: HAIR_COLORS.length, color: COLORS.length, hatColor: COLORS.length, ...Object.fromEntries(Object.entries(OPTIONS).map(([k, v]) => [k, v.length])) };
const DEFAULT = { skin: 1, hair: 1, hairColor: 1, hat: 0, hatColor: 0, glasses: 0, beard: 0, top: 1, color: 3, held: 0, stickers: 0 };
export const cleanLook = (look) => Object.fromEntries(Object.entries(DEFAULT).map(([k, v]) => [k, Number.isInteger(look?.[k]) && look[k] >= 0 && look[k] < SIZES[k] ? look[k] : v]));
export function randomLook() {
  const any = Object.fromEntries(Object.entries(SIZES).map(([k, n]) => [k, Math.floor(Math.random() * n)]));
  if (Math.random() < 0.5) any.hat = 0;
  if (Math.random() < 0.6) any.beard = 0;
  if (Math.random() < 0.5) any.glasses = 0;
  if (any.hairColor > 5 && Math.random() < 0.6) any.hairColor = Math.floor(Math.random() * 5);
  delete any.stickers; // стикеры человек выбирает сам
  return any;
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = THREE.MathUtils.clamp;
const wave = (x) => (1 - Math.cos(x * Math.PI * 2)) / 2;
const CLAP_RATE = 3.6;

// Хлопки одинаково считают и руки, и звук: ладони встречаются, когда целая часть числа растёт.
export const clapBeat = (clap, now) => ((now - clap.start) / 1000) * clap.rate;

export function createPeople(models) {
  let lite = false;
  const { rig, bones: BONES } = models.head;
  const shoulder = V(...rig.shoulder);
  const chestAt = V(0, 0.72, 0.14);
  const neck = V(...rig.neck);
  const armDir = V(...rig.arm);
  const mirror = (v) => V(-v.x, v.y, v.z);
  // Исходный поворот кисти: пальцы вдоль руки, ладонь внутрь.
  const basis = (dir, palm) => {
    const x = palm.clone().addScaledVector(dir, -palm.dot(dir)).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, dir.clone().cross(x), dir));
  };
  const SIDES = [1, -1].map((s) => {
    const m = s > 0 ? (v) => v.clone() : mirror;
    return { s, m, shoulder: m(shoulder), dir: m(armDir), bind: basis(m(armDir), m(V(...rig.palm))).invert() };
  });

  const REST = {
    lap: { at: V(0.155, 0.81, -0.17), fingers: V(-0.12, -0.12, -1), palm: V(-0.1, -1, 0.1) },
    hold: { at: V(0.132, 0.9, -0.1), fingers: V(-0.25, 0.1, -1), palm: V(-1, 0, -0.1) },
    arm: { at: V(0.33, 0.8, -0.13), fingers: V(0, -0.1, -1), palm: V(0, -1, 0) },
  };

  function make(look) {
    const root = new THREE.Group();
    const chest = new THREE.Bone();
    const bones = [chest, ...Array.from({ length: 6 }, () => new THREE.Bone())];
    const head = new THREE.Group();
    const prop = new THREE.Group();
    chest.position.copy(chestAt);
    root.add(chest);
    head.position.copy(neck).sub(chestAt);
    chest.add(head);
    const arms = SIDES.map((side, i) => {
      const [upper, fore, hand] = [0, 1, 2].map((k) => bones[1 + i * 3 + k]);
      upper.position.copy(side.shoulder).sub(chestAt);
      fore.position.copy(side.dir).multiplyScalar(rig.l1);
      hand.position.copy(side.dir).multiplyScalar(rig.l2);
      chest.add(upper);
      upper.add(fore);
      fore.add(hand);
      return { ...side, upper, fore, hand, at: V(0, 0, 0), fingers: V(0, 0, -1), palm: V(0, -1, 0), fresh: true };
    });
    root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    if (BONES.length !== bones.length) throw new Error('кости не сходятся');

    let parts = [];
    let materials = {};
    let named = {};
    let held = 0;

    function dress(raw) {
      const l = cleanLook(raw);
      for (const p of parts) p.removeFromParent();
      for (const m of Object.values(materials)) m.dispose();
      parts = [];
      named = {};
      held = l.held;
      // Ведёрко на коленях поворачивается вместе с человеком, стакан стоит в подлокотнике.
      if (held === 0) { chest.add(prop); prop.position.set(0, 0.775, -0.17).sub(chestAt); } else { root.add(prop); prop.position.set(0.515, 0.7, -0.22); }
      const mat = (color, roughness, extra = {}) => {
        if (!lite) return new THREE.MeshStandardMaterial({ color, roughness, vertexColors: true, ...extra });
        const { metalness, ...rest } = extra;
        return new THREE.MeshLambertMaterial({ color, vertexColors: true, ...rest });
      };
      const hair = HAIR_COLORS[l.hairColor];
      materials = {
        skin: mat(SKINS[l.skin], 0.6), hair: mat(hair, 0.55), cloth: mat(COLORS[l.color], 0.92), jeans: mat('#36486e', 0.95),
        hat: mat(COLORS[l.hatColor], 0.9), accent: mat(COLORS[l.hatColor], 0.45), white: mat('#f4efe6', 0.95), red: mat('#c01f2c', 0.9),
        gold: mat('#ffc24a', 0.28, { metalness: 0.55, emissive: '#3a2200' }), black: mat('#17120f', 0.35), eye: mat('#ffffff', 0.22),
        glint: new THREE.MeshBasicMaterial({ color: '#ffffff' }), mouth: mat('#7c2f2a', 0.6), plain: mat('#ffffff', 0.75),
        lens: mat('#ffffff', 0.12, { transparent: true, opacity: 0.72 }),
      };
      const names = ['head', 'eyes', 'glints', 'lidR', 'lidL', 'brows', 'mouth_smile', 'mouth_open', 'hands', 'legs', 'shoes',
        ...TOP[l.top], ...HAT[l.hat], ...GLASSES[l.glasses], ...BEARD[l.beard]];
      if (HAIR[l.hair]) names.push(HAIR[l.hair] + (HAT_COVERS[l.hat] ? '_hat' : ''));
      if (HELD[l.held]) names.push(HELD[l.held]);
      for (const name of names) {
        const info = models.head.parts[name];
        const skinned = info.joint !== undefined;
        const mesh = new (skinned ? THREE.SkinnedMesh : THREE.Mesh)(models.geometry(name), materials[info.mat]);
        mesh.frustumCulled = false;
        parts.push(mesh);
        named[name] = mesh;
        if (skinned) {
          root.add(mesh);
          mesh.bind(skeleton, new THREE.Matrix4());
        } else if (info.bone === 'prop') prop.add(mesh);
        else if (info.bone === 'head') {
          if (info.pivot) { // веко вращается вокруг глаза
            const hinge = new THREE.Group();
            const at = V(...info.pivot);
            hinge.position.copy(at).sub(neck);
            mesh.position.copy(at).negate();
            hinge.add(mesh);
            head.add(hinge);
            parts.push(hinge);
            named[name] = hinge;
          } else {
            mesh.position.copy(neck).negate();
            head.add(mesh);
          }
        } else root.add(mesh);
      }
    }
    dress(look);

    // ---------- движения ----------
    const own = Math.random() * 100;
    let nextBlink = 0;
    let blink = -1;
    let nextBite = performance.now() + 4000 + Math.random() * 9000;
    let act = null; // {kind, start, length}
    let clap = null;
    let lean = 0;
    let open = 0;
    let talking = false;
    let lids = 0;
    let brows = 0;
    let rise = 0;
    let tilt = 0;
    const tmpQ = new THREE.Quaternion();
    const turn = new THREE.Quaternion();

    function reach(arm, target, ease) {
      const want = arm.m(target.at);
      const fingers = arm.m(target.fingers).normalize();
      const palm = arm.m(target.palm).normalize();
      if (arm.fresh) { arm.at.copy(want); arm.fingers.copy(fingers); arm.palm.copy(palm); arm.fresh = false; }
      arm.at.lerp(want, ease);
      arm.fingers.lerp(fingers, ease).normalize();
      arm.palm.lerp(palm, ease).normalize();
      // Локоть ищем по двум сторонам треугольника; он смотрит вниз и наружу.
      const from = arm.shoulder;
      const line = arm.at.clone().sub(from);
      const far = clamp(line.length(), 0.09, (rig.l1 + rig.l2) * 0.998);
      line.normalize();
      const along = (rig.l1 ** 2 - rig.l2 ** 2 + far ** 2) / (2 * far);
      const pole = V(arm.s * 0.75, -1, 0.35);
      pole.addScaledVector(line, -pole.dot(line)).normalize();
      const elbow = line.clone().multiplyScalar(along).addScaledVector(pole, Math.sqrt(Math.max(0, rig.l1 ** 2 - along ** 2)));
      const second = line.multiplyScalar(far).sub(elbow).normalize();
      arm.upper.quaternion.setFromUnitVectors(arm.dir, elbow.normalize());
      tmpQ.setFromUnitVectors(arm.dir, second);
      arm.fore.quaternion.copy(arm.upper.quaternion).invert().multiply(tmpQ);
      turn.copy(basis(arm.fingers, arm.palm)).multiply(arm.bind);
      arm.hand.quaternion.copy(tmpQ).invert().multiply(turn);
    }

    function update(now, dt, yaw, pitch) {
      const t = now / 1000 + own;
      let [right, left] = held === 0 ? [REST.hold, REST.hold] : held === 1 ? [REST.arm, REST.lap] : [REST.lap, REST.lap];
      let speed = 9;
      let wantOpen = 0;
      let wantLean = 0;
      let wantLids = 0;
      let nod = 0;
      let shake = 0;
      let no = 0;
      let wantBrows = 0;
      let wantRise = 0;
      let wantTilt = 0;
      if (clap && now > clap.until) clap = null;
      if (act && now > act.start + act.length) act = null;
      const k = act ? (now - act.start) / act.length : 0;

      if (clap) {
        const gap = 0.016 + 0.1 * Math.abs(Math.sin(clapBeat(clap, now) * Math.PI)) ** 0.8;
        right = left = { at: V(gap, 1.0, -0.27), fingers: V(-0.12, 0.75, -0.65), palm: V(-1, 0, 0) };
        speed = 30;
        wantOpen = 0.35;
        nod = Math.sin(clapBeat(clap, now) * Math.PI * 2) * 0.02;
      } else if (act?.kind === 'whistle') {
        right = { at: V(0.09, 1.2, -0.21), fingers: V(-0.75, 0.55, -0.1), palm: V(-0.2, 0.1, 1) };
        wantLean = 0.05;
      } else if (act?.kind === 'boo') { // одна ладонь рупором, другой отмахивается
        const w = wave(k * 3);
        right = { at: V(0.125, 1.22, -0.19), fingers: V(-0.1, 0.8, -0.75), palm: V(-1, 0.1, 0.35) };
        left = { at: V(0.24, 1.14 - 0.14 * w, -0.27 - 0.05 * w), fingers: V(0.05, 0.9 - 1.3 * w, -0.8), palm: V(0, -0.6, -1 + 0.6 * w) };
        speed = 13;
        wantOpen = k > 0.08 && k < 0.88 ? 0.55 : 0;
        wantLean = -0.1;
        wantBrows = -0.011;
        no = Math.sin(t * 7) * 0.09;
      } else if (act?.kind === 'shrug') { // плечи вверх, ладони в стороны
        right = left = { at: V(0.35, 0.98, -0.2), fingers: V(0.8, 0.12, -0.6), palm: V(-0.1, 1, 0.05) };
        wantOpen = 0.16;
        wantLean = 0.04;
        wantBrows = 0.016;
        wantRise = 0.028;
        wantTilt = 0.2;
        no = Math.sin(k * Math.PI * 4) * 0.07;
      } else if (act?.kind === 'flinch') { // прилетело попкорном
        right = left = { at: V(0.12, 1.3, -0.2), fingers: V(-0.35, 0.9, -0.1), palm: V(-0.25, 0.1, -1) };
        speed = 30;
        wantLids = 1;
        wantLean = 0.12;
        shake = Math.sin(t * 45) * 0.012;
      } else if (act?.kind === 'raise') { // «я готов»
        right = { at: V(0.27, 1.52, -0.08), fingers: V(0.05, 1, -0.05), palm: V(0, 0, -1) };
        speed = 12;
      } else if (act?.kind === 'popcorn') {
        const back = { at: V(0.27, 1.3, 0.1), fingers: V(0, 1, 0.35), palm: V(-0.2, 0.2, -1) };
        const out = { at: V(0.17, 1.3, -0.3), fingers: V(0, 0.45, -1), palm: V(0, -0.8, -0.6) };
        right = k < 0.42 ? back : out;
        speed = k < 0.42 ? 14 : 34;
        wantLean = k < 0.42 ? 0.1 : -0.14;
        wantOpen = 0.4;
      } else if (act?.kind === 'laugh') {
        wantOpen = 1;
        wantLean = 0.05;
        nod = Math.sin(t * 24) * 0.05;
        wantLids = 0.45;
      } else if (act?.kind === 'fear') {
        right = left = { at: V(0.17, 1.24, -0.07), fingers: V(0.05, 1, 0.05), palm: V(-1, 0, 0) };
        wantOpen = 1;
        shake = Math.sin(t * 60) * 0.012;
        wantLean = 0.08;
      } else if (act?.kind === 'sleep') {
        wantLids = 1;
        nod = -0.42 * Math.min(1, k * 5) * Math.min(1, (1 - k) * 8);
      } else if (act?.kind === 'bite') {
        const bucket = { at: V(0.055, 1.05, -0.17), fingers: V(-0.25, -1, -0.2), palm: V(-0.5, 0, 1) };
        const mouth = { at: V(0.055, 1.17, -0.17), fingers: V(-0.35, 0.9, 0.1), palm: V(-0.1, 0.1, 1) };
        right = k < 0.35 ? bucket : k < 0.72 ? mouth : right;
        speed = 8;
        if (k > 0.38 && k < 0.62) wantOpen = 0.6;
        if (k > 0.66) wantOpen = 0.12 * wave(k * 14);
      } else if (held === 0 && now > nextBite) {
        nextBite = now + 9000 + Math.random() * 16000;
        play('bite');
      }

      if (talking) wantOpen = Math.max(wantOpen, 0.18 + 0.42 * Math.abs(Math.sin(t * 11) * Math.sin(t * 4.3 + 1)));
      const ease = 1 - Math.exp(-dt * speed);
      reach(arms[0], right, ease);
      reach(arms[1], left, ease);
      const slow = 1 - Math.exp(-dt * 9);
      lean += (wantLean - lean) * slow;
      brows += (wantBrows - brows) * slow;
      rise += (wantRise - rise) * slow;
      tilt += (wantTilt - tilt) * slow;
      open += (wantOpen - open) * (1 - Math.exp(-dt * 18));
      const twist = clamp(yaw * 0.3, -0.45, 0.45);
      chest.rotation.set(lean + Math.sin(t * 1.5) * 0.008, twist, Math.sin(t * 0.37) * 0.012 + shake);
      const nodAll = clamp(pitch, -0.9, 0.8) - lean + nod + Math.sin(t * 0.8) * 0.012;
      head.rotation.set(nodAll, yaw - twist + shake * 2 + no, Math.sin(t * 0.43 + 1) * 0.025 + tilt, 'YXZ');
      head.position.y = neck.y - chestAt.y - rise; // плечи поднимаются — голова в них прячется
      named.brows.position.y = brows - neck.y;

      if (now > nextBlink) { nextBlink = now + 2200 + Math.random() * 4200; blink = now; }
      const b = clamp((now - blink) / 170, 0, 1);
      lids += (wantLids - lids) * slow;
      const shut = Math.max(lids, Math.sin(b * Math.PI));
      named.lidR.rotation.x = named.lidL.rotation.x = -1.2 * shut;
      named.mouth_open.visible = open > 0.12;
      named.mouth_smile.visible = !named.mouth_open.visible;
      if (named.mouth_open.visible) {
        // Рот открывается от своей середины.
        const s = 0.35 + 0.65 * open;
        named.mouth_open.scale.y = s;
        named.mouth_open.position.y = -neck.y + (1 - s) * (rig.eye[1] - 0.107);
      }
    }

    const LENGTH = { whistle: 1100, boo: 2000, shrug: 2400, flinch: 900, raise: 1800, popcorn: 750, laugh: 2600, fear: 2400, sleep: 4500, bite: 2600 };
    function play(kind, now = performance.now()) {
      if (kind === 'clap') {
        clap = clap && now < clap.until ? { ...clap, until: now + 2600 } : { start: now, until: now + 2600, rate: CLAP_RATE + (own % 1) * 0.7 };
        return clap;
      }
      act = { kind, start: now, length: LENGTH[kind] };
      return act;
    }

    return {
      root, head, dress, update, play,
      talk: (on) => { talking = on; },
      dispose() { for (const m of Object.values(materials)) m.dispose(); skeleton.dispose(); },
    };
  }
  return { make, setLite: (v) => { lite = v; }, kernel: models.geometry('kernel') };
}
