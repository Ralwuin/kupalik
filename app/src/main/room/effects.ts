// Odada kıpırdayan şeyler: ateş, közler, mum alevleri, saat.
import * as T from "three";

export interface Effect { object: T.Object3D; tick: (seconds: number) => void; dispose: () => void }

export const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return v; }`;

/** Ateş: arka arkaya üç alev perdesi, kameraya kendi ekseninde döner. Ocağın ağzı +x yönüne açılır; `open` ateşe her yandan bakılır. */
export function fire(at: T.Vector3, flare: { value: number }, open = false): Effect {
  const geo = (open ? new T.PlaneGeometry(1.0, 0.95).translate(0, 0.475, 0) : new T.PlaneGeometry(0.86, 0.68).translate(0, 0.34, 0));
  const time = { value: 0 };
  const group = new T.Group();
  const mats = [0, 1, 2].map((i) => new T.ShaderMaterial({
    uniforms: { uTime: time, uSeed: { value: i * 13.7 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv;
      vec4 o = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0); vec3 d = cameraPosition - o.xyz; float a = ${open ? "atan(d.x, d.z)" : "1.5708 + clamp(atan(d.x, d.z) - 1.5708, -0.6, 0.6)"};
      vec3 p = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), 1.0); gl_Position = projectionMatrix * viewMatrix * (o + vec4(p.x * cos(a), p.y, -p.x * sin(a), 0.0)); }`,
    fragmentShader: `uniform float uTime; uniform float uSeed; varying vec2 vUv; ${NOISE}
      void main() {
        vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
        float t = uTime * (1.15 + uSeed * 0.012);
        float wind = (fbm(vec2(p.x * 1.6 + uSeed, p.y * 1.5 - t)) - 0.47) * 1.1 * p.y;
        float tongues = fbm(vec2((p.x + wind) * 3.4 + uSeed, p.y * 2.1 - t * 1.7));
        float width = 1.0 - smoothstep(0.25, 1.0, abs(p.x + wind) + p.y * 0.35);
        float body = width * (0.42 + tongues * 1.15) - p.y * 1.02;
        float a = smoothstep(0.04, 0.42, body) * ${open ? "smoothstep(0.0, 0.24, vUv.y - 0.30 * p.x * p.x)" : "smoothstep(0.0, 0.07, vUv.y)"};
        float heat = clamp(body * 1.5, 0.0, 1.0);
        vec3 c = mix(vec3(0.85, 0.10, 0.01), vec3(1.0, 0.40, 0.06), smoothstep(0.05, 0.45, heat));
        c = mix(c, vec3(1.0, 0.78, 0.34), smoothstep(0.45, 0.95, heat));
        gl_FragColor = vec4(c * a * ${open ? "0.34" : "0.42"}, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
  }));
  mats.forEach((m, i) => {
    const q = new T.Mesh(geo, m);
    q.position.set(at.x + [0, 0.07, -0.05][i], at.y, at.z + [0, -0.14, 0.15][i]);
    q.scale.setScalar([1, 0.72, 0.8][i]);
    q.renderOrder = 2;
    group.add(q);
  });
  return { object: group, tick: (s) => { time.value = s; mats.forEach((_, i) => { const k = [1, 0.72, 0.8][i]; group.children[i].scale.set(k * (1 + flare.value * 0.12), k * (1 + flare.value * 0.42), k); }); }, dispose: () => { geo.dispose(); mats.forEach((m) => m.dispose()); } };
}

/** Konumu köşe programında hesaplanan nokta bulutu. */
export function points(n: number, seedOf: (i: number, k: number) => number, uniforms: Record<string, { value: unknown }>, vertex: string, fragment: string, additive = true): Effect {
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => seedOf(Math.floor(i / 3), i % 3)), 3));
  const time = { value: 0 };
  const mat = new T.ShaderMaterial({
    uniforms: { uTime: time, uHeight: { value: 800 }, ...uniforms },
    vertexShader: `uniform float uTime; uniform float uHeight; varying float vA; varying float vSeed; float size; ${vertex}`,
    fragmentShader: `uniform float uTime; varying float vA; varying float vSeed; ${fragment}`,
    transparent: true, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending,
  });
  const object = new T.Points(geo, mat);
  object.frustumCulled = false;
  object.renderOrder = 3;
  object.onBeforeRender = (r) => { mat.uniforms.uHeight.value = r.getDrawingBufferSize(new T.Vector2()).y; };
  return { object, tick: (s) => { time.value = s; }, dispose: () => { geo.dispose(); mat.dispose(); } };
}
/** Dünyadaki boyu ekrandaki noktaya çevirir. */
export const SIZED = "gl_PointSize = size * uHeight * projectionMatrix[1][1] * 0.5 / max(gl_Position.w, 0.01);";
const DOT = "float d = length(gl_PointCoord - 0.5) * 2.0;";
export const rand = (i: number, k: number) => { const x = Math.sin(i * 91.7 + k * 47.3 + 3.1) * 43758.5; return x - Math.floor(x); };

/** Sıradan közler; ateş karıştırılınca (`flare`) kıvılcım olup bacaya savrulur. */
export const embers = (at: T.Vector3, flare: { value: number }, rise = 0.62) => points(150, rand, { uAt: { value: at }, uFlare: flare }, `uniform vec3 uAt; uniform float uFlare;
  void main() { bool extra = fract(position.x * 13.0) > 0.17; float life = fract(uTime * (${rise > 1 ? "0.10" : "0.16"} + position.x * 0.2 + (extra ? 0.35 : 0.0)) + position.y); float a = position.z * 6.28;
    vec3 p = uAt + vec3((position.z - 0.5) * 0.2 + (extra ? life * 0.22 : 0.0), 0.04 + life * ${rise.toFixed(2)}, (position.x - 0.5) * (0.5 + (extra ? life * 0.5 : 0.0)) + sin(uTime * 2.0 + a) * 0.05 * life);
    vA = (1.0 - life) * smoothstep(0.0, 0.1, life) * (extra ? uFlare : 1.0); vSeed = position.y; size = 0.007;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); ${SIZED} }`,
  `void main() { ${DOT} gl_FragColor = vec4(vec3(1.0, 0.42, 0.10) * vA * (1.0 - smoothstep(0.2, 1.0, d)) * 1.3, 1.0); }`);

/** Kamp ateşinin dumanı: ağır ağır yükselip dağılır, dibi ateşten turuncu. */
export const smoke = (at: T.Vector3) => points(34, rand, { uAt: { value: at } }, `uniform vec3 uAt;
  void main() { float life = fract(uTime * (0.045 + 0.02 * position.x) + position.y);
    vec3 p = uAt + vec3((position.x - 0.5) * 0.25 + life * life * 0.9 + sin(uTime * 0.6 + position.z * 9.0) * 0.12 * life, 0.55 + life * 3.6, (position.z - 0.5) * 0.25 + life * 0.25);
    vA = smoothstep(0.0, 0.15, life) * (1.0 - life) * smoothstep(0.6, 2.0, distance(p, cameraPosition)); vSeed = life; size = 0.45 + 1.5 * life;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); ${SIZED} }`,
  `${NOISE} void main() { ${DOT} float n = fbm(gl_PointCoord * 3.0 + vSeed * 4.0); vec3 c = mix(vec3(0.10, 0.052, 0.024), vec3(0.014, 0.015, 0.017), smoothstep(0.0, 0.35, vSeed));
    gl_FragColor = vec4(c, vA * 0.20 * n * (1.0 - smoothstep(0.15, 1.0, d))); }`, false);

export const flames = (at: [number, number, number][]) => points(at.length, (i, k) => at[i][k], {}, `
  void main() { vSeed = position.x * 17.0 + position.z * 9.0; vA = 1.0; size = 0.075;
    gl_Position = projectionMatrix * viewMatrix * vec4(position + vec3(0.0, 0.021, 0.0), 1.0); ${SIZED} }`,
  `void main() { vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, -2.0); float w = sin(uTime * 7.0 + vSeed) * 0.5 + sin(uTime * 11.3 + vSeed * 2.0) * 0.5;
    float y = p.y + 0.62; p.x += w * 0.07 * max(y, 0.0);
    float r = 0.17 * sqrt(max(y * 3.0, 0.0)) * (1.0 - smoothstep(0.1, 1.15 + w * 0.08, y));
    float core = (1.0 - smoothstep(r * 0.25, max(r, 0.0001), abs(p.x))) * step(0.0, y) * step(0.001, r);
    vec3 c = mix(vec3(1.0, 0.45, 0.10), vec3(1.0, 0.85, 0.52), core) * core * 1.1 + vec3(1.0, 0.45, 0.14) * 0.05 * pow(max(0.0, 1.0 - length(p)), 2.0);
    gl_FragColor = vec4(c, 1.0); }`);

/** Ayaklı saat hep aynı gece saatini gösterir: dışarısı gibi. */
const NIGHT = [11, 40];
/** Ayaklı saatin kolları. */
export function clock(face: T.Vector3): Effect {
  const dark = new T.MeshBasicMaterial({ color: 0x050302 }), gilt = new T.MeshBasicMaterial({ color: 0x4a3317 });
  const geos: T.BufferGeometry[] = [];
  const object = new T.Group();
  object.position.copy(face);
  // Ucu incelen kol: ince sap, ortasında baklava, çevresinde ince pirinç kenar.
  const hand = (len: number, wide: number, z: number) => {
    const arm = new T.Group();
    for (const [e, mat] of [[0.0014, gilt], [0, dark]] as const) {
      const p = [[-0.003 - e, -0.03 - e], [0.003 + e, -0.03 - e], [0.0024 + e, len * 0.58], [wide + e, len * 0.7], [0, len + e * 2], [-wide - e, len * 0.7], [-0.0024 - e, len * 0.58]];
      const g = new T.ShapeGeometry(new T.Shape(p.map(([x, y]) => new T.Vector2(x, y))));
      geos.push(g);
      const m = new T.Mesh(g, mat);
      m.position.z = z - e;
      arm.add(m);
    }
    object.add(arm);
    return arm;
  };
  const hour = hand(0.098, 0.011, 0.004), minute = hand(0.146, 0.008, 0.008);
  minute.rotation.z = -(NIGHT[1] / 60) * 2 * Math.PI;
  hour.rotation.z = -((NIGHT[0] + NIGHT[1] / 60) / 12) * 2 * Math.PI;
  const cap = new T.CircleGeometry(0.0085, 24);
  geos.push(cap);
  const c = new T.Mesh(cap, gilt);
  c.position.z = 0.01;
  object.add(c);
  return {
    object,
    tick: () => {},
    dispose: () => { for (const g of geos) g.dispose(); dark.dispose(); gilt.dispose(); },
  };
}
