import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { MedalIcon } from "../../medal/Medal";
import type { GameRow } from "../api";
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
  const root = useRef<HTMLDivElement>(null);
  useKeptScroll(here, root, !!data);

  const list = useMemo(() => {
    if (!data) return [];
    const base = onlyPlat ? data.filter((g) => g.isPlatinum) : data;
    const sorted = sortGames(searchGames(base, q), sort);
    // Başarımı olmayan oyunlar en sonda.
    return [...sorted.filter((g) => g.total > 0), ...sorted.filter((g) => g.total === 0)];
  }, [data, q, sort, onlyPlat]);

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
          <input className="search" type="search" placeholder={`${fmtInt(data.length)} oyunda ara`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Oyun ara" />
          <div className="sorts" role="group" aria-label="Sıralama">
            {SORTS.map((s) => (
              <button key={s.key} className="pickable" aria-pressed={sort === s.key} onClick={() => setSort(s.key)}>{s.label}</button>
            ))}
          </div>
          <button className="pickable" aria-pressed={onlyPlat} onClick={() => setOnlyPlat((v) => !v)}><MedalIcon kind="platinum" size={16} />Platinler</button>
        </div>
      </div>
      {list.length === 0 ? (
        <div className="games-none"><EmptyState>{data.length === 0 ? "Kütüphanende henüz oyun yok." : "Bu aramaya uyan oyun yok. Adın bir kısmını yazman yeterli."}</EmptyState></div>
      ) : (
        <div className={`wall ${wasLit ? "" : "first"}`}>
          {list.map((g, i) => <GameLine key={g.gameId} g={g} i={i} onOpen={() => nav.go({ name: "game", gameId: g.gameId })} />)}
        </div>
      )}
    </div>
  );
}

function GameLine({ g, i, onOpen }: { g: GameRow; i: number; onOpen: () => void }) {
  const when = g.lastPlayed ? timeAgoTr(g.lastPlayed) : "Oynanmadı";
  return (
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
  );
}
