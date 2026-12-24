// Her profilde duran bölümler: sayılar, oyunlar, sırada ne var, kilometre taşları, en nadirler.
import type { ReactNode } from "react";
import { MedalIcon } from "../../medal/Medal";
import { api, type AchCard, type Extras, type GameRow, type Milestone, type Tier } from "../api";
import { fmtDate, fmtDecimal, fmtInt, fmtPercent, fmtSpan, timeAgoTr } from "../format";
import { completionPct, sortGames } from "../games/games";
import type { Nav } from "../nav";
import { useRev } from "../rev";
import { loadGames } from "../store";
import { useLoad, type Loaded } from "../useLoad";
import { GameCover } from "../ui/GameCover";
import { Img } from "../ui/Img";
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
          const list = sortGames(all.filter((g) => g.unlocked > 0 && g.total > 0), "recent").slice(0, GAMES);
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

const LABEL: Record<Milestone["kind"], (m: Milestone) => string> = {
  first: () => "İlk başarımın",
  nth: (m) => `${fmtInt(m.n ?? 0)}. başarımın`,
  first_platinum: () => "İlk platinin",
  latest_platinum: () => "Son platinin",
  fastest_platinum: () => "En hızlı platinin",
};

/** Sağ sütunun satırı: simge ve üç kısa satır. */
function SideRow({ icon, title, line, note, onOpen }: { icon: ReactNode; title: string; line: string; note: ReactNode; onOpen: () => void }) {
  return (
    <button className="mile" onClick={onOpen}>
      {icon}
      <span className="m">
        <strong>{title}</strong>
        <span>{line}</span>
        <span className="t3">{note}</span>
      </span>
    </button>
  );
}

const Rarity = ({ tier, percent, locked }: { tier: Tier; percent: number | null; locked?: boolean }) => (
  <span className="mrare"><MedalIcon kind={tier} size={15} empty={locked} label={tierName[tier]} />{fmtPercent(percent)}</span>
);

export function NextUp({ nav }: { nav: Nav }) {
  const next = useLoad(() => api.locked(true, 0), [useRev()]);
  return (
    <section className="sect">
      <div className="hd"><h3>Sırada ne var</h3><button className="link" aria-label="Kalan başarımların tümü" onClick={() => nav.go({ name: "log", tab: "locked" })}>Tümü</button></div>
      <Part l={next}>
        {(rows) => rows.length === 0 ? <EmptyState>Şu an önerecek başarım yok. Yeni bir oyuna başlayınca burada görünür.</EmptyState> : (
          <div className="miles">
            {rows.map((a) => (
              <SideRow key={`${a.gameId}/${a.apiName}`} icon={<Img src={a.iconUrl} />} title={a.name} line={a.gameName}
                note={<Rarity tier={a.tier} percent={a.percent} locked />} onOpen={() => nav.go({ name: "game", gameId: a.gameId })} />
            ))}
          </div>
        )}
      </Part>
    </section>
  );
}

/** Verisi sayılarla birlikte gelir; gelmezse hatayı sayı şeridi gösterir. */
export function Milestones({ extras, nav }: { extras: Extras | null; nav: Nav }) {
  if (!extras || extras.milestones.length === 0) return null;
  return (
    <section className="sect">
      <div className="hd"><h3>Kilometre taşların</h3></div>
      <div className="miles">
        {extras.milestones.map((m) => (
          <SideRow key={`${m.kind}${m.n ?? ""}`} icon={m.name ? <Img src={m.iconUrl} /> : <span className="mcup"><MedalIcon kind="platinum" size={36} /></span>}
            title={LABEL[m.kind](m)} line={m.name ?? m.gameName}
            note={[m.name && m.gameName, fmtDate(m.at), m.minutes != null && `${fmtSpan(m.minutes)} sürdü`].filter(Boolean).join(", ")}
            onOpen={() => nav.go({ name: "game", gameId: m.gameId })} />
        ))}
      </div>
    </section>
  );
}

export function Rarest({ cards, nav }: { cards: AchCard[]; nav: Nav }) {
  return (
    <section className="sect">
      <div className="hd"><h3>En nadirlerin</h3></div>
      <div className="miles">
        {cards.map((a) => (
          <SideRow key={`${a.gameId}/${a.apiName}`} icon={<Img src={a.iconUrl} />} title={a.name} line={a.gameName}
            note={<Rarity tier={a.tier} percent={a.percent} />} onOpen={() => nav.go({ name: "game", gameId: a.gameId })} />
        ))}
      </div>
    </section>
  );
}
