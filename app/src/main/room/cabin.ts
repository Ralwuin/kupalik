// Dağ evi: art/cabin'in yazdığı dosyaları three.js sahnesine çevirir. Işık yüzeylere pişmiş gelir (ateş ve lamba ayrı
// katman); burada yalnızca ateş titrer, parlak yüzeyler odayı yansıtır.
import * as T from "three";
import meta from "./assets/cabin.json";
import binUrl from "./assets/cabin.bin?url";
import calm0 from "./assets/calm0.webp";
import calm1 from "./assets/calm1.webp";
import calm2 from "./assets/calm2.webp";
import calm3 from "./assets/calm3.webp";
import fabric from "./assets/fabric.webp";
import fabricN from "./assets/fabric_n.webp";
import fire0 from "./assets/fire0.webp";
import fire1 from "./assets/fire1.webp";
import fire2 from "./assets/fire2.webp";
import fire3 from "./assets/fire3.webp";
import rug from "./assets/rug.webp";
import stone from "./assets/stone.webp";
import stoneN from "./assets/stone_n.webp";
import wood from "./assets/wood.webp";
import woodN from "./assets/wood_n.webp";
import { clock, embers, fire, flames } from "./effects";
import { frost, moonlit, sky, smoke, snow } from "./outside";

/** Malzemeler: pürüz, metal mi, doku, kabartma. */
const LOOK: Record<string, { rough: number; metal?: boolean; map?: string; bump?: string }> = {
  wood: { rough: 0.55, map: wood, bump: woodN }, stone: { rough: 0.85, map: stone, bump: stoneN }, fabric: { rough: 1, map: fabric, bump: fabricN },
  rug: { rough: 1, map: rug }, metal: { rough: 0.45, metal: true }, brass: { rough: 0.3, metal: true }, leather: { rough: 0.45 }, glaze: { rough: 0.25 },
  vinyl: { rough: 0.25 }, wax: { rough: 0.5 }, leaf: { rough: 0.55 }, cover: { rough: 0.38 }, cloth: { rough: 0.8 },
};
/** Kendi ışığını veren yüzeylerin parlaklığı. */
const GLOW: Record<string, number> = { glow: 2.4, ember: 2.6 };
type Baked = number | "vertex" | "flat" | "none";
const v3 = (p: number[]) => new T.Vector3(p[0], p[1], p[2]);

export interface Cabin {
  scene: T.Scene;
  /** Gözlerdeki kutular, `cabin.json`daki sırayla. */
  boxes: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[];
  /** Boş gözlere süs koyar. */
  dress: (empty: number[]) => void;
  tick: (seconds: number, still: boolean) => void;
  /** Ateş karıştırılır: birkaç saniye harlanır, kıvılcım çıkar. */
  flare: () => void;
  reflect: (r: T.WebGLRenderer) => void;
  dispose: () => void;
}

const shared = { uFlicker: { value: 1 }, uFire: { value: v3(meta.fire) }, uMax: { value: meta.lightMax } };

