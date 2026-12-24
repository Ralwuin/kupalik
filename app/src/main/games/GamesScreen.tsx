import { useMemo, useRef } from "react";
import { MedalIcon } from "../../medal/Medal";
import type { GameRow } from "../api";
import type { Nav } from "../nav";
import { loadGames } from "../store";
import { useRev } from "../rev";
import { useLoad } from "../useLoad";
import { fmtInt, timeAgoTr } from "../format";
import { GameCover } from "../ui/GameCover";
import { Notches } from "../ui/Notches";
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

  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!data) return <Loading />;
  return (
    <div className="games pad" ref={root}>
      <StaleNote show={stale} onRetry={reload} />
      <div className="games-head">
        <h1 className="carved">Oyunlar</h1>
        <span className="t3">{fmtInt(data.length)} oyun</span>
        <div className="games-tools">
          <input className="search" type="search" placeholder="Oyun ara" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Oyun ara" />
          <div className="seg" role="group" aria-label="Sıralama">
            {SORTS.map((s) => (
              <button key={s.key} aria-pressed={sort === s.key} onClick={() => setSort(s.key)}>{s.label}</button>
            ))}
          </div>
          <button className="btn" aria-pressed={onlyPlat} onClick={() => setOnlyPlat((v) => !v)}>Platinler</button>
        </div>
      </div>
      {list.length === 0 ? (
        <EmptyState>{data.length === 0 ? "Kütüphanende henüz oyun yok." : "Bu adla oyun bulunamadı. Aramayı kısaltmayı dene."}</EmptyState>
      ) : (
        <div className="glist">
          {list.map((g) => <GameLine key={g.gameId} g={g} onOpen={() => nav.go({ name: "game", gameId: g.gameId })} />)}
        </div>
      )}
    </div>
  );
}

function GameLine({ g, onOpen }: { g: GameRow; onOpen: () => void }) {
  return (
    <button className="gline" onClick={onOpen} title={g.name}>
      <GameCover appId={g.appId} name={g.name} kind="header" headerUrl={g.headerUrl} />
      <span className="gmain">
        <strong>{g.name}</strong>
        <span>{g.lastPlayed ? timeAgoTr(g.lastPlayed) : "Oynanmadı"}</span>
      </span>
      {g.total > 0 ? (
        <>
          <span className="gbar" title={`%${completionPct(g.unlocked, g.total)}`}><Notches done={g.unlocked} total={g.total} /></span>
          <span className="gcount carved">{fmtInt(g.unlocked)}<small>/{fmtInt(g.total)}</small></span>
          <MedalIcon kind="platinum" size={42} empty={!g.isPlatinum} label={g.isPlatinum ? "Platin alındı" : undefined} />
        </>
      ) : (
        <span className="gnone">Başarımı yok</span>
      )}
    </button>
  );
}
