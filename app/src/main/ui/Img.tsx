import { useState, type CSSProperties, type ReactNode } from "react";

/** Görsel; adres yoksa ya da yüklenemezse kırık simge yerine sade bir kutu (isteğe bağlı içerikle). */
export function Img(props: { src: string | null | undefined; className?: string; alt?: string; style?: CSSProperties; fallback?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (!props.src || failed) {
    return <span className={`${props.className ?? ""} ph`} style={props.style} aria-hidden>{props.fallback}</span>;
  }
  return <img className={props.className} src={props.src} alt={props.alt ?? ""} style={props.style} loading="lazy" onError={() => setFailed(true)} />;
}
