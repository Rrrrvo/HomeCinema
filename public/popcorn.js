// Попкорн, который зрители кидают в экран: летит, отскакивает и остаётся лежать на полу.
import * as THREE from 'three';

const MAX = 260;
const LIVE = 45; // секунд лежит на полу

export function createPopcorn(scene, geometry, { screen, floor }) {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color: '#fff3d0', roughness: 0.9, vertexColors: true }), MAX);
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  let bits = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const G = 7;

  // Одно и то же число у всех зрителей даёт одинаковый бросок.
  function random(seed) {
    let a = (seed >>> 0) || 1;
    return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // Бросок в соседа: он попадает в голову, а часть там и остаётся.
  function tossAt(from, seed, { point, head }) {
    const r = random(seed);
    for (let i = 0; i < 11; i++) {
      const to = point.clone().add(new THREE.Vector3((r() - 0.5) * 0.34, (r() - 0.3) * 0.34, (r() - 0.5) * 0.2));
      const time = 0.42 + r() * 0.2 + from.distanceTo(point) * 0.045;
      const v = to.sub(from).divideScalar(time);
      v.y += (G * time) / 2;
      bits.push({
        p: from.clone(), v, spin: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(18), turn: new THREE.Euler(r() * 6, r() * 6, 0),
        age: 0, still: false, size: 0.85 + r() * 0.6, kick: r(), hit: time,
        ride: head && i % 3 === 0 ? { head, at: new THREE.Vector3((r() - 0.5) * 0.2, 0.4 + r() * 0.03, (r() - 0.5) * 0.2), drop: 14 + r() * 12 } : null,
      });
    }
    if (bits.length > MAX) bits = bits.slice(-MAX);
  }

  function toss(from, seed) {
    const r = random(seed);
    const aim = new THREE.Vector3((r() - 0.5) * screen.w * 0.8, screen.y + (r() - 0.45) * screen.h * 0.7, screen.z);
    for (let i = 0; i < 11; i++) {
      const to = aim.clone().add(new THREE.Vector3((r() - 0.5) * 2.6, (r() - 0.5) * 2, 0));
      const time = 0.85 + r() * 0.35 + from.distanceTo(aim) * 0.03;
      const v = to.sub(from).divideScalar(time);
      v.y += (G * time) / 2;
      bits.push({ p: from.clone(), v, spin: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(18), turn: new THREE.Euler(r() * 6, r() * 6, 0), age: 0, still: false, size: 0.85 + r() * 0.6, kick: r() });
    }
    if (bits.length > MAX) bits = bits.slice(-MAX);
  }

  function update(dt) {
    if (!bits.length) { mesh.count = 0; return; }
    bits = bits.filter((b) => b.age < LIVE);
    for (const b of bits) {
      b.age += dt;
      if (b.still) continue;
      if (b.hit && b.age >= b.hit) { // долетел до головы
        if (b.ride && b.age < b.ride.drop && b.ride.head.parent) {
          b.p.copy(b.ride.at);
          b.ride.head.localToWorld(b.p);
          continue;
        }
        if (b.ride) b.v.set((b.kick - 0.5) * 0.6, 0.2, -0.3);
        else b.v.set(-b.v.x * 0.2 + (b.kick - 0.5), 0.6 + b.kick * 0.7, -b.v.z * 0.2 - 0.2);
        b.hit = 0;
      }
      b.v.y -= G * dt;
      b.p.addScaledVector(b.v, dt);
      b.turn.x += b.spin.x * dt; b.turn.y += b.spin.y * dt; b.turn.z += b.spin.z * dt;
      if (b.p.z < screen.z + 0.05 && b.v.z < 0) { // шлёпнулся об экран
        b.p.z = screen.z + 0.05;
        b.v.set(b.v.x * 0.15, b.v.y * 0.15 + 0.3, 0.5 + b.kick * 1.1);
      }
      const ground = floor(b.p.z) + 0.025;
      if (b.p.y < ground && b.v.y < 0) {
        b.p.y = ground;
        b.v.multiplyScalar(0.35);
        b.v.y = Math.abs(b.v.y) > 0.25 ? -b.v.y * 0.9 : 0;
        b.spin.multiplyScalar(0.4);
        if (b.v.length() < 0.25) b.still = true;
      }
    }
    mesh.count = bits.length;
    bits.forEach((b, i) => mesh.setMatrixAt(i, m.compose(b.p, q.setFromEuler(b.turn), s.setScalar(b.size * Math.min(1, (LIVE - b.age) / 1.5)))));
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { toss, tossAt, update };
}
