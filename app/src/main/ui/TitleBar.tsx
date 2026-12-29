import { t } from "../../i18n";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Mark } from "../../medal/Medal";
import type { Status } from "../Setup";

/** Çerçevesiz pencerenin üst şeridi: işaret, Steam durumu, küçült / büyüt / kapat. Boş alandan sürüklenir. `onClose`: kapatmadan önce sorulacaksa. */
export function TitleBar(props: { status: Status | null; playing?: string | null; onClose?: () => void }) {
  const st = props.status;
  let dot = "off";
  let text = t("Bağlanıyor…");
  if (st) {
    if (!st.steamFound) text = t("Steam bulunamadı");
    else if (st.error) {
      dot = "warn";
      text = t(st.error);
    } else if (st.signedIn) {
      dot = "on";
      text = props.playing ? t("Steam'e bağlı · {game} oynuyorsun", { game: props.playing }) : t("Steam'e bağlı");
    } else text = t("Giriş yapılmadı");
  }
  const w = getCurrentWindow();
  return (
    <header className="tb" data-tauri-drag-region>
      <div className="mk" data-tauri-drag-region><Mark />kupalık</div>
      <div className="st" data-tauri-drag-region><b className={dot} /><span data-tauri-drag-region>{text}</span></div>
      <div className="wc">
        <button aria-label={t("Küçült")} onClick={() => w.minimize()}>
          <svg viewBox="0 0 11 11"><path d="M0 5.500h11" /></svg>
        </button>
        <button aria-label={t("Büyüt")} onClick={() => w.toggleMaximize()}>
          <svg viewBox="0 0 11 11"><path d="M.5.5h10v10H.5z" /></svg>
        </button>
        <button aria-label={t("Kapat")} className="close" onClick={() => (props.onClose ? props.onClose() : w.close())}>
          <svg viewBox="0 0 11 11"><path d="m.5.5 10 10M10.500.5l-10 10" /></svg>
        </button>
      </div>
    </header>
  );
}
