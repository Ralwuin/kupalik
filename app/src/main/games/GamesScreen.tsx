import { useMemo, useState } from "react";
import type { GameRow } from "../api";
import type { Nav } from "../nav";
import { loadGames } from "../store";
import { useRev } from "../rev";
import { useLoad } from "../useLoad";
import { fmtInt, timeAgoTr } from "../format";
import { GameCover } from "../ui/GameCover";
import { EmptyState, ErrorState, Loading } from "../ui/States";
import { completionPct, searchGames, sortGames, type SortMode } from "./games";
import "./games.css";

const SORTS: { key: SortMode; label: string }[] = [
  { key: "recent", label: "Son oynanan" },
  { key: "completion", label: "Tamamlanma" },
  { key: "name", label: "Ad" },
];

export function GamesScreen({ nav }: { nav: Nav }) {
  const initialPlatinum = nav.screen.name === "games" && nav.screen.filter === "platinum";
  const { data, error, reload } = useLoad(() => loadGames(), [useRev()]);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortMode>("recent");
  const [onlyPlat, setOnlyPlat] = useState(initialPlatinum);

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
    <div className="games pad">
      <div className="games-head">
        <h1 className="serif">Oyunlar</h1>
        <span className="t3">{fmtInt(data.length)} oyun</span>
      </div>
      <div className="games-tools">
        <input className="search" type="search" placeholder="Oyun ara" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Oyun ara" />
        <div className="seg" role="group" aria-label="Sıralama">
          {SORTS.map((s) => (
            <button key={s.key} className={sort === s.key ? "on" : ""} aria-pressed={sort === s.key} onClick={() => setSort(s.key)}>{s.label}</button>
          ))}
        </div>
        <button className={`chip ${onlyPlat ? "on" : ""}`} aria-pressed={onlyPlat} onClick={() => setOnlyPlat((v) => !v)}>
          <i className="d p" />Platinler
        </button>
      </div>
      {list.length === 0 ? (
        <EmptyState>{data.length === 0 ? "Kütüphanende henüz oyun yok." : "Aramana uyan oyun yok."}</EmptyState>
      ) : (
        <div className="glist">
          {list.map((g) => <GameLine key={g.gameId} g={g} onOpen={() => nav.go({ name: "game", gameId: g.gameId })} />)}
        </div>
      )}
    </div>
  );
}

function GameLine({ g, onOpen }: { g: GameRow; onOpen: () => void }) {
  const pct = completionPct(g.unlocked, g.total);
  return (
    <button className={`gline ${g.total === 0 ? "dim" : ""}`} onClick={onOpen}>
      <GameCover appId={g.appId} name={g.name} kind="header" headerUrl={g.headerUrl} />
      <div className="gmain">
        <div className="gname">{g.name}{g.isPlatinum && <i className="d p" title="Platin" />}</div>
        <div className="gsub">{g.lastPlayed ? `Son oynama ${timeAgoTr(g.lastPlayed)}` : "Oynanmadı"}</div>
      </div>
      {g.total > 0 ? (
        <div className="gprog">
          <div className="bar"><i style={{ width: `${pct}%`, background: g.isPlatinum ? "var(--pl)" : undefined }} /></div>
          <span className="mono">{fmtInt(g.unlocked)} / {fmtInt(g.total)}</span>
          <span className="mono pct">%{pct}</span>
        </div>
      ) : (
        <span className="t3 none">Başarımı yok</span>
      )}
    </button>
  );
}
