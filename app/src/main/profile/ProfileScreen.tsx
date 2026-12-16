import { useEffect, useState } from "react";
import { api, errorText, type AchCard, type MonthCount, type ProfileView, type SectionType } from "../api";
import { SECTION_INFO } from "../sections";
import type { Nav } from "../nav";
import { loadProfile } from "../store";
import { useLoad } from "../useLoad";
import { fmtInt, fmtPercent, timeAgoTr } from "../format";
import { GameCover } from "../ui/GameCover";
import { Img } from "../ui/Img";
import { EmptyState, ErrorState, Loading, TierDot, tierColor } from "../ui/States";
import { History } from "./History";
import "./profile.css";

const SHELF = 8;
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function ProfileScreen({ nav }: { nav: Nav }) {
  const { data: p, error, reload } = useLoad(() => loadProfile());
  const [rows, setRows] = useState<MonthCount[] | null>(null);
  const [histErr, setHistErr] = useState<string | null>(null);

  // Geçmiş tek istekte gelir; başlıktaki "… yılından beri" için profil açılınca arka planda alınır, grafik Göster'le açılır.
  const loadHistory = () => {
    setHistErr(null);
    api.timeline(tz()).then(setRows).catch((e) => setHistErr(errorText(e)));
  };
  useEffect(() => {
    if (p) loadHistory();
  }, [p]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!p) return <Loading />;
  return (
    <div className="profile">
      <Header p={p} onEdit={() => nav.go({ name: "edit" })} />
      <div className="pad">
        <TierBar p={p} />
        <History rows={rows} error={histErr} total={p.achievementCount} onRetry={loadHistory} />
        {p.sections.length === 0 ? (
          <div className="box profile-empty">
            <p>Profilin henüz boş. Vitrin ekleyip neleri göstereceğini sen seç.</p>
            <button className="btn" onClick={() => nav.go({ name: "edit" })}>Vitrin ekle</button>
          </div>
        ) : (
          p.sections.map((s) => <Section key={s} type={s} p={p} nav={nav} />)
        )}
      </div>
    </div>
  );
}

