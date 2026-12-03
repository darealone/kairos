import { C, MONO } from "./ui";
// Lightweight SVG charts. No chart library: deterministic, dense, themeable.
import { useState } from "react";

export function Sparkline({ values, width = 110, height = 26, color = C.mint, threshold }: { values: number[]; width?: number; height?: number; color?: string; threshold?: number }) {
  if (values.length < 2) return <span className="text-faint text-[11px]">—</span>;
  const all = threshold !== undefined ? [...values, threshold] : values;
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const y = (v: number) => height - 3 - ((v - lo) / (hi - lo || 1)) * (height - 6);
  const x = (i: number) => (i / (values.length - 1)) * (width - 4) + 2;
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return (
    <svg width={width} height={height} className="block">
      {threshold !== undefined && <line x1={0} x2={width} y1={y(threshold)} y2={y(threshold)} stroke={C.coral} strokeDasharray="2 2" strokeWidth={1} opacity={0.7} />}
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r={2} fill={color} />
    </svg>
  );
}

export interface Series {
  name: string;
  color: string;
  points: { x: number; y: number }[];
  dashed?: boolean;
}

export function LineChart({
  series,
  height = 220,
  xLabel,
  yFormat = (v) => v.toFixed(0),
  xFormat = (v) => String(v),
  markers = [],
  hBands = [],
}: {
  series: Series[];
  height?: number;
  xLabel?: string;
  yFormat?: (v: number) => string;
  xFormat?: (v: number) => string;
  markers?: { x: number; label: string; color: string }[];
  hBands?: { y: number; label: string; color: string }[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = height;
  const P = { l: 64, r: 16, t: 12, b: 28 };
  const pts = series.flatMap((s) => s.points);
  if (!pts.length) return <div className="text-faint text-[12px]">No data</div>;
  const xs = pts.map((p) => p.x);
  const ys = [...pts.map((p) => p.y), ...hBands.map((b) => b.y)];
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  let y0 = Math.min(...ys);
  let y1 = Math.max(...ys);
  const pad = (y1 - y0) * 0.08 || 1;
  y0 -= pad;
  y1 += pad;
  const sx = (v: number) => P.l + ((v - x0) / (x1 - x0 || 1)) * (W - P.l - P.r);
  const sy = (v: number) => P.t + (1 - (v - y0) / (y1 - y0 || 1)) * (H - P.t - P.b);
  const ticks = 5;
  const xTicks = Array.from({ length: 7 }, (_, i) => Math.round(x0 + ((x1 - x0) * i) / 6));
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full"
      onMouseMove={(e) => {
        const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
        const px = ((e.clientX - r.left) / r.width) * W;
        const v = x0 + ((px - P.l) / (W - P.l - P.r)) * (x1 - x0);
        setHover(Math.max(x0, Math.min(x1, Math.round(v))));
      }}
      onMouseLeave={() => setHover(null)}
    >
      {Array.from({ length: ticks + 1 }, (_, i) => y0 + ((y1 - y0) * i) / ticks).map((t, i) => (
        <g key={i}>
          <line x1={P.l} x2={W - P.r} y1={sy(t)} y2={sy(t)} stroke={C.line} />
          <text x={P.l - 6} y={sy(t) + 3} textAnchor="end" fontSize={10} fill={C.faint} fontFamily={MONO}>
            {yFormat(t)}
          </text>
        </g>
      ))}
      {xTicks.map((t, i) => (
        <text key={i} x={sx(t)} y={H - 10} textAnchor="middle" fontSize={10} fill={C.faint} fontFamily={MONO}>
          {xFormat(t)}
        </text>
      ))}
      {xLabel && (
        <text x={W - P.r} y={H - 0} textAnchor="end" fontSize={9} fill={C.faint}>
          {xLabel}
        </text>
      )}
      {hBands.map((b, i) => (
        <g key={i}>
          <line x1={P.l} x2={W - P.r} y1={sy(b.y)} y2={sy(b.y)} stroke={b.color} strokeDasharray="4 3" />
          <text x={W - P.r - 4} y={sy(b.y) - 4} textAnchor="end" fontSize={10} fill={b.color}>
            {b.label}
          </text>
        </g>
      ))}
      {markers.map((m, i) =>
        m.x >= x0 && m.x <= x1 ? (
          <g key={i}>
            <line x1={sx(m.x)} x2={sx(m.x)} y1={P.t} y2={H - P.b} stroke={m.color} strokeWidth={1.5} strokeDasharray="3 3" />
            <text x={sx(m.x) + 4} y={P.t + 10 + i * 12} fontSize={10} fill={m.color} fontWeight={600}>
              {m.label}
            </text>
          </g>
        ) : null,
      )}
      {series.map((s) => (
        <path
          key={s.name}
          d={s.points.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join("")}
          fill="none"
          stroke={s.color}
          strokeWidth={1.75}
          strokeDasharray={s.dashed ? "5 4" : undefined}
        />
      ))}
      {hover !== null && (
        <g>
          <line x1={sx(hover)} x2={sx(hover)} y1={P.t} y2={H - P.b} stroke={C.muted} opacity={0.4} />
          {series.map((s, i) => {
            const p = s.points.find((q) => q.x === hover);
            if (!p) return null;
            return (
              <g key={s.name}>
                <circle cx={sx(p.x)} cy={sy(p.y)} r={3} fill={s.color} />
                <text x={Math.min(sx(p.x) + 8, W - 170)} y={P.t + 14 + i * 13} fontSize={10.5} fill={s.color} fontFamily={MONO}>
                  {xFormat(p.x)} · {s.name}: {yFormat(p.y)}
                </text>
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
}

export function Histogram({ edges, series, format }: { edges: number[]; series: { name: string; color: string; counts: number[] }[]; format: (v: number) => string }) {
  const W = 720;
  const H = 200;
  const P = { l: 40, r: 12, t: 10, b: 26 };
  const bins = edges.length - 1;
  const max = Math.max(1, ...series.flatMap((s) => s.counts));
  const bw = (W - P.l - P.r) / bins;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
      {series.map((s, si) =>
        s.counts.map((c, i) => {
          const h = (c / max) * (H - P.t - P.b);
          const w = bw / series.length;
          return <rect key={`${si}-${i}`} x={P.l + i * bw + si * w} y={H - P.b - h} width={Math.max(0.5, w - 0.5)} height={h} fill={s.color} opacity={0.85} />;
        }),
      )}
      {[0, Math.floor(bins / 4), Math.floor(bins / 2), Math.floor((3 * bins) / 4), bins].map((i) => (
        <text key={i} x={P.l + i * bw} y={H - 8} fontSize={10} textAnchor="middle" fill={C.faint} fontFamily={MONO}>
          {format(edges[i])}
        </text>
      ))}
      <line x1={P.l} x2={W - P.r} y1={H - P.b} y2={H - P.b} stroke={C.line} />
    </svg>
  );
}
