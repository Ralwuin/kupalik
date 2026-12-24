import { useMemo, useState, type CSSProperties, type ReactEventHandler, type ReactNode } from "react";
import { steamAlternates } from "./steamImg";

/** Görsel; Steam sunucularından biri açılmazsa sıradakini dener. Hiçbiri açılmazsa ya da adres yoksa sade bir kutu. */
export function Img(props: { src: string | string[] | null | undefined; className?: string; alt?: string; style?: CSSProperties; fallback?: ReactNode; onLoad?: ReactEventHandler<HTMLImageElement>; crossOrigin?: "anonymous"; lazy?: boolean }) {
  const list = useMemo(() => {
    if (!props.src) return [];
    return Array.isArray(props.src) ? props.src : steamAlternates(props.src);
  }, [Array.isArray(props.src) ? props.src.join("|") : props.src]); // eslint-disable-line react-hooks/exhaustive-deps
  const [at, setAt] = useState(0);
  const [key, setKey] = useState(list.join("|"));
  if (key !== list.join("|")) {
    setKey(list.join("|"));
    setAt(0);
  }
  const src = list[at];
  if (!src) {
    return <span className={`${props.className ?? ""} ph`} style={props.style} aria-hidden>{props.fallback}</span>;
  }
  return <img className={props.className} crossOrigin={props.crossOrigin} loading={props.lazy ? "lazy" : undefined} src={src} alt={props.alt ?? ""} style={props.style} onLoad={props.onLoad} onError={() => setAt((i) => i + 1)} />;
}
