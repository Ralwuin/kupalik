// Odanın sesleri: ateş, rüzgâr, plak ve dokununca çıkan sesler. Hepsi art/cabin/sounds.py'de hesaplanır.
import plan from "./assets/cabin.json";
import fire from "./assets/fire.webm";
import flare from "./assets/flare.webm";
import music from "./assets/music.webm";
import page from "./assets/page.webm";
import purr from "./assets/purr.webm";
import steps from "./assets/steps.webm";
import tick from "./assets/tick.webm?no-inline";
import wind from "./assets/wind.webm";
import type { Pose } from "./layout";

// Küçük dosya koda gömülürse uygulamanın güvenlik kuralı okumasına izin vermez; bu yüzden tick ayrı dosya kalır.
const FILES = { fire, flare, music, page, purr, steps, tick, wind };
type Name = keyof typeof FILES;
/** Döngülerin gerçek boyu (saniye); dosyada başın yarım saniyesi sona da eklidir. */
const LOOP: Partial<Record<Name, number>> = { fire: 23, wind: 31, music: 121.90475 };
const place = (id: string) => plan.spots.find((s) => s.id === id)!.at;
const FIRE = plan.fire, PLAYER = place("music"), CLOCK = plan.clock.at;

export interface Sound {
  /** Dinleyenin yeri değişti. */
  hear: (p: Pose) => void;
  play: (name: "page" | "flare" | "purr") => void;
  step: (rug: boolean) => void;
  /** Plağı çalar ya da durdurur; yeni halini döndürür. */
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
export function openSound(muted: boolean): Sound {
  try {
    return start(muted);
  } catch (e) {
    console.error("room sound", e);
    const none = () => {};
    return { hear: none, play: none, step: none, music: () => false, playing: () => false, mute: none, rest: none, dispose: none };
  }
}

function start(muted: boolean): Sound {
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  const bus = (at?: number[], near = 1) => {
    const g = ctx.createGain(), p = ctx.createStereoPanner();
    g.gain.value = 0;
    g.connect(p).connect(master);
    return { g, p, at, near };
  };
  const out = { fire: bus(FIRE, 2.4), wind: bus(), music: bus(PLAYER, 4.2), clock: bus(CLOCK, 1.3), cat: bus(place("cat"), 1.2), here: bus() };
  out.here.g.gain.value = 1;
  const level = { fire: 0.62, music: 0.42, clock: 0.16, cat: 0.7 };
  let quiet = muted, record = true, gone = false, resting = false;
  let beat = 0;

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
  const volume = () => aimGain(master.gain, quiet ? 0 : 1.6, 0.35);

  void Promise.all((Object.keys(FILES) as Name[]).map(async (n) => {
    const r = await fetch(FILES[n]);
    sound.set(n, await ctx.decodeAudioData(await r.arrayBuffer()));
    if (gone || !LOOP[n]) return;
    sing(n, out[n as "fire" | "wind" | "music"].g, 1, n === "music" ? 0.2 : 0.2 + Math.random() * 10);
    volume();
  })).catch((e: unknown) => { if (!gone) console.error("room sound", e); });

  // Bekleyen uyandırma, oda kapanınca reddedilir; sorun değildir.
  const hush = () => {};
  // Tarayıcı sesi ilk dokunuşa kadar bekletebilir.
  const wake = () => { if (!resting && !gone && ctx.state === "suspended") ctx.resume().catch(hush); };
  window.addEventListener("pointerdown", wake);
  window.addEventListener("keydown", wake);

  return {
    hear(p) {
      for (const k of ["fire", "music", "clock", "cat"] as const) {
        const b = out[k];
        aimGain(b.g.gain, k === "music" && !record ? 0 : level[k] * fade(p, b.at!, b.near), k === "music" ? 0.4 : 0.12);
        aimGain(b.p.pan, side(p, b.at!));
      }
      // Rüzgâr büyük pencerenin önünde ve çatıya yakın üst katta artar.
      aimGain(out.wind.g.gain, 0.10 + 0.16 * fade(p, [plan.size[0], 1.6, -1.2], 1.8) + 0.12 * fade(p, [0, 4.3, plan.size[1]], 1.8) + (p.floor > 1 ? 0.04 : 0));
      const now = Math.floor(ctx.currentTime);
      if (now !== beat) { beat = now; sing("tick", out.clock.g, now % 2 ? 1 : 0.8); }
    },
    play: (name) => sing(name, name === "flare" ? out.fire.g : name === "purr" ? out.cat.g : out.here.g, name === "page" ? 0.55 : 1.2),
    step: (rug) => sing("steps", out.here.g, 0.2 + Math.random() * 0.06, 0.5 * (rug ? 4 + Math.floor(Math.random() * 3) : Math.floor(Math.random() * 4)), 0.42),
    music: () => (record = !record),
    playing: () => record,
    mute(on) { quiet = on; volume(); },
    rest(on) {
      if (gone || resting === on) return;
      resting = on;
      (on ? ctx.suspend() : ctx.resume()).catch(hush);
    },
    dispose() {
      gone = true;
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      // Odadan çıkarken ses birden kesilmez.
      aimGain(master.gain, 0, 0.12);
      setTimeout(() => void ctx.close().catch(hush), resting ? 0 : 600);
    },
  };
}
