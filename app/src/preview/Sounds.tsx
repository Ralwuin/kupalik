import { useEffect, useRef, useState } from "react";
import { SHARED } from "./Toasts";
import { Toast, type ToastPayload, type ToastTier } from "../toast/Toast";

// Seçim için ses adayları. Hepsi Freesound'da CC0 (telifsiz); dosyalar depoda değil, önizlemeleri kaynağından çalar.
type Sound = { code: string; name: string; note: string; url: string; page?: string; semis?: number; lead?: number };
// semis: kaç yarım ses kaydırılacağı (koronun si notasına uysun diye)
const fs = (code: string, name: string, note: string, id: number, user: number, by: string, semis = 0): Sound => ({
  code, name, note, semis, url: `https://cdn.freesound.org/previews/${Math.floor(id / 1000)}/${id}_${user}-hq.mp3`, page: `https://freesound.org/people/${by}/sounds/${id}/`,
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

/** Dört seviyesi birbirine uyan takımlar; sıra bronz, gümüş, altın, platin. */
const SETS: { code: string; name: string; note: string; list: Sound[] }[] = [
  { code: "T1", name: "Sıcak ahşap", note: "Marimba ve kalimba: yumuşak, tok, kulak yormaz", list: [
    fs("T1-bronz", "Sıcak ahşap", "", 185833, 2567799, "LloydEvans09"),
    fs("T1-gümüş", "Sıcak ahşap", "", 387217, 5549581, "SpiceProgram"),
    fs("T1-altın", "Sıcak ahşap", "", 542009, 6856600, "Rob_Marion"),
    fs("T1-platin", "Sıcak ahşap", "", 787872, 15956618, "modusmogulus"),
  ] },
  { code: "T2", name: "Demirci", note: "Gerçek metal: çekiç, örs, çekilen kılıç, gong", list: [
    fs("T2-bronz", "Demirci", "", 521972, 311243, "Kastenfrosch"),
    fs("T2-gümüş", "Demirci", "", 270588, 3094998, "michorvath"),
    fs("T2-altın", "Demirci", "", 581594, 5487341, "SamsterBirdies"),
    fs("T2-platin", "Demirci", "", 56240, 91374, "Q.K."),
  ] },
  { code: "T3", name: "Sinema", note: "Yankılı vuruşlar, dördü de aynı kişinin elinden", list: [
    fs("T3-bronz", "Sinema", "", 736850, 13504080, "xkeril"),
    fs("T3-gümüş", "Sinema", "", 736849, 13504080, "xkeril"),
    fs("T3-altın", "Sinema", "", 736851, 13504080, "xkeril"),
    fs("T3-platin", "Sinema", "", 736852, 13504080, "xkeril"),
  ] },
  { code: "T4", name: "Modern", note: "Telefon ve konsol bildirimi gibi, temiz", list: [
    fs("T4-bronz", "Modern", "", 220176, 4100837, "GameAudio"),
    fs("T4-gümüş", "Modern", "", 419493, 4284968, "plasterbrain"),
    fs("T4-altın", "Modern", "", 242855, 4284968, "plasterbrain"),
    fs("T4-platin", "Modern", "", 220184, 4100837, "GameAudio"),
  ] },
  { code: "T5", name: "Kristal", note: "Cam ve büyü: ince, parlak, havalı biten", list: [
    fs("T5-bronz", "Kristal", "", 878247, 19512113, "Qvantor"),
    fs("T5-gümüş", "Kristal", "", 562196, 12618935, "gristi"),
    fs("T5-altın", "Kristal", "", 506939, 717697, "Nakhas"),
    fs("T5-platin", "Kristal", "", 648212, 11135759, "Philip_Berger"),
  ] },
  { code: "T6", name: "Orkestra", note: "Timpani, üçgen, zafer fanfarı, koro", list: [
    fs("T6-bronz", "Orkestra", "", 573282, 12517458, "Sorinious_Genious"),
    fs("T6-gümüş", "Orkestra", "", 659913, 8499836, "PanPiper5"),
    fs("T6-altın", "Orkestra", "", 580310, 11785387, "colorsCrimsonTears"),
    fs("T6-platin", "Orkestra", "", 444491, 9159316, "Breviceps"),
  ] },
  { code: "T7", name: "Eski konsol", note: "Atari salonu: para, para, güçlenme, bölüm sonu", list: [
    fs("T7-bronz", "Eski konsol", "", 402067, 6142149, "LilMati"),
    fs("T7-gümüş", "Eski konsol", "", 443258, 6142149, "LilMati"),
    fs("T7-altın", "Eski konsol", "", 242501, 4414128, "GabrielAraujo"),
    fs("T7-platin", "Eski konsol", "", 258142, 4631294, "Tuudurt"),
  ] },
];

/** Platin seçildi: kısa koro. Yeni takımların hepsi bununla biter. */
const CHOIR = fs("platin", "Kısa koro", "", 444491, 9159316, "Breviceps");
/** Kullanıcının seçimi: üç seviyede aynı ses, platinde koro. lead: asıl vuruştan önceki süre. */
const CHOSEN: typeof SETS = SHARED ? [{ code: "S", name: "Son seçim", note: "Bronz, gümüş ve altında senin sesin, platinde kısa koro", list: [
  ...["bronz", "gümüş", "altın"].map((t) => ({ code: `S-${t}`, name: "Achievement Unlocked", note: "", url: SHARED, lead: 90 })),
  { code: "S-platin", name: "Kısa koro", note: "", url: "/src-tauri/sounds/platinum.wav" },
] }] : [];
const NEW: typeof SETS = [
  { code: "K1", name: "Çanlar", note: "Hepsi metal: metal kâse, kilise çanı, uzun çınlayan çan", list: [
    fs("K1-bronz", "Çanlar", "", 405665, 5923045, "Anthousai"),
    fs("K1-gümüş", "Çanlar", "", 748269, 352704, "tomoan74"),
    fs("K1-altın", "Çanlar", "", 879796, 19512113, "Qvantor", 2),
    { ...CHOIR, code: "K1-platin" },
  ] },
  { code: "K2", name: "Şövalye", note: "Kılıç çarpması, çekilen kılıç, büyük zil ve davul", list: [
    fs("K2-bronz", "Şövalye", "", 326868, 4077311, "JohnBuhr"),
    fs("K2-gümüş", "Şövalye", "", 417035, 6456158, "FunWithSound"),
    fs("K2-altın", "Şövalye", "", 385011, 270868, "Selector"),
    { ...CHOIR, code: "K2-platin" },
  ] },
  { code: "K3", name: "Koro ailesi", note: "Yumuşak tel, kısa koro, biraz daha uzun koro", list: [
    fs("K3-bronz", "Koro ailesi", "", 578807, 10522382, "nomiqbomi", 1),
    fs("K3-gümüş", "Koro ailesi", "", 444455, 3269005, "punisherdan", 1),
    fs("K3-altın", "Koro ailesi", "", 363478, 6037706, "be_to1220", -1),
    { ...CHOIR, code: "K3-platin" },
  ] },
  { code: "K4", name: "Arp", note: "Glockenspiel, kısa arp, çanlarla yükselen arp", list: [
    fs("K4-bronz", "Arp", "", 348924, 5450487, "cabled_mess", 2),
    fs("K4-gümüş", "Arp", "", 490831, 10350281, "PhonosUPF", 2),
    fs("K4-altın", "Arp", "", 878598, 19512113, "Qvantor", -1),
    { ...CHOIR, code: "K4-platin" },
  ] },
  { code: "K5", name: "Yaylılar", note: "Gerçek orkestra: viyola, keman, rüya gibi arp", list: [
    fs("K5-bronz", "Yaylılar", "", 374390, 2475994, "sgossner", -1),
    fs("K5-gümüş", "Yaylılar", "", 791932, 16831012, "noel.liv", 2),
    fs("K5-altın", "Yaylılar", "", 486952, 6657415, "nathanmanaker"),
    { ...CHOIR, code: "K5-platin" },
  ] },
  { code: "K6", name: "Müzik kutusu", note: "Çelesta, müzik kutusu, inen çelesta", list: [
    fs("K6-bronz", "Müzik kutusu", "", 573617, 2076119, "acollier123", -1),
    fs("K6-gümüş", "Müzik kutusu", "", 218459, 3344538, "thomasjaunism"),
    fs("K6-altın", "Müzik kutusu", "", 879801, 19512113, "Qvantor", -1),
    { ...CHOIR, code: "K6-platin" },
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
        at(t + GROUPS[g].strike - (s.lead ?? 0), () => {
          const n = ctx!.createBufferSource(), v = ctx!.createGain();
          n.buffer = buf; v.gain.value = gain;
          n.playbackRate.value = 2 ** ((s.semis ?? 0) / 12);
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
  const setList = (sets: typeof SETS) => (
    <ul className="sp-sets">
      {sets.map((t) => (
        <li key={t.code} className={playing.startsWith(t.code) ? "on" : ""}>
          <b>{t.code}</b>
          <div><strong>{t.name}</strong><span>{t.note}</span></div>
          <button className="sp-play" aria-label={`${t.code} takımı dinle`} onClick={() => void play(t.list.map((s, i) => [i, s]))}>Takımı dinle</button>
          <div className="sp-tiers">
            {t.list.map((s, i) => <button key={s.code} aria-label={`${s.code} dinle`} aria-current={playing === s.code} onClick={() => void play([[i, s]])}>{GROUPS[i].label}</button>)}
          </div>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="sp">
      <style>{CSS}</style>
      <h1>Başarım sesleri</h1>
      <p>Seçtiğin sesler. "Takımı dinle" dört seviyeyi art arda çalar.</p>
      {setList(CHOSEN)}
      <details>
      <summary>Önceki adaylar ve şu anki seslerimiz</summary>
      {setList(NEW)}
      {setList(SETS)}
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
      </details>
      {(failed || chosen.length > 0) && <footer>
        <span role="status">{failed || (chosen.length ? `Seçtiklerin: ${chosen.map(([, s]) => s.code).join(", ")}` : "")}</span>
        <button className="sp-play" disabled={!chosen.length} onClick={() => void play(chosen)}>Seçtiklerimi dinle</button>
      </footer>}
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
.sp ul.sp-sets { margin: 16px 0 32px; }
.sp-sets li { padding: 14px 12px; }
.sp li > .sp-tiers { flex: 1 0 100%; display: flex; flex-wrap: wrap; gap: 8px; padding-left: 40px; box-sizing: border-box; }
.sp-tiers button[aria-current="true"] { background: #f4f2ee; color: #000; }
.sp summary { cursor: pointer; font-size: 15px; font-weight: 600; }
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
