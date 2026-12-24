import { createContext, useContext } from "react";

/** Veri sürümü: eşitleme bitince ya da yeni başarım kaydedilince artar; açık ekran verisini yeniden ister. */
export const RevContext = createContext(0);
export const useRev = () => useContext(RevContext);
