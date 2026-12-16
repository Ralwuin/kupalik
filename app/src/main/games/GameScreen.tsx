import { useState } from "react";
import { api, type AchRow } from "../api";
import type { Nav } from "../nav";
import { useLoad } from "../useLoad";
import { fmtDate, fmtInt, fmtPercent } from "../format";
import { GameCover } from "../ui/GameCover";
import { coverCandidates } from "../ui/steamImg";
import { Img } from "../ui/Img";
import { EmptyState, ErrorState, Loading, TierDot, tierColor } from "../ui/States";
import { filterAchievements, type AchFilter } from "./games";
import "./games.css";

const FILTERS: { key: AchFilter; label: string }[] = [
  { key: "all", label: "Tümü" },
  { key: "unlocked", label: "Açtıklarım" },
  { key: "locked", label: "Kalanlar" },
  { key: "rarest", label: "En nadir" },
];

export function GameScreen({ nav, gameId }: { nav: Nav; gameId?: string }) {
  const { data, error, reload } = useLoad(() => api.game(gameId ?? ""), [gameId]);
  const [filter, setFilter] = useState<AchFilter>("all");

  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!data) return <Loading />;
  const g = data.game;
  const t = data.tiers;
  const pct = g.total ? (g.unlocked / g.total) * 100 : 0;
  const list = filterAchievements(data.achievements, filter);
  const opened = data.achievements.filter((a) => a.unlockedAt).length;
  const count = (f: AchFilter) => (f === "unlocked" ? opened : f === "locked" ? data.achievements.length - opened : data.achievements.length);

  return (
    <div className="game">
      <div className="ghero">
        {!g.adult && <Img src={coverCandidates(g.appId, "hero")} className="hero" />}
        <button className="back" onClick={() => nav.back()} aria-label="Geri">← Geri</button>
      </div>
      <div className="ghead">
        <GameCover appId={g.appId} name={g.name} adult={g.adult} className="gcov" />
        <div className="ginfo">
          <h1 className="serif">{g.name}{g.isPlatinum && <span className="plat">Platin</span>}</h1>
          <div className="gprog big">
            <div className="bar"><i style={{ width: `${pct}%`, background: g.isPlatinum ? "var(--pl)" : undefined }} /></div>
            <span className="mono">{fmtInt(g.unlocked)} / {fmtInt(g.total)} · %{Math.round(pct)}</span>
          </div>
          <div className="tlab">
            <span><TierDot tier="bronze" />Bronz {fmtInt(t.bronze)}</span>
            <span><TierDot tier="silver" />Gümüş {fmtInt(t.silver)}</span>
            <span><TierDot tier="gold" />Altın {fmtInt(t.gold)}</span>
            {g.playtimeMinutes > 0 && <span className="t3">{fmtInt(Math.round(g.playtimeMinutes / 60))} saat oynandı</span>}
          </div>
        </div>
      </div>
      <div className="pad">
        <div className="tabs" role="tablist">
          {FILTERS.map((f) => (
            <button key={f.key} role="tab" aria-selected={filter === f.key} className={filter === f.key ? "on" : ""} onClick={() => setFilter(f.key)}>
              {f.label}<b>{fmtInt(count(f.key))}</b>
            </button>
          ))}
        </div>
        {data.achievements.length === 0 ? (
          <EmptyState>Bu oyunun Steam başarımı yok.</EmptyState>
        ) : list.length === 0 ? (
          <EmptyState>{filter === "unlocked" ? "Bu oyunda henüz başarım açmadın." : "Hepsini açtın."}</EmptyState>
        ) : (
          <div className="alist">{list.map((a) => <AchLine key={a.apiName} a={a} />)}</div>
        )}
      </div>
    </div>
  );
}

function AchLine({ a }: { a: AchRow }) {
  const [reveal, setReveal] = useState(false);
  const locked = !a.unlockedAt;
  const noText = !a.description.trim();
  const secret = a.hidden && locked && !reveal && !noText;
  return (
    <div className={`aline ${locked ? "locked" : ""}`}>
      <Img src={locked ? (a.iconGrayUrl ?? a.iconUrl) : a.iconUrl} className="aic" />
      <div className="amain">
        <div className="aname">{a.name}</div>
        {secret ? (
          <button className="secret" onClick={() => setReveal(true)}>Gizli başarım — göstermek için tıkla</button>
        ) : (
          <div className="adesc">{noText ? (a.hidden ? "Steam bu gizli başarımın açıklamasını paylaşmıyor." : "") : a.description}</div>
        )}
      </div>
      <div className="aside">
        <span className="mono" style={{ color: a.tier === "gold" ? "var(--go)" : "var(--t2)" }}><TierDot tier={a.tier} />{fmtPercent(a.percent)}</span>
        <span className="mono pts" style={{ color: locked ? "var(--t3)" : tierColor[a.tier] }}>{locked ? "" : "+"}{fmtInt(a.points)} puan</span>
        <span className="when">{a.unlockedAt ? fmtDate(a.unlockedAt) : "Açılmadı"}</span>
      </div>
    </div>
  );
}