/** Pişmiş ışığı (ya da `flat` için düz ışığı) three'nin standart malzemesine takar. */
export function bake(m: T.MeshStandardMaterial, light: Baked, maps?: { fire: T.Texture; calm: T.Texture }) {
  const kind = light === "vertex" ? "BAKED_VERTEX" : light === "flat" ? "BAKED_FLAT" : "BAKED_MAP";
  m.defines = { ...m.defines, [kind]: "" };
  m.customProgramCacheKey = () => kind;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, maps && { uFireMap: { value: maps.fire }, uCalmMap: { value: maps.calm } });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>
        #ifdef BAKED_VERTEX
          attribute vec3 aFire; attribute vec3 aCalm; varying vec3 vFire; varying vec3 vCalm;
        #elif defined(BAKED_MAP)
          attribute vec2 aLight; varying vec2 vLight;
        #endif
        uniform vec3 uFire; varying vec3 vToFire;`)
      .replace("#include <project_vertex>", `#include <project_vertex>
        #ifdef BAKED_VERTEX
          vFire = aFire; vCalm = aCalm;
        #elif defined(BAKED_MAP)
          vLight = aLight;
        #endif
        vToFire = (viewMatrix * vec4(uFire, 1.0)).xyz - mvPosition.xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uFlicker; uniform float uMax; varying vec3 vToFire;
        #ifdef BAKED_VERTEX
          varying vec3 vFire; varying vec3 vCalm;
        #elif defined(BAKED_MAP)
          varying vec2 vLight; uniform sampler2D uFireMap; uniform sampler2D uCalmMap;
        #endif`)
      .replace("#include <lights_fragment_maps>", `
        #ifdef BAKED_FLAT
          vec3 bakedLight = vec3(0.55 + 0.45 * clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0));
        #else
          #ifdef BAKED_VERTEX
            vec3 f = vFire; vec3 k = vCalm;
          #else
            vec3 f = texture2D(uFireMap, vLight).rgb; vec3 k = texture2D(uCalmMap, vLight).rgb;
          #endif
          f = f * f * f * uMax; k = k * k * k * uMax;
          #ifdef USE_NORMALMAP
            // Pişen ışık yüzeyin ince kabartmasını bilmez; ışığın geldiği yöne göre burada eklenir.
            vec3 toFire = normalize(vToFire);
            f *= (0.45 + max(dot(normal, toFire), 0.0)) / (0.45 + max(dot(nonPerturbedNormal, toFire), 0.0));
            k *= (0.45 + max(dot(normal, geometryViewDir), 0.0)) / (0.45 + max(dot(nonPerturbedNormal, geometryViewDir), 0.0));
          #endif
          vec3 bakedLight = f * uFlicker + k;
        #endif
        irradiance += bakedLight * PI;
        #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
          // Işık almayan köşe yansıma da vermez.
          radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * clamp(dot(bakedLight, vec3(0.4, 0.5, 0.1)) * 3.0, 0.04, 1.0);
        #endif`);
  };
}

/** Uygulama dosyasını açar: köşe düzeni art/cabin/bake.py'de yazılı. */
function decode(buf: ArrayBuffer) {
  const n = meta.vertices;
  const i16 = new Int16Array(buf, 0, n * 16), i8 = new Int8Array(buf, 0, n * 32), u8 = new Uint8Array(buf, 0, n * 32), u16 = new Uint16Array(buf, 0, n * 16);
  const position = new Float32Array(n * 3), normal = new Int8Array(n * 3), color = new Uint16Array(n * 3), uv = new Float32Array(n * 2);
  const light = new Uint16Array(n * 2), fire = new Uint8Array(n * 3), calm = new Uint8Array(n * 3);
  const linear = Uint16Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2 * 65535);
  for (let i = 0; i < n; i++) {
    const s = i * 16, b = i * 32;
    for (let k = 0; k < 3; k++) {
      position[i * 3 + k] = i16[s + k] / 2000;
      normal[i * 3 + k] = i8[b + 8 + k];
      color[i * 3 + k] = linear[u8[b + 12 + k]];
      fire[i * 3 + k] = u8[b + 24 + k];
      calm[i * 3 + k] = u8[b + 28 + k];
    }
    for (let k = 0; k < 2; k++) {
      uv[i * 2 + k] = i16[s + 8 + k] / 1024;
      light[i * 2 + k] = u16[s + 10 + k];
    }
  }
  const attrs = { position: new T.BufferAttribute(position, 3), normal: new T.BufferAttribute(normal, 3, true), color: new T.BufferAttribute(color, 3, true), uv: new T.BufferAttribute(uv, 2), aLight: new T.BufferAttribute(light, 2, true), aFire: new T.BufferAttribute(fire, 3, true), aCalm: new T.BufferAttribute(calm, 3, true) };
  return { attrs, index: new Uint32Array(buf, n * 32, meta.indices) };
}

