import { t } from "../../i18n";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { api, errorText, type GameRow } from "../api";
import { cardFacts, cardOf, loadArt } from "../games/card";
import type { Nav } from "../nav";
import { fmtDate, fmtPlaytime } from "../format";
import { hasRealDate } from "../profile/timeline";
import { useRev } from "../rev";
import { loadGames, loadProfile } from "../store";
import { useLoad } from "../useLoad";
import { EmptyState, ErrorState, Loading } from "../ui/States";
import { putKept, useKept } from "../ui/useKept";
import plan from "./assets/cabin.json";
import type { RoomView } from "./engine";
import { HeroPicker } from "./HeroPicker";
import { exhibits, indexOf, onPage, pageCount, placeOf, shelved, THINGS, type Exhibit, type Pose, type RoomData } from "./layout";
import { cardPage, notePage } from "./pages";
import type { Volumes } from "./sound";
import "./room.css";

const PLACES = plan.slots.length;
const NOTE_MAX = 240;
const MUTED = "kupalik.oda.sessiz";
const muted = () => { try { return localStorage.getItem(MUTED) === "1"; } catch { return false; } };
const VOLUMES = "kupalik.oda.sesler", LOUD: Volumes = { all: 100, fire: 100, rain: 100, music: 100 };
/** Kaydedilen ses ayarları; bozuk ya da eksik olan tam seste sayılır. */
const volumes = (): Volumes => {
  try {
    const kept = JSON.parse(localStorage.getItem(VOLUMES) ?? "{}") as Partial<Volumes> | null;
    const one = (k: keyof Volumes) => { const v = kept?.[k]; return typeof v === "number" && v >= 0 && v <= 100 ? v : LOUD[k]; };
    return { all: one("all"), fire: one("fire"), rain: one("rain"), music: one("music") };
  } catch { return LOUD; }
};

/** Üstüne gelinen eşyayla ne yapılır. */
const doing = (id: string, playing: boolean): string => ({
  sofa: t("Kanepeye otur"), armchair: t("Ateşin yanındaki koltuğa otur"), rocker: t("Sallanan koltuğa otur"), reading: t("Üst kattaki koltuğa otur"), porch: t("Verandadaki masaya otur"),
  camp: t("Ateşin başına otur"), camplight: t("Kamp ateşini karıştır"), cat: t("Kediyi sev"),
  music: playing ? t("Müziği durdur") : t("Müziği aç"), fire: t("Ateşi karıştır"),
})[id] ?? "";

const still = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Oyunların kitaplığında durduğu, birinci şahıstan gezilen orman evi: platinlerin kapağı, öbürlerinin sırtı görünür. */
export function TrophyRoom({ nav }: { nav: Nav }) {
  // Notlar ve baş köşe okunamazsa oda yine açılır.
  const writes = useRef(0);
  const { data, error, reload } = useLoad(() => Promise.all([loadGames(), api.room().catch(() => null), writes.current]), [useRev()]);
  const [mine, setMine] = useState<RoomData | null>(null);
  // Okuma sürerken bir şey kaydedildiyse gelen bilgi eskidir, elimizdeki durur.
  useEffect(() => { if (data && data[2] === writes.current) setMine(data[1]); }, [data]);
  const hero = (mine ?? data?.[1])?.hero ?? null;
  const list = useMemo(() => exhibits(data?.[0] ?? [], hero), [data, hero]);
  const rest = useMemo(() => shelved(data?.[0] ?? []), [data]);
  if (data && list.length > 0) return <Room list={list} rest={rest} mine={mine} setMine={setMine} writes={writes} nav={nav} />;
  return (
    <Outside nav={nav}>
      {error ? <ErrorState message={error} onRetry={() => reload()} /> : !data ? <Loading /> : <EmptyState>{t("Henüz platin yok. Bir oyunun bütün başarımlarını açınca burada görünür.")}</EmptyState>}
    </Outside>
  );
}

