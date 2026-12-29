import { t } from "../../i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText, type AchCard, type GameRow } from "../api";
import { MedalIcon } from "../../medal/Medal";
import { fmtPercent } from "../format";
import { fold, sortGames } from "../games/games";
import { loadGames } from "../store";
import { GameCover } from "../ui/GameCover";
import { Img } from "../ui/Img";
import { Modal } from "../ui/Modal";
import { tierName } from "../ui/States";

export const SHOWCASE_MAX = 4;
export const cardKey = (a: { gameId: string; apiName: string }) => `${a.gameId}/${a.apiName}`;

/**
 * Vitrine başarım seçimi. Açılınca başarım açtığın oyunlar listelenir (en son oynanan üstte); bir oyuna girince
 * o oyunda açtığın bütün başarımlar en nadirden başlayarak gelir. Arama oyun adında ve başarım adında arar. En fazla 4.
 */
export function ShowcasePicker(props: { selected: AchCard[]; onToggle: (a: AchCard) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [games, setGames] = useState<GameRow[] | null>(null);
  const [game, setGame] = useState<GameRow | null>(null);
  const [gameAchs, setGameAchs] = useState<AchCard[] | null>(null);
  const [found, setFound] = useState<AchCard[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [gamesErr, setGamesErr] = useState<string | null>(null);
  const full = props.selected.length >= SHOWCASE_MAX;
  const chosen = new Set(props.selected.map(cardKey));

  useEffect(() => {
    loadGames().then((g) => setGames(sortGames(g.filter((x) => x.unlocked > 0 && !x.hidden), "recent"))).catch((e) => setGamesErr(errorText(e)));
  }, []);

  // Oyun seçiliyken: o oyunun açılmış başarımları, en nadirden yaygına.
  useEffect(() => {
    if (!game) return;
    setGameAchs(null);
    setErr(null);
    let live = true; // başka bir oyuna geçildiyse geç gelen yanıt yok sayılır
    api
      .game(game.gameId)
      .then((d) =>
        live &&
        setGameAchs(
          d.achievements
            .filter((a) => a.unlockedAt)
            .sort((a, b) => (a.percent ?? Infinity) - (b.percent ?? Infinity))
            .map((a) => ({ gameId: game.gameId, appId: game.appId, gameName: game.name, apiName: a.apiName, name: a.name, iconUrl: a.iconUrl, percent: a.percent, tier: a.tier, points: a.points, unlockedAt: a.unlockedAt })),
        ),
      )
      .catch((e) => live && setErr(errorText(e)));
    return () => {
      live = false;
    };
  }, [game]);

  // Oyun listesindeyken yazılan metin başarım adlarında da aranır (sunucuda, 300 ms gecikmeli).
  useEffect(() => {
    setFound(null);
    if (!game) setErr(null);
    if (game || !q.trim()) return;
    let live = true; // yazı değiştiyse eski aramanın geç gelen sonucu yok sayılır
    const timer = setTimeout(
      () => api.searchUnlocked(q).then((r) => live && setFound(r)).catch((e) => live && setErr(errorText(e))),
      300,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, game]);

  // Listeyle oyun arasında geçince tıklanan satır kaybolur: odak arama kutusuna döner.
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => search.current?.focus(), [game]);
  const backToGames = () => {
    setGame(null);
    setQ("");
  };

  const shownGames = useMemo(() => {
    const n = fold(q.trim());
    return (games ?? []).filter((g) => !n || fold(g.name).includes(n));
  }, [games, q]);
  const shownAchs = useMemo(() => {
    const n = fold(q.trim());
    return (gameAchs ?? []).filter((a) => !n || fold(a.name).includes(n));
  }, [gameAchs, q]);

  const pickButton = (a: AchCard) => {
    const on = chosen.has(cardKey(a));
    return (
      <button key={cardKey(a)} className={`pick ${on ? "on" : ""}`} disabled={!on && full} onClick={() => props.onToggle(a)} aria-pressed={on}>
        <span className="pn">{a.name}</span>
        <span className="pg">{a.gameName}</span>
        <Img src={a.iconUrl} className="pic" />
        <span className="pp"><MedalIcon kind={a.tier} size={18} label={tierName(a.tier)} />{fmtPercent(a.percent)}</span>
        <span className="pc">{on ? t("Seçili") : ""}</span>
      </button>
    );
  };

  return (
    <Modal label={t("Vitrine başarım seç")} className="pick-sheet" onClose={game ? backToGames : props.onClose}>
        <div className="pick-head">
          <h2 className="wide">{t("Vitrine başarım seç")}</h2>
          <span className="t3">{full ? t("Vitrin dolu ({n}/{max})", { n: SHOWCASE_MAX, max: SHOWCASE_MAX }) : t("{n}/{max} seçili", { n: props.selected.length, max: SHOWCASE_MAX })}</span>
        </div>
        {game && (
          <div className="pick-crumb">
            <button className="link" onClick={backToGames}>← {t("Oyunlar")}</button>
            <b>{game.name}</b>
          </div>
        )}
        <input className="search" type="search" placeholder={game ? t("Bu oyundaki başarımlarda ara") : t("Oyun ya da başarım ara")} value={q} ref={search} onChange={(e) => setQ(e.target.value)} aria-label={t("Ara")} />
        <div className="pick-list">
          {err && <p className="err">{err}</p>}
          {!game && gamesErr && <p className="err">{gamesErr}</p>}
          {game ? (
            gameAchs === null ? err ? null : <p className="t3 pick-empty">{t("Yükleniyor…")}</p> : shownAchs.length === 0 ? <p className="t3 pick-empty">{t("Eşleşen başarım yok.")}</p> : shownAchs.map(pickButton)
          ) : (
            <>
              {found && found.length > 0 && (
                <>
                  <div className="pick-sec">{t("Başarımlar")}</div>
                  {found.map(pickButton)}
                  <div className="pick-sec">{t("Oyunlar")}</div>
                </>
              )}
              {games === null && !gamesErr && <p className="t3 pick-empty">{t("Yükleniyor…")}</p>}
              {games !== null && shownGames.length === 0 && !found?.length && (
                <p className="t3 pick-empty">{q.trim() && found === null && !err ? t("Aranıyor…") : t("Eşleşen oyun ya da başarım yok.")}</p>
              )}
              {shownGames.map((g) => (
                <button key={g.gameId} className="pick game" onClick={() => { setGame(g); setQ(""); }}>
                  <span className="pn">{g.name}</span>
                  <span className="pg">{t("{n} başarım açtın", { n: g.unlocked })}</span>
                  <GameCover appId={g.appId} name={g.name} kind="header" headerUrl={g.headerUrl} className="pic wide" />
                  <span className="pp" />
                  <span className="pc">›</span>
                </button>
              ))}
            </>
          )}
        </div>
        <div className="actions">
          <button className="btn accent" onClick={props.onClose}>{t("Tamam")}</button>
        </div>
    </Modal>
  );
}
