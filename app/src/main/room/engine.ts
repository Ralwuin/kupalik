// Odanın içinde birinci şahıs gezinti. React yalnızca neyin rafta durduğunu ve neyin karşısında olunduğunu söyler.
import * as T from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { METAL } from "../../medal/Medal";
import type { GameRow } from "../api";
import plan from "./assets/cabin.json";
import { makeBook, type Pages } from "./book";
import { loadAnimals, type Animals } from "./animals";
import { loadCabin } from "./cabin";
import { coverTexture } from "./covers";
import { ENTRANCE, EYE, facing, nearTurn, seated, settle, step, THINGS, type Foot, type Pose, type Slot } from "./layout";
import { router } from "./route";
import { openShelf, type Shelf } from "./shelf";
import { along, before, getUp, sitDown, stroll, type Key } from "./sit";
import { openSound, type Volumes } from "./sound";

export interface RoomEvents {
  /** İmlecin (ya da ekranın ortasının) gösterdiği göz. */
  onHover: (slot: number | null) => void;
  /** İmlecin gösterdiği eşya: `THINGS`teki sırası. */
  onSpot: (spot: number | null) => void;
  onPick: (slot: number) => void;
  /** Kitaplıkta gösterilen oyun: `spines`taki sırası. */
  onSpine: (game: number | null) => void;
  /** Kitaplıktaki oyuna basıldı. */
  onOpen: (gameId: string) => void;
  /** Açık kitabın not sayfasına basıldı. */
  onNote: () => void;
  /** Oturuldu ya da kalkıldı. */
  onSeat: (id: string | null) => void;
  /** Plak çalıyor mu. */
  onMusic: (playing: boolean) => void;
  /** Bir oyunun karşısındayken yürümeye başlandı ya da boşluğa basıldı. */
  onLeave: () => void;
  onLock: (locked: boolean) => void;
  /** İlk adım ya da ilk bakış. */
  onMove: () => void;
  /** Ekran kartı odayı bıraktı ve geri vermedi. */
  onFail: () => void;
}
export interface RoomView {
  /** Kapağı öne dönük duracak platinler ve sırtı görünecek öbür oyunlar. */
  show: (games: GameRow[], spines: GameRow[]) => void;
  /** Gözün karşısına geçer, oyunu raftan alıp açar; null: yerine koyar. */
  face: (slot: number | null, instant?: boolean) => void;
  /** Açık kitabın sayfaları. */
  write: (slot: number, pages: Pages) => void;
  /** Eşyayı kullanır: oturur, plağı çalar, ateşi karıştırır, kediyi sever. */
  use: (spot: number) => void;
  /** Oturuyorsa kalkar. */
  stand: () => void;
  /** Kedi odada mı; modeli gelmediyse oda onsuz açılır. */
  cat: boolean;
  mute: (on: boolean) => void;
  volume: (v: Volumes) => void;
  pose: () => Pose;
  dispose: () => void;
}

const WALK = 1.75, REACH = 5.5, NEARBY = 3.6;
/** Kitaplıktaki sırtlar ancak yakından seçilir. */
const BROWSE = 2.6;
const CAT = THINGS.length - 1, SLOTS = plan.slots as Slot[];
/** Halılar: orta x, z, en, boy, kat (art/cabin/house.py). */
const RUGS = [[-1.55, 2.3, 2.7, 3.7, 0], [3.15, 4.3, 2.3, 1.6, 0], [-0.95, -4.7, 2.6, 1.9, 3.05]];
/** Halının üstü: adım sesi yumuşar. */
const onRug = (p: Foot) => RUGS.some(([x, z, w, d, y]) => p.floor > 2 === y > 2 && Math.abs(p.x - x) < w / 2 && Math.abs(p.z - z) < d / 2);
const [SX0, SX1, SZ0, SZ1] = plan.stair;
const onStairs = (p: Foot) => p.floor > 0.05 && p.x > SX0 && p.x < SX1 && p.z > SZ0 && p.z < SZ1;
const KEYS: Record<string, [number, number]> = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Göz loş eve alışıktır; dışarı çıkınca kısılır. */
const INSIDE = 4.2, OUTSIDE = 2.9;
/** Kapakların ışıktan bağımsız parlaklığı ve ışık altındaki çarpanı. */
const GLIMMER = 0.012, LIT = 1, POINTED = 1.8;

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

