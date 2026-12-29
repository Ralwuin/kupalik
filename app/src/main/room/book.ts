// Raftan çekilip kitap gibi açılan platin kutusu: solda not, sağda platin kartı.
import * as T from "three";
import { bake } from "./cabin";
import type { Pose, Slot } from "./layout";

/** Kapalı kitabın boyu, metre; raftaki kutuyla aynı. */
const W = 0.25, H = 0.375, THICK = 0.026;
const PAGE = { w: W - 0.008, h: H - 0.012 };
const LEAVES = 3, COLS = 14;
/** Kitabın gözden uzaklığı. */
const NEAR = 0.5;
const OPEN = 1.7, CLOSE = 0.75;

const smooth = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

export interface Pages { left: HTMLCanvasElement; right: HTMLCanvasElement }
export interface Book {
  object: T.Group;
  slot: number | null;
  /** `game`: başka oyunun kitabıysa eski sayfalar hemen boşalır. */
  open: (slot: number, game: string, at: Slot, eye: Pose, instant: boolean) => void;
  close: (instant: boolean) => void;
  wear: (cover: T.Texture | null) => void;
  write: (p: Pages) => void;
  /** Kitap yerine dönünce `true`. */
  tick: (dt: number) => boolean;
  /** Işın sayfalara değdi mi. */
  hit: (ray: T.Raycaster) => "left" | "right" | null;
  dispose: () => void;
}

