import { coverCandidates, type CoverKind } from "./steamImg";
import { Img } from "./Img";

export { type CoverKind } from "./steamImg";

/** Steam kapak görseli; yetişkin oyunda "18+" kutusu, görsel yoksa oyun adı yazılı kutu. */
export function GameCover(props: { appId: number; name: string; adult: boolean; kind?: CoverKind; className?: string }) {
  const kind = props.kind ?? "portrait";
  const cls = `cover-${kind} ${props.className ?? ""}`;
  if (props.adult) return <div className={`${cls} cover-box adult`}>18+</div>;
  if (!props.appId) return <div className={`${cls} cover-box`}>{props.name}</div>;
  return <Img src={coverCandidates(props.appId, kind)} className={cls} alt={props.name} fallback={<span className="cover-name">{props.name}</span>} />;
}
