import { useState } from "react";
import { MedalIcon } from "../../medal/Medal";
import { api, type AchRow } from "../api";
import type { Nav } from "../nav";
import { useRev } from "../rev";
import { useLoad } from "../useLoad";
import { fmtDate, fmtInt, fmtPercent, fmtPlaytime } from "../format";
import { Counts } from "../ui/Counts";
import { heroSources, steamAlternates } from "../ui/steamImg";
import { Img } from "../ui/Img";
import { LitArt } from "../ui/LitArt";
import { EmptyState, ErrorState, Loading, StaleNote, tierName } from "../ui/States";
import { completionPct, filterAchievements, type AchFilter } from "./games";
import "./games.css";

const FILTERS: { key: AchFilter; label: string }[] = [
  { key: "all", label: "Tümü" },
  { key: "unlocked", label: "Açtıklarım" },
  { key: "locked", label: "Kalanlar" },
  { key: "rarest", label: "En nadir" },
];

export function GameScreen({ nav, gameId }: { nav: Nav; gameId?: string }) {
  const { data, error, stale, reload } = useLoad(() => api.game(gameId ?? ""), [gameId, useRev()]);
  const [filter, setFilter] = useState<AchFilter>("all");

  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!data) return <Loading />;
  const g = data.game;
  const list = filterAchievements(data.achievements, filter);
  const opened = data.achievements.filter((a) => a.unlockedAt).length;
  const count = (f: AchFilter) => (f === "unlocked" ? opened : f === "locked" ? data.achievements.length - opened : f === "all" ? data.achievements.length : null);

  const tiers = (rows: AchRow[], platinum: number) => {
    const n = { bronze: 0, silver: 0, gold: 0, platinum };
    for (const a of rows) n[a.tier]++;
    return n;
  };
  const size = g.name.length > 34 ? "small" : g.name.length > 17 ? "mid" : "";

  return (
    <div className="game">
      <header className="scene">
        <div className="curtain"><LitArt src={heroSources(g.appId, g.headerUrl)} name="" lit={g.total > 0 ? completionPct(g.unlocked, g.total) : 100} className="enter" /></div>
        <button className="back" onClick={() => nav.back()} aria-label="Geri">
          <svg viewBox="0 0 8 14" aria-hidden><path d="M7 1 1 7l6 6" /></svg>Geri
        </button>
        <h1 className={`wide ${size}`}>{g.name}</h1>
        {(g.total > 0 || g.playtimeMinutes > 0) && (
          <p className="gsum">
            {g.total > 0 && <span>{fmtInt(g.unlocked)}/{fmtInt(g.total)} başarım</span>}
            {g.playtimeMinutes > 0 && <span className="played">{fmtPlaytime(g.playtimeMinutes)} oynandı</span>}
          </p>
        )}
        {data.achievements.length > 0 && <Counts done={tiers(data.achievements.filter((a) => a.unlockedAt), g.isPlatinum ? 1 : 0)} total={tiers(data.achievements, 1)} />}
      </header>
      <div className="under">
        <StaleNote show={stale} onRetry={reload} />
        {data.achievements.length === 0 ? (
          <EmptyState>Bu oyunun Steam başarımı yok.</EmptyState>
        ) : (
          <>
            <div className="tabs" role="group" aria-label="Başarımları süz">
              {FILTERS.map((f) => (
                <button key={f.key} className="pickable" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                  {f.label}{count(f.key) != null && <small>{fmtInt(count(f.key)!)}</small>}
                </button>
              ))}
            </div>
            {list.length === 0 ? (
              <EmptyState>{filter === "unlocked" ? "Bu oyunda henüz başarım açmadın." : `Kalan başarım yok, ${g.name} tamam.`}</EmptyState>
            ) : (
              <div className="alist">{list.map((a) => <AchLine key={a.apiName} a={a} />)}</div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function AchLine({ a }: { a: AchRow }) {
  const [reveal, setReveal] = useState(false);
  const locked = !a.unlockedAt;
  const noText = !a.description.trim();
  const covered = a.hidden && locked;
  const secret = covered && !reveal;
  // Kilitliyken gri simge; açılmazsa renklisi (soluk görünür).
  const icons = (locked ? [a.iconGrayUrl, a.iconUrl] : [a.iconUrl]).flatMap((u) => (u ? steamAlternates(u) : []));
  return (
    <div className={`aline ${locked ? "locked" : ""} ${covered && reveal ? "revealed" : ""}`}>
      <span className="aic">
        {!secret && <Img src={icons} />}
        {covered && <span className="veil" aria-hidden>?</span>}
      </span>
      <div className="amain">
        <div className="aname">{secret ? "Gizli başarım" : a.name}</div>
        {secret ? (
          <div className="adesc">Hikâyeyi ele verebilir.<button className="secret" aria-label="Gizli başarımı göster" onClick={() => setReveal(true)}>Göster</button></div>
        ) : (
          <div className="adesc">{noText ? (a.hidden ? "Steam bu gizli başarımın açıklamasını paylaşmıyor." : "") : a.description}</div>
        )}
      </div>
      <span className="apct"><MedalIcon kind={a.tier} size={18} empty={locked} label={`${tierName[a.tier]}${locked ? ", açılmadı" : ""}`} />{fmtPercent(a.percent)}</span>
      <span className="when">{a.unlockedAt ? fmtDate(a.unlockedAt) : "Açılmadı"}</span>
    </div>
  );
}
