// Her profilde duran bölümler: sayılar, oyunlar, en nadirler.
import type { ReactNode } from "react";
import { MedalIcon } from "../../medal/Medal";
import type { AchCard, Extras, GameRow, PlatinumCardView } from "../api";
import { fmtDecimal, fmtInt, fmtPercent, timeAgoTr } from "../format";
import { cardFacts } from "../games/card";
import { completionPct, sortGames } from "../games/games";
import type { Nav } from "../nav";
import { useRev } from "../rev";
import { loadGames } from "../store";
import { useLoad, type Loaded } from "../useLoad";
import { GameCover } from "../ui/GameCover";
import { Img } from "../ui/Img";
import { LitArt } from "../ui/LitArt";
import { heroSources } from "../ui/steamImg";
import { EmptyState, Loading, tierName } from "../ui/States";

const GAMES = 10;

/** Bölümün verisi gelmezse yalnızca o bölüm hata gösterir; profilin kalanı durur. */
function Part<T>({ l, children }: { l: Loaded<T>; children: (d: T) => ReactNode }) {
  if (l.error) return <div className="hist-err"><span>{l.error}</span><button className="btn" onClick={l.reload}>Yeniden dene</button></div>;
  return l.data ? children(l.data) : <Loading />;
}

export function Numbers({ extras }: { extras: Loaded<Extras> }) {
  return (
    <section className="nums-row" aria-label="Sayılarla">
      <Part l={extras}>
        {({ stats: s }) => (
          <div className="nums">
            <span><b className="wide">{fmtInt(s.games)}</b><span className="t3">oyunda başarım açtın</span></span>
            <span><b className="wide">{fmtPercent(s.completion)}</b><span className="t3">ortalama tamamlama</span></span>
            <span><b className="wide">{fmtInt(s.remaining)}</b><span className="t3">başarım kaldı</span></span>
            <span><b className="wide">{fmtDecimal(s.perDay)}</b><span className="t3">başarım, günde ortalama</span></span>
          </div>
        )}
      </Part>
    </section>
  );
}

export function PlayedGames({ nav }: { nav: Nav }) {
  const games = useLoad(() => loadGames(), [useRev()]);
  return (
    <section className="sect">
      <div className="hd"><h3>Oyunların</h3><button className="link" aria-label="Oyunların tümü" onClick={() => nav.go({ name: "games" })}>Tümü</button></div>
      <Part l={games}>
        {(all) => {
          const list = sortGames(all.filter((g) => !g.hidden && g.unlocked > 0 && g.total > 0), "recent").slice(0, GAMES);
          return list.length === 0 ? <EmptyState>Başarım açtığın oyunlar burada görünür.</EmptyState> : (
            <div className="pgames">{list.map((g) => <PlayedGame key={g.gameId} g={g} onOpen={() => nav.go({ name: "game", gameId: g.gameId })} />)}</div>
          );
        }}
      </Part>
    </section>
  );
}

function PlayedGame({ g, onOpen }: { g: GameRow; onOpen: () => void }) {
  const pct = completionPct(g.unlocked, g.total);
  return (
    <button className="pgame" onClick={onOpen}>
      <span className="m">
        <strong>{g.name}</strong>
        <span className="t3">{fmtInt(g.unlocked)}/{fmtInt(g.total)} başarım{g.lastPlayed ? `, ${timeAgoTr(g.lastPlayed)}` : ""}</span>
        <span className="lvline"><i style={{ width: `${pct}%` }} /></span>
      </span>
      <span className="pgpct">{g.isPlatinum ? <MedalIcon kind="platinum" size={24} label="Platin alındı" /> : `%${pct}`}</span>
      <span className="pgart" aria-hidden><GameCover kind="header" appId={g.appId} name="" headerUrl={g.headerUrl} /></span>
    </button>
  );
}

/** Vitrindeki platin kartları; basınca kartın tamamı açılır. */
export function CardWall({ cards, onOpen }: { cards: PlatinumCardView[]; onOpen: (c: PlatinumCardView) => void }) {
  return (
    <div className="cwall">
      {cards.map((c) => {
        const all = Object.fromEntries(cardFacts(c));
        const facts = [all["Platin tarihi"], all["Oynama süresi"]].filter(Boolean);
        return (
          <button key={c.gameId} className="ccard" aria-label={[`${c.name} platin kartı`, c.note, ...facts].filter(Boolean).join(", ")} onClick={() => onOpen(c)}>
            <span className="cart" aria-hidden><LitArt src={heroSources(c.appId, c.headerUrl)} name="" lit={100} lazy /></span>
            <MedalIcon kind="platinum" size={24} />
            <span className="cname wide">{c.name}</span>
            {c.note && <span className="cnote">{c.note}</span>}
            <span className="cfacts">{facts.map((f) => <span key={f}>{f}</span>)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Sağ sütun. */
export function Rarest({ cards, nav }: { cards: AchCard[]; nav: Nav }) {
  return (
    <section className="sect">
      <div className="hd"><h3>En nadirlerin</h3></div>
      <div className="side-list">
        {cards.map((a) => (
          <button className="sline" key={`${a.gameId}/${a.apiName}`} onClick={() => nav.go({ name: "game", gameId: a.gameId })}>
            <Img src={a.iconUrl} />
            <span className="m">
              <strong>{a.name}</strong>
              <span>{a.gameName}</span>
              <span className="t3 srare"><MedalIcon kind={a.tier} size={15} label={tierName[a.tier]} />{fmtPercent(a.percent)}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
