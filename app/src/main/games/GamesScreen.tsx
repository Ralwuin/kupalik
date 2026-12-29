import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { MedalIcon } from "../../medal/Medal";
import { api, errorText, type GameRow } from "../api";
import type { Nav } from "../nav";
import { loadGames } from "../store";
import { useRev } from "../rev";
import { useLoad } from "../useLoad";
import { fmtInt, timeAgoTr } from "../format";
import { LitArt } from "../ui/LitArt";
import { heroSources } from "../ui/steamImg";
import { EmptyState, ErrorState, Loading, StaleNote } from "../ui/States";
import { useKept, useKeptScroll } from "../ui/useKept";
import { completionPct, searchGames, sortGames, type SortMode } from "./games";
import "./games.css";

const SORTS: { key: SortMode; label: string }[] = [
  { key: "recent", label: "Son oynanan" },
  { key: "completion", label: "Tamamlanma" },
  { key: "name", label: "Ad" },
];

export function GamesScreen({ nav }: { nav: Nav }) {
  const here = nav.screen;
  const { data, error, stale, reload } = useLoad(() => loadGames(), [useRev()]);
  const [q, setQ] = useKept(here, "q", "");
  const [sort, setSort] = useKept<SortMode>(here, "sort", "recent");
  const [onlyPlat, setOnlyPlat] = useKept(here, "platinum", here.name === "games" && here.filter === "platinum");
  const [onlyHidden, setOnlyHidden] = useKept(here, "hidden", false);
  // Bu ekranda gizlenen ya da gösterilen oyunlar: liste sunucudan yeniden gelene kadar da doğru yerde dursunlar.
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(new Set()); // yanıtı beklenen oyunlar: yanıtlar karışmasın
  const [err, setErr] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useKeptScroll(here, root, !!data);

  // Yeni gelen liste, yanıtı beklenenler dışında burada basılanların yerine geçer.
  // Liste ekrana gelmeden çalışır; sonra çalışsa o arada basılan "Gizle"yi silebilirdi.
  useLayoutEffect(() => setChosen((c) => Object.fromEntries(Object.entries(c).filter(([id]) => waiting.has(id)))), [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const isHidden = (g: GameRow) => chosen[g.gameId] ?? !!g.hidden;
  const hiddenCount = data?.filter(isHidden).length ?? 0;
  const setHidden = async (g: GameRow, hidden: boolean) => {
    const put = (v: boolean) => setChosen((c) => ({ ...c, [g.gameId]: v }));
    const wait = (on: boolean) => setWaiting((w) => new Set(on ? [...w, g.gameId] : [...w].filter((id) => id !== g.gameId)));
    // Satır listeden çıkınca klavye odağı kaybolmasın: yerine gelen satıra, satır kalmadıysa aramaya geçer.
    const at = [...(root.current?.querySelectorAll(".ghide") ?? [])].indexOf(document.activeElement as Element);
    if (at >= 0) focusAt.current = at;
    put(hidden);
    wait(true);
    setErr(null);
    try {
      await api.setGameHidden(g.gameId, hidden);
    } catch (e) {
      put(!hidden);
      setErr(`${g.name}: ${errorText(e)}`);
    } finally {
      wait(false);
    }
  };

  const list = useMemo(() => {
    if (!data) return [];
    const shown = data.filter((g) => isHidden(g) === onlyHidden);
    const base = onlyPlat ? shown.filter((g) => g.isPlatinum) : shown;
    const sorted = sortGames(searchGames(base, q), sort);
    // Başarımı olmayan oyunlar en sonda.
    return [...sorted.filter((g) => g.total > 0), ...sorted.filter((g) => g.total === 0)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, q, sort, onlyPlat, onlyHidden, chosen]);

  const focusAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focusAt.current === null) return;
    const rows = root.current?.querySelectorAll<HTMLElement>(".ghide") ?? [];
    (rows[Math.min(focusAt.current, rows.length - 1)] ?? root.current?.querySelector<HTMLElement>(".search"))?.focus({ preventScroll: true });
    focusAt.current = null;
  }, [list]);

  // Işık duvarı ekran ilk açıldığında bir kez soldan sağa yanar; oyundan geri dönünce yanık gelir.
  const [wasLit, setWasLit] = useKept(here, "lit", false);
  const ready = !!data;
  useEffect(() => {
    if (!ready || wasLit) return;
    const t = window.setTimeout(() => setWasLit(true), 1700);
    return () => window.clearTimeout(t);
  }, [ready, wasLit, setWasLit]);

  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!data) return <Loading />;
  return (
    <div className="games" ref={root}>
      <div className="games-head">
        <h1 className="wide">Oyunlar</h1>
        <StaleNote show={stale} onRetry={reload} />
        <div className="games-tools">
          <input className="search" type="search" placeholder={`${fmtInt(onlyHidden ? hiddenCount : data.length - hiddenCount)} oyunda ara`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Oyun ara" />
          <div className="sorts" role="group" aria-label="Sıralama">
            {SORTS.map((s) => (
              <button key={s.key} className="pickable" aria-pressed={sort === s.key} onClick={() => setSort(s.key)}>{s.label}</button>
            ))}
          </div>
          <button className="pickable" aria-pressed={onlyPlat} onClick={() => setOnlyPlat((v) => !v)}><MedalIcon kind="platinum" size={16} />Platinler</button>
          {(hiddenCount > 0 || onlyHidden) && (
            <button className="pickable" aria-pressed={onlyHidden} onClick={() => setOnlyHidden((v) => !v)}>Gizlenenler<small>{fmtInt(hiddenCount)}</small></button>
          )}
        </div>
        {err && <p className="err" role="alert">{err}</p>}
      </div>
      {list.length === 0 ? (
        <div className="games-none"><EmptyState>{data.length === 0 ? "Kütüphanende henüz oyun yok." : onlyHidden && hiddenCount === 0 ? "Gizlediğin oyun yok." : "Bu aramaya uyan oyun yok. Adın bir kısmını yazman yeterli."}</EmptyState></div>
      ) : (
        <div className={`wall ${wasLit ? "" : "first"}`}>
          {list.map((g, i) => <GameLine key={g.gameId} g={g} i={i} hidden={onlyHidden} waiting={waiting.has(g.gameId)} onOpen={() => nav.go({ name: "game", gameId: g.gameId })} onHide={() => setHidden(g, !onlyHidden)} />)}
        </div>
      )}
    </div>
  );
}

