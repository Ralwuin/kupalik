import { locale, t } from "../../i18n";
import { useRef, useState } from "react";
import { MedalIcon } from "../../medal/Medal";
import { api, type AchCard, type GameCard, type PlatinumCardView, type ProfileView, type SectionType } from "../api";
import { SECTION_INFO } from "../sections";
import type { Nav } from "../nav";
import { loadProfile } from "../store";
import { useRev } from "../rev";
import { useLoad } from "../useLoad";
import { fmtPercent, fmtWhole, timeAgo } from "../format";
import { PlatinumCard } from "../games/PlatinumCard";
import { Counts } from "../ui/Counts";
import { GameCover } from "../ui/GameCover";
import { Img } from "../ui/Img";
import { LitArt } from "../ui/LitArt";
import { heroSources, steamAlternates } from "../ui/steamImg";
import { EmptyState, ErrorState, Loading, StaleNote, tierName } from "../ui/States";
import { useKept, useKeptScroll } from "../ui/useKept";
import { History } from "./History";
import { shelfOf } from "./shelf";
import { Anniversaries, CardWall, Numbers, PlayedGames, Rarest } from "./ProfileParts";
import "./profile.css";

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function ProfileScreen({ nav }: { nav: Nav }) {
  const rev = useRev();
  const { data: p, error, stale, reload } = useLoad(() => loadProfile(), [rev]);
  // Geçmiş tek istekte gelir; başlıktaki "… yılından beri" için baştan alınır, grafik Göster'le açılır.
  const hist = useLoad(() => api.timeline(tz()), [rev]);
  const extras = useLoad(() => api.extras(tz()), [rev]);
  const root = useRef<HTMLDivElement>(null);
  useKeptScroll(nav.screen, root, !!p);
  // Platin rafından sahneye çıkarılan oyun.
  const [picked, setPicked] = useKept<string | null>(nav.screen, "stage", null);

  const [card, setCard] = useState<PlatinumCardView | null>(null);

  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!p) return <Loading />;
  const shelf = p.sections.includes("platinums") ? shelfOf(p) : [];
  // Vitrine eklenen en nadirler sağda bir daha yazılmaz.
  const side = p.rarest.length > 0 && !p.sections.includes("rarest");
  // Sahnede senin kapağın durur; kapak yoksa rafın ilk oyunu. Raftan seçilen oyun ikisinin de önüne geçer.
  const onStage = shelf.find((g) => g.gameId === picked) ?? (p.coverUrl ? null : (shelf[0] ?? null));
  const toStage = (g: GameCard) => {
    setPicked(g.gameId);
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    root.current?.closest(".main")?.scrollTo?.({ top: 0, behavior: calm ? "auto" : "smooth" });
  };
  return (
    <div className="profile" ref={root}>
      <Header p={p} game={onStage} nav={nav} />
      <div className="under">
        <StaleNote show={stale || extras.stale} onRetry={() => { reload(); extras.reload(); }} />
        {p.platinumCount > 0 && <Anniversaries nav={nav} />}
        {p.achievementCount > 0 && <Numbers extras={extras} />}
        {p.achievementCount === 0 && p.sections.length === 0 ? (
          <div className="profile-empty">
            <p>{t("Profilin henüz boş. Vitrin ekleyip neleri göstereceğini sen seç.")}</p>
            <button className="btn accent" onClick={() => nav.go({ name: "edit" })}>{t("Vitrin ekle")}</button>
          </div>
        ) : (
          <div className={side ? "pcols" : ""}>
            <div>
              {p.sections.map((s) => <Section key={s} type={s} p={p} nav={nav} onStage={onStage?.gameId ?? null} toStage={toStage} onCard={setCard} />)}
              {p.achievementCount > 0 && <PlayedGames nav={nav} />}
            </div>
            {side && <aside><Rarest cards={p.rarest} nav={nav} /></aside>}
          </div>
        )}
        <History rows={hist.data} error={hist.error} stale={hist.stale} total={p.achievementCount} onRetry={hist.reload} habits={extras.data} />
      </div>
      {card && <PlatinumCard game={card} onChanged={reload} onClose={() => setCard(null)} />}
    </div>
  );
}

