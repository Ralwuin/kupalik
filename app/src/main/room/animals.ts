// Evin kedisi, muhabbet kuşu ve kediyi seven el. Modeller art/cabin/animals.py'den gelir; kıpırdadıkları için ışıkları pişmez,
// çevredeki fenerlerden burada hesaplanır.
import * as T from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import birdUrl from "./assets/bird.glb?url";
import birdMap from "./assets/bird.webp?no-inline";
import plan from "./assets/cabin.json";
import catUrl from "./assets/cat.glb?url";
import catMap from "./assets/cat.webp?no-inline";
import handUrl from "./assets/hand.glb?url";
import { blocked, nearTurn, type Pose } from "./layout";
import { WATT } from "./outside";
import { router } from "./route";

export interface Animals {
  object: T.Object3D;
  /** Kedinin gövdesinin ortası ve kuşun yeri. */
  cat: T.Vector3;
  bird: T.Vector3;
  /** Mırıltının gücü: sevilirken 1, yanında otururken az, yoksa 0. */
  purr: () => number;
  /** Kediyi sevmeye başlar: insanın diz çökeceği yeri verir. */
  pet: (from: Pose) => Pose;
  /** Sevmeyi bırakır. */
  part: () => void;
  tick: (dt: number, seconds: number, camera: T.Camera, still: boolean) => void;
  dispose: () => void;
}

const NEAR = 8;
type Glow = { value: T.Vector4[] };
const LIGHTS = plan.lamps.map((l) => new T.Vector4(l[0], l[1], l[2], l[3] * WATT));
const LOFT = plan.floors[0][4];

/** Çevredeki ışıklarla aydınlanan malzeme. `head`: kuşun başını çeviren açı. */
function creature(glow: Glow, p: T.MeshStandardMaterialParameters, extra: { fur?: { k: number; len: number }; head?: { value: number } } = {}) {
  const m = new T.MeshStandardMaterial({ metalness: 0, roughness: 0.9, ...p });
  m.customProgramCacheKey = () => `hayvan${extra.fur ? "-fur" : ""}${extra.head ? "-head" : ""}`;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uGlow: glow, ...(extra.fur && { uShell: { value: extra.fur.k }, uLen: { value: extra.fur.len } }), ...(extra.head && { uHead: extra.head }) });
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>
        ${extra.fur ? "uniform float uShell; uniform float uLen; varying vec3 vRoot;" : ""} ${extra.head ? `uniform float uHead;
        vec3 twist(vec3 v, vec3 at) { float a = uHead * smoothstep(0.78, 1.2, dot(at, vec3(0.0, 0.66, 0.75))); float c = cos(a), d = sin(a); return vec3(c * v.x + d * v.z, v.y, c * v.z - d * v.x); }` : ""}`)
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>\n${extra.head ? "objectNormal = twist(objectNormal, position);" : ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        ${extra.head ? "vec3 neck = vec3(0.0, 0.62, 0.62); transformed = neck + twist(transformed - neck, position);" : ""}
        // Kuyruğun tüyü uzun, yüzünki kısadır.
        ${extra.fur ? `vRoot = position; float grow = uLen * mix(1.0, 2.1, smoothstep(1.3, 2.4, position.z)) * mix(1.0, 0.45, smoothstep(1.2, 1.7, -position.z));
        transformed += (objectNormal + vec3(0.0, -0.35, 0.45) * uShell) * grow * uShell;` : ""}`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform vec4 uGlow[${NEAR}];
        ${extra.fur ? `uniform float uShell; varying vec3 vRoot;
        vec4 grain(vec3 p) { vec3 q = fract(p * vec3(0.1031, 0.1130, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xxyy + q.yzzx) * q.zyxz + q.zzxy); }` : ""}`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        ${extra.fur ? `
        // Her göz bir tüy: katman yükseldikçe incelir, dibi koyudur.
        vec3 cell = vRoot * 40.0; vec4 h = grain(floor(cell) + 40.0);
        float strand = length(fract(cell) - 0.5 - (h.xyz - 0.5) * 0.4);
        if (uShell > 0.0 && (uShell > 0.35 + 0.65 * h.w || strand > 0.62 * (1.0 - uShell * 0.8))) discard;
        // Fener ışığı turuncuyu kızartır: tüyün rengi biraz kahveye çekilir.
        diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), diffuseColor.rgb, 0.80) * vec3(0.95, 1.04, 0.78);
        diffuseColor.rgb *= (0.52 + 0.62 * uShell) * (0.86 + 0.28 * h.y);` : ""}`)
      .replace("#include <lights_fragment_maps>", `
        vec3 lamplight = vec3(0.004, 0.0035, 0.003);
        for (int i = 0; i < ${NEAR}; i++) {
          vec3 d = (viewMatrix * vec4(uGlow[i].xyz, 1.0)).xyz + vViewPosition; float q = dot(d, d) + 0.12;
          // Duvardan sekip arkadan gelen pay da eklenir.
          lamplight += vec3(1.0, 0.77, 0.56) * uGlow[i].w * (0.22 + 0.78 * max((dot(normal, d / sqrt(q)) + 0.25) / 1.25, 0.0)) / q;
        }
        lamplight *= 0.62; lamplight /= 1.0 + 0.8 * max(lamplight.r, max(lamplight.g, lamplight.b));
        irradiance += lamplight * PI;
        #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
          radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * clamp(lamplight.g * 2.0, 0.03, 1.0);
        #endif`);
  };
  return m;
}

