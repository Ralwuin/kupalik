// Odanın içinde birinci şahıs gezinti. React yalnızca neyin rafta durduğunu ve neyin karşısında olunduğunu söyler.
import * as T from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { METAL } from "../../medal/Medal";
import type { GameRow } from "../api";
import plan from "./assets/cabin.json";
import { loadCabin } from "./cabin";
import { coverTexture } from "./covers";
import { ENTRANCE, EYE, facing, nearTurn, settle, step, type Pose } from "./layout";

export interface RoomEvents {
  /** İmlecin (ya da ekranın ortasının) gösterdiği göz. */
  onHover: (slot: number | null) => void;
  onPick: (slot: number) => void;
  /** Bir oyunun karşısındayken yürümeye başlandı ya da boşluğa basıldı. */
  onLeave: () => void;
  onLock: (locked: boolean) => void;
  /** İlk adım ya da ilk bakış. */
  onMove: () => void;
}
export interface RoomView {
  /** Gözlere sırayla konacak oyunlar. */
  show: (games: GameRow[]) => void;
  face: (slot: number | null, instant?: boolean) => void;
  pose: () => Pose;
  dispose: () => void;
}

const WALK = 1.75, RUN = 3.1, REACH = 5.5;
const KEYS: Record<string, [number, number]> = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Kapakların ışıktan bağımsız parlaklığı ve ışık altındaki çarpanı. */
const GLIMMER = 0.1, LIT = 1.5, POINTED = 2.6;

/** Platin kupa: simgesindeki gibi taç ağızlı kadeh. Boyu 1, tabanı 0'da. */
function trophy() {
  const line: [number, number][] = [[0.001, 0], [0.3, 0], [0.31, 0.02], [0.3, 0.1], [0.24, 0.13], [0.1, 0.17], [0.065, 0.25], [0.1, 0.31], [0.24, 0.37], [0.35, 0.48], [0.4, 0.62], [0.43, 1], [0.4, 1], [0.36, 0.62], [0.2, 0.42], [0.001, 0.4]];
  const g = new T.LatheGeometry(line.map(([x, y]) => new T.Vector2(x, y)), 50);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.9) {
    const turn = ((Math.atan2(p.getX(i), p.getZ(i)) / (2 * Math.PI)) * 5 + 5) % 1;
    p.setY(i, 0.74 + 0.26 * Math.abs(turn * 2 - 1) ** 1.3);
  }
  g.computeVertexNormals();
  return g;
}

