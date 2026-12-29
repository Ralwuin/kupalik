// Dağ evi: art/cabin'in yazdığı dosyaları three.js sahnesine çevirir. Işık yüzeylere pişmiş gelir (ateş ve lamba ayrı
// katman); burada yalnızca ateş titrer, parlak yüzeyler odayı yansıtır.
import * as T from "three";
import meta from "./assets/cabin.json";
import binUrl from "./assets/cabin.bin?url";
import calm0 from "./assets/calm0.webp";
import calm1 from "./assets/calm1.webp";
import calm2 from "./assets/calm2.webp";
import fire0 from "./assets/fire0.webp";
import fire1 from "./assets/fire1.webp";
import fire2 from "./assets/fire2.webp";
import { clock, embers, fire, flames, smoke } from "./effects";
import type { Slot } from "./layout";
import { blaze, forest, pines, rain, sky, splashes, wetGlass } from "./outside";

/** art/cabin/textures.py'nin yazdığı dokular: <ad>.webp renk, <ad>_n.webp kabartma (kırmızı, yeşil) ve pürüz (mavi). */
const DOKU = import.meta.glob<string>("./assets/doku/*.webp", { eager: true, query: "?no-inline", import: "default" });
const doku = (name: string) => DOKU[`./assets/doku/${name}.webp`];
/** `model`: hazır eşya, dokusu kendine özel; öbürleri yüzeye döşenir. */
interface Look { key?: string; model?: boolean; rough?: number | number[]; bump?: number; color?: number[] }
const LOOKS = meta.looks as Record<string, Look>;
interface Part { mat: string; light: Baked | "inst"; start: number; count: number; unit: number; uv: number; at?: number[][] }
/** Yaprağın arkası da görünür. */
const LEAF = /leaves|fern|plant_04/;
/** `wall`: kitaplığın, `hero`: şöminenin üstündeki kapağın ışığı; haritadaki yeri dünyadaki yerinden bulunur. */
type Baked = number | "vertex" | "flat" | "none" | "wall" | "hero";
const v3 = (p: number[]) => new T.Vector3(p[0], p[1], p[2]);

export interface Cabin {
  scene: T.Scene;
  /** Gözlerdeki kutular, `cabin.json`daki sırayla. */
  boxes: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[];
  /** Kitaplık duvarının ışığı: oraya dizilenler bununla aydınlanır. */
  wall: Light;
  tick: (seconds: number, still: boolean) => void;
  /** Ocak ya da kamp ateşi karıştırılır: birkaç saniye harlanır, kıvılcım çıkar. */
  flare: (camp: boolean) => void;
  reflect: (r: T.WebGLRenderer) => void;
  dispose: () => void;
}

export interface Light { fire: T.Texture; calm: T.Texture }

const shared = { uFlicker: { value: 1 }, uBlaze: { value: 1 }, uFire: { value: v3(meta.fire) }, uCamp: { value: v3(meta.camp) }, uMax: { value: meta.lightMax } };

