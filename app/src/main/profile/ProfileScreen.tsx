import { useRef } from "react";
import { FramedMedal, MedalIcon } from "../../medal/Medal";
import { api, type AchCard, type ProfileView, type SectionType } from "../api";
import { SECTION_INFO } from "../sections";
import type { Nav } from "../nav";
import { loadProfile } from "../store";
import { useRev } from "../rev";
import { useLoad } from "../useLoad";
import { fmtInt, fmtPercent, timeAgoTr } from "../format";
import { GameCover } from "../ui/GameCover";
import { Img } from "../ui/Img";
import { EmptyState, ErrorState, Loading, StaleNote, tierColor, tierName } from "../ui/States";
import { useKeptScroll } from "../ui/useKept";
import { History } from "./History";
import "./profile.css";

const SHELF = 11;
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function ProfileScreen({ nav }: { nav: Nav }) {
  const rev = useRev();
  const { data: p, error, stale, reload } = useLoad(() => loadProfile(), [rev]);
  // Geçmiş tek istekte gelir; başlıktaki "… yılından beri" için baştan alınır, grafik Göster'le açılır.
  const hist = useLoad(() => api.timeline(tz()), [rev]);
  const root = useRef<HTMLDivElement>(null);
  useKeptScroll(nav.screen, root, !!p);

  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!p) return <Loading />;
  return (
    <div className="profile" ref={root}>
      <Header p={p} onEdit={() => nav.go({ name: "edit" })} />
      <div className="pad">
        <StaleNote show={stale} onRetry={reload} />
        <Counts p={p} />
        {p.sections.length === 0 ? (
          <div className="tray profile-empty">
            <p>Profilin henüz boş. Vitrin ekleyip neleri göstereceğini sen seç.</p>
            <button className="btn" onClick={() => nav.go({ name: "edit" })}>Vitrin ekle</button>
          </div>
        ) : (
          p.sections.map((s) => <Section key={s} type={s} p={p} nav={nav} />)
        )}
        <History rows={hist.data} error={hist.error} stale={hist.stale} total={p.achievementCount} onRetry={hist.reload} />
      </div>
    </div>
  );
}

function Section({ type, p, nav }: { type: SectionType; p: ProfileView; nav: Nav }) {
  const title = <h3 className="carved">{SECTION_INFO[type].title}</h3>;
  const edit = () => nav.go({ name: "edit" });
  if (type === "featured" || type === "rarest") {
    const cards = type === "featured" ? p.showcase : p.rarest;
    return (
      <section className="sect">
        <div className="hd">{title}{type === "featured" && <button className="link" onClick={edit}>Düzenle</button>}</div>
        <div className="tray vit">
          {cards.map((a) => (
            <button key={`${a.gameId}/${a.apiName}`} onClick={() => nav.go({ name: "game", gameId: a.gameId })} title={`${a.name} · ${a.gameName}`}>
              <FramedMedal kind={a.tier} label={tierName[a.tier]}><Img src={a.iconUrl} /></FramedMedal>
              <strong>{a.name}</strong>
              <span className="carved" style={{ color: tierColor[a.tier] }}>{fmtPercent(a.percent)}</span>
            </button>
          ))}
          {cards.length === 0 && (type === "featured" ? <button className="vit-empty" onClick={edit}>Bu vitrine başarım seç</button> : <EmptyState>Henüz başarım yok</EmptyState>)}
        </div>
      </section>
    );
  }
  if (type === "recent") {
    return (
      <section className="sect">
        <div className="hd">{title}{p.recent.length > 0 && <button className="link" onClick={() => nav.go({ name: "games" })}>Oyunlar</button>}</div>
        {p.recent.length === 0 ? (
          <EmptyState>Henüz başarım yok</EmptyState>
        ) : (
          p.recent.map((a) => <RecentRow key={`${a.gameId}/${a.apiName}`} a={a} onOpen={() => nav.go({ name: "game", gameId: a.gameId })} />)
        )}
      </section>
    );
  }
  const all = () => nav.go({ name: "games", filter: "platinum" });
  const more = p.platinums.length > SHELF + 1;
  return (
    <section className="sect">
      <div className="hd">{title}{p.platinums.length > 0 && <button className="link" onClick={all}>Tümü ({fmtInt(p.platinums.length)})</button>}</div>
      <div className="tray shelf">
        {p.platinums.slice(0, more ? SHELF : SHELF + 1).map((g) => (
          <button key={g.gameId} onClick={() => nav.go({ name: "game", gameId: g.gameId })} title={g.name}>
            <GameCover appId={g.appId} name={g.name} headerUrl={g.headerUrl} />
            <MedalIcon kind="platinum" size={46} />
          </button>
        ))}
        {more && <button className="more" onClick={all}><span className="carved">+{fmtInt(p.platinums.length - SHELF)}</span></button>}
        {p.platinums.length === 0 && <EmptyState>Henüz platin yok. Bir oyunun bütün başarımlarını açınca burada görünür.</EmptyState>}
      </div>
    </section>
  );
}

