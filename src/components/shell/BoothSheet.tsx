/** Hình booth 3×3 m vẽ nét kiểu bản vẽ, có đường kích thước. Chỉ để minh hoạ trên Trang chủ. */
type P3 = [number, number, number];

const S = 50;
const pt = ([x, y, z]: P3) => `${(186 + (x - y) * 0.866 * S).toFixed(1)},${(140 + (x + y) * 0.5 * S - z * S).toFixed(1)}`;
const poly = (...p: P3[]) => p.map(pt).join(" ");

/** Ba mặt nhìn thấy của một hộp */
function BoxFaces({ a, b, tone = "var(--sheet-face)" }: { a: P3; b: P3; tone?: string }) {
  const [x0, y0, z0] = a;
  const [x1, y1, z1] = b;
  return (
    <g stroke="var(--sheet-ink)" strokeWidth="1.1" strokeLinejoin="round">
      <polygon points={poly([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])} fill="var(--sheet-top)" />
      <polygon points={poly([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1])} fill={tone} />
      <polygon points={poly([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1])} fill="var(--sheet-side)" />
    </g>
  );
}

function Dim({ a, b, off, label, rotate }: { a: P3; b: P3; off: P3; label: string; rotate: number }) {
  const add = (p: P3, k = 1): P3 => [p[0] + off[0] * k, p[1] + off[1] * k, p[2] + off[2] * k];
  const [ax, ay] = pt(add(a)).split(",").map(Number);
  const [bx, by] = pt(add(b)).split(",").map(Number);
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  return (
    <g stroke="var(--sheet-dim)" strokeWidth="1" fill="none">
      <polyline points={`${pt(add(a, 0.18))} ${pt(add(a, 1.16))}`} />
      <polyline points={`${pt(add(b, 0.18))} ${pt(add(b, 1.16))}`} />
      <line x1={ax} y1={ay} x2={bx} y2={by} />
      <circle cx={ax} cy={ay} r="1.9" fill="var(--sheet-dim)" stroke="none" />
      <circle cx={bx} cy={by} r="1.9" fill="var(--sheet-dim)" stroke="none" />
      <g transform={`translate(${mx} ${my}) rotate(${rotate})`}>
        <rect x="-20" y="-8" width="40" height="16" fill="var(--sheet-paper)" stroke="none" />
        <text textAnchor="middle" y="4" fontSize="12" fontWeight="600" fill="var(--sheet-dim)" stroke="none">
          {label}
        </text>
      </g>
    </g>
  );
}

export function BoothSheet({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 374 326" className={`booth-sheet ${className}`} aria-hidden="true">
      <BoxFaces a={[0, 0, 0]} b={[3, 3, 0.1]} />
      <g stroke="var(--sheet-ink)" strokeWidth="1.1" strokeLinejoin="round">
        <polygon points={poly([0, 0, 0.1], [3, 0, 0.1], [3, 0, 2.5], [0, 0, 2.5])} fill="var(--sheet-top)" />
        <polygon points={poly([0, 0, 0.1], [0, 3, 0.1], [0, 3, 2.5], [0, 0, 2.5])} fill="var(--sheet-face)" />
        <polygon points={poly([0.55, 0, 1.35], [2.45, 0, 1.35], [2.45, 0, 2.05], [0.55, 0, 2.05])} fill="var(--sheet-key)" />
        <polygon points={poly([0, 0.7, 0.9], [0, 1.5, 0.9], [0, 1.5, 1.9], [0, 0.7, 1.9])} fill="var(--sheet-paper)" />
        <polygon points={poly([0, 1.75, 0.9], [0, 2.55, 0.9], [0, 2.55, 1.9], [0, 1.75, 1.9])} fill="var(--sheet-paper)" />
      </g>
      <BoxFaces a={[0.75, 0.6, 0.1]} b={[1.2, 1.05, 0.8]} />
      <BoxFaces a={[1.35, 0.6, 0.1]} b={[1.8, 1.05, 1.1]} />
      <BoxFaces a={[1.55, 1.95, 0.1]} b={[2.65, 2.45, 1]} tone="var(--sheet-key)" />
      <Dim a={[0, 3, 0]} b={[3, 3, 0]} off={[0, 0.42, 0]} label="3.000" rotate={30} />
      <Dim a={[3, 0, 0]} b={[3, 3, 0]} off={[0.42, 0, 0]} label="3.000" rotate={-30} />
      <Dim a={[3, 0, 0]} b={[3, 0, 2.5]} off={[0.36, -0.36, 0]} label="2.500" rotate={-90} />
    </svg>
  );
}