export async function loadCabin(anisotropy: number): Promise<Cabin> {
  const loader = new T.TextureLoader();
  const made: { dispose: () => void }[] = [];
  const keep = <X extends { dispose: () => void }>(x: X) => (made.push(x), x);
  const tex = async (url: string, data = false) => {
    const x = keep(await loader.loadAsync(url));
    x.colorSpace = data ? T.NoColorSpace : T.SRGBColorSpace;
    x.wrapS = x.wrapT = T.RepeatWrapping;
    x.anisotropy = anisotropy;
    return x;
  };
  const urls = { [wood]: false, [woodN]: true, [stone]: false, [stoneN]: true, [fabric]: false, [fabricN]: true, [rug]: false, [fire0]: true, [fire1]: true, [fire2]: true, [fire3]: true, [calm0]: true, [calm1]: true, [calm2]: true, [calm3]: true };
  const [buf, ...loaded] = await Promise.all([
    fetch(binUrl).then((r) => { if (!r.ok) throw new Error(`cabin.bin ${r.status}`); return new Response(r.body!.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(); }),
    ...Object.entries(urls).map(([u, data]) => tex(u, data)),
  ]);
  const map = Object.fromEntries(Object.keys(urls).map((u, i) => [u, loaded[i]]));
  for (const u of [fire0, fire1, fire2, fire3, calm0, calm1, calm2, calm3]) {
    // Haritanın parçaları birbirine karışmasın: küçültülmüş eşleri yok.
    map[u].generateMipmaps = false;
    map[u].minFilter = T.LinearFilter;
    map[u].wrapS = map[u].wrapT = T.ClampToEdgeWrapping;
  }
  const atlas = [{ fire: map[fire0], calm: map[calm0] }, { fire: map[fire1], calm: map[calm1] }, { fire: map[fire2], calm: map[calm2] }, { fire: map[fire3], calm: map[calm3] }];

  const { attrs, index } = decode(buf);
  const scene = new T.Scene();
  scene.background = new T.Color(0x02040a);
  const materials = new Map<string, T.Material>();
  const snowy = keep(moonlit(meta.glows, false)), pines = keep(moonlit(meta.glows, true));
  const make = (mat: string, light: Baked): T.Material => {
    if (mat === "outside") return snowy;
    if (mat in GLOW) {
      const m = keep(new T.MeshBasicMaterial({ vertexColors: true }));
      m.color.setScalar(GLOW[mat]);
      return m;
    }
    const l = LOOK[mat] ?? { rough: 0.9 };
    const m = keep(new T.MeshStandardMaterial({ vertexColors: true, roughness: l.rough, metalness: l.metal ? 1 : 0, map: l.map ? map[l.map] : null, normalMap: l.bump ? map[l.bump] : null }));
    if (mat === "shade") m.emissive.set("#f0b469").multiplyScalar(0.75);
    bake(m, light, typeof light === "number" ? atlas[light] : undefined);
    return m;
  };
  const material = (mat: string, light: Baked) => {
    const key = `${mat}|${light}`;
    if (!materials.has(key)) materials.set(key, make(mat, light));
    return materials.get(key)!;
  };

  const boxes: Cabin["boxes"] = [];
  const props = new Map<string, { geo: T.BufferGeometry; mat: string }[]>();
  for (const e of meta.meshes) {
    const geo = keep(new T.BufferGeometry());
    // Her parça ortak köşe dizisinin kendi aralığını kullanır.
    const part = index.subarray(e.start, e.start + e.count);
    let lo = Infinity, hi = 0;
    for (const i of part) { if (i < lo) lo = i; if (i > hi) hi = i; }
    geo.setIndex(new T.BufferAttribute(part.map((i) => i - lo), 1));
    for (const [name, a] of Object.entries(attrs)) {
      if ((name === "aLight" && typeof e.light !== "number") || ((name === "aFire" || name === "aCalm") && e.light !== "vertex")) continue;
      geo.setAttribute(name, new T.BufferAttribute(a.array.subarray(lo * a.itemSize, (hi + 1) * a.itemSize), a.itemSize, a.normalized));
    }
    if (e.unit) geo.scale(2000 / e.unit, 2000 / e.unit, 2000 / e.unit);
    if (e.light === "tree") {
      const at = meta.trees.filter((t) => t[0] === Number(e.name.slice(4)));
      const im = keep(new T.InstancedMesh(geo, pines, at.length));
      at.forEach(([, x, y, z, s, turn], n) => im.setMatrixAt(n, new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), turn), new T.Vector3(s, s, s))));
      im.computeBoundingSphere();
      scene.add(im);
      continue;
    }
    if (e.light === "flat") {
      props.set(e.name, [...(props.get(e.name) ?? []), { geo, mat: e.mat }]);
      continue;
    }
    const slot = /^goz(\d+)$/.exec(e.name);
    const mesh = new T.Mesh(geo, slot ? (make(e.mat, e.light as Baked) as T.MeshStandardMaterial) : material(e.mat, e.light as Baked));
    mesh.name = e.name;
    scene.add(mesh);
    if (slot) {
      mesh.visible = false;
      boxes[Number(slot[1])] = mesh as Cabin["boxes"][number];
    }
  }

  const flare = { value: 0 };
  const effects = [fire(v3(meta.fire), flare), flames(meta.flames as [number, number, number][]), embers(v3(meta.fire), flare), clock(v3(meta.clock.at), v3(meta.clock.swing)), sky(), snow(meta.size), smoke(meta.smoke), frost(meta.panes)];
  for (const e of effects) { scene.add(e.object); keep(e); }

  const kinds = [...props.keys()].sort();
  const dressed = new T.Group();
  scene.add(dressed);
  const undress = () => { for (const o of dressed.children) (o as T.InstancedMesh).dispose(); dressed.clear(); };
  const dress = (empty: number[]) => {
    undress();
    const by = new Map<string, number[]>();
    // Her göze süs konmaz; arada boşluk kalınca raf derli toplu durur.
    for (const i of empty) {
      const k = (i * 5 + (i >> 2)) % 8;
      if (meta.slots[i].kind === "box" && k < kinds.length) by.set(kinds[k], [...(by.get(kinds[k]) ?? []), i]);
    }
    for (const [name, at] of by) for (const { geo, mat } of props.get(name)!) {
      const im = new T.InstancedMesh(geo, material(mat, "flat"), at.length);
      at.forEach((i, n) => {
        const s = meta.slots[i];
        const turn = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.atan2(s.face[0], s.face[2]) + ((i * 37) % 11 - 5) * 0.04);
        im.setMatrixAt(n, new T.Matrix4().compose(new T.Vector3(s.at[0], s.at[1] - s.h / 2 - 0.004, s.at[2]), turn, new T.Vector3(1, 1, 1)));
        im.setColorAt(n, new T.Color(s.fire[0] + s.calm[0], s.fire[1] + s.calm[1], s.fire[2] + s.calm[2]));
      });
      im.computeBoundingSphere();
      dressed.add(im);
    }
  };

  const cat = scene.children.filter((o) => o.name === "kedi");
  let env: T.WebGLRenderTarget | null = null;
  let seen = 0, stirred = -Infinity;
  return {
    scene, boxes, dress,
    tick(s, still) {
      seen = s;
      const since = s - stirred;
      flare.value = still || since > 6 ? 0 : Math.min(1, since * 4) * Math.exp(-since * 0.75);
      shared.uFlicker.value = still ? 1 : 1 + flare.value * 0.55 + 0.1 * Math.sin(s * 9.1) * Math.sin(s * 3.7) + 0.07 * Math.sin(s * 17.3 + 1) + 0.05 * Math.sin(s * 5.3);
      for (const e of effects) e.tick(still ? 1.3 : s);
      snowy.tick(s);
      if (!still) pines.tick(s);
      // Uyuyan kedi: üç saniyede bir soluk.
      for (const o of cat) o.scale.y = still ? 1 : 1 + 0.022 * Math.sin((s * 2 * Math.PI) / 3);
    },
    flare: () => { stirred = seen; },
    reflect(r) {
      // Parlak yüzeylerin yansıması odanın kendisinden çekilir.
      const p = new T.PMREMGenerator(r);
      const next = p.fromScene(scene, 0.02, 0.05, 40, { position: new T.Vector3(0, 1.4, -0.4) });
      scene.environment = next.texture;
      env?.dispose();
      env = next;
      p.dispose();
    },
    dispose() {
      undress();
      env?.dispose();
      for (const m of made) m.dispose();
    },
  };
}
