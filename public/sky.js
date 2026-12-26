// Небо за окнами и над площадкой: 1 — ночь с луной, 2 — космос с планетой, 3 — ночной город.
import * as THREE from 'three';

const FRAGMENT = `
  varying vec3 vDir; uniform float time, house;
  float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    vec2 e = vec2(1.0, 0.0);
    return mix(mix(mix(hash(i), hash(i + e.xyy), f.x), mix(hash(i + e.yxy), hash(i + e.xxy), f.x), f.y),
               mix(mix(hash(i + e.yyx), hash(i + e.xyx), f.x), mix(hash(i + e.yxx), hash(i + 1.0), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float s = 0.0, a = 0.5;
    #ifdef LITE
      for (int i = 0; i < 2; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; }
      return s * 1.3;
    #else
      for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; }
      return s;
    #endif
  }
  // Звёзды: сетка на гранях куба, в каждой клетке не больше одной.
  vec3 stars(vec3 d, float n, float rare) {
    vec3 a = abs(d); float face; vec2 g;
    if (a.x > a.y && a.x > a.z) { g = d.yz / a.x; face = d.x > 0.0 ? 1.0 : 2.0; }
    else if (a.y > a.z) { g = d.xz / a.y; face = d.y > 0.0 ? 3.0 : 4.0; }
    else { g = d.xy / a.z; face = d.z > 0.0 ? 5.0 : 6.0; }
    g *= n; vec2 id = floor(g); float r = hash(vec3(id, face * 17.0)), q = hash(vec3(id.yx, face * 31.0));
    vec2 f = fract(g) - 0.5 - (vec2(r, q) - 0.5) * 0.6;
    float px = max(length(fwidth(g)), 0.001);
    if (px > 1.5) px = 0.05; // шов между гранями
    float size = mix(0.03, 0.11, q * q * q * q);
    float on = smoothstep(size + px, size * 0.2, length(f)) * step(rare, r) * min(1.0, size / (px * 0.45));
    on *= 0.7 + 0.3 * sin(time * (0.7 + q * 2.0) + r * 50.0);
    return mix(vec3(0.7, 0.82, 1.0), vec3(1.0, 0.86, 0.68), q) * on * (0.5 + q);
  }
  vec3 night(vec3 d) {
    float h = max(d.y, 0.0);
    vec3 c = mix(vec3(0.055, 0.085, 0.16), vec3(0.006, 0.011, 0.034), pow(h, 0.45));
    vec3 axis = normalize(vec3(0.75, 0.35, 0.55));
    float band = exp(-pow(dot(d, axis) * 3.4, 2.0));
    float dust = fbm(d * 5.0);
    c += vec3(0.075, 0.08, 0.125) * band * smoothstep(0.3, 0.75, dust) * smoothstep(0.0, 0.3, h);
    c += (stars(d, 46.0, 0.86) + stars(d.zxy, 90.0, 0.8) * (0.25 + band)) * smoothstep(0.02, 0.25, h);
    vec3 m = normalize(vec3(-0.55, 0.60, -0.58));
    float near = dot(d, m), disc = smoothstep(0.99925, 0.9994, near);
    vec3 face = vec3(1.0, 0.95, 0.82) * (0.75 + 0.5 * fbm(d * 30.0 + 3.0));
    c = mix(c, face * 1.2, disc);
    c += vec3(0.4, 0.45, 0.6) * (pow(max(near, 0.0), 900.0) * 0.35 + pow(max(near, 0.0), 40.0) * 0.07) * (1.0 - disc);
    float cloud = smoothstep(0.5, 0.8, fbm(vec3(d.xz / (h + 0.25) * 1.3 + time * 0.004, 2.0)));
    return mix(c, vec3(0.05, 0.065, 0.11) + vec3(0.12, 0.13, 0.16) * pow(max(near, 0.0), 14.0), cloud * 0.5 * smoothstep(0.0, 0.2, h));
  }
  vec3 space(vec3 d) {
    float a = fbm(d * 2.2 + 4.0), b = fbm(d * 3.1 - 9.0);
    vec3 c = vec3(0.004, 0.005, 0.012);
    c += vec3(0.20, 0.06, 0.26) * pow(smoothstep(0.42, 0.85, a), 1.6) + vec3(0.02, 0.15, 0.22) * pow(smoothstep(0.42, 0.85, b), 1.6);
    c += stars(d, 40.0, 0.82) * 1.3 + stars(d.zxy, 85.0, 0.72) * 0.6;
    // Планета с кольцом: луч из центра в сферу.
    vec3 p = vec3(0.60, 0.60, -0.53) * 10.0; float R = 3.1;
    vec3 pole = normalize(vec3(-0.35, 0.86, 0.36)), sun = normalize(vec3(-0.75, 0.35, 0.55));
    float t = dot(d, p), q = dot(p, p) - t * t;
    float edge = sqrt(max(q, 0.0));
    c += vec3(0.25, 0.45, 0.9) * exp(-max(edge - R, 0.0) * 5.0) * step(0.0, t) * 0.35 * step(R, edge);
    float hit = 1e5;
    if (t > 0.0 && q < R * R) {
      hit = t - sqrt(R * R - q);
      vec3 n = (d * hit - p) / R;
      float lat = dot(n, pole);
      float s = fbm(vec3(lat * 9.0, lat * 2.0, 1.0) + fbm(n * 3.0 + vec3(time * 0.004, 0.0, 0.0)) * 1.1);
      vec3 body = mix(vec3(0.55, 0.30, 0.17), vec3(0.95, 0.78, 0.55), smoothstep(0.25, 0.7, s));
      body = mix(body, vec3(0.35, 0.45, 0.65), smoothstep(0.55, 0.95, abs(lat)));
      float day = max(dot(n, sun), 0.0), rim = pow(1.0 - max(dot(n, -d), 0.0), 3.0);
      vec3 lit = body * (day * 0.95 + 0.012) + vec3(0.3, 0.55, 1.0) * rim * (day * 0.7 + 0.04);
      c = mix(c, lit, smoothstep(R, R - 0.03, edge));
    }
    float k = dot(p, pole) / dot(d, pole);
    if (k > 0.0 && k < hit) {
      vec3 w = d * k - p; float r = length(w) / R;
      float ring = smoothstep(1.32, 1.36, r) * smoothstep(2.15, 2.1, r) * (0.45 + 0.55 * noise(vec3(r * 34.0, 0.0, 0.0))) * (1.0 - 0.8 * smoothstep(0.03, 0.0, abs(r - 1.78)));
      float along = dot(w, sun); float shade = along < 0.0 && length(w - sun * along) < R ? 0.08 : 1.0;
      c = mix(c, vec3(0.85, 0.74, 0.58) * 0.62 * shade, ring * 0.75);
    }
    return c;
  }
  vec3 city(vec3 d) {
    vec3 c = mix(vec3(0.16, 0.085, 0.075), vec3(0.010, 0.014, 0.036), smoothstep(-0.05, 0.5, d.y));
    c += stars(d, 40.0, 0.86) * smoothstep(0.25, 0.6, d.y) * 0.6;
    float az = atan(d.z, -d.x), up = d.y / length(d.xz);
    for (int i = 0; i < 3; i++) { // три ряда домов, дальние бледнее
      float z = float(i), n = 9.0 + (2.0 - z) * 7.0, id = floor(az * n + z * 3.7), f = fract(az * n + z * 3.7);
      float r = hash(vec3(id, z, 5.0)), top = mix(0.10, 0.36, r * r) - z * 0.11 + 0.10;
      float wide = 0.44 - 0.1 * hash(vec3(id, z, 9.0));
      float in_ = step(abs(f - 0.5), wide) * step(up, top);
      vec2 g = vec2(f * 11.0, up * n * 7.0); vec2 cell = floor(g), q = abs(fract(g) - 0.5);
      float lit = step(0.6, hash(vec3(cell + id * 13.0, z))) * step(q.x, 0.27) * step(q.y, 0.3) * step(abs(f - 0.5), wide - 0.04) * step(up, top - 0.015);
      vec3 wall = mix(vec3(0.050, 0.038, 0.055), vec3(0.010, 0.011, 0.019), z * 0.5);
      vec3 window = mix(vec3(1.0, 0.68, 0.32), vec3(0.65, 0.8, 1.0), step(0.86, hash(vec3(cell.yx, id)))) * (0.25 + 0.65 * hash(vec3(cell, id))) * (0.4 + z * 0.3);
      c = mix(c, wall + window * lit, in_);
    }
    return c;
  }
  void main() {
    vec3 d = normalize(vDir);
    vec3 c = KIND(d) * mix(DIM, 1.0, house);
    c += (hash(vec3(gl_FragCoord.xy, fract(time) * 91.0)) - 0.5) / 255.0 * (0.15 + sqrt(max(c, 0.0)));
    gl_FragColor = vec4(max(c, 0.0), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function makeSky(kind, { time, house }, lite) {
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(30, 4), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    defines: { KIND: ['', 'night', 'space', 'city'][kind], DIM: ['', '0.45', '0.25', '0.4'][kind], ...(lite && { LITE: 1 }) },
    uniforms: { time, house },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }',
    fragmentShader: FRAGMENT,
  }));
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh };
}
