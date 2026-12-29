// Camın ardındaki yağmurlu gece: kara gök, ıslak orman, ateşin ışığında görünen yağmur ve camdaki damlalar.
import * as T from "three";
import tree from "./assets/cam.webp";
import meta from "./assets/cabin.json";
import { NOISE, points, rand, SIZED, type Effect } from "./effects";

const [W, H] = meta.wall;
const EAVE = meta.slope[2];
/** Evin ön camı. */
const GLASS = 7.5;
const SKY = `vec3 sky(float y) { return mix(vec3(0.0155, 0.0175, 0.0205), vec3(0.0062, 0.0074, 0.0098), clamp(y / 0.7, 0.0, 1.0)); }
  const vec3 MIST = vec3(0.0088, 0.0098, 0.0115);
  vec3 misty(vec3 c, float far) { return mix(MIST, c, exp(-max(far - 7.0, 0.0) * 0.021)); }`;
/** Pişmiş ışıkla aynı parlaklığı veren çarpan: watt → ışık. */
export const WATT = 0.0253;
/** Kamp ateşinin, dış fenerlerin ve camdan taşan ev ışığının ıslak ormana vurması. İlki kamp ateşidir, titrer. */
const outer = meta.lamps.filter((l) => l[2] > 7).sort((a, b) => b[3] - a[3]);
const CAMPFIRE = outer[0][3] * WATT;
const LAMPS = [...outer, [0, 2.6, 8.6, 70]].map((l) => new T.Vector4(l[0], l[1], l[2], l[3] * WATT));
/** Kamp ateşinin o anki parlaklığı (1: durgun). */
export const blaze = (k: number) => { LAMPS[0].w = CAMPFIRE * k; };
/** Havadaki suya vuran ışık: gece yağmur ancak ışığın önünden geçerken seçilir. */
const LIT = `uniform vec4 uLamps[${LAMPS.length}];
  vec3 lit(vec3 p) { vec3 l = vec3(0.012, 0.0135, 0.016);
    for (int i = 0; i < ${LAMPS.length}; i++) { vec3 d = uLamps[i].xyz - p; l += vec3(1.0, 0.70, 0.45) * uLamps[i].w * 0.11 / (dot(d, d) + 0.7); }
    // Ateşin dibindeki taş ve kül bembeyaz yanmasın.
    return l / (1.0 + 2.4 * l.r); }`;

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
        vec3 l = vec3(0.0115, 0.0130, 0.0155) * (0.55 + 0.45 * n.y);
        for (int i = 0; i < ${LAMPS.length}; i++) {
          vec3 d = uLamps[i].xyz - vP; float q = dot(d, d) + 0.05;
          l += vec3(1.0, 0.71, 0.46) * uLamps[i].w * ${leaf ? "(0.35 + 0.5 * abs(dot(n, d / sqrt(q))))" : "max(dot(n, d / sqrt(q)), 0.0)"} / q;
        }
        // Ateşin dibindeki taş patlamasın.
        l /= 1.0 + 0.8 * max(l.r, max(l.g, l.b));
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
        vec3 l = vec3(0.0145, 0.0165, 0.0195) * (0.45 + 0.75 * vTall);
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

