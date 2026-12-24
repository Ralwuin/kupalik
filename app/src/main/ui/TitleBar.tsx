import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Status } from "../Setup";

/** Kupalık işareti: üst üste iki kare, platin yıldızının dış çizgisi. */
export const Mark = () => (
  <svg className="mark-star" viewBox="-60 -60 120 120" aria-hidden>
    <path d="M52 0 0 52-52 0 0-52Z" /><path d="M36.8 36.8H-36.8V-36.8H36.8Z" />
  </svg>
);

/** Çerçevesiz pencerenin üst şeridi: işaret, Steam durumu, küçült / büyüt / kapat. Boş alandan sürüklenir. */
export function TitleBar(props: { status: Status | null; playing?: string | null }) {
  const st = props.status;
  let dot = "off";
  let text = "Bağlanıyor…";
  if (st) {
    if (!st.steamFound) text = "Steam bulunamadı";
    else if (st.error) {
      dot = "warn";
      text = st.error;
    } else if (st.signedIn) {
      dot = "on";
      text = props.playing ? `Steam'e bağlı · ${props.playing} oynuyorsun` : "Steam'e bağlı";
    } else text = "Giriş yapılmadı";
  }
  const w = getCurrentWindow();
  return (
    <header className="tb" data-tauri-drag-region>
      <div className="mk carved" data-tauri-drag-region><Mark />kupalık</div>
      <div className="st" data-tauri-drag-region><b className={dot} />{text}</div>
      <div className="wc">
        <button aria-label="Küçült" onClick={() => w.minimize()}>
          <svg viewBox="0 0 10 10"><path d="M1 5h8" /></svg>
        </button>
        <button aria-label="Büyüt" onClick={() => w.toggleMaximize()}>
          <svg viewBox="0 0 10 10"><rect x="1.5" y="1.5" width="7" height="7" /></svg>
        </button>
        <button aria-label="Kapat" className="close" onClick={() => w.close()}>
          <svg viewBox="0 0 10 10"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" /></svg>
        </button>
      </div>
    </header>
  );
}
