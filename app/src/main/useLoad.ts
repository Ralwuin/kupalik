import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "./api";

/**
 * Bir komutu çağırır; yükleniyor / hata / veri durumunu ve yeniden deneme işlevini verir. `deps` değişince yeniden
 * ister: yanıt gelene kadar eldeki veri ekranda kalır, yenileme başarısızsa da silinmez. Geç gelen eski yanıt sayılmaz.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [stale, setStale] = useState(false); // ekrandaki veri eski: son yenileme başarısız oldu
  const seq = useRef(0);
  const has = useRef(false);
  const run = useCallback(() => {
    const mine = ++seq.current;
    const live = () => mine === seq.current;
    setLoading(true);
    setError(null);
    load()
      .then((d) => {
        if (!live()) return;
        has.current = true;
        setData(d);
        setStale(false);
      })
      .catch((e) => {
        if (!live()) return;
        if (has.current) setStale(true);
        else setError(errorText(e));
      })
      .finally(() => {
        if (live()) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    run();
    return () => {
      seq.current++;
    };
  }, [run]);
  return { data, error, stale, loading, reload: run, setData };
}

/** `useLoad` sonucunun, veriyi yalnızca gösteren bileşenlere geçen kısmı. */
export type Loaded<T> = Pick<ReturnType<typeof useLoad<T>>, "data" | "error" | "reload">;
