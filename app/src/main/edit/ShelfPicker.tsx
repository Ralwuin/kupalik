import { useMemo, useState } from "react";
import { t } from "../../i18n";
import type { GameCard } from "../api";
import { fold } from "../games/games";
import { SHELF } from "../profile/shelf";
import { GameCover } from "../ui/GameCover";
import { Modal } from "../ui/Modal";

/** Platin rafına oyun seçimi: platin alınan bütün oyunlar, en sonuncusu üstte. */
export function ShelfPicker(props: { games: GameCard[]; selected: GameCard[]; onToggle: (g: GameCard) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const full = props.selected.length >= SHELF;
  const chosen = new Set(props.selected.map((g) => g.gameId));
  const shown = useMemo(() => {
    const n = fold(q.trim());
    return props.games.filter((g) => !n || fold(g.name).includes(n));
  }, [props.games, q]);
  return (
    <Modal label={t("Rafa oyun seç")} className="pick-sheet" onClose={props.onClose}>
      <div className="pick-head">
        <h2 className="wide">{t("Rafa oyun seç")}</h2>
        <span className="t3">{full ? t("Raf dolu ({n}/{max})", { n: SHELF, max: SHELF }) : t("{n}/{max} seçili", { n: props.selected.length, max: SHELF })}</span>
      </div>
      <input className="search" type="search" placeholder={t("Platinlerinde ara")} value={q} autoFocus onChange={(e) => setQ(e.target.value)} aria-label={t("Ara")} />
      <div className="pick-list">
        {shown.length === 0 && <p className="t3 pick-empty">{props.games.length === 0 ? t("Henüz platin yok. Bir oyunun bütün başarımlarını açınca burada görünür.") : t("Eşleşen oyun yok.")}</p>}
        {shown.map((g) => {
          const on = chosen.has(g.gameId);
          return (
            <button key={g.gameId} className={`pick game one ${on ? "on" : ""}`} aria-pressed={on} disabled={!on && full} onClick={() => props.onToggle(g)}>
              <span className="pn">{g.name}</span>
              <GameCover appId={g.appId} name={g.name} kind="header" headerUrl={g.headerUrl} className="pic wide" />
              <span className="pc">{on ? t("Seçili") : ""}</span>
            </button>
          );
        })}
      </div>
      <div className="actions">
        <button className="btn accent" onClick={props.onClose}>{t("Tamam")}</button>
      </div>
    </Modal>
  );
}
