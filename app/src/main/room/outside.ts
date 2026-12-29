// Camın ardındaki yağmurlu akşam: kapalı gök, ıslak orman, yağmur ve camdaki damlalar.
import * as T from "three";
import tree from "./assets/cam.webp";
import meta from "./assets/cabin.json";
import { NOISE, points, rand, SIZED, type Effect } from "./effects";

const [W, H] = meta.wall;
const EAVE = meta.slope[2];
/** Evin ön camı. */
const GLASS = 7.5;
const SKY = `vec3 sky(float y) { return mix(vec3(0.085, 0.122, 0.168), vec3(0.033, 0.053, 0.088), clamp(y / 0.7, 0.0, 1.0)); }
  const vec3 MIST = vec3(0.050, 0.071, 0.097);
  vec3 misty(vec3 c, float far) { return mix(MIST, c, exp(-max(far - 7.0, 0.0) * 0.021)); }`;
/** Fenerlerin ve camdan taşan ev ışığının ıslak ormana vurması. */
const LAMPS = [[0, 2.6, 8.6, 70], ...meta.lamps].map((l) => new T.Vector4(l[0], l[1], l[2], l[3] * 0.0253));

/** Zemin, eğrelti, taş: pişmez, burada aydınlanır. `lift`: ışığın içinden geçtiği ince yaprak. */
export function forest(map: T.Texture, leaf: boolean): T.ShaderMaterial {
  return new T.ShaderMaterial({
    uniforms: { uMap: { value: map }, uLamps: { value: LAMPS } }, vertexColors: true, side: leaf ? T.DoubleSide : T.FrontSide,
    vertexShader: `varying vec3 vN; varying vec3 vP; varying vec3 vC; varying vec2 vUv;
      void main() {
        #ifdef USE_INSTANCING
          mat4 w = modelMatrix * instanceMatrix;
        #else
          mat4 w = modelMatrix;
        #endif
        vec4 p = w * vec4(position, 1.0); vN = mat3(w) * normal; vP = p.xyz; vC = color.rgb; vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec4 uLamps[${LAMPS.length}]; varying vec3 vN; varying vec3 vP; varying vec3 vC; varying vec2 vUv; ${SKY}
      void main() {
        vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
        vec3 l = vec3(0.05, 0.072, 0.10) * (0.55 + 0.45 * n.y);
        for (int i = 0; i < ${LAMPS.length}; i++) {
          vec3 d = uLamps[i].xyz - vP; float q = dot(d, d) + 0.05;
          l += vec3(1.0, 0.71, 0.46) * uLamps[i].w * ${leaf ? "(0.35 + 0.5 * abs(dot(n, d / sqrt(q))))" : "max(dot(n, d / sqrt(q)), 0.0)"} / q;
        }
        gl_FragColor = vec4(misty(texture2D(uMap, vUv).rgb * vC * l, length(vP - cameraPosition)), 1.0); }`,
  });
}

/** Gerçek çam modelinin iki yandan çekilmiş resmi; hep kameraya döner. Boylar art/cabin/trees.py'den. */
export async function pines(loader: T.TextureLoader, anisotropy: number): Promise<Effect> {
  const map = await loader.loadAsync(tree);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = anisotropy;
  const TALL = [10.62, 8.46, 8.54];
  // Arkadaki önce çizilir: yarı saydam yaprak uçları doğru karışır.
  const at = [...meta.trees].sort((a, b) => Math.hypot(b[1], b[3] - 5) - Math.hypot(a[1], a[3] - 5));
  const geo = new T.InstancedBufferGeometry();
  const quad = new T.PlaneGeometry(0.5, 1).translate(0, 0.5, 0);
  geo.index = quad.index;
  geo.setAttribute("position", quad.attributes.position);
  geo.setAttribute("uv", quad.attributes.uv);
  geo.instanceCount = at.length;
  geo.setAttribute("aAt", new T.InstancedBufferAttribute(Float32Array.from(at.flatMap(([k, x, y, z, s]) => [x, y, z, s * TALL[k]])), 4));
  geo.setAttribute("aCell", new T.InstancedBufferAttribute(Float32Array.from(at.flatMap(([k, , , , , v]) => [k * 2 + (v % 2), v % 3 ? 1 : -1])), 2));
  const time = { value: 0 };
  const mat = new T.ShaderMaterial({
    uniforms: { uMap: { value: map }, uTime: time, uLamps: { value: LAMPS } }, transparent: true,
    vertexShader: `attribute vec4 aAt; attribute vec2 aCell; uniform float uTime; varying vec2 vUv; varying vec3 vP; varying float vTall;
      void main() { vec3 d = cameraPosition - aAt.xyz; vec2 r = normalize(vec2(d.z, -d.x));
        float bend = sin(uTime * 0.55 + aAt.x) * 0.011 * uv.y * uv.y; vTall = uv.y;
        vP = aAt.xyz + vec3(r.x * position.x, position.y, r.y * position.x) * aAt.w + vec3(bend * aAt.w, 0.0, 0.0);
        float u = 0.5 + (uv.x - 0.5) * aCell.y; vUv = vec2((aCell.x + clamp(u, 0.004, 0.996)) / 6.0, uv.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec4 uLamps[${LAMPS.length}]; varying vec2 vUv; varying vec3 vP; varying float vTall; ${SKY}
      void main() {
        vec4 t = texture2D(uMap, vUv); if (t.a < 0.12) discard;
        vec3 l = vec3(0.085, 0.12, 0.16) * (0.45 + 0.75 * vTall);
        for (int i = 0; i < ${LAMPS.length}; i++) { vec3 d = uLamps[i].xyz - vP; l += vec3(1.0, 0.71, 0.46) * uLamps[i].w * 0.6 / (dot(d, d) + 0.5); }
        gl_FragColor = vec4(misty(t.rgb * l, length(vP - cameraPosition)), smoothstep(0.12, 0.6, t.a)); }`,
  });
  const object = new T.Mesh(geo, mat);
  object.frustumCulled = false;
  return { object, tick: (s) => { time.value = s; }, dispose: () => { geo.dispose(); quad.dispose(); mat.dispose(); map.dispose(); } };
}