function Section({ type, p, nav }: { type: SectionType; p: ProfileView; nav: Nav }) {
  const title = SECTION_INFO[type].title;
  if (type === "featured" || type === "rarest") {
    const cards = type === "featured" ? p.showcase : p.rarest;
    return (
      <div className="box sect">
        <div className="hd"><h3>{title}</h3>{type === "featured" && <button className="link" onClick={() => nav.go({ name: "edit" })}>Düzenle</button>}</div>
        {cards.length === 0 ? (
          type === "featured" ? (
            <button className="vit-empty" onClick={() => nav.go({ name: "edit" })}>Bu vitrine başarım seç</button>
          ) : (
            <EmptyState>Henüz başarım yok</EmptyState>
          )
        ) : (
          <div className="vit">
            {cards.map((a) => (
              <button key={`${a.gameId}/${a.apiName}`} onClick={() => nav.go({ name: "game", gameId: a.gameId })} title={`${a.name} · ${a.gameName}`}>
                <Img src={a.iconUrl} style={{ boxShadow: `0 0 0 1.5px ${tierColor[a.tier]}` }} />
                <b>{a.name}</b>
                <span style={{ color: tierColor[a.tier] }}>{fmtPercent(a.percent)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }
  if (type === "recent") {
    return (
      <div className="box sect">
        <div className="hd"><h3>{title}</h3>{p.recent.length > 0 && <button className="link" onClick={() => nav.go({ name: "games" })}>Oyunlar</button>}</div>
        {p.recent.length === 0 ? (
          <EmptyState>Henüz başarım yok</EmptyState>
        ) : (
          p.recent.map((a) => <RecentRow key={`${a.gameId}/${a.apiName}`} a={a} onOpen={() => nav.go({ name: "game", gameId: a.gameId })} />)
        )}
      </div>
    );
  }
  return (
    <div className="box sect">
      <div className="hd">
        <h3>{title}</h3>
        {p.platinums.length > 0 && <button className="link" onClick={() => nav.go({ name: "games", filter: "platinum" })}>Tümü ({fmtInt(p.platinums.length)})</button>}
      </div>
      {p.platinums.length === 0 ? (
        <EmptyState>Henüz platin yok. Bir oyunun bütün başarımlarını açınca burada görünür.</EmptyState>
      ) : (
        <div className="shelf">
          {p.platinums.slice(0, p.platinums.length > SHELF + 1 ? SHELF : SHELF + 1).map((g) => (
            <button key={g.gameId} onClick={() => nav.go({ name: "game", gameId: g.gameId })} title={g.name}>
              <GameCover appId={g.appId} name={g.name} adult={g.adult} headerUrl={g.headerUrl} />
            </button>
          ))}
          {p.platinums.length > SHELF + 1 && (
            <button className="cover-portrait cover-box more" onClick={() => nav.go({ name: "games", filter: "platinum" })}>
              +{fmtInt(p.platinums.length - SHELF)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Header({ p, onEdit }: { p: ProfileView; onEdit: () => void }) {
  const pct = p.levelNext ? Math.min(100, (p.levelInto / p.levelNext) * 100) : 0;
  return (
    <>
      <div className={`cover ${p.coverUrl ? "" : "none"}`}>
        {p.coverUrl && <Img src={p.coverUrl} className="cv" />}
        <button className="edit" onClick={onEdit}>Profili düzenle</button>
      </div>
      <div className="id">
        <Img className="av" src={p.avatarUrl} fallback={p.personaName.slice(0, 1).toLocaleUpperCase("tr")} />
        <div>
          <h1 className="serif">{p.personaName}</h1>
          <div className="lv">
            <b>Seviye {fmtInt(p.level)}</b>
            <div className="bar" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
          </div>
          {p.bio && <p className="bio t2">{p.bio}</p>}
        </div>
        <div className="stt">
          <div><span>Başarım</span><strong>{fmtInt(p.achievementCount)}</strong></div>
          <div><span>Platin</span><strong style={{ color: "var(--pl)" }}>{fmtInt(p.platinumCount)}</strong></div>
        </div>
      </div>
    </>
  );
}

function TierBar({ p }: { p: ProfileView }) {
  const t = p.tiers;
  const sum = t.bronze + t.silver + t.gold;
  const w = (n: number) => `${sum ? (n / sum) * 100 : 0}%`;
  return (
    <>
      <div className={`tbar ${sum ? "" : "none"}`}>
        {sum > 0 && (
          <>
            <i style={{ width: w(t.bronze), background: "var(--br)" }} />
            <i style={{ width: w(t.silver), background: "var(--si)" }} />
            <i style={{ width: w(t.gold), background: "var(--go)" }} />
          </>
        )}
      </div>
      <div className="tlab">
        <span><TierDot tier="bronze" />Bronz {fmtInt(t.bronze)}</span>
        <span><TierDot tier="silver" />Gümüş {fmtInt(t.silver)}</span>
        <span><TierDot tier="gold" />Altın {fmtInt(t.gold)}</span>
        <span><TierDot tier="platinum" />Platin {fmtInt(p.platinumCount)}</span>
      </div>
    </>
  );
}

function RecentRow({ a, onOpen }: { a: AchCard; onOpen: () => void }) {
  return (
    <button className="row" onClick={onOpen}>
      <Img src={a.iconUrl} />
      <div>
        <div className="n">{a.name}</div>
        <div className="g">{a.gameName}{a.unlockedAt ? ` · ${timeAgoTr(a.unlockedAt)}` : ""}</div>
      </div>
      <span className="mono" style={{ color: a.tier === "gold" ? "var(--go)" : "var(--t2)" }}><TierDot tier={a.tier} />{fmtPercent(a.percent)}</span>
    </button>
  );
}
