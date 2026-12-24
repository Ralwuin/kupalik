/** Çentikli ilerleme: her çentik bir başarım. Çentikler seçilemeyecek kadar incelirse iki parçalı düz çubuk olur. */
export function notches(done: number, total: number, width: number): { width: number; done: string; left: string } {
  if (total <= 0) return { width, done: "", left: "" };
  if (total > width / 2) {
    // Yuvarlama bitmemiş oyunu dolu, başlanmış oyunu boş göstermesin.
    const w = done <= 0 ? 0 : done >= total ? width : Math.min(width - 3, Math.max(2, Math.round((done / total) * width)));
    return { width, done: w ? `M0 0h${w}v14H0z` : "", left: w < width ? `M${w} 0H${width}v14H${w}z` : "" };
  }
  // Çentikler eş kalınlıkta çıksın diye genişlik gerekirse birkaç piksel oynar.
  const even = total * Math.round(width / total);
  const w = Math.abs(even - width) < 7 ? even : width;
  const notch = Math.max(1, Math.floor(w / total) - (total > 60 ? 1 : 2));
  const x = (i: number) => Math.round((i * w) / total);
  const range = (from: number, to: number) => {
    let d = "";
    for (let i = from; i < to; i++) d += `M${x(i)} 0h${notch}v14H${x(i)}z`;
    return d;
  };
  return { width: w, done: range(0, done), left: range(done, total) };
}

export function Notches(props: { done: number; total: number; width?: number; color?: string }) {
  const n = notches(props.done, props.total, props.width ?? 224);
  return (
    <svg className="notches" width={n.width} height="14" shapeRendering="crispEdges" aria-hidden>
      <path d={n.left} fill="var(--notch)" />
      <path d={n.done} fill={props.color ?? (props.done >= props.total ? "#c9e2e8" : "#c4bfaf")} />
    </svg>
  );
}