/** Avatarın çevresindeki yüz çentik bir seviye eder; dolu olanlar sonraki seviyeye ne kadar yaklaştığını gösterir. */
function LevelRing({ p }: { p: ProfileView }) {
  const pct = p.levelNext ? Math.max(0, Math.min(99, Math.floor((p.levelInto / p.levelNext) * 100))) : 0;
  const ticks = (from: number, to: number, inner: number) =>
    Array.from({ length: to - from }, (_, k) => {
      const a = ((from + k) * 3.6 * Math.PI) / 180;
      const at = (r: number) => `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
      return `M${at(57)}L${at(inner)}`;
    }).join("");
  return (
    <span className="av-ring">
      <svg viewBox="-58 -58 116 116" role="img" aria-label={`Sonraki seviyeye yüzde ${pct}`}>
        <path d={ticks(pct, 100, 51)} stroke="#4a6156" strokeWidth="1.4" />
        <path d={ticks(0, pct, 48)} stroke="var(--tx)" strokeWidth="2" />
      </svg>
      <Img className="av" src={p.avatarUrl} fallback={p.personaName.slice(0, 1).toLocaleUpperCase("tr")} />
    </span>
  );
}

function Header({ p, onEdit }: { p: ProfileView; onEdit: () => void }) {
  return (
    <header className={`phead ${p.coverUrl ? "with-cover" : ""}`}>
      {p.coverUrl && <div className="cover"><Img src={p.coverUrl} className="cv" /></div>}
      <LevelRing p={p} />
      <div className="who">
        <h1 className="carved" title={p.personaName}>{p.personaName}</h1>
        <div className="lv">Seviye {fmtInt(p.level)}</div>
        {p.bio && <p className="bio">{p.bio}</p>}
      </div>
      <button className="btn" onClick={onEdit}>Profili düzenle</button>
    </header>
  );
}

function Counts({ p }: { p: ProfileView }) {
  const list = [["platinum", p.platinumCount], ["gold", p.tiers.gold], ["silver", p.tiers.silver], ["bronze", p.tiers.bronze]] as const;
  return (
    <div className="stt">
      <div className="top"><p><b className="carved">{fmtInt(p.achievementCount)}</b><span>başarım</span></p></div>
      {list.map(([tier, n]) => (
        <div key={tier}>
          <MedalIcon kind={tier} size={56} empty={n === 0} />
          <p><b className="carved">{fmtInt(n)}</b><span>{tierName[tier]}</span></p>
        </div>
      ))}
    </div>
  );
}

function RecentRow({ a, onOpen }: { a: AchCard; onOpen: () => void }) {
  return (
    <button className="row" onClick={onOpen}>
      <Img src={a.iconUrl} />
      <span className="m">
        <strong>{a.name}</strong>
        <span>{a.gameName}{a.unlockedAt ? `, ${timeAgoTr(a.unlockedAt)}` : ""}</span>
      </span>
      <MedalIcon kind={a.tier} size={32} label={tierName[a.tier]} />
      <span className="pct carved">{fmtPercent(a.percent)}</span>
    </button>
  );
}