function Section({ type, p, nav, onStage, toStage, onCard }: { type: SectionType; p: ProfileView; nav: Nav; onStage: string | null; toStage: (g: GameCard) => void; onCard: (c: PlatinumCardView) => void }) {
  const title = <h3>{t(SECTION_INFO[type].title)}</h3>;
  const edit = () => nav.go({ name: "edit" });
  if (type === "featured" || type === "rarest") {
    const cards = type === "featured" ? p.showcase : p.rarest;
    return (
      <section className="sect">
        <div className="hd">{title}{type === "featured" && <button className="link" onClick={edit}>{t("Düzenle")}</button>}</div>
        <div className="vit">
          {cards.map((a) => (
            <button key={`${a.gameId}/${a.apiName}`} onClick={() => nav.go({ name: "game", gameId: a.gameId })} title={`${a.name} · ${a.gameName}`}>
              <Img src={a.iconUrl} className="vic" />
              <span className="vpct wide"><MedalIcon kind={a.tier} size={20} label={tierName(a.tier)} />{fmtPercent(a.percent)}</span>
              <strong>{a.name}</strong>
              {a.note && <span className="vnote">{a.note}</span>}
            </button>
          ))}
          {cards.length === 0 && (type === "featured" ? <button className="vit-empty" onClick={edit}>{t("Bu vitrine başarım seç")}</button> : <EmptyState>{t("Henüz başarım yok")}</EmptyState>)}
        </div>
      </section>
    );
  }
  if (type === "cards") {
    return (
      <section className="sect">
        <div className="hd">{title}</div>
        {p.cards.length === 0 ? <EmptyState>{t("Henüz kart koymadın. Platin aldığın bir oyunun sayfasında 'Platin kartı'nı aç, 'Vitrine ekle'ye bas.")}</EmptyState> : <CardWall cards={p.cards} onOpen={onCard} />}
      </section>
    );
  }
  if (type === "recent") {
    return (
      <section className="sect">
        <div className="hd">{title}</div>
        {p.recent.length === 0 ? (
          <EmptyState>{t("Henüz başarım yok")}</EmptyState>
        ) : (
          <div className="rows">{p.recent.map((a) => <RecentRow key={`${a.gameId}/${a.apiName}`} a={a} onOpen={() => nav.go({ name: "game", gameId: a.gameId })} />)}</div>
        )}
      </section>
    );
  }
  const shelf = shelfOf(p);
  const rest = p.platinums.length - shelf.length;
  return (
    <section className="sect">
      <div className="hd">{title}{p.platinums.length > 0 && <button className="link" aria-label={t("Rafı düzenle")} onClick={edit}>{t("Düzenle")}</button>}</div>
      <div className="shelf">
        {shelf.map((g) => {
          const on = g.gameId === onStage;
          return (
            <button key={g.gameId} aria-pressed={on} aria-label={on ? t("{game}, sahnede", { game: g.name }) : t("{game}, sahneye çıkar", { game: g.name })} title={g.name} onClick={() => toStage(g)}>
              <GameCover appId={g.appId} name={g.name} headerUrl={g.headerUrl} />
            </button>
          );
        })}
        {rest > 0 && <button className="more" onClick={() => nav.go({ name: "games", filter: "platinum" })}>{t("{n} platin daha", { n: rest })}</button>}
        {p.platinums.length === 0 && <EmptyState>{t("Henüz platin yok. Bir oyunun bütün başarımlarını açınca burada görünür.")}</EmptyState>}
      </div>
    </section>
  );
}

interface Art { key: string; src: string[]; name: string }

/** Sahnedeki görsel değişince yenisi, ışık gibi soldan sağa eskisinin üstüne gelir. */
function Curtain({ art }: { art: Art | null }) {
  const [shown, setShown] = useState<Art[]>(art ? [art] : []);
  if (art && shown[shown.length - 1]?.key !== art.key) setShown([...shown.slice(-1), art]);
  if (!art) return null;
  return <div className="curtain">{shown.map((a, i) => <LitArt key={a.key} src={a.src} name={a.name} lit={100} className={i > 0 ? "enter" : ""} />)}</div>;
}

function Header({ p, game, nav }: { p: ProfileView; game: GameCard | null; nav: Nav }) {
  const pct = p.levelNext ? Math.max(0, Math.min(99, Math.floor((p.levelInto / p.levelNext) * 100))) : 0;
  const art: Art | null = game
    ? { key: game.gameId, src: heroSources(game.appId, game.headerUrl), name: game.name }
    : p.coverUrl ? { key: p.coverUrl, src: steamAlternates(p.coverUrl), name: "" } : null;
  return (
    <header className={`scene phead ${art ? "" : "bare"}`}>
      <Curtain art={art} />
      <div className="who">
        <Img className="av" src={p.avatarUrl} fallback={p.personaName.slice(0, 1).toLocaleUpperCase(locale())} />
        <div>
          <h1 className="wide" title={p.personaName}>{p.personaName}</h1>
          {p.bio && <p className="bio">{p.bio}</p>}
        </div>
      </div>
      <div className="stt">
        <div className="lv">
          <span className="wide">{t("Seviye {n}", { n: p.level })}</span>
          <div className="lvline" role="img" aria-label={t("Sonraki seviyeye {pct}", { pct: fmtWhole(pct) })}><i style={{ width: `${pct}%` }} /></div>
        </div>
        <span className="wide">{t("{n} başarım", { n: p.achievementCount })}</span>
      </div>
      <Counts done={{ platinum: p.platinumCount, ...p.tiers }} />
      <div className="corner">
        {game && <button aria-label={t("{game}, oyuna git", { game: game.name })} onClick={() => nav.go({ name: "game", gameId: game.gameId })}>{game.name}<svg viewBox="0 0 8 14" aria-hidden><path d="m1 1 6 6-6 6" /></svg></button>}
        {p.platinumCount > 0 && <button onClick={() => nav.go({ name: "room" })}>{t("Kupa odası")}</button>}
        <button onClick={() => nav.go({ name: "edit" })}>{t("Profili düzenle")}</button>
      </div>
    </header>
  );
}

function RecentRow({ a, onOpen }: { a: AchCard; onOpen: () => void }) {
  return (
    <button className="row" onClick={onOpen}>
      <Img src={a.iconUrl} />
      <span className="m">
        <strong>{a.name}</strong>
        <span>{a.gameName}{a.unlockedAt ? `, ${timeAgo(a.unlockedAt)}` : ""}</span>
        {a.note && <span className="rnote">{a.note}</span>}
      </span>
      <span className="pct"><MedalIcon kind={a.tier} size={18} label={tierName(a.tier)} />{fmtPercent(a.percent)}</span>
    </button>
  );
}