/** Alçak, ağır ağır kayan yağmur bulutu. */
export function sky(): Effect {
  const geo = new T.SphereGeometry(110, 32, 20);
  const time = { value: 0 };
  const mat = new T.ShaderMaterial({
    uniforms: { uTime: time }, side: T.BackSide, depthWrite: false,
    vertexShader: "varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform float uTime; varying vec3 vD; ${NOISE} ${SKY}
      void main() {
        vec3 d = normalize(vD); float up = max(d.y, 0.0);
        vec2 q = d.xz / (up + 0.22) * 1.3 + vec2(uTime * 0.006, uTime * 0.003);
        float cloud = fbm(q + fbm(q * 1.7) * 0.8);
        vec3 c = sky(d.y) * (0.72 + 0.56 * cloud);
        gl_FragColor = vec4(mix(MIST, c, smoothstep(-0.02, 0.22, d.y)), 1.0); }`,
  });
  const object = new T.Mesh(geo, mat);
  object.renderOrder = -1;
  return { object, tick: (s) => { time.value = s; }, dispose: () => { geo.dispose(); mat.dispose(); } };
}

/** Çatının altında mı: oraya yağmur düşmez. */
const DRY = `bool dry(vec3 p) { return abs(p.x) < ${W.toFixed(2)} * (1.0 - p.y / ${H.toFixed(2)}) + 0.2 && abs(p.z) < ${(EAVE + 0.05).toFixed(2)}; }`;

/** Yağmur çizgileri. */
export function rain(): Effect {
  const N = 5200;
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(Float32Array.from({ length: N * 6 }, (_, i) => rand(Math.floor(i / 6), i % 3)), 3));
  geo.setAttribute("aEnd", new T.BufferAttribute(Float32Array.from({ length: N * 2 }, (_, i) => i % 2), 1));
  const time = { value: 0 };
  const mat = new T.ShaderMaterial({
    uniforms: { uTime: time }, transparent: true, depthWrite: false,
    vertexShader: `attribute float aEnd; uniform float uTime; varying float vA; ${DRY}
      void main() { float v = 8.0 + 2.5 * fract(position.x * 31.0);
        vec3 p = vec3((position.x - 0.5) * 30.0, 13.0 - mod(position.y * 14.0 + uTime * v, 14.0), -9.0 + position.z * 37.0);
        bool gone = dry(p) || (abs(p.x) < 6.4 && abs(p.z - 10.7) < 3.3 && p.y < -0.05);
        p += vec3(0.05, 1.0, 0.02) * aEnd * (0.22 + 0.2 * fract(position.z * 17.0));
        vA = gone ? 0.0 : (1.0 - 0.7 * aEnd) * 0.24 * smoothstep(0.8, 3.0, distance(p, cameraPosition));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); if (gone) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: "varying float vA; void main() { gl_FragColor = vec4(vec3(0.14, 0.18, 0.23), vA); }",
  });
  const object = new T.LineSegments(geo, mat);
  object.frustumCulled = false;
  object.renderOrder = 3;
  return { object, tick: (s) => { time.value = s; }, dispose: () => { geo.dispose(); mat.dispose(); } };
}

/** Verandaya düşen damlaların sıçraması. */
export const splashes = () => points(420, rand, {}, `${DRY}
  void main() { float turn = uTime * (1.5 + position.y) + position.z * 9.0; float life = fract(turn); float n = floor(turn);
    vec3 p = vec3((fract(position.x * 7.3 + n * 0.377) - 0.5) * 12.0, -0.03, 7.7 + fract(position.z * 5.1 + n * 0.619) * 6.2);
    vA = dry(p) ? 0.0 : 1.0 - life; vSeed = life; size = 0.02 + 0.10 * life;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); ${SIZED} }`,
  "void main() { vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, 5.0); float d = length(p); gl_FragColor = vec4(vec3(0.16, 0.20, 0.25), vA * 0.4 * (1.0 - smoothstep(0.1, 0.35, abs(d - 0.75)))); }", false);

