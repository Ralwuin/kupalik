import { useCallback, useState } from "react";

export type Screen =
  | { name: "profile" }
  | { name: "games"; filter?: "platinum" }
  | { name: "game"; gameId: string }
  | { name: "edit" }
  | { name: "settings" };

/** Basit ekran yığını: menüden gidiş yığını sıfırlar, ayrıntıya gidiş üstüne ekler. */
export function useNav() {
  const [stack, setStack] = useState<Screen[]>([{ name: "profile" }]);
  const go = useCallback((s: Screen) => setStack((st) => (s.name === "game" || s.name === "edit" ? [...st, s] : [s])), []);
  const back = useCallback(() => setStack((st) => (st.length > 1 ? st.slice(0, -1) : st)), []);
  return { screen: stack[stack.length - 1], canBack: stack.length > 1, go, back };
}
export type Nav = ReturnType<typeof useNav>;
