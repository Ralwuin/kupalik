import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Screen } from "../nav";

// Ayrıntıdan geri dönülünce ekran bırakıldığı gibi gelir. Bilgi ekran yığınındaki kayda bağlıdır: menüden yeniden
// girişte kayıt yeni olduğu için ekran baştan başlar.
const kept = new WeakMap<Screen, Record<string, unknown>>();
const slot = (s: Screen) => {
  let v = kept.get(s);
  if (!v) kept.set(s, (v = {}));
  return v;
};

export function useKept<T>(screen: Screen, key: string, initial: T) {
  const [v, set] = useState<T>(() => (key in slot(screen) ? (slot(screen)[key] as T) : initial));
  useEffect(() => {
    slot(screen)[key] = v;
  }, [screen, key, v]);
  return [v, set] as const;
}

/** Ekran kapanırken bilinen değer için: o anda verilen durum artık kaydedilmez. */
export const putKept = (screen: Screen, key: string, value: unknown) => { slot(screen)[key] = value; };

/** Kaydırma yerini saklar; `ready` olunca (içerik çizilince) geri getirir. */
export function useKeptScroll(screen: Screen, ref: RefObject<HTMLElement | null>, ready: boolean) {
  const done = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current?.closest<HTMLElement>(".main");
    if (!ready || !el) return;
    if (!done.current) {
      done.current = true;
      el.scrollTop = (slot(screen).scroll as number) ?? 0;
    }
    const save = () => {
      slot(screen).scroll = el.scrollTop;
    };
    el.addEventListener("scroll", save, { passive: true });
    return () => el.removeEventListener("scroll", save);
  }, [screen, ref, ready]);
}
