import { useEffect, useRef, useState } from "react";
import { Toast, type ToastPayload, type ToastTier } from "../toast/Toast";

// Seçim için ses adayları. Hepsi Freesound'da CC0 (telifsiz); dosyalar depoda değil, önizlemeleri kaynağından çalar.
type Sound = { code: string; name: string; note: string; url: string; page?: string };
const fs = (code: string, name: string, note: string, id: number, user: number, by: string): Sound => ({
  code, name, note, url: `https://cdn.freesound.org/previews/${Math.floor(id / 1000)}/${id}_${user}-hq.mp3`, page: `https://freesound.org/people/${by}/sounds/${id}/`,
});
const now = (code: string, tier: ToastTier): Sound => ({ code, name: "Şu anki sesimiz", note: "Karşılaştırmak için", url: `/src-tauri/sounds/${tier}.wav` });

const GROUPS: { tier: ToastTier; label: string; strike: number; toast: Partial<ToastPayload>; list: Sound[] }[] = [
  { tier: "bronze", label: "Bronz", strike: 370, toast: { title: "Deli Kurt", percent: 38.4 }, list: [now("B0", "bronze"),
    fs("B1", "Parlak ding", "Çok tiz, en kısası", 376807, 5939647, "chennes"),
    fs("B2", "Madeni para", "Yere düşen para", 167564, 2297767, "Skirox"),
    fs("B3", "Metal ve cam", "Daha tok, kısa", 127149, 667113, "Daphne_in_Wonderland"),
    fs("B4", "Para çınlaması", "Yarım saniye", 241288, 3624044, "D.S.G."),
    fs("B5", "Doğru cevap", "Yumuşak zil", 243701, 3752922, "ertfelda"),
  ] },
  { tier: "silver", label: "Gümüş", strike: 480, toast: { title: "Hazine Avcısı", percent: 10.9 }, list: [now("G0", "silver"),
    fs("G1", "Küçük çan", "Sıcak, kısa çınlama", 452379, 1844073, "steffcaffrey"),
    fs("G2", "Bisiklet zili", "Çok parlak", 233062, 4207519, "LukeUPF"),
    fs("G3", "Pirinç ding", "Metalik, biraz pürüzlü", 23152, 140737, "OwlStorm"),
    fs("G4", "Bıçak parıltısı", "Kınından çekilen metal", 504609, 7704891, "NeoSpica"),
    fs("G5", "Glockenspiel", "Tek nota, temiz", 352493, 269279, "joseph.larralde"),
  ] },
  { tier: "gold", label: "Altın", strike: 620, toast: { title: "Saksı Değilim Ben", percent: 0.5 }, list: [now("A0", "gold"),
    fs("A1", "Hazine", "Glockenspiel, bu türün en çok indirileni", 456965, 6456158, "FunWithSound"),
    fs("A2", "Parıltı", "Çanlar, 1 saniye", 879797, 19512113, "Qvantor"),
    fs("A3", "Eşya buldun", "Sandık açma havası", 523755, 6142149, "LilMati"),
    fs("A4", "Yumuşak çanlar", "Daha sakin", 833635, 18136826, "Nomagician"),
    fs("A5", "Nadir ganimet", "Kısa ve parlak", 659677, 6142149, "LilMati"),
  ] },
  { tier: "platinum", label: "Platin", strike: 280, toast: { kind: "platinum", appId: 1245620, title: "ELDEN RING", description: "Platin · 42/42 başarım" }, list: [now("P0", "platinum"),
    fs("P1", "Eşya kazandın", "Kısa melodi", 878616, 19512113, "Qvantor"),
    fs("P2", "Başarı melodisi", "1,6 saniye, dijital", 619840, 7614679, "CogFireStudios"),
    fs("P3", "Kazandın", "Eski oyun konsolu havası", 495005, 6299573, "EVRetro"),
    fs("P4", "Sonuç fanfarı", "Film havası, yükselerek biter", 522246, 10649736, "DZeDeNZ"),
    fs("P5", "Kılıç parıltısı", "Yavaş yavaş yükselir", 444714, 7262854, "cabusta9"),
    fs("P6", "İkiz çan", "Büyük, derin çan", 653752, 7123687, "Streetpoptunez"),
  ] },
];

let ctx: AudioContext | null = null;
const ready = new Map<string, Promise<{ buf: AudioBuffer; gain: number; skip: number }>>();
/** Baştaki sessizlik atlanır, en güçlü 0,2 saniyeleri eşitlenir: adaylar aynı yükseklikte ve ışıkla aynı anda duyulsun. */
function load(url: string) {
  ctx ??= new AudioContext();
  const c = ctx;
  if (!ready.has(url)) {
    const p = fetch(url).then((r) => r.arrayBuffer()).then((b) => c.decodeAudioData(b)).then((buf) => {
      const x = buf.getChannelData(0);
      const win = Math.floor(buf.sampleRate / 5);
      let peak = 0, sum = 0, loud = 0;
      for (let i = 0; i < x.length; i++) {
        peak = Math.max(peak, Math.abs(x[i]));
        sum += x[i] ** 2 - (i >= win ? x[i - win] ** 2 : 0);
        loud = Math.max(loud, sum);
      }
      const start = x.findIndex((v) => Math.abs(v) > peak * 0.05);
      return { buf, gain: Math.min(0.14 / Math.sqrt(loud / win), 0.9 / peak), skip: Math.max(0, start / buf.sampleRate - 0.005) };
    });
    p.catch(() => ready.delete(url));
    ready.set(url, p);
  }
  return ready.get(url)!;
}