function GameLine({ g, i, hidden, waiting, onOpen, onHide }: { g: GameRow; i: number; hidden: boolean; waiting: boolean; onOpen: () => void; onHide: () => void }) {
  const when = g.lastPlayed ? timeAgoTr(g.lastPlayed) : "Oynanmadı";
  return (
    <div className="gitem">
      <button className="gline" onClick={onOpen} title={g.name} style={{ "--i": Math.min(i, 12) } as CSSProperties}>
        <span className="ginfo">
          <span className="gname"><span>{g.name}</span>{g.isPlatinum && <MedalIcon kind="platinum" size={18} label="Platin alındı" />}</span>
          {g.total > 0 ? (
            <span className="gsub">
              <span className="gwhen"><strong>{fmtInt(g.unlocked)}/{fmtInt(g.total)}</strong> {when}</span>
              <span className="gleft">{g.unlocked >= g.total ? "Hepsi tamam" : `${fmtInt(g.total - g.unlocked)} başarım kaldı`}</span>
            </span>
          ) : (
            <span className="gsub">Başarımı yok</span>
          )}
        </span>
        <span className="gart"><LitArt src={heroSources(g.appId, g.headerUrl)} name={g.name} lit={completionPct(g.unlocked, g.total)} lazy /></span>
      </button>
      <button className="ghide" disabled={waiting} onClick={onHide} aria-label={`${g.name}, ${hidden ? "profilde göster" : "profilden gizle"}`}>{hidden ? "Göster" : "Gizle"}</button>
    </div>
  );
}