/** Pişmiş ışığı (ya da `flat` için düz ışığı) three'nin standart malzemesine takar. */
export function bake(m: T.MeshStandardMaterial, light: Baked, maps?: Light) {
  const kind = light === "vertex" ? "BAKED_VERTEX" : light === "flat" ? "BAKED_FLAT" : "BAKED_MAP";
  const place = light === "wall" ? "PLACE_WALL" : light === "hero" ? "PLACE_HERO" : "PLACE_OWN";
  m.defines = { ...m.defines, [kind]: "", [place]: "" };
  m.customProgramCacheKey = () => kind + place;
  // Kaplanan pürüz aralığı; dokusuz malzemede kullanılmaz.
  const rough = { value: (m.userData.rough as T.Vector2 | undefined) ?? new T.Vector2(0, 1) };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { uRough: rough }, maps && { uFireMap: { value: maps.fire }, uCalmMap: { value: maps.calm } });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>
        #ifdef BAKED_VERTEX
          attribute vec3 aFire; attribute vec3 aCalm; varying vec3 vFire; varying vec3 vCalm;
        #elif defined(BAKED_MAP)
          varying vec2 vLight;
          #ifdef PLACE_OWN
            attribute vec2 aLight;
          #endif
        #endif
        uniform vec3 uFire; uniform vec3 uCamp; uniform float uFlicker; uniform float uBlaze; varying vec3 vToFire; varying float vFlicker;`)
      .replace("#include <project_vertex>", `#include <project_vertex>
        #ifdef BAKED_VERTEX
          vFire = aFire; vCalm = aCalm;
        #elif defined(BAKED_MAP)
          #ifdef PLACE_OWN
            vLight = aLight;
          #else
            vec4 placed = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              placed = instanceMatrix * placed;
            #endif
            placed = modelMatrix * placed;
            #ifdef PLACE_WALL
              vLight = vec2(placed.x / ${(2 * meta.wall[0]).toFixed(3)} + 0.5, placed.y / ${meta.wall[1].toFixed(3)});
            #else
              // Yeri art/cabin/house.py chart("bas") ile aynı.
              vLight = vec2(0.01 + (placed.z - ${(meta.slots[0].at[2] - 0.2).toFixed(3)}) * 0.125, 0.93 + (placed.y - 1.85) * 0.1);
            #endif
          #endif
        #endif
        // Dışarıdakiler kamp ateşiyle, içeridekiler ocakla titrer.
        bool camped = (modelMatrix * vec4(transformed, 1.0)).z > 7.6;
        vFlicker = camped ? uBlaze : uFlicker;
        vToFire = (viewMatrix * vec4(camped ? uCamp : uFire, 1.0)).xyz - mvPosition.xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying float vFlicker; uniform float uMax; uniform vec2 uRough; varying vec3 vToFire;
        #ifdef BAKED_VERTEX
          varying vec3 vFire; varying vec3 vCalm;
        #elif defined(BAKED_MAP)
          varying vec2 vLight; uniform sampler2D uFireMap; uniform sampler2D uCalmMap;
        #endif`)
      .replace("#include <roughnessmap_fragment>", `
        #ifdef USE_NORMALMAP
          float roughnessFactor = mix(uRough.x, uRough.y, texture2D(normalMap, vNormalMapUv).b);
        #else
          float roughnessFactor = roughness;
        #endif`)
      .replace("#include <normal_fragment_maps>", `
        // Yönü belirsiz bir köşe ekranda patlayan beyaz bir leke bırakır.
        if (!(dot(normal, normal) > 0.5)) { normal = normalize(vViewPosition); nonPerturbedNormal = normal; }
        #ifdef USE_NORMALMAP
          vec2 bump = (texture2D(normalMap, vNormalMapUv).xy * 2.0 - 1.0) * normalScale;
          vec3 rough3 = tbn * vec3(bump, sqrt(max(1.0 - dot(bump, bump), 0.05)));
          if (dot(rough3, rough3) > 0.01) normal = normalize(rough3);
        #endif`)
      .replace("#include <lights_fragment_maps>", `
        #ifdef BAKED_FLAT
          vec3 bakedLight = vec3(0.20 + 0.17 * clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0));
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
          // En karanlık köşe de simsiyah kalmaz: göz alışır.
          vec3 bakedLight = f * vFlicker + k + vec3(0.0100, 0.0072, 0.0050);
          // Alevin dibindeki yüzey patlamasın.
          bakedLight /= 1.0 + 0.8 * max(bakedLight.r, max(bakedLight.g, bakedLight.b));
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
  const position = new Int16Array(n * 3), normal = new Int8Array(n * 3), color = new Uint16Array(n * 3), uv = new Int16Array(n * 2);
  const light = new Uint16Array(n * 2), fire = new Uint8Array(n * 3), calm = new Uint8Array(n * 3);
  const linear = Uint16Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2 * 65535);
  for (let i = 0; i < n; i++) {
    const s = i * 16, b = i * 32;
    for (let k = 0; k < 3; k++) {
      position[i * 3 + k] = i16[s + k];
      normal[i * 3 + k] = i8[b + 8 + k];
      color[i * 3 + k] = linear[u8[b + 12 + k]];
      fire[i * 3 + k] = u8[b + 24 + k];
      calm[i * 3 + k] = u8[b + 28 + k];
    }
    for (let k = 0; k < 2; k++) {
      uv[i * 2 + k] = i16[s + 8 + k];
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
  const parts = meta.meshes as unknown as Part[];
  const keys = [...new Set(parts.map((p) => LOOKS[p.mat].key).filter((k) => k !== undefined))];
  const lights = [fire0, fire1, fire2, calm0, calm1, calm2];
  const [buf, trees, colors, bumps, baked] = await Promise.all([
    fetch(binUrl).then((r) => { if (!r.ok) throw new Error(`cabin.bin ${r.status}`); return new Response(r.body!.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(); }),
    pines(loader, anisotropy),
    Promise.all(keys.map((k) => tex(doku(k)))), Promise.all(keys.map((k) => tex(doku(`${k}_n`), true))), Promise.all(lights.map((u) => tex(u, true))),
  ]);
  for (const m of baked) {
    // Haritanın parçaları birbirine karışmasın: küçültülmüş eşleri yok.
    m.generateMipmaps = false;
    m.minFilter = T.LinearFilter;
    m.wrapS = m.wrapT = T.ClampToEdgeWrapping;
  }
  const atlas: Light[] = [0, 1, 2].map((i) => ({ fire: baked[i], calm: baked[i + 3] }));

  const { attrs, index } = decode(buf);
  const scene = new T.Scene();
  scene.background = new T.Color(0x040506);
  const make = (mat: string, light: Baked | "inst"): T.Material => {
    const l = LOOKS[mat], k = keys.indexOf(l.key ?? "");
    if (mat === "ember") {
      const m = keep(new T.MeshBasicMaterial({ vertexColors: true }));
      m.color.setScalar(0.75);
      return m;
    }
    if (light === "inst" || light === "none") return keep(forest(colors[k], LEAF.test(mat)));
    const m = keep(new T.MeshStandardMaterial({ vertexColors: true, side: LEAF.test(mat) ? T.DoubleSide : T.FrontSide, metalness: 0, map: colors[k] ?? null, normalMap: bumps[k] ?? null }));
    if (l.color) m.color.setRGB(l.color[0], l.color[1], l.color[2]);
    // Kanepenin derisi neredeyse simsiyah: loşta biçimi seçilsin.
    if (mat === "sofa_02") m.color.setRGB(2.0, 1.85, 1.7);
    if (typeof l.rough === "number") m.roughness = l.rough;
    // Hazır eşyalar ışığı fazla yansıtmasın diye en pürüzsüz halleri yumuşatılır.
    m.userData.rough = Array.isArray(l.rough) ? new T.Vector2(l.rough[0], l.rough[1]) : new T.Vector2(0.34, 1);
    m.normalScale.setScalar(l.bump ?? 1);
    bake(m, light, typeof light === "number" ? atlas[light] : undefined);
    return m;
  };

  for (const e of parts) {
    const geo = keep(new T.BufferGeometry());
    // Her parça ortak köşe dizisinin kendi aralığını kullanır.
    const part = index.subarray(e.start, e.start + e.count);
    let lo = Infinity, hi = 0;
    for (const i of part) { if (i < lo) lo = i; if (i > hi) hi = i; }
    geo.setIndex(new T.BufferAttribute(part.map((i) => i - lo), 1));
    for (const [name, a] of Object.entries(attrs)) {
      if ((name === "aLight" && typeof e.light !== "number") || ((name === "aFire" || name === "aCalm") && e.light !== "vertex")) continue;
      const own = a.array.subarray(lo * a.itemSize, (hi + 1) * a.itemSize);
      const scale = name === "position" ? e.unit : name === "uv" ? e.uv : 0;
      geo.setAttribute(name, scale ? new T.BufferAttribute(Float32Array.from(own, (v) => v / scale), a.itemSize) : new T.BufferAttribute(own, a.itemSize, a.normalized));
    }
    const m = make(e.mat, e.light);
    if (!e.at) { scene.add(new T.Mesh(geo, m)); continue; }
    const im = keep(new T.InstancedMesh(geo, m, e.at.length));
    e.at.forEach(([x, y, z, s, turn], n) => im.setMatrixAt(n, new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), turn), new T.Vector3(s, s, s))));
    im.computeBoundingSphere();
    scene.add(im);
  }

  // Kapaklar: önü görsel, yanları görselin kenar rengi.
  const box = keep(new T.BoxGeometry(1, 1, 1));
  const uv = box.attributes.uv, n = box.attributes.normal;
  for (let i = 0; i < uv.count; i++) if (n.getZ(i) < 0.5) uv.setXY(i, 0.015, n.getY(i) > 0.5 ? 0.985 : uv.getY(i));
  const boxes: Cabin["boxes"] = (meta.slots as Slot[]).map((s) => {
    const m = keep(new T.MeshStandardMaterial({ roughness: 0.6 }));
    bake(m, s.kind === "hero" ? "hero" : "wall", atlas[1]);
    const b = new T.Mesh(box, m);
    b.position.set(s.at[0], s.at[1], s.at[2]);
    b.rotation.set(-Math.asin(s.face[1]), Math.atan2(s.face[0], s.face[2]), 0, "YXZ");
    b.scale.set(s.w, s.h, 0.02);
    b.visible = false;
    scene.add(b);
    return b;
  });

  const flare = { value: 0 }, puff = { value: 0 }, camp = v3(meta.camp);
  const glass = wetGlass();
  const effects = [fire(v3(meta.fire), flare), flames(meta.flames as [number, number, number][]), embers(v3(meta.fire), flare), fire(camp, puff, true), embers(camp, puff, 1.7), smoke(camp), clock(v3(meta.clock)), sky(), trees, rain(), splashes(), glass];
  for (const e of effects) { scene.add(e.object); keep(e); }

  let env: T.WebGLRenderTarget | null = null;
  let seen = 0;
  const stirred = [-Infinity, -Infinity];
  const burst = (since: number) => (since > 6 ? 0 : Math.min(1, since * 4) * Math.exp(-since * 0.75));
  return {
    scene, boxes, wall: atlas[1],
    tick(s, still) {
      seen = s;
      flare.value = still ? 0 : burst(s - stirred[0]);
      puff.value = still ? 0 : burst(s - stirred[1]);
      shared.uBlaze.value = still ? 1 : 1 + puff.value * 0.5 + 0.12 * Math.sin(s * 8.3 + 2) * Math.sin(s * 3.1) + 0.09 * Math.sin(s * 15.7) + 0.06 * Math.sin(s * 4.7);
      blaze(shared.uBlaze.value);
      shared.uFlicker.value = still ? 1 : 1 + flare.value * 0.55 + 0.1 * Math.sin(s * 9.1) * Math.sin(s * 3.7) + 0.07 * Math.sin(s * 17.3 + 1) + 0.05 * Math.sin(s * 5.3);
      for (const e of effects) e.tick(still ? 1.3 : s);
    },
    flare: (camp) => { stirred[camp ? 1 : 0] = seen; },
    reflect(r) {
      // Parlak yüzeylerin yansıması odanın kendisinden çekilir.
      const p = new T.PMREMGenerator(r);
      const next = p.fromScene(scene, 0.02, 0.05, 40, { position: new T.Vector3(-0.4, 1.7, 1) });
      scene.environment = next.texture;
      env?.dispose();
      env = next;
      p.dispose();
      glass.look(r, scene);
    },
    dispose() {
      env?.dispose();
      for (const m of made) m.dispose();
    },
  };
}