/** Yağmur çizgileri: ince, soluk, hafif rüzgârlı; ışığın yakınında belirir. */
export function rain(): Effect {
  const N = 4200;
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(Float32Array.from({ length: N * 6 }, (_, i) => rand(Math.floor(i / 6), i % 3)), 3));
  geo.setAttribute("aEnd", new T.BufferAttribute(Float32Array.from({ length: N * 2 }, (_, i) => i % 2), 1));
  const time = { value: 0 };
  const mat = new T.ShaderMaterial({
    uniforms: { uTime: time, uLamps: { value: LAMPS } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: `attribute float aEnd; uniform float uTime; varying vec3 vC; ${DRY} ${LIT}
      void main() { float v = 7.5 + 2.0 * fract(position.x * 31.0);
        vec3 p = vec3((position.x - 0.5) * 30.0, 13.0 - mod(position.y * 14.0 + uTime * v, 14.0), -9.0 + position.z * 37.0);
        p.x += p.y * 0.05;
        bool gone = dry(p) || (abs(p.x) < 6.4 && p.z > 7.4 && p.z < 14.0 && p.y < -0.05);
        vec3 light = lit(p);
        p += vec3(0.05, 1.0, 0.01) * aEnd * (0.16 + 0.16 * fract(position.z * 17.0));
        float far = distance(p, cameraPosition);
        // Damla ince: uzakta kaybolur, burnun dibindeki ise bulanıktır.
        vC = gone ? vec3(0.0) : light * 0.36 * (1.0 - 0.75 * aEnd) * smoothstep(1.5, 5.0, far) * (1.0 - 0.7 * smoothstep(7.0, 20.0, far));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); if (gone) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: "varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }",
  });
  const object = new T.LineSegments(geo, mat);
  object.frustumCulled = false;
  object.renderOrder = 3;
  return { object, tick: (s) => { time.value = s; }, dispose: () => { geo.dispose(); mat.dispose(); } };
}

/** Verandaya düşen damlaların sıçraması. */
export const splashes = () => points(420, rand, { uLamps: { value: LAMPS } }, `${DRY} ${LIT} varying vec3 vC;
  void main() { float turn = uTime * (1.5 + position.y) + position.z * 9.0; float life = fract(turn); float n = floor(turn);
    vec3 p = vec3((fract(position.x * 7.3 + n * 0.377) - 0.5) * 12.0, -0.03, 7.7 + fract(position.z * 5.1 + n * 0.619) * 6.2);
    vA = dry(p) ? 0.0 : 1.0 - life; vSeed = life; size = 0.012 + 0.07 * life; vC = lit(p);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); ${SIZED} }`,
  "varying vec3 vC; void main() { vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, 5.0); float d = length(p); gl_FragColor = vec4(vC * vA * 0.28 * (1.0 - smoothstep(0.1, 0.35, abs(d - 0.75))), 1.0); }");

/** Ön cam. Geceleyin cam iki şeyle belli olur: içerinin silik yansıması ve ışığı kıran küçük damlalar. İkisi de `look`un çektiği çevre görüntüsünden okunur. */
export function wetGlass(): Effect & { look: (r: T.WebGLRenderer, scene: T.Scene) => void } {
  const time = { value: 0 };
  const around = new T.WebGLCubeRenderTarget(256, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
  const eye = new T.Vector3(0, 1.7, GLASS);
  const mat = new T.ShaderMaterial({
    uniforms: { uTime: time, uAround: { value: around.texture }, uEye: { value: eye } }, transparent: true, depthWrite: false, side: T.DoubleSide,
    vertexShader: "varying vec2 vP; varying vec3 vW; void main() { vP = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform float uTime; uniform samplerCube uAround; uniform vec3 uEye; varying vec2 vP; varying vec3 vW; ${NOISE}
      // xy: damlanın içinde nerede, z: ne kadar belirgin. n: metrede kaç göz.
      vec3 still(vec2 p, float n, float keep) {
        vec2 g = p * n, id = floor(g); float h = hash(id), k = hash(id + 5.1);
        float wide = 0.13 + 0.22 * h * h;
        vec2 o = (fract(g) - 0.5 - (vec2(hash(id + 1.7), hash(id + 3.3)) - 0.5) * 0.55) / wide;
        o.x += 0.25 * sin(o.y * 2.0 + h * 40.0); o.y *= 0.86;
        float life = fract(uTime * 0.012 * (0.5 + k) + k * 7.0);
        return vec3(o, step(k, keep) * (1.0 - smoothstep(0.75, 1.0, length(o))) * smoothstep(0.0, 0.03, life) * (1.0 - smoothstep(0.93, 1.0, life)));
      }
      // Arada bir süzülen damla ve ardında bıraktığı ince ıslak iz.
      vec4 slide(vec2 p) {
        const float W = 0.16; float c = floor(p.x / W), h = hash(vec2(c, 2.0));
        float y = p.y / 2.2 + h * 9.0 + uTime * (0.016 + 0.03 * h) + 0.02 * sin(uTime * 0.7 + h * 20.0); float cell = floor(y), f = fract(y);
        float k = hash(vec2(c, cell)); if (k > 0.34) return vec4(0.0);
        float path = ((k / 0.34 - 0.5) * 0.7 + (noise(vec2(p.y * 5.0, h * 50.0)) - 0.5) * 0.16) * W;
        float x = p.x - (c + 0.5) * W - path;
        vec2 o = vec2(x / 0.0032, (f - 0.1) * 2.2 / 0.0046); if (o.y > 0.0) o.y *= 0.55;
        float head = 1.0 - smoothstep(0.75, 1.0, length(o));
        float tail = step(0.1, f) * (1.0 - smoothstep(0.1, 0.5, f));
        vec2 q = vec2(x / 0.0017, (fract(p.y * 90.0) - 0.5) / 0.3); float bead = tail * (1.0 - smoothstep(0.6, 1.0, length(q))) * step(hash(vec2(floor(p.y * 90.0), c)), 0.4);
        float film = tail * (1.0 - smoothstep(0.0012, 0.0028, abs(x)));
        return head > bead ? vec4(o, head, film) : vec4(q, bead, film);
      }
      void main() {
        vec3 view = normalize(vW - cameraPosition); float far = length(vW - cameraPosition);
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW))); if (dot(n, view) > 0.0) n = -n;
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), n));
        // Saçak camı korur: damlalar aşağıda ve kenarlarda bollaşır, yer yer kümelenir.
        float wet = smoothstep(0.42, 0.62, fbm(vP * 1.1 + 3.0)) * (0.35 + 0.65 * (1.0 - smoothstep(0.4, 3.6, vP.y)));
        vec4 a = slide(vP); vec3 b = still(vP, 70.0, 0.30 * wet), c = still(vP + 3.7, 170.0, 0.42 * wet);
        vec3 d = a.z > max(b.z, c.z) ? a.xyz : b.z > c.z ? b : c;
        // Uzaktan leke gibi durmasın: damlalar ancak cama yaklaşınca seçilir.
        float drop = d.z * 0.62 * (1.0 - smoothstep(0.9, 2.6, far));
        // Yansıma: odanın camdaki silik ikizi, bakış yatıklaştıkça belirginleşir. Yeri kabaca düzeltilir.
        vec3 r = reflect(view, n); vec3 hit = vW + r * 5.0 - uEye;
        float fresnel = 0.035 + 0.75 * pow(1.0 - abs(dot(view, n)), 5.0);
        vec3 mirror = min(textureLod(uAround, hit, 1.2).rgb, vec3(0.5)) * fresnel;
        // Damla küçük bir mercektir: arkasındakini ters ve geniş açıyla gösterir.
        vec3 through = normalize(view - (side * d.x + vec3(0.0, 1.0, 0.0) * d.y) * 1.5);
        vec3 lens = min(textureLod(uAround, through, 1.5).rgb, vec3(0.6)) * (1.0 - 0.45 * smoothstep(0.5, 1.0, length(d.xy)));
        lens += min(textureLod(uAround, reflect(view, normalize(n + (side * d.x + vec3(0.0, 1.0, 0.0) * d.y) * 0.8)), 2.0).rgb, vec3(0.5)) * 0.10;
        float film = a.w * 0.10 * (1.0 - smoothstep(1.0, 3.5, far));
        gl_FragColor = vec4(mix(mirror, lens, drop), max(drop * 0.92, film)); }`,
    // Yansıma camın ardındakinin üstüne eklenir, damla onu örter.
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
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
  return {
    object, tick: (s) => { time.value = s; }, dispose: () => { geo.dispose(); mat.dispose(); around.dispose(); },
    look(r, scene) {
      const cam = new T.CubeCamera(0.05, 60, around);
      cam.position.copy(eye);
      object.visible = false;
      cam.update(r, scene);
      object.visible = true;
    },
  };
}