export async function openRoom(host: HTMLElement, on: RoomEvents, opts: { still: boolean; from?: Pose }): Promise<RoomView> {
  const renderer = new T.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  const canvas = renderer.domElement;
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  let cabin: Awaited<ReturnType<typeof loadCabin>>;
  try {
    cabin = await loadCabin(aniso);
  } catch (e) {
    renderer.dispose();
    throw e;
  }
  renderer.toneMapping = T.AgXToneMapping;
  renderer.toneMappingExposure = 1.5;
  const camera = new T.PerspectiveCamera(60, 1, 0.05, 40);
  camera.rotation.order = "YXZ";
  const { scene, boxes } = cabin;

  // Her platinin önünde küçük bir kupa.
  const cup = trophy();
  const cupLook = new T.MeshStandardMaterial({ metalness: 1, roughness: 0.18, envMapIntensity: 2.2, emissive: METAL.platinum[1], emissiveIntensity: 0.12 });
  // Oda turuncu olduğu için yansıma soğutulur; yoksa platin altın gibi görünür.
  cupLook.color.setRGB(0.62, 1.15, 2.1);
  const cups = new T.InstancedMesh(cup, cupLook, boxes.length);
  cups.count = 0;
  cups.frustumCulled = false;
  scene.add(cups);

  const composer = new EffectComposer(renderer, new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new T.Vector2(1, 1), 0.16, 0.55, 1.05);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const cam: Pose = { ...(opts.from ?? ENTRANCE) };
  let goal: Pose | null = null;
  let at: number | null = null;
  let hover: number | null = null;
  let games: GameRow[] = [];
  let shown = 0;
  let gone = false;
  /** Oyunun karşısından boş yere çekilirken yürüyüş bekler. */
  let leaving = false;
  /** Pencere arkadayken bu ana dek çizilir, sonra durur. */
  let until = 0;
  let moved = false;
  const held = new Set<string>();
  const speed = new T.Vector2();
  let run = false, stride = 0;
  const pointer = new T.Vector2();
  let drag: { x: number; y: number; far: number } | null = null;
  const locked = () => document.pointerLockElement === canvas;
  const wake = () => { if (!moved) { moved = true; on.onMove(); } };

  const wear = (i: number, tex: T.Texture | null) => {
    const m = boxes[i].material;
    m.map?.dispose();
    m.map = m.emissiveMap = tex;
    // Turuncu ışıkta kapağın kendi rengi kaybolmasın: az miktarda kendinden aydınlanır.
    m.emissive.setScalar(tex ? GLIMMER : 0);
    m.needsUpdate = true;
  };
  /** Gözdeki kapağın istenen genişliği: küçük olan geç gelirse büyüğün üstüne yazmaz. */
  let worn: number[] = [];
  const dressBox = async (i: number, width: number) => {
    const turn = shown, g = games[i];
    if (!g || worn[i] >= width) return;
    worn[i] = width;
    const tex = await coverTexture(g, width, aniso);
    // Beklerken oda kapandıysa ya da raf değiştiyse atılır.
    if (gone || turn !== shown || worn[i] !== width) return tex.dispose();
    wear(i, tex);
    until = performance.now() + 1000;
  };

  /** Yürüyüşe dönüş: raf önünde göz hizası alçalmış ya da eşyaya sokulmuş olabilir. */
  const release = () => {
    if (at === null) return;
    const s = plan.slots[at];
    const back = step(settle(cam, plan), s.face[0] * 0.45, s.face[2] * 0.45, plan);
    leaving = true;
    goal = { ...back, y: EYE, yaw: cam.yaw, pitch: 0 };
    at = null;
  };
  const leave = () => { if (at !== null) { release(); on.onLeave(); } };

  const ray = new T.Raycaster();
  ray.far = REACH;
  const aim = () => {
    ray.setFromCamera(locked() ? new T.Vector2() : pointer, camera);
    const hit = ray.intersectObjects(boxes.filter((b, i) => {
      // Rafın yanından ya da arkasından bakınca kutu görünmez, seçilmez de.
      const s = plan.slots[i];
      const [x, z] = [cam.x - s.at[0], cam.z - s.at[2]];
      return b.visible && x * s.face[0] + z * s.face[2] > 0.2 * Math.hypot(x, z);
    }), false)[0];
    const next = hit ? boxes.indexOf(hit.object as (typeof boxes)[number]) : null;
    if (next === hover) return;
    if (hover !== null) boxes[hover].material.color.setScalar(LIT);
    hover = next;
    if (hover !== null) boxes[hover].material.color.setScalar(POINTED);
    canvas.style.cursor = hover === null ? "" : "pointer";
    on.onHover(hover);
  };

  const look = (dx: number, dy: number, k: number) => {
    if (at !== null || leaving) return;
    goal = null;
    cam.y = EYE;
    cam.yaw -= dx * k;
    cam.pitch = Math.min(1.2, Math.max(-1.2, cam.pitch - dy * k));
    wake();
  };
  const place = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
  };
  const listeners = new AbortController();
  const listen = (el: EventTarget, type: string, f: (e: never) => void) => el.addEventListener(type, f as (e: Event) => void, { signal: listeners.signal });
  listen(canvas, "pointerdown", (e: PointerEvent) => {
    if (e.button) return;
    place(e);
    drag = { x: e.clientX, y: e.clientY, far: 0 };
  });
  listen(window, "pointermove", (e: PointerEvent) => {
    if (locked()) return look(e.movementX, e.movementY, 0.0021);
    place(e);
    if (!drag) return;
    look(-(e.clientX - drag.x), -(e.clientY - drag.y), 0.0034);
    drag = { x: e.clientX, y: e.clientY, far: drag.far + Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) };
  });
  listen(window, "pointerup", (e: PointerEvent) => {
    const d = drag;
    drag = null;
    if (!d || d.far > 6 || (e.target !== canvas && !locked())) return;
    aim();
    if (hover !== null && hover !== at) {
      if (locked()) document.exitPointerLock();
      return on.onPick(hover);
    }
    if (at !== null) return leave();
    // Fareyle bakmak için imleç odaya bırakılır; izin çıkmazsa sürükleyerek bakılır.
    if (!locked()) void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
  });
  listen(window, "pointercancel", () => { drag = null; });
  listen(document, "pointerlockchange", () => { drag = null; on.onLock(locked()); });
  listen(window, "keydown", (e: KeyboardEvent) => {
    run = e.shiftKey;
    if (!(e.code in KEYS) || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
    // Bir oyunun karşısında sağ ve sol ok komşu platine geçer; onu React karşılar.
    if (at !== null && (e.code === "ArrowLeft" || e.code === "ArrowRight")) return;
    e.preventDefault();
    held.add(e.code);
    leave();
    wake();
  });
  listen(window, "keyup", (e: KeyboardEvent) => { run = e.shiftKey; held.delete(e.code); });
  listen(window, "blur", () => { held.clear(); drag = null; });
  let lost = false;
  listen(canvas, "webglcontextlost", (e: Event) => { e.preventDefault(); lost = true; });
  listen(canvas, "webglcontextrestored", () => { lost = false; cabin.reflect(renderer); });

  const size = () => {
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    // Dar pencerede de odanın genişliği görünsün.
    camera.fov = Math.min(78, Math.max(58, (2 * Math.atan(Math.tan(0.72) / camera.aspect) * 180) / Math.PI));
    camera.updateProjectionMatrix();
    until = performance.now() + 1000;
  };
  const watch = new ResizeObserver(size);

  const advance = (dt: number) => {
    let x = 0, y = 0;
    if (at === null && !leaving) for (const k of held) { x += KEYS[k][0]; y += KEYS[k][1]; }
    const len = Math.hypot(x, y) || 1;
    const v = run ? RUN : WALK;
    speed.lerp(new T.Vector2((x / len) * v, (y / len) * v), ease(11, dt));
    const pace = speed.length();
    if (at === null && pace > 0.01) {
      if (goal && (x || y)) goal = { ...goal, x: cam.x, z: cam.z };
      const [s, c] = [Math.sin(cam.yaw), Math.cos(cam.yaw)];
      const p = step(cam, (speed.x * c - speed.y * s) * dt, (-speed.x * s - speed.y * c) * dt, plan);
      cam.x = p.x;
      cam.z = p.z;
      if (goal) { goal.x = p.x; goal.z = p.z; }
      stride += pace * dt;
    }
    if (goal) {
      const k = opts.still ? 1 : ease(4.6, dt);
      cam.x += (goal.x - cam.x) * k;
      cam.y += (goal.y - cam.y) * k;
      cam.z += (goal.z - cam.z) * k;
      cam.yaw += (nearTurn(cam.yaw, goal.yaw) - cam.yaw) * k;
      cam.pitch += (goal.pitch - cam.pitch) * k;
      if (at === null && Math.abs(goal.y - cam.y) + Math.hypot(goal.x - cam.x, goal.z - cam.z) + Math.abs(goal.pitch - cam.pitch) < 0.004) goal = null;
      if (leaving && (!goal || Math.hypot(goal.x - cam.x, goal.z - cam.z) < 0.03)) {
        leaving = false;
        if (goal) { cam.x = goal.x; cam.z = goal.z; }
      }
    }
    const bob = opts.still || at !== null ? 0 : Math.sin(stride * 4.4) * 0.016 * Math.min(1, pace / WALK);
    camera.position.set(cam.x, cam.y + bob, cam.z);
    camera.rotation.set(cam.pitch, cam.yaw, 0);
  };

  let raf = 0, last = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    // Uygulama arkadayken (oyun açıkken) ekran kartını meşgul etmez: son kare durur, ateş donar.
    const front = document.hasFocus();
    if (lost || document.hidden || (!front && now > until) || now - last < (front ? 1000 / 90 : 110)) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    advance(dt);
    cabin.tick(now / 1000, opts.still);
    camera.updateMatrixWorld();
    aim();
    composer.render(dt);
  };

  host.prepend(canvas);
  size();
  watch.observe(host);
  cabin.dress(plan.slots.map((_, i) => i));
  cabin.tick(1.3, true);
  cabin.reflect(renderer);
  raf = requestAnimationFrame(loop);

  return {
    show(next) {
      shown++;
      games = next;
      worn = [];
      until = performance.now() + 4000;
      hover = null;
      const m = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0);
      let n = 0;
      boxes.forEach((b, i) => {
        wear(i, null);
        b.visible = i < games.length;
        b.material.color.setScalar(LIT);
        if (!b.visible) return;
        const s = plan.slots[i];
        const hero = s.kind === "hero";
        // Rafta kapağın sol alt köşesinin önünde, baş köşede çerçevenin altında durur.
        q.setFromAxisAngle(up, Math.atan2(s.face[0], s.face[2]));
        const p = new T.Vector3(hero ? 0 : -s.w / 2 + 0.03, -s.h / 2 - (hero ? 0.138 : 0.003), hero ? 0.2 : 0.062).applyQuaternion(q).add(new T.Vector3(...(s.at as [number, number, number])));
        cups.setMatrixAt(n++, m.compose(p, q, new T.Vector3().setScalar(hero ? 0.13 : 0.05)));
      });
      cups.count = n;
      cups.instanceMatrix.needsUpdate = true;
      cabin.dress(plan.slots.map((_, i) => i).filter((i) => i >= games.length));
      // Kapaklar altışar altışar gelir; ağ ve ekran bir anda dolmaz.
      let next_ = 0;
      const turn = shown;
      const pull = async () => { while (!gone && turn === shown && next_ < games.length) await dressBox(next_++, 300); };
      for (let i = 0; i < 6; i++) void pull();
      if (at !== null) void dressBox(at, 600);
    },
    face(slot, instant) {
      if (slot === null) return release();
      at = slot;
      leaving = false;
      until = performance.now() + 4000;
      held.clear();
      if (locked()) document.exitPointerLock();
      goal = facing(plan.slots[slot]);
      if (instant || opts.still) Object.assign(cam, goal);
      void dressBox(slot, 600);
    },
    pose: () => (goal && at === null ? { ...goal } : { ...cam, ...(at === null && settle(cam, plan)) }),
    dispose() {
      gone = true;
      cancelAnimationFrame(raf);
      listeners.abort();
      watch.disconnect();
      if (locked()) document.exitPointerLock();
      boxes.forEach((_, i) => wear(i, null));
      cups.dispose();
      cup.dispose();
      cupLook.dispose();
      cabin.dispose();
      bloom.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
