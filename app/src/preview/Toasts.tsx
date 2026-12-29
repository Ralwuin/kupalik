import { useEffect, useRef, useState } from "react";
import { Toast, type ToastPayload, type ToastTier } from "../toast/Toast";

const icon = (app: number, hash: string) => `https://shared.fastly.steamstatic.com/community_assets/images/apps/${app}/${hash}.jpg`;
const mk = (o: Partial<ToastPayload>): ToastPayload => ({
  kind: "unlock", appId: 1, tier: null, title: "", description: "", iconUrl: null, gameName: "", percent: null, points: null, levelUp: null, extraCount: null, ...o,
});
const ALL: [string, ToastPayload][] = [
  ["Bronz", mk({ tier: "bronze", title: "Deli Kurt", percent: 38.4, iconUrl: icon(2694490, "f4869303d8dadc2425844b54ed9609da35df18cf") })],
  ["Gümüş", mk({ tier: "silver", title: "Hazine Avcısı", percent: 10.9, iconUrl: icon(2694490, "3262dc7b924e408c631d5da2613cf0f1279902fd") })],
  ["Altın, seviye atlayınca", mk({ tier: "gold", title: "Saksı Değilim Ben", percent: 0.5, levelUp: 144, iconUrl: icon(2073850, "2a061aee264f7e12833b27c47284ec8c5ec33c0b") })],
  ["Platin, oyun bitince", mk({ kind: "platinum", appId: 1245620, tier: "platinum", title: "ELDEN RING", description: "42/42 başarım" })],
  ["Üst üste çok başarım gelince", mk({ kind: "summary", title: "+8 başarım daha", tiers: ["platinum", "gold", "silver", "silver", "bronze", "bronze", "bronze", "bronze"] })],
  ["Kupalık kapalıyken açılanlar", mk({ kind: "summary", title: "Sen yokken 5 başarım kazandın" })],
  ["Oyun kapanınca", mk({ kind: "session", title: "2 saat 40 dk oynadın", description: "3 başarım açtın · platine 5 kaldı" })],
  ["Nadirliği henüz bilinmeyen", mk({ title: "Oranı bilinmeyen, adı da kutuya sığmayacak kadar uzun bir başarım" })],
  ["Görseli olmayan, uzun adlı", mk({ tier: "gold", title: "Görseli olmayan, adı uzun bir başarım daha", percent: 1.2, levelUp: 145 })],
];

// toast.rs'teki süreler (ms): ses gecikmesi, ekranda kalma, çıkış. Ses düzeyi varsayılan ayar.
const STRIKE: Record<ToastTier, number> = { bronze: 280, silver: 390, gold: 530, platinum: 280 };
const SHOW: Record<ToastTier, number> = { bronze: 4350, silver: 4550, gold: 4750, platinum: 5350 };
const EXIT = 600;
const VOLUME = 0.7;
/** Depoda olmayan ortak ses (sounds/README.md); yoksa kendi seslerimiz çalar, build.rs gibi. */
export const SHARED = Object.values(import.meta.glob<string>("/src-tauri/sounds/private/unlock.wav", { eager: true, query: "?url", import: "default" }))[0];
const sounds = Object.fromEntries((Object.keys(STRIKE) as ToastTier[]).map((t) => [t, new Audio(t !== "platinum" && SHARED ? SHARED : `/src-tauri/sounds/${t}.wav`)])) as Record<ToastTier, HTMLAudioElement>;

/** Nadirliği bilinmeyen bronz gibi çalar, özetler sessizdir (toast_queue.rs `sound`). */
const soundOf = (p: ToastPayload) => p.tier ?? (p.kind === "unlock" ? "bronze" : null);

type Phase = "still" | "in" | "out" | "gone";

/** Bütün bildirimler, gerçek pencere ölçüsünde (400×156); basınca uygulamadaki zamanlamayla ve sesiyle oynar. */
export function Toasts() {
  const [now, setNow] = useState<{ i: number; phase: Phase; run: number }>({ i: -1, phase: "still", run: 0 });
  const timers = useRef<number[]>([]);
  const stop = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    Object.values(sounds).forEach((a) => { a.pause(); a.currentTime = 0; });
  };
  useEffect(() => stop, []);

  const play = (list: number[]) => {
    stop();
    const at = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms));
    let t = 0;
    for (const i of list) {
      const tier = soundOf(ALL[i][1]);
      const own = ALL[i][1].tier;
      const show = own ? SHOW[own] : 4550;
      at(t, () => setNow((n) => ({ i, phase: "in", run: n.run + 1 })));
      if (tier) at(t + STRIKE[tier], () => { sounds[tier].volume = VOLUME; void sounds[tier].play(); });
      at(t + show, () => setNow((n) => ({ ...n, phase: "out" })));
      at(t + show + EXIT, () => setNow((n) => ({ ...n, phase: "gone" })));
      t += show + EXIT + 400;
    }
    at(t, () => setNow((n) => ({ ...n, i: -1, phase: "still" })));
  };

  return (
    <div className="tp">
      <style>{CSS}</style>
      <header>
        <h1>Bildirimler</h1>
        <button onClick={() => play(ALL.map((_, i) => i))}>Hepsini sırayla oynat</button>
      </header>
      <ol>
        {ALL.map(([name, p], i) => {
          const phase = now.i === i ? now.phase : "still";
          return (
            <li key={name}>
              <div className="tp-head">
                <h2>{i + 1}. {name}</h2>
                <span>{soundOf(p) ? "Sesli" : "Sessiz"}</span>
                <button aria-label={`${name}: oynat`} onClick={() => play([i])}>Oynat</button>
              </div>
              <div className={`tp-stage${phase === "still" ? " tp-still" : ""}`}>
                {phase !== "gone" && <Toast key={phase === "still" ? "still" : now.run} p={p} leaving={phase === "out"} />}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const CSS = `
html, body, #root { height: auto; overflow: auto; }
.tp { min-height: 100vh; box-sizing: border-box; padding: 28px; background: #101010; color: #f4f2ee; font-family: "Mona Sans Variable", "Segoe UI", sans-serif; }
.tp header { display: flex; align-items: center; gap: 20px; margin-bottom: 24px; }
.tp h1 { margin: 0; font-size: 24px; font-weight: 600; }
.tp ol { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, 400px); gap: 28px; }
.tp-head { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; font-size: 13px; color: #b8b8b8; }
.tp h2 { flex: 1; margin: 0; font-size: 15px; font-weight: 600; color: #f4f2ee; }
.tp button { font: inherit; font-size: 14px; font-weight: 600; padding: 7px 14px; border: 0; border-radius: 4px; background: #f4f2ee; color: #000; cursor: pointer; }
.tp button:hover { background: #fff; }
.tp button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.tp-stage { position: relative; height: 156px; overflow: hidden; border-radius: 4px; display: grid; place-items: start end; padding: 28px 28px 0 0; box-sizing: border-box; background: linear-gradient(160deg, #6d7f78, #3f4a43 60%, #2c332f); }
.tp-still .toast, .tp-still .toast * { animation: none !important; }
`;
