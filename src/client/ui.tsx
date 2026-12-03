import { useEffect, useState, type ReactNode } from "react";

export type Tone = "nominal" | "warn" | "breach" | "locked" | "info" | "dim";

const TONE_CLS: Record<Tone, string> = {
  nominal: "text-nominal border-nominal/40 bg-nominal/10",
  warn: "text-warn border-warn/40 bg-warn/10",
  breach: "text-breach border-breach/50 bg-breach/10",
  locked: "text-locked border-locked/40 bg-locked/10",
  info: "text-info border-info/40 bg-info/10",
  dim: "text-dim border-line bg-surface-2",
};

/** Aether Hive palette for SVG/canvas, where CSS variables can't be used in presentation attributes. Keep in sync with styles.css. */
export const C = {
  bg: "#012028",
  panel: "#04242D",
  panel2: "#062C36",
  ink: "#EEF4F2",
  soft: "#C3D1CE",
  muted: "#9EB8B8",
  faint: "#8AA6A4",
  line: "#1B3C42", // --line composited on --bg
  lineStrong: "#37595F",
  mint: "#70C8BC",
  mintLight: "#A3E3D9",
  coral: "#F96C58",
  amber: "#FFC479",
  blue: "#AEBFFC",
  // brand secondaries (ah-colors), for extra data series only
  lime: "#96C624",
  pink: "#F36D86",
  cream: "#F5EEDE",
} as const;
export const MONO = "JetBrains Mono Variable, JetBrains Mono, ui-monospace, monospace";

export const TONE_HEX: Record<Tone, string> = { nominal: C.mint, warn: C.amber, breach: C.coral, locked: C.blue, info: C.mint, dim: C.muted };

export function toneOf(status: string | null | undefined): Tone {
  switch (status) {
    case "NOMINAL":
    case "OK":
    case "AVAILABLE":
    case "LOW":
    case "SURVIVES_HORIZON":
    case "ACTED":
      return "nominal";
    case "ARMED":
    case "LEAD_TIME_WARNING":
    case "MODERATE":
    case "TOO_LATE":
    case "DEFERRED":
      return "warn";
    case "FIRED":
    case "BREACHED":
    case "PAST_PONR":
    case "HIGH":
    case "DEAD_END":
    case "OPEN":
      return "breach";
    case "BLOCKED":
    case "LOCKED":
      return "locked";
    case "INSUFFICIENT_DATA":
    case "NO_DATA":
    case "DISABLED":
    case "NO_TIPPING_POINT":
    case "NO_TIPPING_POINT_IN_RANGE":
    case "DISMISSED":
      return "dim";
    default:
      return "info";
  }
}

export function Badge({ children, tone, title }: { children: ReactNode; tone?: Tone; title?: string }) {
  const t = tone ?? toneOf(String(children));
  return (
    <span title={title} className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-[1px] text-[11px] font-semibold tracking-[0.06em] uppercase num whitespace-nowrap ${TONE_CLS[t]}`}>
      {children}
    </span>
  );
}

export function Panel({ title, right, children, className = "" }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`flex min-w-0 flex-col ${className}`}>
      {(title || right) && (
        <header className="mb-2 flex flex-wrap items-end justify-between gap-x-3 gap-y-2 px-0.5">
          <h2 className="label text-[12px] text-soft">{title}</h2>
          <div className="flex flex-wrap items-center gap-2">{right}</div>
        </header>
      )}
      <div className="min-w-0 flex-1 rounded-[14px] border border-line bg-surface p-4 shadow-[0_10px_30px_-18px_rgb(0_0_0/0.6)]">{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone }) {
  return (
    <div className="rounded-[14px] border border-line bg-surface px-4 py-3">
      <div className="label text-[11px] text-faint">{label}</div>
      <div className="num mt-0.5 text-[22px] font-semibold leading-8 tracking-tight" style={{ color: tone ? TONE_HEX[tone] : undefined }}>
        {value}
      </div>
      {sub && <div className="text-[11px] text-dim">{sub}</div>}
    </div>
  );
}

export function Btn({ children, onClick, kind = "default", disabled, title, type = "button" }: { children: ReactNode; onClick?: () => void; kind?: "default" | "primary" | "danger" | "ghost"; disabled?: boolean; title?: string; type?: "button" | "submit" }) {
  const cls = {
    default: "border-line-strong bg-bg/60 text-ink hover:border-mint/60",
    primary: "border-mint bg-mint text-bg hover:bg-mint-light hover:border-mint-light",
    danger: "border-breach/60 bg-breach/10 text-breach hover:bg-breach/20",
    ghost: "border-transparent text-dim hover:text-ink",
  }[kind];
  return (
    <button type={type} title={title} disabled={disabled} onClick={onClick} className={`num rounded-lg border px-3 py-1 text-[12px] font-semibold tracking-[0.02em] transition disabled:opacity-40 disabled:hover:bg-transparent ${cls}`}>
      {children}
    </button>
  );
}

/** Numeric input that commits on blur/Enter, with optional display scaling (e.g. percent). */
export function NumField({ value, onCommit, scale = 1, step, width = 90, suffix, min, max, disabled }: { value: number; onCommit: (v: number) => void; scale?: number; step?: number; width?: number; suffix?: string; min?: number; max?: number; disabled?: boolean }) {
  const shown = Number.isFinite(value) ? +(value * scale).toPrecision(10) : 0;
  const [text, setText] = useState(String(shown));
  useEffect(() => setText(String(shown)), [shown]);
  const commit = () => {
    const v = Number(text);
    if (!Number.isFinite(v)) return setText(String(shown));
    let real = v / scale;
    if (min !== undefined) real = Math.max(min, real);
    if (max !== undefined) real = Math.min(max, real);
    if (real !== value) onCommit(real);
    else setText(String(shown));
  };
  return (
    <span className="inline-flex items-center gap-1">
      <input
        disabled={disabled}
        className="num text-right"
        style={{ width }}
        value={text}
        step={step}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
      {suffix && <span className="num text-[11px] text-faint">{suffix}</span>}
    </span>
  );
}

export function TextField({ value, onCommit, width, placeholder, multiline }: { value: string; onCommit: (v: string) => void; width?: number | string; placeholder?: string; multiline?: boolean }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => text !== value && onCommit(text);
  if (multiline)
    return <textarea className="w-full" rows={2} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} onBlur={commit} />;
  return (
    <input
      style={{ width }}
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose?: () => void; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-[#000d11]/75 p-4 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`mt-10 w-full ${wide ? "max-w-4xl" : "max-w-xl"} rounded-[18px] border border-line-strong bg-surface-2 shadow-2xl`}>
        <header className="flex items-center justify-between border-b border-line px-5 py-3">
          <h3 className="text-[16px] font-bold tracking-tight">{title}</h3>
          {onClose && (
            <button aria-label="Close" className="rounded-md px-1 text-dim hover:text-ink" onClick={onClose}>
              ✕
            </button>
          )}
        </header>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-[10px] border border-dashed border-line-strong p-5 text-center text-[13px] text-dim">{children}</div>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="label text-[11px] text-faint">{label}</span>
      {children}
    </label>
  );
}
