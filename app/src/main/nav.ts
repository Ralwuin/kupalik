import { useCallback, useState } from "react";

export type Screen =
  | { name: "profile" }
  | { name: "games"; filter?: "platinum" }
  | { name: "game"; gameId: string }
  | { name: "edit" }
  | { name: "room" }
  | { name: "settings" };

const keys = new WeakMap<Screen, number>();
let lastKey = 0;
/** Ekran kaydının anahtarı: aynı menüye yeniden basmak yeni kayıt açar, ekran da baştan başlar. */
export function screenKey(s: Screen): number {
  let k = keys.get(s);
  if (!k) keys.set(s, (k = ++lastKey));
  return k;
}

/** Basit ekran yığını: menüden gidiş yığını sıfırlar, ayrıntıya gidiş üstüne ekler. */
export function useNav() {
  const [stack, setStack] = useState<Screen[]>([{ name: "profile" }]);
  const go = useCallback((s: Screen) => setStack((st) => (s.name === "game" || s.name === "edit" || s.name === "room" ? [...st, s] : [s])), []);
  const back = useCallback(() => setStack((st) => (st.length > 1 ? st.slice(0, -1) : st)), []);
  return { screen: stack[stack.length - 1], canBack: stack.length > 1, go, back };
}
export type Nav = ReturnType<typeof useNav>;