/** Ön cam: üstünde duran ve arada bir aşağı süzülen damlalar. Kapı aralığı boştur. */
export function wetGlass(): Effect {
  const time = { value: 0 };
  const mat = new T.ShaderMaterial({
    uniforms: { uTime: time }, transparent: true, depthWrite: false, side: T.DoubleSide,
    vertexShader: "varying vec2 vP; varying vec3 vW; void main() { vP = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform float uTime; varying vec2 vP; varying vec3 vW; ${NOISE}
      // xy: damlanın içinde nerede, z: ne kadar belirgin
      vec3 still(vec2 p, float n, float keep) {
        vec2 g = p * n, id = floor(g); float h = hash(id), k = hash(id + 5.1);
        vec2 o = (fract(g) - 0.5 - (vec2(hash(id + 1.7), hash(id + 3.3)) - 0.5) * 0.5) / (0.10 + 0.22 * h * h);
        float life = fract(uTime * 0.02 * (0.5 + k) + k * 7.0);
        return vec3(o, step(k, keep) * (1.0 - smoothstep(0.7, 1.0, length(o))) * smoothstep(0.0, 0.05, life) * (1.0 - smoothstep(0.9, 1.0, life)));
      }
      vec3 slide(vec2 p) {
        float c = floor(p.x / 0.11), h = hash(vec2(c, 2.0)); float x = fract(p.x / 0.11) - 0.5;
        float y = p.y / 1.6 + h * 9.0 + uTime * (0.035 + 0.05 * h); float cell = floor(y), f = fract(y);
        float k = hash(vec2(c, cell)); if (k > 0.5) return vec3(0.0);
        float path = (k - 0.25) * 1.2 + sin(p.y * 17.0 + h * 30.0) * 0.07;
        vec2 o = vec2((x - path) / 0.085, (f - 0.12) * 1.6 / 0.0135); if (o.y > 0.0) o.y *= 0.65;
        float head = (1.0 - smoothstep(0.75, 1.0, length(o)));
        vec2 q = vec2((x - path) / 0.05, (fract(p.y * 34.0) - 0.5) / 0.3);
        float trail = step(0.13, f) * (1.0 - smoothstep(0.13, 0.75, f)) * (1.0 - smoothstep(0.6, 1.0, length(q))) * step(hash(vec2(floor(p.y * 34.0), c)), 0.6);
        return head > trail ? vec3(o, head) : vec3(q, trail);
      }
      void main() {
        vec3 a = slide(vP), b = still(vP, 15.0, 0.32), c = still(vP + 3.7, 38.0, 0.34);
        vec3 d = a.z > max(b.z, c.z) ? a : b.z > c.z ? b : c;
        // Uzaktan tek tek seçilmez, camın hafif buğusu kalır.
        float far = length(vW - cameraPosition); float near = (1.0 - smoothstep(2.0, 9.0, far));
        // Damla mercek gibidir: gök altında, yer üstünde görünür.
        vec3 lens = mix(vec3(0.008, 0.012, 0.016), vec3(0.085, 0.115, 0.15), (1.0 - smoothstep(-0.9, 0.4, d.y))) + vec3(0.10, 0.12, 0.14) * (1.0 - smoothstep(0.1, 0.35, length(d.xy - vec2(-0.35, 0.4))));
        float mist = 0.025 + 0.05 * fbm(vP * 2.3) * (1.0 - smoothstep(0.0, 3.0, vP.y));
        float s = d.z * near * 0.8;
        gl_FragColor = vec4(mix(vec3(0.06, 0.08, 0.105), lens, s / (s + mist)), max(s, mist)); }`,
  });
  const at = (y: number) => (W - 0.1) * (1 - y / H);
  const door = 0.62, sill = 2.55;
  const flat = (...rings: number[][][]) => {
    const p: number[] = [], uv: number[] = [];
    for (const r of rings) for (let i = 1; i + 1 < r.length; i++) for (const v of [r[0], r[i], r[i + 1]]) { p.push(v[0], v[1], v[2]); uv.push(v[3] ?? v[0], v[1]); }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    return g;
  };
  const z = GLASS;
  const geo = flat(
    [[-at(0), 0, z], [-door, 0, z], [-door, sill, z], [-at(sill), sill, z]], [[door, 0, z], [at(0), 0, z], [at(sill), sill, z], [door, sill, z]], [[-at(sill), sill, z], [at(sill), sill, z], [0, H - 0.2, z]],
    // Açık duran kapı kanadı.
    [[0.6, 0.1, 7.54, 20], [1.12, 0.1, 8.58, 21.16], [1.12, 2.4, 8.58, 21.16], [0.6, 2.4, 7.54, 20]],
  );
  const object = new T.Mesh(geo, mat);
  object.renderOrder = 4;
  return { object, tick: (s) => { time.value = s; }, dispose: () => { geo.dispose(); mat.dispose(); } };
}