/** Ses adayları: basınca bildirim sağ üstte çıkar, ses ışıkla birlikte çalar. */
export function Sounds() {
  const [shown, setShown] = useState<{ g: number; run: number; leaving: boolean } | null>(null);
  const [playing, setPlaying] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState("");
  const timers = useRef<number[]>([]);
  const node = useRef<AudioBufferSourceNode | null>(null);
  const turn = useRef(0);
  const stop = () => {
    turn.current++;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    node.current?.stop();
    node.current = null;
  };
  useEffect(() => stop, []);

  const play = async (list: [number, Sound][]) => {
    stop();
    const mine = turn.current;
    setFailed("");
    try {
      const sounds = await Promise.all(list.map(([, s]) => load(s.url)));
      await ctx!.resume();
      if (mine !== turn.current) return;
      const at = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms));
      list.forEach(([g, s], i) => {
        const t = i * 3600;
        const { buf, gain, skip } = sounds[i];
        at(t, () => { setPlaying(s.code); setShown((o) => ({ g, run: (o?.run ?? 0) + 1, leaving: false })); });
        at(t + GROUPS[g].strike, () => {
          const n = ctx!.createBufferSource(), v = ctx!.createGain();
          n.buffer = buf; v.gain.value = gain;
          n.connect(v).connect(ctx!.destination);
          n.start(0, skip);
          node.current = n;
        });
        at(t + 2800, () => setShown((o) => o && { ...o, leaving: true }));
        at(t + 3400, () => { setShown((o) => o && null); setPlaying(""); });
      });
    } catch {
      setFailed(`${list.map(([, s]) => s.code).join(", ")} çalınamadı. İnternet bağlantını kontrol edip yeniden bas.`);
    }
  };

  const chosen = GROUPS.map((g, i) => [i, g.list.find((s) => s.code === picked[g.tier])] as const).filter((c): c is [number, Sound] => !!c[1]);
  return (
    <div className="sp">
      <style>{CSS}</style>
      <h1>Başarım sesleri</h1>
      <p>Her seviyeden bir ses seç, sonra hepsini art arda dinle.</p>
      {GROUPS.map((g, gi) => (
        <section key={g.tier}>
          <h2>{g.label}</h2>
          <ul>
            {g.list.map((s) => (
              <li key={s.code} className={picked[g.tier] === s.code ? "on" : ""}>
                <b>{s.code}</b>
                <div>
                  <strong>{s.name}</strong>
                  <span>{s.note}{s.page && <> · <a href={s.page} target="_blank" rel="noreferrer">kaynak</a></>}</span>
                </div>
                <button className="sp-play" aria-label={`${s.code} dinle`} onClick={() => void play([[gi, s]])}>{playing === s.code ? "Çalıyor" : "Dinle"}</button>
                <button aria-pressed={picked[g.tier] === s.code} aria-label={`${s.code} seç`} onClick={() => setPicked((o) => ({ ...o, [g.tier]: s.code }))}>{picked[g.tier] === s.code ? "Seçildi" : "Seç"}</button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <footer>
        <span role="status">{failed || (chosen.length ? `Seçtiklerin: ${chosen.map(([, s]) => s.code).join(", ")}` : "Henüz ses seçmedin.")}</span>
        <button className="sp-play" disabled={!chosen.length} onClick={() => void play(chosen)}>Seçtiklerimi dinle</button>
      </footer>
      {shown && (
        <div className="sp-toast">
          <Toast key={shown.run} leaving={shown.leaving} p={{ kind: "unlock", appId: 1, tier: GROUPS[shown.g].tier, title: "", description: "", iconUrl: null, gameName: "", percent: null, points: null, levelUp: null, extraCount: null, ...GROUPS[shown.g].toast }} />
        </div>
      )}
    </div>
  );
}

const CSS = `
html, body, #root { height: auto; overflow: auto; }
.sp { max-width: 720px; min-height: 100vh; box-sizing: border-box; padding: 24px 24px 96px; color: #f4f2ee; font-family: "Mona Sans Variable", "Segoe UI", sans-serif; }
body { background: #1b1f1d; }
.sp h1 { margin: 0; font-size: 24px; font-weight: 600; }
.sp p { margin: 6px 0 0; color: #b8b8b8; font-size: 15px; }
.sp h2 { margin: 28px 0 6px; font-size: 18px; font-weight: 600; }
.sp ul { list-style: none; margin: 0; padding: 0; }
.sp li { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; padding: 10px 12px; margin: 0 -12px; border-radius: 4px; }
.sp li.on { background: #2c332f; }
.sp li > b { width: 28px; font-weight: 600; color: #b8b8b8; }
.sp li > div { flex: 1 1 150px; min-width: 0; }
.sp strong { display: block; font-size: 15px; font-weight: 600; }
.sp span { font-size: 13px; color: #b8b8b8; }
.sp a { color: inherit; }
.sp button { font: inherit; font-size: 14px; font-weight: 600; min-width: 76px; padding: 8px 12px; border: 0; border-radius: 4px; background: #38403b; color: #f4f2ee; cursor: pointer; }
.sp button:hover { background: #47514b; }
.sp .sp-play { background: #f4f2ee; color: #000; }
.sp .sp-play:hover { background: #fff; }
.sp button:disabled { opacity: .45; cursor: default; }
.sp button:focus-visible, .sp a:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.sp footer { position: fixed; left: 0; right: 0; bottom: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 24px; background: #000; }
.sp footer span { font-size: 14px; color: #f4f2ee; }
.sp-toast { position: fixed; top: 0; right: 0; width: 400px; max-width: 100vw; height: 156px; box-sizing: border-box; padding: 28px 28px 0 0; overflow: hidden; display: grid; place-items: start end; pointer-events: none; }
`;
