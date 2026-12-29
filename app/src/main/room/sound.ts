// Evin sesleri: ateş, yağmur, saat, müzik ve dokununca çıkan sesler. Hepsi gerçek kayıt; art/cabin/sounds.py hazırlar.
import plan from "./assets/cabin.json";
import bird from "./assets/bird.webm";
import fire from "./assets/fire.webm";
import flare from "./assets/flare.webm";
import music from "./assets/music.webm";
import page from "./assets/page.webm";
import purr from "./assets/purr.webm";
import rain from "./assets/rain.webm";
import roof from "./assets/roof.webm";
import steps from "./assets/steps.webm";
import tick from "./assets/tick.webm?no-inline";
import type { Pose } from "./layout";

// Küçük dosya koda gömülürse uygulamanın güvenlik kuralı okumasına izin vermez; bu yüzden tick ayrı dosya kalır.
const FILES = { bird, fire, flare, page, purr, rain, roof, steps, tick };
type Name = keyof typeof FILES;
// Beş dakikalık parça belleğe açılmaz, çalarken okunur.
/** Döngülerin gerçek boyu (saniye); dosyada başın yarım saniyesi sona da eklidir. */
const LOOP: Partial<Record<Name, number>> = { fire: 37, purr: 8.4, rain: 42, roof: 42, tick: 7.98 };
const FIRE = plan.fire, PLAYER = plan.spots.find((s) => s.id === "music")!.at, CLOCK = plan.clock, CAMP = plan.camp;
/** Açık kapı: yağmurun sesi içeri buradan girer. */
const DOOR = [0, 1.2, 7.5];

/** Kullanıcının ayarladığı sesler, 0-100. `all` hepsini birden kısar. */
export interface Volumes { all: number; fire: number; rain: number; music: number }
/** Kulak sesi eşit adımlarla duymaz: ortadaki ayar yarı ses gibi gelsin. */
const loud = (v: number) => (Math.min(100, Math.max(0, v)) / 100) ** 1.7;

export interface Sound {
  /** Dinleyenin yeri değişti. */
  hear: (p: Pose) => void;
  play: (name: "page" | "flare" | "blaze") => void;
  /** Kedinin yeri ve mırıltısının gücü. */
  cat: (p: Pose, at: { x: number; y: number; z: number }, purr: number) => void;
  /** Kuş bir kez öter. */
  chirp: (p: Pose, at: { x: number; y: number; z: number }) => void;
  set: (v: Volumes) => void;
  step: (on: "wood" | "stairs" | "rug" | "earth") => void;
  /** Müziği çalar ya da durdurur; yeni halini döndürür. */
  music: () => boolean;
  playing: () => boolean;
  mute: (on: boolean) => void;
  /** Uygulama arkadayken susar. */
  rest: (on: boolean) => void;
  dispose: () => void;
}

/** Uzaklaştıkça azalan ses: `near` metrede yarıya iner. */
const fade = (p: Pose, at: number[], near: number) => 1 / (1 + (((p.x - at[0]) ** 2 + (p.y - at[1]) ** 2 + (p.z - at[2]) ** 2) / near ** 2));
/** -1 sol, 1 sağ kulak. */
const side = (p: Pose, at: number[]) => {
  const [dx, dz] = [at[0] - p.x, at[2] - p.z];
  return ((dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw)) / Math.max(1.2, Math.hypot(dx, dz))) * 0.55;
};

/** Ses aygıtı açılamazsa oda sessiz çalışır. */
export function openSound(muted: boolean, volumes: Volumes): Sound {
  try {
    return start(muted, volumes);
  } catch (e) {
    console.error("room sound", e);
    const none = () => {};
    return { cat: none, chirp: none, set: none, hear: none, play: none, step: none, music: () => false, playing: () => false, mute: none, rest: none, dispose: none };
  }
}

