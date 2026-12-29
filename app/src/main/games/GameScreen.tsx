import { k, t } from "../../i18n";
import { useEffect, useLayoutEffect, useState } from "react";
import { api, errorText, type AchRow, type Progress } from "../api";
import type { Nav } from "../nav";
import { useRev } from "../rev";
import { useLoad } from "../useLoad";
import { fmtDate, fmtInt, fmtPlaytime, fmtSpan } from "../format";
import { Counts } from "../ui/Counts";
import { heroSources } from "../ui/steamImg";
import { AchLine } from "../ui/AchLine";
import { LitArt } from "../ui/LitArt";
import { EmptyState, ErrorState, Loading, StaleNote } from "../ui/States";
import { goalsOf, setGoal, splitGoals } from "./goals";
import { cardOf } from "./card";
import { invalidate } from "../store";
import { PlatinumCard } from "./PlatinumCard";
import { Review } from "./Review";
import { completionPct, filterAchievements, unlockSpan, type AchFilter } from "./games";
import "./games.css";

/** Steam'in saydığı başarımlarda gelinen yer; oyundan pencereye dönünce yeniden okunur. */
function useProgress(gameId: string): Record<string, Progress> {
  const [got, setGot] = useState<{ gameId: string; list: Record<string, Progress> } | null>(null);
  const rev = useRev();
  useEffect(() => {
    let last = 0;
    // Dosya o an okunamadıysa eldeki sayılar kalır; geç gelen eski okuma sayılmaz.
    const read = () => {
      const mine = ++last;
      api.progress(gameId).then((list) => { if (mine === last && list) setGot({ gameId, list }); }).catch(() => {});
    };
    read();
    window.addEventListener("focus", read);
    return () => {
      last = -1;
      window.removeEventListener("focus", read);
    };
  }, [gameId, rev]);
  return got?.gameId === gameId ? got.list : {};
}

const FILTERS: { key: AchFilter; label: string }[] = [
  { key: "all", label: k("Tümü") },
  { key: "unlocked", label: k("Açtıklarım") },
  { key: "locked", label: k("Kalanlar") },
  { key: "rarest", label: k("En nadir") },
];

