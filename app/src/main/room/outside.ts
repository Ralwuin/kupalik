// Pencerelerin ardındaki gece: gökyüzü, ay ışığında kar, çam ormanı, bacalardan duman, camda buz.
import * as T from "three";
import { NOISE, points, rand, SIZED, type Effect } from "./effects";

/** Ayın yönü; art/cabin/outside.py ağaç gölgelerini buna göre boyar. */
const MOON = new T.Vector3(0.55, 0.5, 0.83).normalize();
/** Evin pencerelerinden kara vuran ışık: konum ve güç. */
const OWN: [number, number, number, number][] = [[7.2, 0.9, -1.2, 2.3], [0, 1.6, 7, 1.2]];

/** Arazinin, ağaçların ve komşu evlerin malzemesi. `lights`: fenerler ve ışıklı pencereler. */
export function moonlit(lights: number[][], sway: boolean): T.ShaderMaterial & { tick: (s: number) => void } {
  const all = [...OWN, ...lights].map((l) => new T.Vector4(l[0], l[1], l[2], l[3]));
  const time = { value: 0 };
  const m = new T.ShaderMaterial({
    uniforms: { uTime: time, uMoon: { value: MOON }, uLights: { value: all } },
    vertexColors: true, side: sway ? T.DoubleSide : T.FrontSide,
    vertexShader: `uniform float uTime; varying vec3 vN; varying vec3 vP; varying vec3 vC;
      void main() {
        #ifdef USE_INSTANCING
          mat4 w = modelMatrix * instanceMatrix;
        #else
          mat4 w = modelMatrix;
        #endif
        vec4 p = w * vec4(position, 1.0);
        ${sway ? "p.x += sin(uTime * 0.7 + w[3].x * 0.7 + w[3].z) * position.y * position.y * 0.09;" : ""}
        vN = mat3(w) * normal; vP = p.xyz; vC = color.rgb;
        gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `uniform vec3 uMoon; uniform vec4 uLights[${all.length}]; varying vec3 vN; varying vec3 vP; varying vec3 vC;
      void main() {
        vec3 n = normalize(vN); ${sway ? "if (!gl_FrontFacing) n = -n;" : ""}
        vec3 l = vec3(0.0085, 0.017, 0.042) * (0.6 + 0.4 * n.y) + vec3(0.050, 0.086, 0.165) * max(dot(n, uMoon), 0.0);
        for (int i = 0; i < ${all.length}; i++) {
          vec3 d = uLights[i].xyz - vP; float q = dot(d, d);
          l += vec3(1.0, 0.46, 0.13) * uLights[i].w * (0.35 + 0.65 * max(dot(n, d / sqrt(q)), 0.0)) / (q + 0.9) * 0.55;
        }
        vec3 c = vC * l;
        float far = 1.0 - exp(-max(length(vP - cameraPosition) - 10.0, 0.0) * 0.016);
        gl_FragColor = vec4(mix(c, vec3(0.0105, 0.021, 0.048), far * 0.86), 1.0); }`,
  });
  return Object.assign(m, { tick: (s: number) => { time.value = s; } });
}

/** Yıldızlar, ay ve belli belirsiz kutup ışığı. */
export function sky(): Effect {
  const geo = new T.SphereGeometry(110, 32, 20);
  const time = { value: 0 };
  const mat = new T.ShaderMaterial({
    uniforms: { uTime: time, uMoon: { value: MOON } }, side: T.BackSide, depthWrite: false,
    vertexShader: "varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform float uTime; uniform vec3 uMoon; varying vec3 vD; ${NOISE}
      void main() {
        vec3 d = normalize(vD); float up = max(d.y, 0.0);
        vec3 c = mix(vec3(0.0115, 0.023, 0.052), vec3(0.0022, 0.0050, 0.017), smoothstep(0.0, 0.55, up));
        // Yıldızlar: yön küresel ızgaraya bölünür, her göze en çok bir yıldız düşer.
        vec2 g = vec2(atan(d.x, d.z) * 46.0 * sqrt(max(1.0 - d.y * d.y, 0.02)), asin(d.y) * 46.0); vec2 id = floor(g);
        float h = hash(id); vec2 o = vec2(hash(id + 3.1), hash(id + 7.7)) * 0.7 + 0.15;
        float twinkle = 0.75 + 0.25 * sin(uTime * (1.0 + h * 3.0) + h * 40.0);
        c += vec3(0.75, 0.86, 1.0) * step(0.72, h) * smoothstep(0.09, 0.0, length(fract(g) - o)) * pow(hash(id + 1.3), 3.0) * 1.6 * twinkle * smoothstep(0.02, 0.2, up);
        float a = atan(d.x, d.z);
        float band = fbm(vec2(a * 3.0 + uTime * 0.012, uTime * 0.02)) * 0.34 + 0.16;
        float rays = 0.55 + 0.45 * noise(vec2(a * 34.0 + uTime * 0.05, uTime * 0.07));
        float curtain = smoothstep(band - 0.03, band + 0.03, up) * exp(-max(up - band, 0.0) * 7.0);
        c += mix(vec3(0.008, 0.088, 0.060), vec3(0.040, 0.028, 0.095), smoothstep(0.0, 0.25, up - band)) * curtain * rays * 0.42 * smoothstep(0.35, 0.65, noise(vec2(a * 1.3 + 4.0, uTime * 0.01)));
        float m = dot(d, uMoon);
        c += vec3(0.08, 0.11, 0.17) * pow(max(m, 0.0), 160.0) * 0.6;
        float disc = smoothstep(0.99925, 0.99940, m);
        c = mix(c, vec3(0.95, 0.96, 0.92) * (0.8 + 0.3 * noise(d.xy * 90.0)), disc);
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const object = new T.Mesh(geo, mat);
  object.renderOrder = -1;
  return { object, tick: (s) => { time.value = s; }, dispose: () => { geo.dispose(); mat.dispose(); } };
}

/** Evin çevresinde yağan kar; içeri girmez. */
export const snow = (size: number[]) => points(2600, rand, { uSize: { value: new T.Vector2(size[0] + 0.35, size[1] + 0.35) } }, `uniform vec2 uSize;
  void main() { float a = position.z * 40.0; float y = 8.0 - mod(position.y * 9.0 + uTime * (0.34 + position.x * 0.3), 9.0);
    vec3 p = vec3((position.x - 0.35) * 32.0 + sin(uTime * 0.6 + a) * 0.2, y, (fract(position.z * 7.3) - 0.4) * 34.0 + sin(uTime * 0.45 + a * 1.7) * 0.25);
    vA = step(1.0, max(abs(p.x) / uSize.x, abs(p.z) / uSize.y)) * 0.8; vSeed = position.y; size = 0.016 + 0.022 * position.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); ${SIZED} }`,
  "void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.17, 0.23, 0.35), vA * (1.0 - smoothstep(0.3, 1.0, d))); }", false);

/** Komşu evlerin bacasından yükselen duman. */
export const smoke = (at: number[][]) => points(at.length * 16, (i, k) => (k === 0 ? Math.floor(i / 16) : k === 1 ? (i % 16) / 16 : rand(i, 5)), { uAt: { value: at.map((p) => new T.Vector3(p[0], p[1], p[2])) } }, `uniform vec3 uAt[${at.length}];
  void main() { float l = fract(position.y + uTime * 0.035); vec3 p = uAt[int(position.x + 0.5)];
    p += vec3(l * l * 5.0 + sin(l * 9.0 + position.z * 6.0) * 0.25, l * 6.5, l * l * 2.4 + cos(l * 7.0 + position.z * 9.0) * 0.25);
    vA = smoothstep(0.0, 0.08, l) * (1.0 - l) * 0.20; vSeed = position.z; size = 0.5 + l * 2.6;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); ${SIZED} }`,
  "void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.045, 0.062, 0.095), vA * pow(max(1.0 - d, 0.0), 1.5)); }", false);

/** Camın kenarlarında buz; pencerenin içe bakan yüzüne serilir. */
export function frost(panes: { at: number[]; w: number; h: number; turn: number }[]): Effect {
  const group = new T.Group();
  const made: { dispose: () => void }[] = [];
  for (const [i, p] of panes.entries()) {
    const geo = new T.PlaneGeometry(p.w, p.h);
    const mat = new T.ShaderMaterial({
      uniforms: { uSize: { value: new T.Vector2(p.w, p.h) }, uRound: { value: p.turn }, uSeed: { value: i * 5.3 } }, transparent: true, depthWrite: false, side: T.DoubleSide,
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform vec2 uSize; uniform float uRound; uniform float uSeed; varying vec2 vUv; ${NOISE}
        void main() {
          vec2 p = vUv * uSize; vec2 e = min(p, uSize - p);
          float edge = uRound > 0.5 ? uSize.x * 0.5 - length(p - uSize * 0.5) : -log(exp(-e.x * 9.0) + exp(-e.y * 9.0)) / 9.0;
          if (uRound > 0.5 && edge < 0.0) discard;
          // Buz altta kalın; ince dallar halinde içeri uzar.
          float grow = 0.05 + 0.13 * (1.0 - vUv.y) + 0.12 * fbm(p * 4.0 + uSeed);
          float vein = 1.0 - abs(noise(p * 26.0 + fbm(p * 9.0 + uSeed) * 5.0) * 2.0 - 1.0);
          float a = (1.0 - smoothstep(0.0, grow, edge)) * (0.25 + 0.6 * vein * vein);
          gl_FragColor = vec4(vec3(0.060, 0.080, 0.118), a * 0.75 + 0.03); }`,
    });
    const q = new T.Mesh(geo, mat);
    q.position.set(p.at[0], p.at[1], p.at[2]);
    q.rotation.y = p.turn ? Math.PI : -Math.PI / 2;
    q.renderOrder = 4;
    group.add(q);
    made.push(geo, mat);
  }
  return { object: group, tick: () => {}, dispose: () => { for (const m of made) m.dispose(); } };
}
