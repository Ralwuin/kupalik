import { useState } from "react";
import { MedalIcon } from "../../medal/Medal";
import { api, type AchRow, type Tier } from "../api";
import type { Nav } from "../nav";
import { useRev } from "../rev";
import { useLoad } from "../useLoad";
import { fmtDate, fmtInt, fmtPercent, fmtPlaytime } from "../format";
import { coverCandidates, steamAlternates } from "../ui/steamImg";
import { Img } from "../ui/Img";
import { Notches } from "../ui/Notches";
import { EmptyState, ErrorState, Loading, StaleNote, tierColor, tierName } from "../ui/States";
import { filterAchievements, type AchFilter } from "./games";
import "./games.css";

const FILTERS: { key: AchFilter; label: string }[] = [
  { key: "all", label: "Tümü" },
  { key: "unlocked", label: "Açtıklarım" },
  { key: "locked", label: "Kalanlar" },
  { key: "rarest", label: "En nadir" },
];
const TIERS: Tier[] = ["gold", "silver", "bronze"];
/** Bir seviyede bundan çok başarım varsa çekmecede madalyalar tek tek değil, çentikli çubukla gösterilir. */
const DRAWER_MAX = 24;

export function GameScreen({ nav, gameId }: { nav: Nav; gameId?: string }) {
  const { data, error, stale, reload } = useLoad(() => api.game(gameId ?? ""), [gameId, useRev()]);
  const [filter, setFilter] = useState<AchFilter>("all");
  // Geniş görseli olmayan oyunlarda küçük başlık görseli büyütülür; pikseller görünmesin diye bulanık bir zemine dönüşür.
  const [soft, setSoft] = useState(false);

  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!data) return <Loading />;
  const g = data.game;
  const list = filterAchievements(data.achievements, filter);
  const opened = data.achievements.filter((a) => a.unlockedAt).length;
  const count = (f: AchFilter) => (f === "unlocked" ? opened : f === "locked" ? data.achievements.length - opened : f === "all" ? data.achievements.length : null);

  return (
    <div className="game">
      <div className="ghero">
        <Img
          src={[...coverCandidates(g.appId, "hero"), ...(g.headerUrl ? steamAlternates(g.headerUrl) : [])]}
          className={`hero ${soft ? "soft" : ""}`}
          onLoad={(e) => setSoft(e.currentTarget.naturalWidth < 800)}
        />
        <button className="back" onClick={() => nav.back()} aria-label="Geri">
          <svg viewBox="0 0 12 12" aria-hidden><path d="M7.5 1.5 3 6l4.500 4.500" /></svg>Geri
        </button>
        <div className="ginfo">
          <h1 className="carved">{g.name}</h1>
          <p>
            {g.total > 0 && <span>{fmtInt(g.unlocked)}/{fmtInt(g.total)} başarım</span>}
            {g.playtimeMinutes > 0 && <span>{fmtPlaytime(g.playtimeMinutes)} oynandı</span>}
          </p>
        </div>
      </div>
      <div className="pad">
        <StaleNote show={stale} onRetry={reload} />
        {data.achievements.length > 0 && <Drawer achievements={data.achievements} total={g.total} platinum={g.isPlatinum} />}
        {data.achievements.length === 0 ? (
          <EmptyState>Bu oyunun Steam başarımı yok.</EmptyState>
        ) : (
          <>
            <div className="tabs" role="tablist">
              {FILTERS.map((f) => (
                <button key={f.key} role="tab" aria-selected={filter === f.key} onClick={() => setFilter(f.key)}>
                  {f.label}{count(f.key) != null && <small>{fmtInt(count(f.key)!)}</small>}
                </button>
              ))}
            </div>
            {list.length === 0 ? (
              <EmptyState>{filter === "unlocked" ? "Bu oyunda henüz başarım açmadın." : "Kalan başarım yok. Bütün yuvalar dolu."}</EmptyState>
            ) : (
              <div className="alist">{list.map((a) => <AchLine key={a.apiName} a={a} />)}</div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Oyunun çekmecesi: her başarım için bir yuva; kazanılanların madalyası yerinde. */
function Drawer({ achievements, total, platinum }: { achievements: AchRow[]; total: number; platinum: boolean }) {
  const rows = TIERS.map((tier) => {
    const all = achievements.filter((a) => a.tier === tier);
    return { tier, all: all.length, done: all.filter((a) => a.unlockedAt).length };
  }).filter((r) => r.all > 0);
  const each = rows.every((r) => r.all <= DRAWER_MAX);
  return (
    <div className="tray drawer">
      <MedalIcon kind="platinum" className="star" empty={!platinum} engraved={platinum ? String(total) : undefined} label={platinum ? "Platin alındı" : "Platin yuvası boş"} />
      <div className="drawer-rows">
        {rows.map((r) => (
          <div className="drawer-row" key={r.tier}>
            <span className="drawer-line" aria-hidden>
              {each
                ? Array.from({ length: r.all }, (_, i) => <MedalIcon key={i} kind={r.tier} size={24} empty={i >= r.done} />)
                : <><MedalIcon kind={r.tier} size={24} empty={r.done === 0} /><Notches done={r.done} total={r.all} width={320} color={tierColor[r.tier]} /></>}
            </span>
            <span className="drawer-count">{fmtInt(r.done)}<small>/{fmtInt(r.all)} {tierName[r.tier].toLocaleLowerCase("tr")}</small></span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AchLine({ a }: { a: AchRow }) {
  const [reveal, setReveal] = useState(false);
  const locked = !a.unlockedAt;
  const noText = !a.description.trim();
  const secret = a.hidden && locked && !reveal && !noText;
  // Kilitliyken gri simge; açılmazsa renklisi (soluk görünür).
  const icons = (locked ? [a.iconGrayUrl, a.iconUrl] : [a.iconUrl]).flatMap((u) => (u ? steamAlternates(u) : []));
  return (
    <div className={`aline ${locked ? "locked" : ""}`}>
      <MedalIcon kind={a.tier} size={46} empty={locked} label={`${tierName[a.tier]}${locked ? ", açılmadı" : ""}`} />
      <Img src={icons} className="aic" />
      <div className="amain">
        <div className="aname">{a.name}</div>
        {secret ? (
          <button className="secret" onClick={() => setReveal(true)}>Gizli başarım. Göstermek için tıkla</button>
        ) : (
          <div className="adesc">{noText ? (a.hidden ? "Steam bu gizli başarımın açıklamasını paylaşmıyor." : "") : a.description}</div>
        )}
      </div>
      <span className="apct carved">{fmtPercent(a.percent)}</span>
      <span className="when">{a.unlockedAt ? fmtDate(a.unlockedAt) : "Açılmadı"}</span>
    </div>
  );
}
