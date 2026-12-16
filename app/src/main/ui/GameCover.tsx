import { useState } from "react";

const STEAM_APPS = "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps";

export type CoverKind = "portrait" | "hero" | "header";
const FILE: Record<CoverKind, string> = { portrait: "library_600x900.jpg", hero: "library_hero.jpg", header: "header.jpg" };

export const coverUrl = (appId: number, kind: CoverKind) => `${STEAM_APPS}/${appId}/${FILE[kind]}`;

/** Steam kapak görseli; yetişkin oyunda "18+" kutusu, görsel yoksa oyun adı yazılı kutu. */
export function GameCover(props: { appId: number; name: string; adult: boolean; kind?: CoverKind; className?: string }) {
  const kind = props.kind ?? "portrait";
  const [failed, setFailed] = useState(false);
  const cls = `cover-${kind} ${props.className ?? ""}`;
  if (props.adult) return <div className={`${cls} cover-box adult`}>18+</div>;
  if (failed || !props.appId) return <div className={`${cls} cover-box`}>{props.name}</div>;
  return <img className={cls} src={coverUrl(props.appId, kind)} alt={props.name} loading="lazy" onError={() => setFailed(true)} />;
}