/** Oda açılamadan önceki ekranlar. Menü burada gizli olduğu için çıkış hep durur. */
function Outside({ nav, children }: { nav: Nav; children: ReactNode }) {
  useKeys((e) => { if (e.key === "Escape" && !e.repeat) { e.preventDefault(); nav.back(); } });
  return <div className="room-out"><Back nav={nav} />{children}</div>;
}

const Back = ({ nav }: { nav: Nav }) => <button className="back" onClick={() => nav.back()}><svg viewBox="0 0 8 14" aria-hidden><path d="M7 1 1 7l6 6" /></svg>{t("Geri")}</button>;

/** Pencere açıkken basılan, başka bir şeyin karşılamadığı tuşlar. */
function useKeys(f: (e: KeyboardEvent) => void) {
  const on = useRef(f);
  on.current = f;
  useEffect(() => {
    const g = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && !e.ctrlKey && !e.altKey && !e.metaKey && !document.querySelector('[aria-modal="true"]')) on.current(e);
    };
    window.addEventListener("keydown", g);
    return () => window.removeEventListener("keydown", g);
  }, []);
}

function Room({ list, rest, mine, setMine, writes, nav }: { writes: RefObject<number>; list: Exhibit[]; rest: GameRow[]; mine: RoomData | null; setMine: (f: (m: RoomData | null) => RoomData | null) => void; nav: Nav }) {
  const [picked, setPicked] = useKept<string | null>(nav.screen, "picked", null);
  const [pose] = useKept<Pose | undefined>(nav.screen, "pose", undefined);
  const at = list.findIndex((e) => e.game.gameId === picked);
  const near = at >= 0 ? list[at] : null;
  const pages = pageCount(list.length, PLACES);
  const [turned, setPage] = useKept(nav.screen, "page", 0);
  const spot = near ? placeOf(at, Math.min(turned, pages - 1), PLACES) : null;
  const page = spot?.page ?? Math.min(turned, pages - 1);
  const here = useMemo(() => onPage(list, page, PLACES), [list, page]);

  const host = useRef<HTMLDivElement>(null);
  const view = useRef<RoomView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [hover, setHover] = useState<number | null>(null);
  const [thing, setThing] = useState<number | null>(null);
  const [spine, setSpine] = useState<number | null>(null);
  const [seat, setSeat] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true);
  const [quiet, setQuiet] = useState(muted);
  const [vol, setVol] = useState(volumes);
  const [mixing, setMixing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [locked, setLocked] = useState(false);
  const [moved, setMoved] = useState(!!pose || !!near);

  const go = (i: number) => {
    if (i > 0) setPage(placeOf(i, page, PLACES).page);
    setPicked(list[i].game.gameId);
    setMoved(true);
  };
  const leave = useCallback(() => setPicked(null), [setPicked]);
  const pick = useRef(go);
  pick.current = (slot) => go(indexOf(slot, page, PLACES));
  const read = useRef((_: string) => {});
  read.current = (gameId) => nav.go({ name: "game", gameId });
  const start = useRef(pose);
  const noteField = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let live = true;
    // three.js yalnızca odaya girilince yüklenir.
    import("./engine")
      .then((m) => live && host.current ? m.openRoom(host.current, {
        onHover: setHover, onSpot: setThing, onPick: (s) => pick.current(s), onSpine: setSpine, onOpen: (id) => read.current(id), onNote: () => noteField.current?.focus(), onLeave: leave, onLock: setLocked, onSeat: setSeat, onMusic: setPlaying, onMove: () => setMoved(true), onFail: () => live && setState("failed"),
      }, { still: still(), muted: muted(), volumes: volumes(), from: start.current, live: () => live }) : null)
      .then((v) => {
        if (!v) return;
        if (!live) return v.dispose();
        view.current = v;
        setState("ready");
      })
      .catch((e: unknown) => {
        console.error("room", e);
        if (live) setState("failed");
      });
    return () => {
      live = false;
      if (view.current) putKept(nav.screen, "pose", view.current.pose());
      view.current?.dispose();
      view.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (state === "ready") view.current?.show(here.map((e) => e.game), rest);
  }, [state, here, rest]);
  const first = useRef(true);
  const slot = spot?.slot ?? null;
  useEffect(() => {
    if (state !== "ready") return;
    // Oyundan geri dönünce yeniden yürünmez, bırakılan yerde durulur.
    view.current?.face(slot, first.current);
    first.current = false;
  }, [state, slot, page, picked]);

  const g = near?.game;
  // Yazılıp kaydedilmeyen notlar odada gezerken kaybolmaz.
  const [drafts, setDrafts] = useKept<Record<string, string>>(nav.screen, "drafts", {});
  const saved = (g && mine?.notes[g.gameId]) ?? "";
  const note = (g && drafts[g.gameId]) ?? saved;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [inside, setInside] = useState<{ id: string; card: HTMLCanvasElement; player: string } | null>(null);
  useEffect(() => {
    setErr(null);
    if (state !== "ready" || !near) return;
    let live = true;
    const { game, no } = near;
    const facts = Promise.all([api.game(game.gameId).catch(() => null), loadProfile().catch(() => null)]);
    const art = loadArt(game).catch(() => null);
    // Görsel geç gelebilir; o gelene kadar kart yazılarıyla durur.
    const put = async (img: HTMLImageElement | null) => {
      const [detail, p] = await facts;
      if (live) setInside({ id: game.gameId, player: p?.personaName ?? "", card: cardPage(game.name, img, cardFacts({ ...cardOf(game, detail?.achievements ?? []), no })) });
    };
    void put(null).then(() => art).then((img) => { if (img && live) return put(img); }).catch((e: unknown) => console.error("room card", e));
    return () => { live = false; };
  }, [state, g?.gameId, g?.name, g?.playtimeMinutes, g?.platinumAt, near?.no]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (slot === null || !g || inside?.id !== g.gameId) return;
    view.current?.write(slot, { left: notePage(note, t("Bu sayfa senin. Buraya bir not bırak."), inside.player), right: inside.card });
  }, [inside, note, slot, page, g]);

  const working = useRef(false);
  const run = async (work: () => Promise<void>) => {
    // Aynı anda tek kayıt: yanıtlar ters sırada gelirse eskisi kazanmasın.
    if (working.current) return;
    working.current = true;
    writes.current++;
    setBusy(true);
    setErr(null);
    try { await work(); } catch (e) { setErr(errorText(e)); } finally { working.current = false; writes.current++; setBusy(false); }
  };
  const keep = (id: string, text: string) => run(async () => {
    const clean = text.trim();
    await api.setRoomNote(id, clean);
    setMine((m) => m && { ...m, notes: { ...m.notes, [id]: clean } });
    // Kaydederken yazmaya devam edildiyse yeni hali durur.
    setDrafts((d) => { const { [id]: now, ...rest } = d; return now === undefined || now === text ? rest : d; });
  });
  const crown = (id: string | null) => run(async () => {
    await api.setRoomHero(id);
    setMine((m) => m && { ...m, hero: id });
    setChoosing(false);
    // Bu arada başka oyuna geçildiyse orada kalınır.
    setPicked((now) => (now === picked ? id : now));
  });
  const hush = () => {
    const on = !quiet;
    setQuiet(on);
    view.current?.mute(on);
    try { localStorage.setItem(MUTED, on ? "1" : "0"); } catch { /* bir dahaki açılışta sesli başlar */ }
  };

  const tune = (k: keyof Volumes, v: number) => {
    const next = { ...vol, [k]: v };
    setVol(next);
    view.current?.volume(next);
    // Sesi açmak isteyen kaydırır: susturulmuşsa açılır.
    if (quiet) hush();
    try { localStorage.setItem(VOLUMES, JSON.stringify(next)); } catch { /* bir dahaki açılışta tam ses */ }
  };
  const mixer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!mixing) return;
    const away = (e: PointerEvent) => { if (!mixer.current?.contains(e.target as Node)) setMixing(false); };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [mixing]);

  useKeys((e) => {
    const field = (e.target as Element | null)?.closest?.("input, textarea") as HTMLElement | null;
    if (e.key === "Escape") {
      e.preventDefault();
      if (mixing) return setMixing(false);
      if (field) return field.blur();
      // Basılı tutulunca önce künye kapanıp ardından odadan çıkılmasın.
      if (e.repeat) return;
      if (near) leave();
      else if (seat) view.current?.stand();
      else nav.back();
    } else if (near && !field && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      e.preventDefault();
      const next = at + (e.key === "ArrowRight" ? 1 : -1);
      if (list[next]) go(next);
    }
  });

  const facts = near && g && [
    near.no != null && t("{n}. platin", { n: near.no }),
    g.platinumAt && hasRealDate(g.platinumAt) && fmtDate(g.platinumAt),
    g.playtimeMinutes > 0 && t("{time} oynandı", { time: fmtPlaytime(g.playtimeMinutes) }),
  ].filter((x): x is string => !!x);
  const pointed = near ? "" : hover !== null ? here[hover]?.game.name ?? "" : thing !== null ? doing(THINGS[thing].id, playing) : spine !== null && rest[spine] ? rest[spine].name + (rest[spine].total ? ` · ${rest[spine].unlocked} / ${rest[spine].total}` : "") : "";

  return (
    <div className={`room ${near ? "near" : ""} ${moved ? "moved" : ""} ${state}`}>
      <div className="view" ref={host} aria-hidden />
      <div className="shade" aria-hidden />
      {state === "loading" && <Loading />}
      {state === "failed" && <div className="pad"><EmptyState>{t("Oda bu bilgisayarda açılamadı. Ekran kartı sürücüsünü güncellemek çözebilir.")}</EmptyState></div>}
      <header className="room-head">
        <Back nav={nav} />
        <h1 className="wide">{t("Kupa odası")}</h1>
        <p>{t("{n} platin", { n: list.length })}</p>
      </header>
      {state === "ready" && (
        <div className="mix" ref={mixer}>
          <button className="hush pstep" aria-label={t("Ses ayarları")} title={t("Ses ayarları")} aria-expanded={mixing} onClick={() => setMixing(!mixing)}>
            <svg viewBox="0 0 24 24" aria-hidden><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />{quiet || !vol.all ? <path d="m16 9.5 5 5m0-5-5 5" /> : <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" />}</svg>
          </button>
          {mixing && (
            <div className="mix-panel" role="group" aria-label={t("Ses ayarları")}>
              {([["all", t("Bütün sesler")], ["fire", t("Ateş")], ["rain", t("Yağmur")], ["music", t("Müzik")]] as const).map(([k, name]) => (
                <label key={k}>
                  <span>{name}</span>
                  {/* Bırakınca odağı geri verir: yürüme tuşları yine odaya gider. */}
                  <input type="range" min={0} max={100} step={1} value={vol[k]} style={{ "--v": `${vol[k]}%` } as CSSProperties} onChange={(e) => tune(k, Number(e.target.value))} onPointerUp={(e) => e.currentTarget.blur()} />
                </label>
              ))}
              <button className="btn" onClick={hush}>{quiet ? t("Sesi aç") : t("Sesi kapat")}</button>
            </div>
          )}
        </div>
      )}
      {/* Fareyle gösterilen kutuların klavye ve ekran okuyucu karşılığı. */}
      <ul className="room-list" aria-label={t("Raftaki oyunlar")}>
        {here.map((e, i) => <li key={e.game.gameId}><button aria-pressed={e === near} onClick={() => go(indexOf(i, page, PLACES))}>{e.game.name}</button></li>)}
      </ul>
      {state === "ready" && !near && (
        <ul className="room-list things" aria-label={t("Odadaki eşyalar")}>
          {THINGS.map((s, i) => (s.id !== "cat" || view.current?.cat) && <li key={s.id}><button onClick={() => view.current?.use(i)}>{doing(s.id, playing)}</button></li>)}
        </ul>
      )}
      {locked && <i className={`cross ${pointed ? "on" : ""}`} aria-hidden />}
      {pointed && <p className="pointed" aria-hidden>{pointed}</p>}
      {state === "ready" && !near && !pointed && (!moved || locked || seat) && (
        <p className="room-hint">{seat === "cat" ? t("Bırakmak için yürü ya da Esc'e bas.") : seat ? t("Kalkmak için yürü ya da Esc'e bas.") : locked ? t("İmleci geri almak için Esc'e bas.") : t("W A S D ya da ok tuşlarıyla yürü. Fareyle bakmak için odaya, açmak için bir oyuna bas.")}</p>
      )}
      {pages > 1 && !near && (
        <div className="shelf-turn">
          <button className="pstep" aria-label={t("Önceki raflar")} disabled={page === 0} onClick={() => setPage(page - 1)}><svg viewBox="0 0 8 14" aria-hidden><path d="M7 1 1 7l6 6" /></svg></button>
          <span>{t("Raflar {n} / {all}", { n: page + 1, all: pages })}</span>
          <button className="pstep" aria-label={t("Sonraki raflar")} disabled={page === pages - 1} onClick={() => setPage(page + 1)}><svg viewBox="0 0 8 14" aria-hidden><path d="m1 1 6 6-6 6" /></svg></button>
        </div>
      )}
      {near && g && (
        <div className="plaque">
          <button className="pstep" aria-label={t("Önceki platin")} disabled={at === 0} onClick={() => go(at - 1)}><svg viewBox="0 0 8 14" aria-hidden><path d="M7 1 1 7l6 6" /></svg></button>
          <div className="who" role="status">
            <h2 className="wide">{g.name}</h2>
            <p>{facts!.map((f) => <span key={f}>{f}</span>)}</p>
          </div>
          {mine ? (
            <form className="jot" onSubmit={(e) => { e.preventDefault(); void keep(g.gameId, note); }}>
              <textarea ref={noteField} rows={2} value={note} maxLength={NOTE_MAX} placeholder={t("Bu platinin hikâyesini yaz")} aria-label={t("Kitaptaki notun")}
                onChange={(e) => { setErr(null); setDrafts((d) => ({ ...d, [g.gameId]: e.target.value })); }}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
              <button className="btn accent" disabled={busy || note.trim() === saved}>{t("Kaydet")}</button>
            </form>
          ) : <p className="jot">{t("Notların ve baş köşe seçimin alınamadı.")}</p>}
          {err && <p className="err" role="alert">{err}</p>}
          <div className="do">
            {mine && <button className="btn" disabled={busy} onClick={() => (at === 0 ? setChoosing(true) : void crown(g.gameId))}>{at === 0 ? t("Baş köşeyi değiştir") : t("Baş köşeye koy")}</button>}
            <button className="btn" onClick={() => nav.go({ name: "game", gameId: g.gameId })}>{t("Oyuna git")}</button>
          </div>
          <button className="pstep" aria-label={t("Sonraki platin")} disabled={at === list.length - 1} onClick={() => go(at + 1)}><svg viewBox="0 0 8 14" aria-hidden><path d="m1 1 6 6-6 6" /></svg></button>
        </div>
      )}
      {choosing && <HeroPicker list={list} hero={mine?.hero ?? null} busy={busy} onPick={(id) => void crown(id)} onClose={() => { if (!busy) setChoosing(false); }} />}
    </div>
  );
}
