import { useEffect } from "react";

/** Kırpılan görselin geçici adresi; yerine yenisi gelince ya da ekrandan çıkınca bellekten bırakılır. */
export function useBlobUrl(url: string | null) {
  useEffect(() => {
    if (!url) return;
    return () => URL.revokeObjectURL(url);
  }, [url]);
}