function start(muted: boolean, volumes: Volumes): Sound {
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  // Ayrı ayrı kısılan kanallar; öbür sesler doğrudan ana sese gider. Kapalı kanal ilk anda da duyulmaz.
  const channel = (v: number) => { const g = ctx.createGain(); g.gain.value = loud(v); g.connect(master); return g; };
  const own = { fire: channel(volumes.fire), rain: channel(volumes.rain), music: channel(volumes.music) };
  const bus = (to: AudioNode, at?: number[], near = 1) => {
    const g = ctx.createGain(), p = ctx.createStereoPanner();
    g.gain.value = 0;
    g.connect(p).connect(to);
    return { g, p, at, near };
  };
  const out = { fire: bus(own.fire, FIRE, 3), camp: bus(own.fire, CAMP, 3), rain: bus(own.rain, DOOR, 3.5), roof: bus(own.rain), music: bus(own.music, PLAYER, 5.5), tick: bus(master, CLOCK, 1.5), here: bus(master), purr: bus(master), bird: bus(master) };
  // Camın ardından yağmurun tizi duyulmaz; kapıya yaklaşıp dışarı çıkınca açılır.
  const pane = ctx.createBiquadFilter();
  pane.type = "lowpass";
  pane.frequency.value = 900;
  out.rain.p.disconnect();
  out.rain.p.connect(pane).connect(own.rain);
  out.here.g.gain.value = 1;
  const level = { fire: 1, music: 0.5, tick: 0.16 };
  let quiet = muted, vol = volumes, record = true, gone = false, resting = false;

  const sound = new Map<Name, AudioBuffer>();
  const sing = (name: Name, to: AudioNode, gain = 1, from = 0, secs?: number) => {
    const buffer = sound.get(name);
    if (!buffer || gone) return;
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buffer;
    g.gain.value = gain;
    s.connect(g).connect(to);
    const len = LOOP[name];
    if (len) Object.assign(s, { loop: true, loopStart: 0.2, loopEnd: 0.2 + len });
    s.start(0, from, secs);
  };
  const aimGain = (p: AudioParam, v: number, secs = 0.15) => p.setTargetAtTime(v, ctx.currentTime, secs);
  const volume = () => {
    aimGain(master.gain, quiet ? 0 : 1.6 * loud(vol.all), 0.2);
    for (const k of ["fire", "rain", "music"] as const) aimGain(own[k].gain, loud(vol[k]), 0.1);
  };

  void Promise.all((Object.keys(FILES) as Name[]).map(async (n) => {
    const r = await fetch(FILES[n]);
    sound.set(n, await ctx.decodeAudioData(await r.arrayBuffer()));
    if (gone || !(n in LOOP)) return;
    sing(n, out[n as "fire" | "purr" | "rain" | "roof" | "tick"].g, 1, 0.2 + Math.random() * 7);
    if (n === "fire") sing(n, out.camp.g, 1, 20);
    volume();
  })).catch((e: unknown) => { if (!gone) console.error("room sound", e); });

  const tune = new Audio(music);
  tune.loop = true;
  ctx.createMediaElementSource(tune).connect(out.music.g);
  const turn = () => { if (record && !resting && !gone) tune.play().catch(hush); else tune.pause(); };

  // Bekleyen uyandırma, oda kapanınca reddedilir; sorun değildir.
  const hush = () => {};
  turn();
  // Tarayıcı sesi ilk dokunuşa kadar bekletebilir.
  const wake = () => { if (resting || gone) return; if (ctx.state === "suspended") ctx.resume().catch(hush); if (tune.paused) turn(); };
  window.addEventListener("pointerdown", wake);
  window.addEventListener("keydown", wake);

  return {
    hear(p) {
      for (const k of ["fire", "music", "tick"] as const) {
        const b = out[k];
        aimGain(b.g.gain, k === "music" && !record ? 0 : level[k] * fade(p, b.at!, b.near), k === "music" ? 0.4 : 0.12);
        aimGain(b.p.pan, side(p, b.at!));
      }
      // Dışarıda yağmur açık, içeride çatıda ve camın ardında.
      const outside = Math.min(1, Math.max(0, (p.z - 7) / 1.6));
      aimGain(out.camp.g.gain, 1.1 * fade(p, CAMP, 3.2) * (0.2 + 0.8 * outside));
      aimGain(out.camp.p.pan, side(p, CAMP));
      aimGain(out.rain.g.gain, 0.10 + 0.32 * fade(p, DOOR, 3.5) * (1 - outside) + 0.62 * outside);
      aimGain(out.rain.p.pan, side(p, DOOR) * (1 - outside));
      aimGain(pane.frequency, 700 + 2600 * fade(p, DOOR, 2.2) + 13000 * outside);
      // Üst katta çatı kulağın dibindedir.
      aimGain(out.roof.g.gain, (0.16 + (p.floor > 1 ? 0.14 : 0)) * (1 - outside) + 0.06 * outside);
    },
    play: (name) => sing(name === "blaze" ? "flare" : name, name === "flare" ? out.fire.g : name === "blaze" ? out.camp.g : out.here.g, name === "page" ? 0.6 : 1.4),
    cat(p, at, k) {
      const a = [at.x, at.y, at.z];
      aimGain(out.purr.g.gain, k * 0.85 * fade(p, a, 1.1), 0.5);
      aimGain(out.purr.p.pan, side(p, a));
    },
    chirp(p, at) {
      const a = [at.x, at.y, at.z];
      out.bird.g.gain.value = 0.55 * fade(p, a, 3.2);
      out.bird.p.pan.value = side(p, a);
      sing("bird", out.bird.g, 0.8 + Math.random() * 0.2, 3 * Math.floor(Math.random() * 5), 3);
    },
    set(v) { vol = v; volume(); },
    step(on) {
      const [first, n] = { wood: [0, 8], stairs: [8, 4], rug: [12, 6], earth: [12, 6] }[on];
      sing("steps", out.here.g, 0.2 + Math.random() * 0.06, 0.5 * (first + Math.floor(Math.random() * n)), 0.46);
    },
    music() { record = !record; turn(); return record; },
    playing: () => record,
    mute(on) { quiet = on; volume(); },
    rest(on) {
      if (gone || resting === on) return;
      resting = on;
      turn();
      (on ? ctx.suspend() : ctx.resume()).catch(hush);
    },
    dispose() {
      gone = true;
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      // Odadan çıkarken ses birden kesilmez.
      aimGain(master.gain, 0, 0.12);
      setTimeout(() => { tune.pause(); tune.removeAttribute("src"); void ctx.close().catch(hush); }, resting ? 0 : 600);
    },
  };
}
