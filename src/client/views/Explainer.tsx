import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { DriverKey } from "../../engine/types";
import { DRIVER_LABEL } from "../../engine/economics";
import { buildStory, DEFAULT_SCENARIO, storySeries, type Story } from "../../engine/story";
import { useI18n, type Fmt, type Lang } from "../i18n";
import { useWs } from "../store";
import { Badge, Btn, C, MONO, toneOf, TONE_HEX } from "../ui";

// ---------------------------------------------------------------- timing

const CHAPTER_IDS = ["objective", "signal", "scenario", "consequence", "action"] as const;
const CHAPTER_SECONDS = 12;
const DURATION = CHAPTER_IDS.length * CHAPTER_SECONDS;
const SPEEDS = [0.5, 1, 1.5, 2];
const FACTORS = [0.5, 1, 1.5];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** Progress of a sub-animation running from a to b within the chapter (0..1), eased. */
const seg = (p: number, a: number, b: number) => {
  const x = clamp01((p - a) / (b - a));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
};
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function useReducedMotion() {
  const q = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => typeof matchMedia !== "undefined" && matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const on = () => setReduced(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduced;
}

const RATE_DRIVERS: DriverKey[] = ["conversionRate", "grossMargin", "monthlyChurn"];
const fmtDriver = (fmt: Fmt, d: DriverKey, v: number | null) =>
  v === null ? "—" : RATE_DRIVERS.includes(d) ? fmt.pct(v, v < 0.001 ? 3 : v < 0.01 ? 2 : 1) : d === "topOfFunnel" ? fmt.num(v, 0) : fmt.money(v);

const DRIVER_DE: Record<DriverKey, string> = {
  topOfFunnel: "Top-of-Funnel-Volumen",
  conversionRate: "Konversionsrate",
  revenuePerCustomerMonthly: "Umsatz pro Kunde",
  grossMargin: "Bruttomarge",
  monthlyChurn: "Abwanderung",
  acquisitionSpendMonthly: "Akquisitionsbudget",
  fixedOverheadMonthly: "Fixkosten",
} as Record<DriverKey, string>;
const driverName = (lang: Lang, d: DriverKey) => (lang === "de" ? DRIVER_DE[d] ?? DRIVER_LABEL[d] : DRIVER_LABEL[d]);

// ---------------------------------------------------------------- view

export function ExplainerView({ go }: { go: (v: any) => void }) {
  const { ws } = useWs();
  const { t, fmt, lang } = useI18n();
  const [driftFactor, setDriftFactor] = useState(1);
  const [reopened, setReopened] = useState(false);
  const live = useMemo(() => buildStory(ws, DEFAULT_SCENARIO), [ws]);
  const story = useMemo(() => buildStory(ws, { driftFactor, reopened, lockInSimulation: true }), [ws, driftFactor, reopened]);
  const playerRef = useRef<HTMLDivElement>(null);
  const player = usePlayer();
  const isDemo = ws.id.startsWith("demo");

  const playFromHero = () => {
    playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    player.play();
  };

  return (
    <div className="mx-auto max-w-[1160px]">
      {/* ------------------------------------------------ hero */}
      <section className="grid items-center gap-12 pt-6 pb-14 min-[1240px]:grid-cols-[1.15fr_.85fr] min-[1240px]:pt-14">
        <div>
          <div className="label text-[12px] text-mint">{t.heroLabel}</div>
          <h1 className="mt-6 text-[clamp(2.4rem,4.6vw,4.4rem)] leading-[0.98] font-extrabold tracking-[-0.04em] text-ink" style={{ hyphens: "auto" }}>
            {t.heroMain} <span className="text-headline-muted">{t.heroMuted}</span>
            <span className="text-breach">.</span>
          </h1>
          <p className="mt-8 max-w-[640px] text-[19px] leading-[1.5] text-soft">{t.heroLead}</p>
          <p className="mt-3 max-w-[640px] text-[15px] leading-[1.55] text-dim">{t.heroDetail}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button onClick={playFromHero} className="num rounded-[10px] bg-mint px-5 py-2.5 text-[13px] font-bold tracking-[0.04em] text-bg uppercase transition hover:bg-mint-light">
              {t.playExplainer}
            </button>
            <button onClick={() => go("overview")} className="num rounded-[10px] border border-line-strong bg-bg/60 px-5 py-2.5 text-[13px] font-bold tracking-[0.04em] text-ink uppercase transition hover:border-mint/60">
              {t.openCockpit}
            </button>
          </div>
        </div>
        {live.ok ? <DecisionCard s={live} demo={isDemo} asOf={ws.asOfPeriod} onOpen={() => go("signposts")} /> : <MissingCard missing={live.missing} />}
      </section>

      {/* ------------------------------------------------ explainer */}
      <section className="border-t border-line pt-12 pb-16" ref={playerRef} style={{ scrollMarginTop: 80 }}>
        <div className="label text-[12px] text-mint">{t.howLabel}</div>
        <h2 className="mt-4 max-w-[760px] text-[clamp(1.8rem,3vw,2.6rem)] leading-[1.05] font-extrabold tracking-[-0.03em]" style={{ hyphens: "auto" }}>
          {t.howTitle}
        </h2>
        <p className="mt-4 max-w-[680px] text-[16px] leading-[1.55] text-soft">{t.howIntro}</p>
        <p className="num mt-3 text-[12px] text-faint">
          {t.dataset} · {ws.name.toUpperCase()} · {t.asOf} {ws.asOfPeriod}
        </p>
        <div className="mt-8">
          {story.ok ? (
            <Player player={player} story={story} driftFactor={driftFactor} setDriftFactor={setDriftFactor} reopened={reopened} setReopened={setReopened} go={go} ws={ws} />
          ) : (
            <MissingCard missing={story.missing} />
          )}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- player state

function usePlayer() {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = () => {
      // Read the clock here: some embedded browsers call rAF callbacks without a timestamp,
      // and rAF timestamps can precede performance.now().
      const now = performance.now();
      const dt = Math.max(0, Math.min(0.25, (now - last) / 1000));
      last = now;
      setT((prev) => (Number.isFinite(prev + dt * speed) ? Math.max(0, Math.min(DURATION, prev + dt * speed)) : prev));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed]);
  useEffect(() => {
    if (t >= DURATION && playing) setPlaying(false);
  }, [t, playing]);
  const play = useCallback(() => {
    setT((prev) => (prev >= DURATION ? 0 : prev));
    setPlaying(true);
  }, []);
  return {
    t,
    playing,
    speed,
    setSpeed,
    play,
    pause: () => setPlaying(false),
    toggle: () => (playing ? setPlaying(false) : play()),
    restart: () => {
      setT(0);
      setPlaying(true);
    },
    seek: (v: number) => setT(Math.max(0, Math.min(DURATION, v))),
  };
}
type PlayerState = ReturnType<typeof usePlayer>;

// ---------------------------------------------------------------- player

function Player({
  player,
  story: s,
  driftFactor,
  setDriftFactor,
  reopened,
  setReopened,
  go,
  ws,
}: {
  player: PlayerState;
  story: Story;
  driftFactor: number;
  setDriftFactor: (v: number) => void;
  reopened: boolean;
  setReopened: (v: boolean) => void;
  go: (v: any) => void;
  ws: ReturnType<typeof useWs>["ws"];
}) {
  const { t, fmt, lang } = useI18n();
  const reduced = useReducedMotion();
  const idx = Math.max(0, Math.min(CHAPTER_IDS.length - 1, Math.floor(player.t / CHAPTER_SECONDS) || 0));
  const raw = player.t >= DURATION ? 1 : clamp01((player.t - idx * CHAPTER_SECONDS) / CHAPTER_SECONDS);
  const p = reduced ? 1 : raw;
  const series = useMemo(() => storySeries(ws, s.signpost.id), [ws, s.signpost.id]);
  const cap = captions(s, series, ws.asOfPeriod, driftFactor, lang, fmt);
  const chapterLabel = (i: number) => t.chapters[i];

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "BUTTON") return;
    if (e.key === " " || e.key === "k") {
      e.preventDefault();
      player.toggle();
    } else if (e.key === "ArrowRight") player.seek(player.t + 5);
    else if (e.key === "ArrowLeft") player.seek(player.t - 5);
  };

  const chapterNav = (
    <ol className="grid grid-cols-5 gap-1.5" aria-label={t.chaptersNav}>
      {CHAPTER_IDS.map((id, i) => {
        const active = i === idx;
        const done = player.t >= (i + 1) * CHAPTER_SECONDS;
        return (
          <li key={id}>
            <button
              onClick={() => player.seek(i * CHAPTER_SECONDS)}
              aria-current={active ? "step" : undefined}
              aria-label={t.chapterAria(i + 1, chapterLabel(i), fmtTime(i * CHAPTER_SECONDS))}
              className={`w-full rounded-[10px] border px-2 py-2 text-left transition ${active ? "border-mint/70 bg-mint/10" : "border-line hover:border-line-strong"}`}
            >
              <span className={`num block text-[11px] font-semibold ${active ? "text-mint" : done ? "text-dim" : "text-faint"}`}>
                0{i + 1}
                <span className="hidden sm:inline"> · {fmtTime(i * CHAPTER_SECONDS)}</span>
              </span>
              <span className={`block truncate text-[12px] font-semibold sm:text-[13px] ${active ? "text-ink" : "text-dim"}`}>{chapterLabel(i)}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );

  return (
    <div className="flex flex-col gap-4" role="region" aria-label={t.explainerRegion} tabIndex={-1} onKeyDown={onKey}>
      <div className="hidden sm:block">{chapterNav}</div>

      {/* stage */}
      <div className="overflow-hidden rounded-[18px] border border-line bg-surface shadow-[0_18px_40px_-24px_rgb(0_0_0/0.7)]">
        <div className="grid min-h-[380px] gap-6 p-5 sm:p-7 min-[1100px]:grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)]">
          <div className="flex flex-col" aria-live="polite">
            <div className="num text-[12px] font-semibold text-mint">
              0{idx + 1} / 0{CHAPTER_IDS.length} · {chapterLabel(idx).toUpperCase()}
            </div>
            <h3 className="mt-3 text-[24px] leading-[1.15] font-extrabold tracking-[-0.02em] text-ink" style={{ hyphens: "auto" }}>
              {cap[idx].title}
            </h3>
            <p className="mt-3 text-[15.5px] leading-[1.55] text-soft">{cap[idx].body}</p>
            {cap[idx].note && <div className="mt-4">{cap[idx].note}</div>}
          </div>
          <div className="min-w-0 self-center">
            {idx === 0 && <SceneObjective s={s} p={p} />}
            {idx === 1 && <SceneSignal s={s} p={p} series={series} />}
            {idx === 2 && <SceneScenario s={s} p={p} />}
            {idx === 3 && <SceneConsequence s={s} p={p} asOf={ws.asOfPeriod} />}
            {idx === 4 && <SceneAction s={s} p={p} go={go} verdictTitle={cap[4].title} />}
          </div>
        </div>

        {/* transport */}
        <div className="flex flex-wrap items-center gap-3 border-t border-line bg-surface-2/60 px-4 py-3 sm:px-6">
          <button
            onClick={player.toggle}
            aria-label={player.playing ? t.pause : t.play}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-mint text-[15px] text-bg transition hover:bg-mint-light"
          >
            {player.playing ? "❚❚" : "▶"}
          </button>
          <button onClick={player.restart} aria-label={t.restartAria} className="num rounded-lg border border-line-strong px-2.5 py-1.5 text-[12px] font-semibold text-dim hover:text-ink">
            {t.restart}
          </button>
          <div className="relative min-w-[160px] flex-1">
            <div className="pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2" aria-hidden>
              {CHAPTER_IDS.map((id) => (
                <span key={id} className="h-3 flex-1 border-l border-line-strong first:border-l-0" />
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={DURATION}
              step={0.1}
              value={player.t}
              onChange={(e) => player.seek(Number(e.target.value))}
              aria-label={t.timeline}
              aria-valuetext={t.timelineValue(fmtTime(player.t), fmtTime(DURATION), idx + 1, chapterLabel(idx))}
              className="relative w-full"
            />
          </div>
          <span className="num w-[86px] text-center text-[12px] text-dim" aria-hidden>
            {fmtTime(player.t)} / {fmtTime(DURATION)}
          </span>
          <label className="flex items-center gap-1.5">
            <span className="label text-[11px] text-faint">{t.speed}</span>
            <select value={player.speed} onChange={(e) => player.setSpeed(Number(e.target.value))} aria-label={t.speedAria}>
              {SPEEDS.map((v) => (
                <option key={v} value={v}>
                  {fmt.num(v, 1)}×
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="sm:hidden">{chapterNav}</div>

      {/* scenario: assumptions, kept apart from observations */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[14px] border border-line bg-surface/70 px-4 py-3 sm:px-6">
        <span className="label text-[11px] text-warn">{t.scenarioLabel}</span>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-dim">{t.decayOf(lang === "de" ? s.signpost.name : s.signpost.name.toLowerCase())}</span>
          <div className="flex overflow-hidden rounded-lg border border-line-strong" role="group" aria-label={t.decayGroup}>
            {FACTORS.map((f, i) => (
              <button
                key={f}
                aria-pressed={driftFactor === f}
                onClick={() => setDriftFactor(f)}
                className={`num px-2.5 py-1 text-[12px] font-semibold transition ${driftFactor === f ? "bg-mint text-bg" : "text-dim hover:text-ink"}`}
              >
                {t.scenarios[i]}
              </button>
            ))}
          </div>
        </div>
        {s.reopeningActions.length > 0 || reopened ? (
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-dim">
            <input type="checkbox" checked={reopened} onChange={(e) => setReopened(e.target.checked)} />
            {t.assumeDone(s.reopeningActions.map((a) => a.id).join(", ") || t.reopeningActions, s.station.id)}
          </label>
        ) : null}
        <span className="num ml-auto text-[12px] text-faint">{t.driftLine(fmt.pct(s.observedDrift, 1), fmt.pct(s.drift, 1))}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- copy (all values from the story)

interface Copy {
  title: string;
  body: string;
  note?: ReactNode;
}

/** Verdict headline + detail in the active language, from the structured story verdict. */
export function verdictCopy(s: Story, lang: Lang, fmt: Fmt, asOf: string): { headline: string; detail: string } {
  const ponr = s.lead.pointOfNoReturnMonths;
  const months = fmt.num(ponr ?? 0);
  const names = s.blockingLockIns.map((l) => l.name).join(", ");
  const fix = s.reopeningActions[0];
  const tipQ = s.tippingQuarter !== null ? fmt.quarter(asOf, s.tippingQuarter) : null;
  const doneQ = fmt.quarter(asOf, s.completeQuarter);
  const de = lang === "de";
  switch (s.verdict.kind) {
    case "DEAD_END":
      return de
        ? {
            headline: "Sackgasse: Der Ausstieg ist blockiert",
            detail: `${s.station.id} zu „${s.to.name}“ ist durch „${names}“ blockiert.${fix ? ` Wird „${fix.description}“ erledigt (${fix.owner}, fällig ${fix.dueDate}), ist er wieder offen.` : ""}`,
          }
        : {
            headline: "Dead end: the exit is locked",
            detail: `${s.station.id} to ${s.to.name} is blocked by ${names}.${fix ? ` Finishing "${fix.description}" (${fix.owner}, due ${fix.dueDate}) reopens it.` : ""}`,
          };
    case "TOO_LATE": {
      const gap = s.stationStatus === "TOO_LATE" && tipQ;
      return de
        ? {
            headline: "Zu spät für einen sauberen Umstieg",
            detail: gap
              ? `Der Umstieg ist erst ${doneQ} fertig, „${s.from.name}“ kippt aber schon ${tipQ}. Dazwischen fehlt ein tragfähiger Motor.`
              : `Der Aufbau von ${s.leadCfg.buildLeadMonths} Monaten passt nicht mehr vor den Kipppunkt. Wer jetzt baut, verkürzt die Lücke trotzdem.`,
          }
        : {
            headline: "Too late for a clean switch",
            detail: gap
              ? `The switch finishes in ${doneQ}, after ${s.from.name} tips in ${tipQ}. Expect a gap with no viable engine in between.`
              : `The ${s.leadCfg.buildLeadMonths}-month build no longer fits before the tipping point. Building now still shortens the gap.`,
          };
    }
    case "EXECUTE":
      return de
        ? {
            headline: "Den vereinbarten Umstieg jetzt ausführen",
            detail: `„${s.trigger.name}“ hat ausgelöst. Der Ausstieg ist offen, ${ponr !== null ? `bis zum Point of No Return bleiben ${months} Monate` : "das Timing passt noch"}. Budget freigeben und den Aufbau starten.`,
          }
        : {
            headline: "Execute the pre-committed switch now",
            detail: `${s.trigger.name} has fired. The exit is open and ${ponr !== null ? `${months} months of slack remain before the point of no return` : "the timing still works"}. Release the budget and start the build.`,
          };
    case "START_NOW":
      return de
        ? { headline: "Jetzt mit dem Aufbau beginnen", detail: `Bis zum Point of No Return bleiben nur ${months} Monate.` }
        : { headline: "Start building now", detail: `Only ${months} months remain before the point of no return.` };
    case "PREPARE":
      return de
        ? { headline: "Zeit zur Vorbereitung", detail: `Der Point of No Return liegt ${months} Monate entfernt. Behalten Sie „${s.signpost.name}“ im Blick.` }
        : { headline: "Time to prepare", detail: `The point of no return is ${months} months out. Keep watching ${s.signpost.name}.` };
    default:
      return de
        ? { headline: "Kein Kipppunkt im Horizont", detail: `Bei dieser Drift bleibt „${s.engine.name}“ über den ganzen Horizont tragfähig.` }
        : { headline: "No tipping point in range", detail: `At this drift, ${s.engine.name} stays viable across the horizon.` };
  }
}

function captions(s: Story, series: { period: string; value: number }[], asOf: string, factor: number, lang: Lang, fmt: Fmt): Copy[] {
  const de = lang === "de";
  const atp = s.lead.atp;
  const first = series[0];
  const last = series[series.length - 1];
  const unit = s.signpost.unit === "%" ? (de ? "\u00a0%" : "%") : `\u00a0${s.signpost.unit}`;
  const ponr = s.lead.pointOfNoReturnMonths;
  const months = s.lead.monthsToAtp;
  const fi = FACTORS.indexOf(factor);
  const scen = fi >= 0 ? (de ? ["langsamer", "beobachtet", "schneller"] : ["slower", "observed", "faster"])[fi] : de ? "eigene Annahme" : "custom";
  const drv = driverName(lang, s.leadCfg.driver);
  const thr = fmtDriver(fmt, s.leadCfg.driver, atp.threshold);
  const cur = fmtDriver(fmt, s.leadCfg.driver, atp.current);
  const head = fmt.pct(Math.abs(atp.changePct ?? 0), 1);
  const rule = (de
    ? { payback: "Amortisations", ltvToCac: "LTV:CAC-", contributionMargin: "Deckungsbeitrags", none: "Tragfähigkeits" }
    : { payback: "payback", ltvToCac: "LTV:CAC", contributionMargin: "contribution margin", none: "viability" })[(atp.bindingRule ?? "none") as "none"];
  const op = s.trigger.operator;
  const thrT = `${fmt.num(s.trigger.threshold, 2)}${unit}`;
  const v = verdictCopy(s, lang, fmt, asOf);
  const tip = s.tippingQuarter;
  const lockNames = s.blockingLockIns.map((l) => l.name).join(", ");

  const statusNote = (label: string, code: string, extra?: ReactNode) => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="label text-[11px] text-faint">{label}</span>
      <Badge tone={toneOf(code)}>{code}</Badge>
      {extra}
    </div>
  );

  const assumption = s.assumption ? (
    <div className="rounded-[10px] border border-line bg-bg/50 px-3 py-2.5">
      <div className="label text-[11px] text-warn">{de ? `Annahme ${s.assumption.id} · ungeprüft` : `Assumption ${s.assumption.id} · unverified`}</div>
      <div className="mt-1 text-[14px] text-soft" lang="en">
        “{s.assumption.statement}”
      </div>
    </div>
  ) : undefined;

  const firedSince = s.triggerEval.firedAtPeriod && <span className="num text-[12px] text-dim">{de ? `seit ${s.triggerEval.firedAtPeriod}` : `since ${s.triggerEval.firedAtPeriod}`}</span>;

  if (de) {
    return [
      {
        title: "Der Plan hängt an einer Zahl",
        body: `„${s.engine.name}“ bleibt tragfähig, solange die ${drv} über ${thr} liegt. Heute sind es ${cur}. Das lässt ${head} Spielraum, bevor die ${rule}-Untergrenze reißt.`,
        note: assumption,
      },
      {
        title: "Der Frühindikator driftet",
        body: `„${s.signpost.name}“ fiel zwischen ${first?.period} und ${last?.period} von ${fmt.num(first?.value, 2)}${unit} auf ${fmt.num(last?.value, 2)}${unit}. Die Regel „${s.trigger.name}“ löst nach ${s.trigger.consecutivePeriods} Werten ${op} ${thrT} in Folge aus.`,
        note: statusNote("Beobachtet", s.triggerEval.state, firedSince),
      },
      {
        title: "Die Drift bis zum Kipppunkt fortschreiben",
        body:
          months === null || !Number.isFinite(months)
            ? `Bei ${fmt.pct(s.drift, 1)} pro Monat (${scen}) kippt „${s.engine.name}“ innerhalb des Horizonts nicht.`
            : `Bei ${fmt.pct(s.drift, 1)} pro Monat (${scen}) kippt der Motor in ${fmt.num(months)} Monaten. Der Aufbau von „${s.leadCfg.alternativeName}“ dauert ${s.leadCfg.buildLeadMonths} Monate, also ${
                ponr !== null && ponr > 0 ? `liegt der Point of No Return ${fmt.num(ponr)} Monate entfernt` : `wurde der Point of No Return vor ${fmt.num(Math.abs(ponr ?? 0))} Monaten überschritten`
              }.`,
        note: statusNote("Vorlaufzeit", s.lead.status),
      },
      {
        title: "Den Ausstieg im Netzplan prüfen",
        body: `„${s.from.name}“ ${tip === null ? "übersteht den Horizont" : `kippt ${fmt.quarter(asOf, tip)}`}. Der Ausstieg ${s.station.id} zu „${s.to.name}“ braucht ${s.station.switchingLeadMonths} Monate und ist ${fmt.quarter(asOf, s.completeQuarter)} fertig.${
          s.stationStatus === "BLOCKED" ? ` Er ist durch „${lockNames}“ blockiert.` : s.stationStatus === "TOO_LATE" ? " Das ist nach dem Kipppunkt." : " Das ist vor dem Kipppunkt."
        }`,
        note: statusNote(`Ausstieg ${s.station.id}`, s.stationStatus),
      },
      { title: v.headline, body: v.detail },
    ];
  }
  return [
    {
      title: "The plan rests on one number",
      body: `${s.engine.name} stays viable while ${drv.toLowerCase()} stays above ${thr}. Today it is ${cur}, which leaves ${head} of headroom before the ${rule} floor breaks.`,
      note: assumption,
    },
    {
      title: "The leading signpost is drifting",
      body: `${s.signpost.name} moved from ${fmt.num(first?.value, 2)}${unit} to ${fmt.num(last?.value, 2)}${unit} between ${first?.period} and ${last?.period}. The rule “${s.trigger.name}” fires after ${s.trigger.consecutivePeriods} readings ${op} ${thrT}.`,
      note: statusNote("Observed", s.triggerEval.state, firedSince),
    },
    {
      title: "Project the drift to the tipping point",
      body:
        months === null || !Number.isFinite(months)
          ? `At ${fmt.pct(s.drift, 1)} a month (${scen}), ${s.engine.name} does not tip within the horizon.`
          : `At ${fmt.pct(s.drift, 1)} a month (${scen}), the engine tips in ${fmt.num(months)} months. Building “${s.leadCfg.alternativeName}” takes ${s.leadCfg.buildLeadMonths} months, so the point of no return ${
              ponr !== null && ponr > 0 ? `is ${fmt.num(ponr)} months away` : `passed ${fmt.num(Math.abs(ponr ?? 0))} months ago`
            }.`,
      note: statusNote("Lead time", s.lead.status),
    },
    {
      title: "Check the exit on the metro map",
      body: `${s.from.name} ${tip === null ? "survives the horizon" : `tips in ${fmt.quarter(asOf, tip)}`}. The exit ${s.station.id} to ${s.to.name} needs ${s.station.switchingLeadMonths} months and finishes in ${fmt.quarter(asOf, s.completeQuarter)}.${
        s.stationStatus === "BLOCKED" ? ` It is blocked by ${lockNames}.` : s.stationStatus === "TOO_LATE" ? " That is after the line tips." : " It finishes before the line tips."
      }`,
      note: statusNote(`Exit ${s.station.id}`, s.stationStatus),
    },
    { title: v.headline, body: v.detail },
  ];
}

// ---------------------------------------------------------------- scenes

const W = 640;
const H = 300;
const svgProps = { viewBox: `0 0 ${W} ${H}`, className: "scene h-auto w-full", role: "img" as const };

function SceneObjective({ s, p }: { s: Story; p: number }) {
  const { t, fmt, lang } = useI18n();
  const atp = s.lead.atp;
  const cur = atp.current;
  const thr = atp.threshold ?? 0;
  const max = Math.max(cur, thr) * 1.3 || 1;
  const L = 40;
  const R = W - 40;
  const x = (v: number) => L + (v / max) * (R - L);
  const head = seg(p, 0.05, 0.45);
  const mark = seg(p, 0.35, 0.65);
  const d = (v: number) => fmtDriver(fmt, s.leadCfg.driver, v);
  return (
    <svg {...svgProps} aria-label={`${driverName(lang, s.leadCfg.driver)}: ${t.today.toLowerCase()} ${d(cur)}, ${t.tippingPoint.toLowerCase()} ${d(thr)}`}>
      <defs>
        <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="8" stroke={C.coral} strokeWidth="3" opacity="0.35" />
        </pattern>
      </defs>
      <text x={L} y={60} fill={C.muted} fontFamily={MONO} fontSize={13} fontWeight={600} letterSpacing="0.08em">
        {driverName(lang, s.leadCfg.driver).toUpperCase()} · {s.engine.id}
      </text>
      <rect x={L} y={130} width={R - L} height={26} rx={13} fill={C.panel2} stroke={C.line} />
      <rect x={L} y={130} width={Math.max(0, x(thr) - L)} height={26} rx={13} fill="url(#hatch)" />
      <rect x={x(thr)} y={130} width={Math.max(0, (x(cur) - x(thr)) * head)} height={26} fill={C.mint} opacity={0.85} />
      <g opacity={mark}>
        <line x1={x(thr)} x2={x(thr)} y1={110} y2={176} stroke={C.coral} strokeWidth={3} />
        <text x={x(thr)} y={100} textAnchor="middle" fill={C.coral} fontFamily={MONO} fontSize={13} fontWeight={700}>
          {t.tippingPoint} {d(thr)}
        </text>
        <text x={(L + x(thr)) / 2} y={200} textAnchor="middle" fill={C.coral} fontFamily={MONO} fontSize={12}>
          {t.notViable}
        </text>
      </g>
      <line x1={x(cur)} x2={x(cur)} y1={120} y2={166} stroke={C.ink} strokeWidth={3} />
      <text x={x(cur)} y={196} textAnchor="middle" fill={C.ink} fontFamily={MONO} fontSize={13} fontWeight={700}>
        {t.today} {d(cur)}
      </text>
      <text x={(x(thr) + x(cur)) / 2} y={236} textAnchor="middle" fill={C.mint} fontFamily={MONO} fontSize={14} fontWeight={700} opacity={head}>
        {t.headroom} {fmt.pct(Math.abs(atp.changePct ?? 0), 1)}
      </text>
    </svg>
  );
}

function SceneSignal({ s, p, series }: { s: Story; p: number; series: { period: string; value: number }[] }) {
  const { t, fmt } = useI18n();
  const hist = s.triggerEval.history;
  const vals = series.map((r) => r.value);
  const lo = Math.min(...vals, s.trigger.threshold) * 0.97;
  const hi = Math.max(...vals, s.trigger.threshold) * 1.02;
  const L = 50;
  const R = W - 30;
  const T = 40;
  const B = H - 50;
  const x = (i: number) => L + (i / Math.max(1, series.length - 1)) * (R - L);
  const y = (v: number) => B - ((v - lo) / (hi - lo || 1)) * (B - T);
  const k = seg(p, 0.05, 0.75) * (series.length - 1);
  const whole = Math.floor(k);
  const pts = series.slice(0, whole + 1).map((r, i) => [x(i), y(r.value)]);
  if (whole < series.length - 1) {
    const f = k - whole;
    const a = series[whole];
    const b = series[whole + 1];
    pts.push([x(whole + f), y(a.value + (b.value - a.value) * f)]);
  }
  const stateAt = (period: string) => hist.find((h) => h.period === period)?.state ?? "NOMINAL";
  const lastShown = series[Math.min(whole, series.length - 1)];
  const lastState = lastShown ? stateAt(lastShown.period) : "NOMINAL";
  const pctUnit = s.signpost.unit === "%" ? "%" : "";
  return (
    <svg {...svgProps} aria-label={`${s.signpost.name}: ${t.trigger.toLowerCase()} ${s.trigger.operator} ${fmt.num(s.trigger.threshold, 2)}`}>
      <line x1={L} x2={R} y1={y(s.trigger.threshold)} y2={y(s.trigger.threshold)} stroke={C.coral} strokeDasharray="6 5" strokeWidth={2} />
      <text x={L} y={y(s.trigger.threshold) + 20} fill={C.coral} fontFamily={MONO} fontSize={12} fontWeight={700}>
        {t.trigger} {s.trigger.operator} {fmt.num(s.trigger.threshold, 2)}
        {pctUnit} · {t.triggerInRow(s.trigger.consecutivePeriods)}
      </text>
      <polyline points={pts.map((q) => q.join(",")).join(" ")} fill="none" stroke={C.mintLight} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
      {series.slice(0, whole + 1).map((r, i) => {
        const st = stateAt(r.period);
        return <circle key={r.period} cx={x(i)} cy={y(r.value)} r={st === "NOMINAL" ? 4 : 6} fill={TONE_HEX[toneOf(st)]} stroke={C.panel} strokeWidth={2} />;
      })}
      {lastShown && (
        <text
          x={x(Math.min(whole, series.length - 1))}
          y={y(lastShown.value) - 14}
          textAnchor={whole >= series.length - 3 ? "end" : "middle"}
          fill={TONE_HEX[toneOf(lastState)]}
          fontFamily={MONO}
          fontSize={13}
          fontWeight={700}
        >
          {lastState} · {fmt.num(lastShown.value, 2)}
        </text>
      )}
      <text x={L} y={H - 18} fill={C.faint} fontFamily={MONO} fontSize={12}>
        {series[0]?.period}
      </text>
      <text x={R} y={H - 18} textAnchor="end" fill={C.faint} fontFamily={MONO} fontSize={12}>
        {series[series.length - 1]?.period}
      </text>
      <text x={L} y={24} fill={C.muted} fontFamily={MONO} fontSize={13} fontWeight={600} letterSpacing="0.08em">
        {s.signpost.id} · {t.leadingSignpost}
      </text>
    </svg>
  );
}

function SceneScenario({ s, p }: { s: Story; p: number }) {
  const { t, fmt } = useI18n();
  const atp = s.lead.monthsToAtp;
  const ponr = s.lead.pointOfNoReturnMonths;
  const finite = atp !== null && Number.isFinite(atp);
  const M = Math.min(s.lead.curve.length - 1, Math.max(12, finite ? Math.ceil(atp!) + 6 : 24));
  const curve = s.lead.curve.slice(0, M + 1);
  const ys = curve.map((c) => c.headroomPct);
  const lo = Math.min(-0.15, ...ys);
  const hi = Math.max(0.1, ...ys);
  const L = 50;
  const R = W - 30;
  const T = 60;
  const B = H - 50;
  const x = (m: number) => L + (m / M) * (R - L);
  const y = (v: number) => B - ((v - lo) / (hi - lo)) * (B - T);
  const draw = seg(p, 0.05, 0.5);
  const n = Math.max(1, Math.round(draw * M));
  const path = curve
    .slice(0, n + 1)
    .map((c, i) => `${i ? "L" : "M"}${x(c.month)},${y(c.headroomPct)}`)
    .join(" ");
  const showAtp = seg(p, 0.45, 0.6);
  const build = seg(p, 0.55, 0.85);
  const atpX = finite ? x(Math.min(atp!, M)) : R;
  const buildStart = finite ? x(Math.max(0, atp! - s.leadCfg.buildLeadMonths * build)) : R;
  const past = ponr !== null && ponr < 0;
  return (
    <svg {...svgProps} aria-label={`${t.tippingRow} M${fmt.num(atp, 1)}, PONR M${fmt.num(ponr, 1)}`}>
      <line x1={L} x2={R} y1={y(0)} y2={y(0)} stroke={C.coral} strokeWidth={2} />
      <text x={L + 4} y={y(0) + 18} fill={C.coral} fontFamily={MONO} fontSize={12} fontWeight={700}>
        {t.tippingZero}
      </text>
      <line x1={x(0)} x2={x(0)} y1={T - 20} y2={B} stroke={C.lineStrong} />
      <text x={x(0) + 4} y={T - 24} fill={C.muted} fontFamily={MONO} fontSize={12}>
        {t.now}
      </text>
      <path d={path} fill="none" stroke={C.mintLight} strokeWidth={3} strokeLinecap="round" />
      {finite && (
        <g opacity={showAtp}>
          <line x1={atpX} x2={atpX} y1={T - 10} y2={B} stroke={C.coral} strokeDasharray="4 4" />
          <text x={atpX} y={B + 22} textAnchor="middle" fill={C.coral} fontFamily={MONO} fontSize={12} fontWeight={700}>
            {t.tipsM(fmt.num(atp, 1))}
          </text>
        </g>
      )}
      {finite && build > 0 && (
        <g>
          <rect x={buildStart} y={T - 14} width={Math.max(0, atpX - buildStart)} height={12} rx={6} fill={past ? C.coral : C.amber} opacity={0.85} />
          <text x={Math.max(L + 90, Math.min(R - 90, (buildStart + atpX) / 2))} y={T - 22} textAnchor="middle" fill={past ? C.coral : C.amber} fontFamily={MONO} fontSize={12} fontWeight={700} opacity={build}>
            {t.buildMo(s.leadCfg.buildLeadMonths)} · {past ? t.ponrPassed(fmt.num(Math.abs(ponr!), 1)) : t.startBy(fmt.num(ponr, 1))}
          </text>
          {!past && build >= 1 && <line x1={buildStart} x2={buildStart} y1={T - 14} y2={B} stroke={C.amber} strokeDasharray="4 4" />}
        </g>
      )}
      <text x={L} y={H - 8} fill={C.faint} fontFamily={MONO} fontSize={12}>
        {t.months}
      </text>
    </svg>
  );
}

function SceneConsequence({ s, p, asOf }: { s: Story; p: number; asOf: string }) {
  const { t, fmt } = useI18n();
  const Hq = s.horizonQuarters;
  const L = 30;
  const R = W - 20;
  const x = (q: number) => L + (q / Hq) * (R - L);
  const y1 = 110;
  const y2 = 215;
  const tip = s.tippingQuarter;
  const fromEnd = tip ?? Hq;
  const lineA = seg(p, 0.02, 0.4);
  const stationOn = seg(p, 0.38, 0.5);
  const leadBar = seg(p, 0.5, 0.68);
  const lineB = seg(p, 0.65, 0.9);
  const blocked = s.stationStatus === "BLOCKED";
  const late = s.stationStatus === "TOO_LATE";
  const sx = x(s.station.quarter);
  const stColor = blocked ? C.blue : late ? C.amber : C.ink;
  const destStart = blocked ? s.station.quarter : s.completeQuarter;
  return (
    <svg {...svgProps} aria-label={`${s.from.name} → ${s.to.name}: ${s.station.id} ${s.stationStatus}`}>
      {Array.from({ length: Hq + 1 }, (_, q) => (
        <g key={q}>
          <line x1={x(q)} x2={x(q)} y1={60} y2={H - 30} stroke={C.line} />
          {q % 2 === 0 && q < Hq && (
            <text x={x(q) + 4} y={52} fill={C.faint} fontFamily={MONO} fontSize={11}>
              {fmt.quarter(asOf, q)}
            </text>
          )}
        </g>
      ))}
      <line x1={x(0)} x2={x(0) + (x(fromEnd) - x(0)) * lineA} y1={y1} y2={y1} stroke={s.from.color} strokeWidth={8} strokeLinecap="round" />
      <text x={x(0)} y={y1 - 18} fill={C.soft} fontSize={13} fontWeight={600}>
        {s.from.name}
      </text>
      {tip !== null && lineA >= 1 && (
        <g>
          <line x1={x(tip)} x2={x(tip)} y1={y1 - 18} y2={y1 + 18} stroke={blocked || late ? C.coral : C.ink} strokeWidth={5} />
          <text x={x(tip) + 8} y={y1 + 30} fill={blocked || late ? C.coral : C.muted} fontFamily={MONO} fontSize={12} fontWeight={700}>
            {t.tipsQ(fmt.quarter(asOf, tip))}
          </text>
        </g>
      )}
      {late && tip !== null && lineB > 0 && <rect x={x(tip)} y={y1 + 40} width={Math.max(0, x(s.completeQuarter) - x(tip))} height={y2 - y1 - 60} fill={C.coral} opacity={0.14 * lineB} />}
      <g opacity={stationOn}>
        <line x1={sx} x2={sx} y1={y1} y2={y2} stroke={stColor} strokeWidth={blocked ? 2 : 4} strokeDasharray={blocked ? "5 5" : undefined} />
        <rect x={sx - 12} y={y1 - 14} width={24} height={y2 - y1 + 28} rx={12} fill="none" stroke={stColor} strokeWidth={2.5} />
        <text x={sx + 18} y={(y1 + y2) / 2 + 4} fill={stColor} fontFamily={MONO} fontSize={12} fontWeight={700}>
          {s.station.id} · {s.stationStatus}
          {blocked && s.blockingLockIns[0] ? ` ${t.by} ${s.blockingLockIns[0].id}` : ""}
        </text>
      </g>
      {!blocked && <rect x={sx} y={y2 + 22} width={Math.max(0, (x(s.completeQuarter) - sx) * leadBar)} height={6} rx={3} fill={stColor} opacity={0.6} />}
      <line x1={x(destStart)} x2={x(destStart) + (R - x(destStart)) * lineB} y1={y2} y2={y2} stroke={s.to.color} strokeWidth={8} strokeLinecap="round" opacity={blocked ? 0.25 : 1} />
      <text x={R} y={y2 + 48} textAnchor="end" fill={C.soft} fontSize={13} fontWeight={600} opacity={lineB}>
        {s.to.name}
      </text>
    </svg>
  );
}

function SceneAction({ s, p, go, verdictTitle }: { s: Story; p: number; go: (v: any) => void; verdictTitle: string }) {
  const { t, fmt } = useI18n();
  const steps = s.trigger.checklist.slice(0, 4);
  const toneHex = TONE_HEX[s.verdict.tone];
  return (
    <div className="rounded-[14px] border border-line bg-bg/40 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="label text-[11px] text-faint">{t.preTrigger(s.trigger.id)}</div>
          <div className="text-[17px] font-bold text-ink">{s.trigger.name}</div>
        </div>
        <Badge tone={toneOf(s.triggerEval.state)}>{s.triggerEval.state}</Badge>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-y border-line py-3 text-[13px] sm:grid-cols-4">
        {[
          [t.budget, fmt.money(s.trigger.contingencyBudget)],
          [t.owner, s.trigger.owner],
          [t.exit, `${s.station.id} → ${s.to.name}`],
          [t.status, s.stationStatus],
        ].map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="label text-[10.5px] text-faint">{k}</dt>
            <dd className="truncate text-soft" title={v}>
              {v}
            </dd>
          </div>
        ))}
      </dl>
      <ol className="mt-3 space-y-1.5" lang="en">
        {steps.map((c, i) => (
          <li key={c.id} className="flex gap-2 text-[13.5px] text-soft transition-opacity" style={{ opacity: Math.max(0.15, seg(p, 0.08 + i * 0.1, 0.2 + i * 0.1)) }}>
            <span className="num text-mint">{String(i + 1).padStart(2, "0")}</span>
            {c.text}
          </li>
        ))}
      </ol>
      <div className="mt-4 rounded-[10px] border px-3 py-2.5" style={{ borderColor: `${toneHex}88`, background: `${toneHex}14`, opacity: Math.max(0.2, seg(p, 0.45, 0.6)) }}>
        <div className="label text-[11px]" style={{ color: toneHex }}>
          {t.verdictLabel} · {s.verdict.kind.replace("_", " ")}
        </div>
        <div className="mt-0.5 text-[14px] font-semibold text-ink">{verdictTitle}</div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Btn kind="primary" onClick={() => go("tipping")}>
          {t.openLab}
        </Btn>
        <Btn onClick={() => go("pathways")}>{t.metroMap}</Btn>
        <Btn onClick={() => go("signposts")}>{t.triggerChecklist}</Btn>
      </div>
      <p className="mt-2 text-[12px] text-faint">{t.labNote}</p>
    </div>
  );
}

// ---------------------------------------------------------------- hero card

function DecisionCard({ s, demo, asOf, onOpen }: { s: Story; demo: boolean; asOf: string; onOpen: () => void }) {
  const { t, fmt, lang } = useI18n();
  const last = s.triggerEval.lastValue;
  const unit = s.signpost.unit === "%" ? (lang === "de" ? "\u00a0%" : "%") : `\u00a0${s.signpost.unit}`;
  const v = verdictCopy(s, lang, fmt, asOf);
  const rows: [string, ReactNode, string][] = [
    [t.signal, `${fmt.num(last, 2)}${unit} ${t.vs} ${s.trigger.operator} ${fmt.num(s.trigger.threshold, 2)}${unit}`, s.triggerEval.state],
    [t.tippingRow, s.lead.monthsToAtp !== null && Number.isFinite(s.lead.monthsToAtp) ? t.inMonths(fmt.num(s.lead.monthsToAtp)) : t.beyondHorizon, s.lead.status === "NOMINAL" ? "NOMINAL" : "LEAD_TIME_WARNING"],
    [t.ponrRow, s.lead.pointOfNoReturnMonths !== null && s.lead.pointOfNoReturnMonths > 0 ? t.inMonths(fmt.num(s.lead.pointOfNoReturnMonths)) : t.passed, s.lead.status],
    [t.exitLabel(s.station.id), `${s.to.name}${s.tippingQuarter !== null ? ` · ${t.lineTips(fmt.quarter(asOf, s.tippingQuarter))}` : ""}`, s.stationStatus],
  ];
  return (
    <aside className="rounded-[18px] border border-line bg-surface-2 p-6 shadow-[0_24px_50px_-28px_rgb(0_0_0/0.8)]" aria-label={t.currentDecision}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="label text-[11px] text-faint">{demo ? t.demoFocus : t.focus}</div>
          <div className="mt-1 text-[19px] font-extrabold tracking-[-0.01em] text-ink">{s.trigger.name}</div>
          <div className="text-[13px] text-dim">{s.engine.name}</div>
        </div>
        <Badge tone={toneOf(s.triggerEval.state)}>{s.triggerEval.state}</Badge>
      </div>
      <dl className="mt-5 divide-y divide-line border-y border-line">
        {rows.map(([k, val, st]) => (
          <div key={k} className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[13px] text-dim">{k}</dt>
            <dd className="flex items-center gap-2 text-right">
              <span className="num text-[12.5px] text-ink">{val}</span>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE_HEX[toneOf(st)] }} aria-label={st} title={st} />
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-4">
        <div className="label text-[11px]" style={{ color: TONE_HEX[s.verdict.tone] }}>
          {t.nextAction}
        </div>
        <div className="mt-1 text-[15px] font-semibold text-ink">{v.headline}</div>
        <div className="mt-1 text-[13px] text-dim">{t.ownerLine(s.trigger.owner)}</div>
      </div>
      <button onClick={onOpen} className="num mt-4 text-[12px] font-semibold text-mint hover:text-mint-light">
        {t.openChecklist}
      </button>
    </aside>
  );
}

function MissingCard({ missing }: { missing: string[] }) {
  const { t } = useI18n();
  return (
    <div className="rounded-[18px] border border-line bg-surface-2 p-6">
      <Badge tone="dim">INSUFFICIENT_DATA</Badge>
      <p className="mt-3 text-[14px] text-soft">{t.missingIntro}</p>
      <ul className="mt-2 list-disc pl-5 text-[13px] text-dim" lang="en">
        {missing.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
    </div>
  );
}