export function GameScreen({ nav, gameId }: { nav: Nav; gameId?: string }) {
  const { data, error, stale, reload } = useLoad(() => api.game(gameId ?? ""), [gameId, useRev()]);
  const progress = useProgress(gameId ?? "");
  const [filter, setFilter] = useState<AchFilter>("all");
  // Gizleme düğmesine basılınca sunucunun yanıtı; liste yeniden gelene kadar bunun dediği geçerli.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Burada yazılan notlar; liste yeniden gelene kadar bunlar geçerli.
  const [notes, setNotes] = useState<Record<string, string>>({});
  useLayoutEffect(() => { setChosen(null); setNotes({}); }, [data]);
  const [goals, setGoals] = useState<string[]>([]);
  useEffect(() => setGoals(goalsOf(gameId ?? "")), [gameId]);
  const [card, setCard] = useState(false);

  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!data) return <Loading />;
  const g = data.game;
  const hidden = chosen ?? !!g.hidden;
  const toggleHidden = async () => {
    setSaving(true);
    setErr(null);
    try {
      await api.setGameHidden(g.gameId, !hidden);
      setChosen(!hidden);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setSaving(false);
    }
  };
  const list = filterAchievements(data.achievements, filter);
  // Hedefler yalnızca kalanların göründüğü listelerde öne çıkar; "En nadir" sırası bozulmaz.
  const [mine, rest] = filter === "all" || filter === "locked" ? splitGoals(list, goals) : [[], list];
  const line = (a: AchRow) => (
    <AchLine
      key={a.apiName}
      a={a.apiName in notes ? { ...a, note: notes[a.apiName] } : a}
      onNote={async (note) => {
        await api.setAchievementNote(g.gameId, a.apiName, note);
        setNotes((n) => ({ ...n, [a.apiName]: note }));
        invalidate();
        reload(); // kayıttan önce başlamış bir okuma eski notu geri getirmesin
      }}
      progress={progress[a.apiName]}
      goal={goals.includes(a.apiName)}
      onGoal={(on) => setGoals(setGoal(g.gameId, a.apiName, on))}
      onGuide={() => { setErr(null); api.openGuide(g.name, a.name).catch((e) => setErr(errorText(e))); }}
    />
  );
  const opened = data.achievements.filter((a) => a.unlockedAt).length;
  const count = (f: AchFilter) => (f === "unlocked" ? opened : f === "locked" ? data.achievements.length - opened : f === "all" ? data.achievements.length : null);

  const tiers = (rows: AchRow[], platinum: number) => {
    const n = { bronze: 0, silver: 0, gold: 0, platinum };
    for (const a of rows) n[a.tier]++;
    return n;
  };
  const span = unlockSpan(data.achievements, g.isPlatinum ? g.platinumAt : null);
  const size = g.name.length > 34 ? "small" : g.name.length > 17 ? "mid" : "";

  return (
    <div className="game">
      <header className="scene">
        <div className="curtain"><LitArt src={heroSources(g.appId, g.headerUrl)} name="" lit={g.total > 0 ? completionPct(g.unlocked, g.total) : 100} className="enter" /></div>
        <button className="back" onClick={() => nav.back()} aria-label={t("Geri")}>
          <svg viewBox="0 0 8 14" aria-hidden><path d="M7 1 1 7l6 6" /></svg>{t("Geri")}
        </button>
        <h1 className={`wide ${size}`}>{g.name}</h1>
        {(g.total > 0 || g.playtimeMinutes > 0) && (
          <p className="gsum">
            {g.total > 0 && <span>{t("{done}/{n} başarım", { done: g.unlocked, n: g.total })}</span>}
            {g.playtimeMinutes > 0 && <span className="played">{t("{time} oynandı", { time: fmtPlaytime(g.playtimeMinutes) })}</span>}
          </p>
        )}
        {span && (
          <p className="gspan">
            <span>{t("İlk başarım {first}, son başarım {last}", { first: fmtDate(span.first), last: fmtDate(span.last) })}</span>
            {/* Hepsi birden açılan oyunlarda süre bir şey anlatmaz. */}
            {span.toPlatinum != null && span.toPlatinum >= 60 && <span>{t("İlk başarımdan platine")} {fmtSpan(span.toPlatinum)}</span>}
          </p>
        )}
        {data.achievements.length > 0 && <Counts done={tiers(data.achievements.filter((a) => a.unlockedAt), g.isPlatinum ? 1 : 0)} total={tiers(data.achievements, 1)} />}
        <div className="corner">{g.isPlatinum && <button onClick={() => setCard(true)}>{t("Platin kartı")}</button>}<button disabled={saving} onClick={toggleHidden}>{hidden ? t("Profilde göster") : t("Profilden gizle")}</button></div>
      </header>
      <div className="under">
        {err && <p className="err" role="alert">{err}</p>}
        {hidden && <p className="ghidden">{t("Bu oyun profilinde gizli. Başarımları ve yüzdesi sayılarına katılmıyor.")}</p>}
        <StaleNote show={stale} onRetry={reload} />
        <Review key={g.gameId} g={g} onSaved={reload} />
        {data.achievements.length === 0 ? (
          <EmptyState>{t("Bu oyunun Steam başarımı yok.")}</EmptyState>
        ) : (
          <>
            <div className="tabs" role="group" aria-label={t("Başarımları süz")}>
              {FILTERS.map((f) => (
                <button key={f.key} className="pickable" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                  {t(f.label)}{count(f.key) != null && <small>{fmtInt(count(f.key)!)}</small>}
                </button>
              ))}
            </div>
            {list.length === 0 ? (
              <EmptyState>{filter === "unlocked" ? t("Bu oyunda henüz başarım açmadın.") : t("Kalan başarım yok, {game} tamam.", { game: g.name })}</EmptyState>
            ) : (
              <div className="alist">
                {/* Tek dizi: hedeflenen satır yeniden kurulmaz, yalnızca yer değiştirir. */}
                {[
                  mine.length > 0 && <h2 key="#hedefler" className="h3">{t("Hedeflerim")}</h2>,
                  ...mine.map(line),
                  mine.length > 0 && rest.length > 0 && <h2 key="#digerleri" className="h3">{t("Diğerleri")}</h2>,
                  ...rest.map(line),
                ]}
              </div>
            )}
          </>
        )}
      </div>
      {card && <PlatinumCard game={cardOf(g, data.achievements)} onClose={() => setCard(false)} />}
    </div>
  );
}