/** O yere en çok vuran ışıklar; kat arasındaki döşeme ışığı geçirmez. */
function gather(glow: Glow, at: T.Vector3, flicker: number) {
  const up = at.y > LOFT, power = (l: T.Vector4) => (l.y > LOFT !== up && (up || at.z < -2.4) ? 0.08 : 1) * l.w / ((l.x - at.x) ** 2 + (l.y - at.y) ** 2 + (l.z - at.z) ** 2 + 0.2);
  // Ocağın ışığı taşın arkasına, rafın üstüne vurmaz.
  const mantel = at.y > 1.6 && at.x < -2.4 && Math.abs(at.z - plan.fire[2]) < 1.6;
  const all = LIGHTS.map((l) => [l, power(l)] as const).sort((a, b) => b[1] - a[1]);
  glow.value.forEach((g, i) => { const [l] = all[i]; g.copy(l); if (l.y > LOFT !== up && (up || at.z < -2.4)) g.w *= 0.08; if (l.w > 4) g.w *= flicker * (mantel ? 0.06 : 1); });
}

/** Kedinin sevdiği yerler: [x, z, baktığı yön]. */
const REST: [number, number, number][] = [
  [-2.5, 2.05, Math.PI / 2], [-2.75, 6.62, Math.PI], [0.35, -6.3, -0.5], [2.0, 5.45, -2.2], [0.75, 6.75, Math.PI + 0.3], [-1.0, -3.7, 0.9], [0.55, 0.3, 1.2],
];
/** Kuşun konduğu yerler: [x, y, z, baktığı yön (0: +z)]. */
const PERCH: [number, number, number, number][] = [
  [-3.27, 1.88, 1.86, 1.4], [1.47, 2.2, -1.5, -1.3], [0.9, LOFT + 1.02, -2.93, 0.2], [2.28, 1.06, 4.3, 1.9], [-1.4, LOFT + 1.02, -2.93, -0.3], [4.05, 1.08, 4.3, -1.4], [-1.9, 1.13, 4.52, 2.8],
];
const FUR = 13, SIZE = 0.098, BIRD = 0.062;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const soft = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export async function loadAnimals(anisotropy: number, on: { chirp: () => void }): Promise<Animals> {
  const made: { dispose: () => void }[] = [];
  const keep = <X extends { dispose: () => void }>(x: X) => (made.push(x), x);
  const model = async (url: string): Promise<GLTF> => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url} ${r.status}`);
    return new GLTFLoader().parseAsync(await r.arrayBuffer(), "");
  };
  const picture = async (url: string) => {
    const x = keep(await new T.TextureLoader().loadAsync(url));
    x.colorSpace = T.SRGBColorSpace;
    x.flipY = false;
    x.anisotropy = anisotropy;
    return x;
  };
  const [catGltf, birdGltf, handGltf, coat, plume] = await Promise.all([model(catUrl), model(birdUrl), model(handUrl), picture(catMap), picture(birdMap)])
    .catch((e: unknown) => { for (const m of made) m.dispose(); throw e; });
  const object = new T.Group();
  const glows = (): Glow => ({ value: Array.from({ length: NEAR }, () => new T.Vector4(0, 0, 0, 0)) });
  for (const g of [catGltf, birdGltf, handGltf]) g.scene.traverse((o) => { if (o instanceof T.Mesh) { keep(o.geometry as T.BufferGeometry); for (const m of [o.material].flat() as T.Material[]) m.dispose(); } });

  // ---- kedi
  const catGlow = glows();
  const cat = new T.Group(), body = catGltf.scene;
  body.scale.setScalar(SIZE);
  body.position.y = 1.765 * SIZE;
  cat.add(body);
  const shells: T.SkinnedMesh[] = [];
  const skins: T.SkinnedMesh[] = [];
  body.traverse((o) => { if (o instanceof T.SkinnedMesh) skins.push(o); });
  for (const o of skins) {
    keep(o.skeleton);
    o.frustumCulled = false;
    if (o.name !== "fur") { o.material = keep(creature(catGlow, { vertexColors: true, roughness: o.name === "eyes" ? 0.12 : 0.7, envMapIntensity: o.name === "eyes" ? 1.4 : 0.2 })); continue; }
    for (let i = 0; i < FUR; i++) {
      const m = keep(creature(catGlow, { map: coat, roughness: 1, envMapIntensity: 0.1 }, { fur: { k: i / (FUR - 1), len: 0.085 } }));
      if (!i) { o.material = m; continue; }
      const layer = new T.SkinnedMesh(o.geometry, m);
      layer.bind(o.skeleton, o.bindMatrix);
      layer.frustumCulled = false;
      o.parent!.add(layer);
      layer.position.copy(o.position); layer.quaternion.copy(o.quaternion); layer.scale.copy(o.scale);
      shells.push(layer);
    }
  }
  const bone = (start: string) => { let b: T.Object3D | undefined; body.traverse((o) => { if (!b && o.name.startsWith(start) && (o as T.Bone).isBone) b = o; }); return b!; };
  const held = new T.Quaternion();
  const head = bone("Head"), spine = bone("LowerSpine"), lids = [bone("EyeL"), bone("EyeR")];
  const mixer = new T.AnimationMixer(body);
  const clip = (name: string, once = false) => {
    const a = mixer.clipAction(catGltf.animations.find((c) => c.name.includes(name))!);
    if (once) { a.setLoop(T.LoopOnce, 1); a.clampWhenFinished = true; }
    return a;
  };
  const acts = { idle: clip("Idle"), walk: clip("Walk"), down: clip("SitDown", true), sit: clip("SittingIdle"), up: clip("StandUp", true) };
  let act: keyof typeof acts = "sit";
  const play = (next: keyof typeof acts, melt = 0.22, rate = 1) => {
    if (act === next) return;
    acts[next].reset().setEffectiveTimeScale(rate).setEffectiveWeight(1).fadeIn(melt).play();
    acts[act].fadeOut(melt);
    act = next;
  };
  acts.sit.play();
  held.copy(head.quaternion);
  // Ayağının altındaki gölge.
  const blot = keep(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const shade = keep(new T.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, uniforms: {},
    vertexShader: "varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec2 vP; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.62 * pow(max(0.0, 1.0 - dot(vP, vP)), 1.6)); }",
  }));
  const shadow = new T.Mesh(blot, shade);
  shadow.scale.set(0.27, 1, 0.5);
  shadow.position.set(0, 0.018, 0.02);
  shadow.renderOrder = 1;
  cat.add(shadow);

  let spot = 0, yaw = REST[0][2], rest = 9 + Math.random() * 10;
  cat.position.set(REST[0][0], 0, REST[0][1]);
  let way: { x: number; z: number }[] = [], state: "sit" | "down" | "up" | "walk" | "turn" = "sit";
  let since = 0, pace = 0, loved = false, warmth = 0, cycle = 0, purr = 0;
  const route = router(plan, { body: 0.15, head: 0.45, up: 0.02 });
  const centre = new T.Vector3();
  const enter = (s: typeof state) => { state = s; since = 0; };
  const wander = () => {
    for (let n = 0; n < 6; n++) {
      const next = Math.floor(Math.random() * REST.length);
      if (next === spot) continue;
      const r = route(cat.position, { x: REST[next][0], z: REST[next][1] });
      if (r) { spot = next; way = r; return true; }
    }
    return false;
  };
  const steer = (to: number, dt: number, rate: number) => { const d = wrap(to - yaw); yaw += Math.sign(d) * Math.min(Math.abs(d), rate * dt); return Math.abs(d); };
  const roam = (dt: number, me: T.Vector3) => {
    since += dt;
    const [dx, dz] = [me.x - cat.position.x, me.z - cat.position.z], close = Math.hypot(dx, dz);
    if (state === "sit") {
      play("sit", 0.3);
      if (loved) return;
      if (since > rest && close > 0.8) { if (wander()) { play("up", 0.15, 1.1); enter("up"); } else since = 0; }
    } else if (state === "up") {
      if (since > 1.3) enter("walk");
    } else if (state === "walk") {
      const w = way[0];
      if (loved) { way = []; return enter("turn"); }
      if (!w) return enter("turn");
      const [ax, az] = [w.x - cat.position.x, w.z - cat.position.z], far = Math.hypot(ax, az);
      const off = steer(Math.atan2(-ax, -az), dt, 2.6);
      // Önüne biri çıkınca durup bekler.
      const wait = close < 0.75 && -Math.sin(yaw) * dx - Math.cos(yaw) * dz > 0 && Math.abs(me.y - cat.position.y) < 2;
      pace += ((wait ? 0 : 0.46 * Math.max(0, Math.cos(off))) - pace) * (1 - Math.exp(-6 * dt));
      play(pace > 0.06 ? "walk" : "idle", 0.25);
      acts.walk.setEffectiveTimeScale(0.55 + pace * 1.35);
      cat.position.x -= Math.sin(yaw) * pace * dt;
      cat.position.z -= Math.cos(yaw) * pace * dt;
      if (far < (way.length > 1 ? 0.16 : 0.07)) way.shift();
    } else if (state === "turn") {
      pace = 0;
      const to = loved ? Math.atan2(-dx, -dz) : REST[spot][2];
      const off = steer(to, dt, loved ? 3.4 : 1.9);
      play(off > 0.12 ? "walk" : "idle", 0.2);
      acts.walk.setEffectiveTimeScale(0.8);
      if (off < 0.05) { play("down", 0.15, loved ? 1.5 : 1); enter("down"); }
    } else if (since > (loved ? 0.95 : 1.4)) {
      rest = 16 + Math.random() * 26;
      enter("sit");
    }
  };

  const me = new T.Vector3();
  // ---- seven el: bilekten ötesi kazak
  const hand = new T.Group(), arm = handGltf.scene, handGlow = glows();
  arm.traverse((o) => { if (o instanceof T.SkinnedMesh) { keep(o.skeleton); o.frustumCulled = false; o.material = keep(creature(handGlow, { color: new T.Color(0.33, 0.165, 0.098), roughness: 0.62, envMapIntensity: 0.25 })); } });
  // Modelde parmaklar -y'ye, elin sırtı +x'e bakar.
  arm.position.set(-0.036, -0.055, -0.008);
  // Parmaklar gevşekçe kıvrık durur. Modeldeki kemikler yan yana dizili: her eklem kendinden sonrakileri elle taşır.
  const turnBy = new T.Quaternion(), pivot = new T.Vector3();
  for (const finger of ["index", "middle", "ring", "pinky"]) {
    const joints = ["phalanx-proximal", "phalanx-intermediate", "phalanx-distal", "tip"].map((j) => arm.getObjectByName(`${finger}-finger-${j}`)!);
    [0.24, 0.3, 0.2].forEach((bend, i) => {
      turnBy.setFromAxisAngle(new T.Vector3(1, 0, 0).applyQuaternion(joints[i].quaternion), -bend);
      pivot.copy(joints[i].position);
      for (const j of joints.slice(i)) { j.position.sub(pivot).applyQuaternion(turnBy).add(pivot); j.quaternion.premultiply(turnBy); }
    });
  }
  hand.add(arm);
  const line: T.Vector2[] = [];
  for (let i = 0; i <= 60; i++) { const y = i / 60, rib = i < 8 ? 0.002 : 0; line.push(new T.Vector2(0.033 + 0.014 * y + rib + (i === 0 ? -0.006 : 0), y * 0.8)); }
  const sleeve = keep(new T.LatheGeometry(line, 40));
  sleeve.scale(0.8, 1, 1);
  // Örgü: iç içe geçen ilmekler.
  const loops = document.createElement("canvas"), px = 64;
  loops.width = loops.height = px;
  const pen = loops.getContext("2d")!;
  pen.fillStyle = "#7a7a7a";
  pen.fillRect(0, 0, px, px);
  pen.lineCap = "round";
  for (const [w, c] of [[17, "#9c9c9c"], [8, "#bcbcbc"]] as const) for (const y of [-px, 0, px]) { pen.strokeStyle = c; pen.lineWidth = w; pen.beginPath(); pen.moveTo(10, y + 12); pen.lineTo(27, y + 50); pen.moveTo(54, y + 12); pen.lineTo(37, y + 50); pen.stroke(); }
  const knit = keep(new T.CanvasTexture(loops));
  knit.wrapS = knit.wrapT = T.RepeatWrapping;
  knit.repeat.set(34, 118);
  knit.anisotropy = anisotropy;
  knit.colorSpace = T.SRGBColorSpace;
  hand.add(new T.Mesh(sleeve, keep(creature(handGlow, { map: knit, color: new T.Color(0.10, 0.108, 0.13), side: T.DoubleSide, roughness: 1, envMapIntensity: 0.05 }))));
  hand.visible = false;
  object.add(cat, hand);
  let reach = 0;
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), nape = new T.Vector3(), over = new T.Vector3(), basis = new T.Matrix4();
  const stroke = (dt: number, camera: T.Camera) => {
    // İnsan yanına varıp eğilmeden el uzanmaz.
    const ready = loved && me.y - cat.position.y < 1.25 && Math.hypot(me.x - cat.position.x, me.z - cat.position.z) < 0.9 && (state === "sit" || (state === "down" && since > 0.5));
    reach += ((ready ? 1 : 0) - reach) * (1 - Math.exp(-(ready ? 3.2 : 6) * dt));
    hand.visible = reach > 0.02;
    if (!hand.visible) { cycle = 0; return; }
    cycle += dt / 2.7;
    const t = cycle % 1, along = soft(0, 0.68, t), lift = soft(0.62, 0.78, t) * (1 - soft(0.86, 1, t));
    head.getWorldPosition(a);
    spine.getWorldPosition(b);
    // Başın tepesinden enseye, oradan oturan kedinin eğik sırtından aşağı.
    const [fx, fz] = [-Math.sin(yaw), -Math.cos(yaw)], go = t < 0.78 ? along : 1 - soft(0.78, 1, t);
    a.set(a.x + fx * 0.018, a.y + 0.056, a.z + fz * 0.018);
    b.set(b.x - fx * 0.022, b.y - 0.002, b.z - fz * 0.022);
    nape.lerpVectors(a, b, 0.36).y -= 0.012;
    c.copy(a).multiplyScalar((1 - go) ** 2).addScaledVector(nape, 2 * go * (1 - go)).addScaledVector(b, go * go);
    const slope = 0.15 + 0.6 * soft(0.2, 0.8, go);
    over.set(-fx * slope, 1, -fz * slope).normalize();
    c.addScaledVector(over, 0.004 + lift * 0.06);
    // Kol sağ alttan uzanır.
    const elbow = camera.localToWorld(new T.Vector3(0.30, -0.46, 0.06));
    const f = new T.Vector3().subVectors(c, elbow).normalize();
    // Parmak boyu kadar geri: avuç değer.
    const wrist = c.clone().addScaledVector(f, -0.075).lerp(elbow, 1 - reach);
    // Avuç tüyün eğimine yatar.
    const up = new T.Vector3(0, 1, 0).lerp(over, reach).normalize();
    f.addScaledVector(up, -f.dot(up) * 0.85).normalize();
    const right = new T.Vector3().crossVectors(f, up).normalize();
    up.crossVectors(right, f);
    hand.matrixAutoUpdate = false;
    basis.makeBasis(up, f.clone().negate(), right);
    hand.matrix.copy(basis).setPosition(wrist.addScaledVector(up, 0.018));
    hand.matrixWorldNeedsUpdate = true;
  };

  // ---- kuş
  const birdGlow = glows(), turn = { value: 0 };
  const bird = new T.Group(), frame = birdGltf.scene;
  frame.scale.setScalar(BIRD);
  bird.add(frame);
  object.add(bird);
  const part = (name: string) => frame.getObjectByName(name) as T.Mesh;
  const trunk = part("body"), wings = [part("wingL"), part("wingR")];
  trunk.material = keep(creature(birdGlow, { map: plume, roughness: 0.85, envMapIntensity: 0.15 }, { head: turn }));
  part("eyes").material = keep(creature(birdGlow, { vertexColors: true, roughness: 0.1 }, { head: turn }));
  for (const w of wings) w.material = keep(creature(birdGlow, { vertexColors: true, side: T.DoubleSide, roughness: 0.8, envMapIntensity: 0.15 }));
  // Ayakları tüneğe basar: ayaklar gövdenin önündeki en alçak noktadır.
  let foot = 0, footZ = 0;
  const at = trunk.geometry.attributes.position;
  for (let i = 0; i < at.count; i++) if (at.getZ(i) > 0.05 && at.getY(i) < foot) { foot = at.getY(i); footZ = at.getZ(i); }
  const home = (i: number) => new T.Vector3(PERCH[i][0], PERCH[i][1], PERCH[i][2]);
  let perch = 0, face = PERCH[0][3], flight: { curve: T.CubicBezierCurve3; secs: number; t: number } | null = null, stay = 8 + Math.random() * 8, perched = 0, gaze = 0, song = 3;
  const bird3 = home(0), axis = new T.Vector3(0, 0.66, 0.75).normalize(), heading = new T.Vector3();
  const flee = (away: T.Vector3) => {
    const all = PERCH.map((_, i) => i).filter((i) => i !== perch && home(i).distanceTo(away) > 1.4);
    const next = all[Math.floor(Math.random() * all.length)];
    const [p, q] = [bird3.clone(), home(next)], up = 0.5 + p.distanceTo(q) * 0.16;
    // Yol odanın ortasından geçer: bacaya ve eğik duvara girmez.
    const mid = (v: T.Vector3, w: T.Vector3) => new T.Vector3((v.x * 0.55 + w.x * 0.2) * 0.75, Math.max(v.y, w.y * 0.8) + up, Math.max(-2.3, v.z * 0.7 + w.z * 0.3));
    const curve = new T.CubicBezierCurve3(p, mid(p, q), mid(q, p), q);
    flight = { curve, secs: curve.getLength() / 2.5 + 0.5, t: 0 };
    perch = next;
  };
  const flutter = (dt: number, s: number, me: T.Vector3) => {
    let open = 0, flap = 0, pitch = 0, roll = 0;
    if (flight) {
      flight.t += dt / flight.secs;
      const t = Math.min(1, flight.t), go = t * t * (3 - 2 * t) * 0.6 + t * 0.4;
      flight.curve.getPoint(go, bird3);
      flight.curve.getTangent(go, heading);
      const to = Math.atan2(heading.x, heading.z), landing = soft(0.86, 1, t);
      const d = wrap((landing > 0.4 ? PERCH[perch][3] : to) - face);
      face += d * (1 - Math.exp(-7 * dt));
      roll = Math.max(-0.6, Math.min(0.6, -d * 0.7)) * (1 - landing);
      open = soft(0, 0.05, t) * (1 - soft(0.97, 1, t));
      // Muhabbet kuşu çırpar, kısa bir an süzülür; konarken kabararak yavaşlar.
      const glide = soft(0.55, 0.8, Math.sin(t * flight.secs * 3.1)) * (1 - landing) * soft(0.1, 0.25, t);
      flap = Math.sin(s * 2 * Math.PI * 10.5) * 0.95 * (1 - glide * 0.92) + 0.12;
      pitch = (0.72 - Math.max(-0.5, Math.min(0.6, heading.y / Math.max(0.01, heading.length()))) * 0.6) * open * (1 - landing * 1.15);
      if (flight.t >= 1) { flight = null; perched = 0; stay = 14 + Math.random() * 26; bird3.copy(home(perch)); }
    } else {
      perched += dt;
      face += wrap(PERCH[perch][3] - face) * (1 - Math.exp(-5 * dt));
      // Kuş başını kesik kesik çevirir.
      gaze -= dt;
      if (gaze < 0) { gaze = 0.5 + Math.random() * 2.2; look = (Math.random() - 0.5) * 2; }
      song -= dt;
      if (song < 0) { song = 7 + Math.random() * 17; on.chirp(); }
      if (perched > stay || (perched > 1 && me.distanceTo(bird3) < 0.85)) flee(me);
    }
    turn.value += ((flight ? 0 : look) - turn.value) * (1 - Math.exp(-16 * dt));
    const bob = flight ? 0 : Math.max(0, Math.sin(s * 1.9)) ** 12 * 0.05;
    frame.rotation.set(pitch + bob, 0, 0);
    frame.position.set(0, -foot * BIRD * Math.cos(pitch + bob), -footZ * BIRD * Math.cos(pitch + bob));
    bird.position.copy(bird3);
    bird.rotation.set(0, face, roll, "YXZ");
    wings.forEach((w, i) => {
      w.visible = open > 0.02;
      w.scale.setScalar(Math.max(0.01, open));
      w.quaternion.setFromAxisAngle(axis, (i ? -1 : 1) * flap);
    });
  };
  let look = 0;

  let beat = 0, sampled = -1;
  const settleGlow = () => { gather(catGlow, centre.set(cat.position.x, 0.2, cat.position.z), beat); gather(handGlow, centre, beat); gather(birdGlow, bird3, beat); };
  return {
    object, cat: centre, bird: bird3,
    purr: () => purr,
    pet(from) {
      loved = true;
      if (state === "sit" || state === "down") since = Math.min(since, 1);
      else if (state === "up") enter("walk");
      const toMe = Math.atan2(cat.position.x - from.x, cat.position.z - from.z);
      // Oturuyorsa önüne ya da yanına geçilir; ayaktaysa o döner.
      const base = state === "sit" || state === "down" ? yaw + Math.max(-1.05, Math.min(1.05, wrap(toMe - yaw))) : toMe;
      const tries = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.8, -1.8, 2.5, -2.5, 3.1].map((d) => base + d);
      const far = 0.6, spot_ = (y: number) => ({ x: cat.position.x - Math.sin(y) * far, z: cat.position.z - Math.cos(y) * far });
      const y = tries.find((q) => { const p = spot_(q); return !blocked(p.x, p.z, 0, plan, 0.16, 0.95, 0.12); }) ?? base;
      const p = spot_(y);
      return { x: p.x, z: p.z, y: 0.86, yaw: nearTurn(from.yaw, y + Math.PI), pitch: Math.atan2(0.27 - 0.86, far), floor: 0 };
    },
    part() { loved = false; if (state === "sit") { since = 0; rest = 5 + Math.random() * 10; } },
    tick(dt, s, camera, still) {
      camera.getWorldPosition(me);
      beat = still ? 1 : 1 + 0.08 * Math.sin(s * 9.1) * Math.sin(s * 3.7) + 0.05 * Math.sin(s * 5.3);
      if (still && sampled > 0 && !loved && reach < 0.02 && warmth < 0.02) { purr = 0; return; }
      if (!still || loved || sampled < 0) {
        if (!still || loved) roam(dt, me);
        cat.rotation.y = yaw;
        head.quaternion.copy(held);
        mixer.update(still && !loved ? 0.4 : dt);
        held.copy(head.quaternion);
      }
      // Aşağıda eklenen baş eğimi üst üste binmesin.
      head.quaternion.copy(held);
      warmth += ((loved && reach > 0.5 ? 1 : 0) - warmth) * (1 - Math.exp(-2 * dt));
      // Sevilirken başını ele doğru kaldırır, gözlerini kısar.
      const push = warmth * (0.75 + 0.25 * Math.sin(cycle * 2 * Math.PI));
      head.rotateX(-0.16 * push);
      head.rotateZ(0.10 * warmth * Math.sin(cycle * Math.PI));
      for (const l of lids) l.scale.y = 1 - 0.55 * warmth;
      const far = me.distanceTo(cat.position);
      const layers = far < 2 ? FUR : far < 4 ? 9 : far < 7 ? 5 : 1;
      shells.forEach((m, i) => { m.visible = i % Math.ceil(FUR / layers) === 0 && layers > 1; });
      cat.updateMatrixWorld(true);
      stroke(dt, camera);
      if (!still || sampled < 0) flutter(dt, s, me);
      const near = Math.hypot(me.x - cat.position.x, me.z - cat.position.z) < 1.6 && Math.abs(me.y - 1) < 1.2;
      purr = Math.max(warmth, near && state === "sit" ? 0.22 : 0);
      sampled = s;
      settleGlow();
    },
    dispose() {
      mixer.stopAllAction();
      for (const m of made) m.dispose();
    },
  };
}