export function makeBook(anisotropy: number): Book {
  const made: { dispose: () => void }[] = [];
  const keep = <X extends { dispose: () => void }>(x: X) => (made.push(x), x);
  const mat = (color: T.ColorRepresentation, rough: number, side: T.Side = T.FrontSide) => {
    const m = keep(new T.MeshStandardMaterial({ color, roughness: rough, side, envMapIntensity: 0.5 }));
    bake(m, "flat");
    return m;
  };
  const cloth = mat(0x2a140c, 0.6), paper = mat(new T.Color(0.62, 0.5, 0.34), 1), art = mat(0xc9bba6, 0.42);
  const pageLook = (side: T.Side) => mat(new T.Color(1.02, 0.86, 0.64), 0.95, side);

  const object = new T.Group();
  // Sırt x=0'da; kapalıyken kitap sağa, +x'e uzanır, ön yüzü +z'ye bakar.
  const body = new T.Group();
  object.add(body);
  object.visible = false;
  const box = (w: number, h: number, d: number, x: number, z: number, m: T.Material, to: T.Object3D) => {
    const b = new T.Mesh(keep(new T.BoxGeometry(w, h, d)), m);
    b.position.set(x, 0, z);
    to.add(b);
    return b;
  };
  box(W, H, 0.003, W / 2, 0.0015, cloth, body);
  box(0.004, H, THICK, 0, THICK / 2, cloth, body);
  box(PAGE.w - 0.002, PAGE.h, THICK - 0.008, PAGE.w / 2 + 0.001, THICK / 2 - 0.0005, paper, body);
  const lid = new T.Group();
  lid.position.z = THICK;
  body.add(lid);
  box(W, H, 0.003, W / 2, -0.0015, cloth, lid);
  const front = new T.Mesh(keep(new T.PlaneGeometry(W, H)), art);
  front.position.set(W / 2, 0, 0.0003);
  lid.add(front);

  const blank = () => {
    const c = Object.assign(document.createElement("canvas"), { width: 4, height: 4 });
    const x = c.getContext("2d")!;
    x.fillStyle = "#efe4cd";
    x.fillRect(0, 0, 4, 4);
    return c;
  };
  const texture = (c: HTMLCanvasElement) => { const x = new T.CanvasTexture(c); x.colorSpace = T.SRGBColorSpace; x.anisotropy = anisotropy; return x; };
  const empty = keep(texture(blank()));
  const right = new T.Mesh(keep(new T.PlaneGeometry(PAGE.w, PAGE.h)), pageLook(T.FrontSide));
  right.position.set(PAGE.w / 2 + 0.002, 0, THICK - 0.0042);
  body.add(right);

  // Dönen yapraklar: iki yüz aynı köşeleri paylaşır; en alttakinin arkası sol sayfadır.
  const leaves = Array.from({ length: LEAVES }, () => {
    const face = keep(new T.PlaneGeometry(PAGE.w, PAGE.h, COLS, 1));
    const back = keep(face.clone());
    back.setAttribute("position", face.attributes.position);
    back.setAttribute("normal", face.attributes.normal);
    // Yaprak kıpırdadıkça sınırı değişir; tıklama için baştan geniş tutulur.
    face.boundingSphere = back.boundingSphere = new T.Sphere(new T.Vector3(), 1);
    const uv = back.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    const a = new T.Mesh(face, pageLook(T.FrontSide)), b = new T.Mesh(back, pageLook(T.BackSide));
    a.frustumCulled = b.frustumCulled = false;
    body.add(a, b);
    return { face, a, b };
  });
  const left = leaves[0].b;
  for (const m of [right, ...leaves.flatMap((l) => [l.a, l.b])]) m.material.map = empty;

  /** Yaprağı sırttan `turn` (0 sağda, 1 solda) kadar çevirir; ortadayken bükülür. */
  const bend = (i: number, turn: number) => {
    const { face } = leaves[i];
    const p = face.attributes.position, n = face.attributes.normal;
    const depth = (THICK - 0.0040 + i * 0.0002) * (1 - turn) + (THICK + 0.0034 + (LEAVES - 1 - i) * 0.0003) * turn;
    const curl = Math.sin(turn * Math.PI) * 1.25;
    let x = 0.002 * (1 - 2 * turn), z = depth;
    const dx = PAGE.w / COLS;
    for (let c = 0; c <= COLS; c++) {
      // Uç geriden gelir; açıkken yaprak sırtta hafifçe kabarır.
      const a = turn * Math.PI - curl * (c / COLS - 0.25) + (1 - c / COLS) ** 3 * 0.32 * (1 - 2 * turn) * smooth(0, 0.2, turn);
      for (const r of [0, 1]) {
        const k = r * (COLS + 1) + c;
        p.setXYZ(k, x, (r ? -1 : 1) * PAGE.h / 2, z);
        n.setXYZ(k, -Math.sin(a), 0, Math.cos(a));
      }
      x += Math.cos(a) * dx;
      z += Math.sin(a) * dx;
      if (turn > 0.98) z = Math.max(z, depth);
    }
    p.needsUpdate = n.needsUpdate = true;
  };

  const home = { p: new T.Vector3(), q: new T.Quaternion(), s: 1 }, out = { p: new T.Vector3(), q: new T.Quaternion() };
  let t = 0, dir = 0;
  let mine: T.Texture[] = [];
  let game = "";
  const clear = () => {
    for (const x of mine) x.dispose();
    mine = [];
    for (const m of [left, right]) (m.material as T.MeshStandardMaterial).map = empty;
  };
  const draw = () => {
    const slide = smooth(0, 0.42, t), open = smooth(0.3, 0.8, t);
    object.position.lerpVectors(home.p, out.p, slide);
    object.quaternion.slerpQuaternions(home.q, out.q, slide);
    object.scale.setScalar(home.s + (1 - home.s) * slide);
    // Kapalıyken kitabın ortası, açıkken sırtı ortada durur.
    body.position.set(-W / 2 * (1 - open), 0, -THICK);
    lid.rotation.y = -open * Math.PI;
    for (let i = 0; i < LEAVES; i++) bend(i, smooth(0.38 + (LEAVES - 1 - i) * 0.1, 0.72 + (LEAVES - 1 - i) * 0.14, t));
  };

  const book: Book = {
    object,
    slot: null,
    open(slot, id, at, eye, instant) {
      if (id !== game) clear();
      game = id;
      book.slot = slot;
      home.p.set(at.at[0], at.at[1], at.at[2]);
      home.q.setFromEuler(new T.Euler(-Math.asin(at.face[1]), Math.atan2(at.face[0], at.face[2]), 0, "YXZ"));
      home.s = at.w / W;
      const look = new T.Vector3(-Math.sin(eye.yaw), 0, -Math.cos(eye.yaw));
      out.p.set(eye.x, eye.y + 0.035, eye.z).addScaledVector(look, NEAR);
      out.q.setFromAxisAngle(new T.Vector3(0, 1, 0), eye.yaw);
      t = instant ? 1 : 0;
      dir = 1;
      object.visible = true;
      draw();
    },
    close(instant) { dir = -1; if (instant) t = 0; },
    wear(cover) {
      if (art.map === cover) return;
      art.map = cover;
      art.needsUpdate = true;
    },
    write(p) {
      for (const x of mine) x.dispose();
      const [l, r] = (mine = [texture(p.left), texture(p.right)]);
      (left.material as T.MeshStandardMaterial).map = l;
      right.material.map = r;
    },
    tick(dt) {
      if (!dir) return false;
      t = Math.min(1, Math.max(0, t + (dir * dt) / (dir > 0 ? OPEN : CLOSE)));
      draw();
      if (dir > 0) { if (t === 1) dir = 0; return false; }
      if (t > 0) return false;
      dir = 0;
      object.visible = false;
      book.slot = null;
      clear();
      art.map = null;
      return true;
    },
    hit(ray) {
      if (!object.visible || t < 0.9) return null;
      const h = ray.intersectObjects([left, right, front], false)[0];
      return h ? (h.object === right ? "right" : "left") : null;
    },
    dispose() {
      for (const x of mine) x.dispose();
      for (const m of made) m.dispose();
    },
  };
  return book;
}