export async function openRoom(host: HTMLElement, on: RoomEvents, opts: { still: boolean; muted: boolean; volumes: Volumes; from?: Pose; live: () => boolean }): Promise<RoomView | null> {
  const renderer = new T.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  const canvas = renderer.domElement;
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  renderer.toneMapping = T.AgXToneMapping;
  renderer.toneMappingExposure = INSIDE;
  let loaded: Awaited<ReturnType<typeof loadCabin>> | undefined, animals: Animals | null = null;
  let pets: Promise<Animals | null> | undefined;
  try {
    // Hayvanlar gelmezse oda onlarsız açılır.
    pets = loadAnimals(aniso, { chirp: () => animals && sound.chirp(cam, animals.bird) }).catch((e: unknown) => { console.error("room animals", e); return null; });
    loaded = await loadCabin(aniso);
    animals = await pets;
    // Beklerken odadan çıkıldıysa kalanı kurulmaz.
    if (!opts.live()) { animals?.dispose(); loaded.dispose(); renderer.dispose(); return null; }
    loaded.tick(1.3, true);
    loaded.reflect(renderer);
  } catch (e) {
    void pets?.then((x) => x?.dispose());
    loaded?.dispose();
    renderer.dispose();
    throw e;
  }
  const cabin = loaded;
  const camera = new T.PerspectiveCamera(60, 1, 0.05, 140);
  camera.rotation.order = "YXZ";
  const { scene, boxes } = cabin;

  // Her platinin önünde küçük bir kupa.
  const cup = trophy();
  const cupLook = new T.MeshStandardMaterial({ metalness: 1, roughness: 0.18, envMapIntensity: 2.2, emissive: METAL.platinum[1], emissiveIntensity: 0.03 });
  // Oda turuncu olduğu için yansıma soğutulur; yoksa platin altın gibi görünür.
  cupLook.color.setRGB(0.62, 1.15, 2.1);
  const cups = new T.InstancedMesh(cup, cupLook, boxes.length);
  cups.count = 0;
  cups.frustumCulled = false;
  scene.add(cups);

  const cam: Pose = { ...(opts.from ?? ENTRANCE) };
  // Biri yerine dönerken öbürü açılır.
  const books = [makeBook(aniso), makeBook(aniso)];
  for (const b of books) scene.add(b.object);
  const sound = openSound(opts.muted, opts.volumes);
  if (animals) scene.add(animals.object);

  const composer = new EffectComposer(renderer, new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new T.Vector2(1, 1), 0.16, 0.55, 0.5);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let goal: Pose | null = null;
  let at: number | null = null;
  let hover: number | null = null;
  let spot: number | null = null;
  let shelf: Shelf | null = null, stock = "";
  let spine: number | null = null;
  /** Oturulan yer ve kalkınca dönülecek nokta. */
  let seat: { id: string; back: Foot; since: number } | null = null;
  /** Süren oturma ya da kalkma hareketi. */
  let act: { from: Pose; keys: Key[]; t: number } | null = null;
  const route = router(plan, { body: 0.24, head: 1.6, up: 0.3 });
  let games: GameRow[] = [], titles: GameRow[] = [];
  let shown = 0;
  let gone = false;
  /** Oyunun karşısından boş yere çekilirken yürüyüş bekler. */
  let leaving = false;
  /** Pencere arkadayken bu ana dek çizilir, sonra durur. */
  let until = 0;
  let moved = false;
  const held = new Set<string>();
  const speed = new T.Vector2();
  let stride = 0;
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

  const bookAt = (slot: number) => books.find((b) => b.slot === slot);
  const shut = () => { for (const b of books) b.close(opts.still); };
  /** Yürüyüşe dönüş: raf önünde göz hizası alçalmış ya da eşyaya sokulmuş olabilir. */
  const release = () => {
    if (at === null) return;
    shut();
    const s = SLOTS[at];
    // Başka kata süzülürken vazgeçildiyse boş yer gidilen gözün önünde aranır.
    const here = settle(cam, plan);
    const back = step(here.floor === cam.floor || !goal ? here : settle(goal, plan), s.face[0] * 0.45, s.face[2] * 0.45, plan);
    leaving = true;
    cam.floor = back.floor;
    goal = { ...back, y: back.floor + EYE, yaw: cam.yaw, pitch: 0 };
    at = null;
  };
  const stand = () => {
    if (!seat) return;
    if (seat.id === "cat") animals?.part();
    // Daha oturmadan vazgeçildi: olduğu yerde durur.
    if (act && !opts.still && cam.y > cam.floor + EYE - 0.12) {
      act = null;
      goal = { ...settle(cam, plan), y: cam.floor + EYE, yaw: cam.yaw, pitch: cam.pitch };
      seat = null;
      return on.onSeat(null);
    }
    leaving = true;
    cam.floor = seat.back.floor;
    if (opts.still) goal = { ...seat.back, y: seat.back.floor + EYE, yaw: cam.yaw, pitch: 0 };
    else { goal = null; act = { from: { ...cam }, keys: getUp(cam, seat.back), t: 0 }; }
    seat = null;
    on.onSeat(null);
  };
  /** Oraya eşyaların çevresinden dolaşan yol. Çok uzaksa ya da başka kattaysa (yalnız klavye listesinden olur) yürümeden orada belirir. */
  const walk = (to: Foot): { x: number; z: number }[] => {
    const way = Math.abs(cam.floor - to.floor) > 0.5 ? null : to.floor > 1 ? [to] : route(cam, to);
    let far = 0, from: { x: number; z: number } = cam;
    for (const p of way ?? []) { far += Math.hypot(p.x - from.x, p.z - from.z); from = p; }
    if (way && far < 8) return way;
    Object.assign(cam, to, { y: to.floor + EYE });
    return [to];
  };
  const use = (i: number) => {
    const s = THINGS[i];
    wake();
    until = performance.now() + 4000;
    if (s.id === "music") return on.onMusic(sound.music());
    if (s.id === "fire" || s.id === "camplight") { cabin.flare(s.id === "camplight"); return sound.play(s.id === "fire" ? "flare" : "blaze"); }
    if (s.id === "cat" && !animals) return;
    if (seat?.id === s.id) return;
    if (seat?.id === "cat") animals?.part();
    leaving = false;
    held.clear();
    speed.set(0, 0);
    goal = null;
    if (s.id === "cat") {
      const p = animals!.pet(cam), front = settle(p, plan), way = walk(front);
      // Kediye kadar yürünür, önünde diz çökülür.
      const keys = stroll({ ...cam, floor: 0 }, way.slice(0, -1)), from = keys.length ? keys[keys.length - 1].p : cam;
      const last = { ...p, yaw: nearTurn(from.yaw, p.yaw) };
      act = { from: { ...cam }, keys: [...keys, { p: { ...last, y: EYE, pitch: -0.55 }, secs: Math.max(0.4, Math.hypot(p.x - from.x, p.z - from.z) / 1.5) }, { p: last, secs: 0.75 }], t: 0 };
      seat = { id: s.id, back: front, since: 0 };
    } else {
      const to = seated(s, plan), front = settle(before(to), plan), way = walk(front);
      act = { from: { ...cam }, keys: sitDown(cam, to, way), t: 0 };
      seat = { id: s.id, back: front, since: 0 };
    }
    cam.floor = seat.back.floor;
    if (opts.still) { Object.assign(cam, along(act.from, act.keys, Infinity).p); act = null; }
    on.onSeat(s.id);
  };
  const leave = () => { if (at !== null) { release(); on.onLeave(); } };

  const ray = new T.Raycaster();
  ray.far = REACH;
  const spotBoxes = THINGS.map((s) => new T.Box3().setFromCenterAndSize(new T.Vector3(...(s.at as [number, number, number])), new T.Vector3(...(s.size as [number, number, number]))));
  const point = new T.Vector3(), CAT_SIZE = new T.Vector3(0.45, 0.5, 0.45);
  const aim = () => {
    ray.setFromCamera(locked() ? new T.Vector2() : pointer, camera);
    const free = at === null;
    const hit = ray.intersectObjects(boxes.filter((b, i) => {
      // Rafın yanından ya da arkasından bakınca kutu görünmez, seçilmez de; üst kattan da alınmaz.
      const s = SLOTS[i];
      const [x, z] = [cam.x - s.at[0], cam.z - s.at[2]];
      return b.visible && Math.abs(cam.floor - s.floor) < 1.5 && x * s.face[0] + z * s.face[2] > 0.2 * Math.hypot(x, z);
    }), false)[0];
    let far = hit?.distance ?? NEARBY, thing: number | null = null;
    if (animals) spotBoxes[CAT].setFromCenterAndSize(animals.cat, CAT_SIZE);
    if (free) THINGS.forEach((s, i) => {
      if (i === CAT && (!animals || seat?.id === "cat")) return;
      const lift = spotBoxes[i].max.y - s.size[1] / 2 - cam.floor;
      if (lift < 0 || lift > 2 || (seat && Math.hypot(s.at[0] - cam.x, s.at[2] - cam.z) < 0.7) || !ray.ray.intersectBox(spotBoxes[i], point)) return;
      const d = point.distanceTo(camera.position);
      if (d < far) { far = d; thing = i; }
    });
    const edge = free ? shelf?.hit(ray, cam.floor > 1.5) ?? null : null;
    const read = edge && edge.far < Math.min(BROWSE, far) ? edge.game : null;
    if (read !== null) thing = null;
    const page = at === null ? null : bookAt(at)?.hit(ray) ?? null;
    const next = hit && thing === null && read === null && !page ? boxes.indexOf(hit.object as (typeof boxes)[number]) : null;
    if (thing !== spot) on.onSpot((spot = thing));
    if (read !== spine) { shelf?.point(read); on.onSpine((spine = read)); }
    canvas.style.cursor = next === null && spot === null && spine === null && page !== "left" ? "" : "pointer";
    if (next === hover) return;
    if (hover !== null) boxes[hover].material.color.setScalar(LIT);
    hover = next;
    if (hover !== null) boxes[hover].material.color.setScalar(POINTED);
    on.onHover(hover);
  };

  const look = (dx: number, dy: number, k: number) => {
    if (at !== null || leaving || act) return;
    goal = null;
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
    // Açık kitap arkasındaki rafı örter.
    const page = at === null ? null : bookAt(at)?.hit(ray) ?? null;
    if (page) return page === "left" ? on.onNote() : undefined;
    if (hover !== null && hover !== at) {
      if (locked()) document.exitPointerLock();
      return on.onPick(hover);
    }
    if (spot !== null) return use(spot);
    if (spine !== null) {
      if (locked()) document.exitPointerLock();
      return on.onOpen(titles[spine].gameId);
    }
    if (at !== null) return leave();
    // Fareyle bakmak için imleç odaya bırakılır; izin çıkmazsa sürükleyerek bakılır.
    if (!locked()) void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
  });
  listen(window, "pointercancel", () => { drag = null; });
  listen(document, "pointerlockchange", () => { drag = null; on.onLock(locked()); });
  listen(window, "keydown", (e: KeyboardEvent) => {
    if ((e.target as Element | null)?.closest?.("input, textarea")) return;
    if (!(e.code in KEYS) || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
    // Bir oyunun karşısında sağ ve sol ok komşu platine geçer; onu React karşılar.
    if (at !== null && (e.code === "ArrowLeft" || e.code === "ArrowRight")) return;
    e.preventDefault();
    held.add(e.code);
    stand();
    leave();
    wake();
  });
  listen(window, "keyup", (e: KeyboardEvent) => { held.delete(e.code); });
  // Küçültülünce çizim durur; ses de beklemeden susmalı.
  let lost = false, given = 0, over = false;
  const rest = () => sound.rest(!document.hasFocus() || document.hidden || lost);
  listen(window, "blur", () => { held.clear(); drag = null; rest(); });
  listen(window, "focus", rest);
  listen(document, "visibilitychange", rest);
  listen(canvas, "webglcontextlost", (e: Event) => { e.preventDefault(); lost = true; rest(); given = window.setTimeout(() => { over = true; on.onFail(); }, 8000); });
  listen(canvas, "webglcontextrestored", () => { if (over) return; lost = false; clearTimeout(given); cabin.reflect(renderer); });

  const size = () => {
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    // Dar pencerede de odanın genişliği görünsün.
    const fov = Math.min(78, Math.max(58, (2 * Math.atan(Math.tan(0.72) / camera.aspect) * 180) / Math.PI));
    camera.fov = fov;
    camera.updateProjectionMatrix();
    until = performance.now() + 1000;
  };
  const watch = new ResizeObserver(size);

  /** Yürünen yol kadar adım sesi. */
  const tread = (far: number, p: Foot) => {
    const steps = Math.floor(stride / 0.71);
    stride += far;
    if (Math.floor(stride / 0.71) > steps) sound.step(p.z > plan.deck[1] ? "earth" : onRug(p) ? "rug" : onStairs(p) ? "stairs" : "wood");
  };
  const advance = (dt: number) => {
    let gait = 0;
    let x = 0, y = 0;
    if (at === null && !seat && !leaving) for (const k of held) { x += KEYS[k][0]; y += KEYS[k][1]; }
    const len = Math.hypot(x, y) || 1;
    speed.lerp(new T.Vector2((x / len) * WALK, (y / len) * WALK), ease(9, dt));
    const pace = speed.length();
    if (at === null && !seat && !leaving && pace > 0.01) {
      if (goal && (x || y)) goal = { ...goal, x: cam.x, z: cam.z };
      const [s, c] = [Math.sin(cam.yaw), Math.cos(cam.yaw)];
      const p = step(cam, (speed.x * c - speed.y * s) * dt, (-speed.x * s - speed.y * c) * dt, plan);
      if (Math.hypot(p.x - cam.x, p.z - cam.z) > 0.002) tread(pace * dt, p);
      Object.assign(cam, p);
      if (goal) { goal.x = p.x; goal.z = p.z; goal.y = p.floor + EYE; }
    }
    if (act) {
      act.t += dt;
      const { p, done } = along(act.from, act.keys, act.t), k = ease(9, dt), [ox, oz] = [cam.x, cam.z];
      // Duraklar arasındaki köşeler yumuşar.
      cam.x += (p.x - cam.x) * k;
      cam.y += (p.y - cam.y) * k;
      cam.z += (p.z - cam.z) * k;
      cam.yaw += (nearTurn(cam.yaw, p.yaw) - cam.yaw) * k;
      cam.pitch += (p.pitch - cam.pitch) * k;
      const far = Math.hypot(cam.x - ox, cam.z - oz);
      if (cam.y - cam.floor > EYE - 0.12 && far > 0.002) { tread(far, cam); gait = Math.min(1, far / dt / WALK); }
      if (done && Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z) < 0.01) { Object.assign(cam, { x: p.x, y: p.y, z: p.z }); act = null; leaving = false; }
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
    // Merdivende göz basamak basamak değil, yumuşakça yükselir.
    if (!goal && !act && at === null && !seat) cam.y += (cam.floor + EYE - cam.y) * ease(9, dt);
    renderer.toneMappingExposure = INSIDE + (OUTSIDE - INSIDE) * Math.min(1, Math.max(0, (cam.z - 6.4) / 2.4));
    if (seat && !act) seat.since += dt;
    const move = opts.still || at !== null ? 0 : Math.max(gait, seat || act ? 0 : Math.min(1, pace / WALK));
    const bob = Math.sin(stride * 4.4) * 0.016 * move, sway = Math.cos(stride * 4.4 * 0.5) * 0.009 * move;
    // Otururken nefes alınır; sallanan koltuk giderek yavaşlayarak sallanır.
    const calm = seat && !opts.still ? Math.min(1, seat.since / 1.5) : 0;
    const rock = seat?.id === "rocker" ? calm * (0.022 + 0.05 * Math.exp(-seat.since / 14)) * Math.sin((seat.since * 2 * Math.PI) / 2.7) : 0;
    const breath = calm * 0.0035 * Math.sin(seat ? seat.since * 1.45 : 0);
    const [s, c] = [Math.sin(cam.yaw), Math.cos(cam.yaw)];
    camera.position.set(cam.x + sway * c - s * rock * 0.9, cam.y + bob + breath - Math.abs(rock) * 0.12, cam.z - sway * s - c * rock * 0.9);
    camera.rotation.set(cam.pitch - rock * 0.75, cam.yaw, 0);
  };

  let raf = 0, last = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    // Uygulama arkadayken (oyun açıkken) ekran kartını meşgul etmez: son kare durur, ateş donar.
    const front = document.hasFocus();
    rest();
    if (lost || document.hidden || (!front && now > until) || now - last < (front ? 1000 / 90 : 110)) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    advance(dt);
    cabin.tick(now / 1000, opts.still);
    for (const b of books) if (b.slot !== null) {
      const s = b.slot;
      b.wear(boxes[s].material.map);
      if (b.tick(dt)) boxes[s].visible = s < games.length;
    }
    camera.updateMatrixWorld();
    if (animals) { animals.tick(dt, now / 1000, camera, opts.still); sound.cat(cam, animals.cat, animals.purr()); }
    sound.hear(cam);
    aim();
    composer.render(dt);
  };

  host.prepend(canvas);
  size();
  watch.observe(host);
  raf = requestAnimationFrame(loop);

  return {
    show(next, spines) {
      shown++;
      games = next;
      titles = spines;
      worn = [];
      until = performance.now() + 4000;
      hover = null;
      const m = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0);
      let n = 0;
      boxes.forEach((b, i) => {
        wear(i, null);
        b.visible = i < games.length && !bookAt(i);
        b.material.color.setScalar(LIT);
        if (i >= games.length) return;
        const s = SLOTS[i];
        const hero = s.kind === "hero";
        // Rafta kapağın sol alt köşesinin önünde, baş köşede çerçevenin altında durur.
        q.setFromAxisAngle(up, Math.atan2(s.face[0], s.face[2]));
        const p = new T.Vector3(hero ? -s.w / 2 - 0.02 : -s.w / 2 + 0.028, -s.h / 2 - (hero ? 0.005 : 0.007), hero ? 0.13 : 0.036).applyQuaternion(q).add(new T.Vector3(...(s.at as [number, number, number])));
        cups.setMatrixAt(n++, m.compose(p, q, new T.Vector3().setScalar(hero ? 0.12 : 0.05)));
      });
      cups.count = n;
      cups.instanceMatrix.needsUpdate = true;
      const kind = JSON.stringify([games.length, spines.map((g) => [g.gameId, g.name])]);
      if (kind !== stock) {
        stock = kind;
        if (spine !== null) on.onSpine((spine = null));
        if (shelf) { scene.remove(shelf.object); shelf.dispose(); }
        shelf = openShelf(spines, SLOTS.slice(0, games.length), cabin.wall, aniso);
        scene.add(shelf.object);
      }
      // Kapaklar altışar altışar gelir; ağ ve ekran bir anda dolmaz.
      let next_ = 0;
      const turn = shown;
      const pull = async () => { while (!gone && turn === shown && next_ < games.length) await dressBox(next_++, 300); };
      for (let i = 0; i < 6; i++) void pull();
      if (at !== null) void dressBox(at, 600);
    },
    face(slot, instant) {
      if (slot === null) return release();
      if (seat?.id === "cat") animals?.part();
      if (seat) { seat = null; on.onSeat(null); }
      act = null;
      at = slot;
      cam.floor = SLOTS[slot].floor;
      leaving = false;
      until = performance.now() + 4000;
      held.clear();
      if (locked()) document.exitPointerLock();
      goal = facing(SLOTS[slot]);
      if (instant || opts.still) Object.assign(cam, goal);
      void dressBox(slot, 600);
      const open = bookAt(slot);
      for (const b of books) if (b !== open && b.slot !== null) b.close(opts.still);
      // Hızlı geçişte ikisi de yoldaysa biri hemen yerine konur.
      const book = open ?? books.find((b) => b.slot === null) ?? books[0];
      if (book.slot !== null && book !== open) boxes[book.slot].visible = book.slot < games.length;
      boxes[slot].visible = false;
      book.open(slot, games[slot]?.gameId ?? "", SLOTS[slot], goal, !!instant || opts.still);
      if (!instant) sound.play("page");
    },
    write: (slot, pages) => { bookAt(slot)?.write(pages); until = performance.now() + 1000; },
    use, stand,
    cat: !!animals,
    mute: (on_) => sound.mute(on_),
    volume: (v) => sound.set(v),
    pose: () => (seat ? { ...seat.back, y: seat.back.floor + EYE, yaw: cam.yaw, pitch: 0 } : goal && at === null ? { ...goal } : act ? { ...act.keys[act.keys.length - 1].p } : { ...cam, ...(at === null && settle(cam, plan)) }),
    dispose() {
      gone = true;
      cancelAnimationFrame(raf);
      clearTimeout(given);
      listeners.abort();
      watch.disconnect();
      if (locked()) document.exitPointerLock();
      sound.dispose();
      for (const b of books) b.dispose();
      boxes.forEach((_, i) => wear(i, null));
      cups.dispose();
      cup.dispose();
      cupLook.dispose();
      shelf?.dispose();
      animals?.dispose();
      cabin.dispose();
      bloom.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
