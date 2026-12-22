// Two-language UI layer (English / German) for the app shell and the explainer.
// Workspace content (engine, pathway and signpost names, assumptions, checklists) is user data
// and is shown as entered. Status codes (FIRED, BLOCKED, LEAD_TIME_WARNING) stay as codes so
// they match the cockpit, the ledger and the API.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { money as moneyEn, quarterLabel } from "../engine/format";

export type Lang = "en" | "de";
const KEY = "kairos.lang";

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "en" || saved === "de") return saved;
  } catch {
    /* storage unavailable */
  }
  return typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("de") ? "de" : "en";
}

// ---------------------------------------------------------------- locale-aware formatting

export function makeFmt(lang: Lang) {
  const loc = lang === "de" ? "de-DE" : "en-US";
  const num = (v: number | null | undefined, digits = 1) => {
    if (v === null || v === undefined) return "—";
    if (v === Infinity) return "∞";
    if (!Number.isFinite(v)) return "—";
    return v.toLocaleString(loc, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
  };
  const pct = (v: number | null | undefined, digits = 1) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return "—";
    const s = (v * 100).toLocaleString(loc, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    return lang === "de" ? `${s}\u00a0%` : `${s}%`; // German: non-breaking space before %
  };
  const money = (v: number | null | undefined, currency = "USD") => {
    const s = moneyEn(v, currency);
    return lang === "de" ? s.replace(/(\d)\.(\d)/, "$1,$2").replace(/k$/, "\u00a0Tsd.").replace(/M$/, "\u00a0Mio.").replace(/B$/, "\u00a0Mrd.") : s;
  };
  const quarter = (asOf: string, q: number) => quarterLabel(asOf, q);
  return { num, pct, money, quarter };
}
export type Fmt = ReturnType<typeof makeFmt>;

// ---------------------------------------------------------------- dictionary

const en = {
  langName: "English",
  langToggle: "Language",
  // shell
  nav: {
    explainer: "How KAIROS works",
    overview: "Cockpit",
    baseline: "Baseline & Assumptions",
    tipping: "Tipping Points & Lead Time",
    pathways: "Pathways Metro Map",
    lockin: "Lock-In Auditor",
    signposts: "Signposts & Triggers",
    stress: "Stress Test & Values",
    governance: "Red Team & Ledger",
  },
  navLabel: "Modules",
  tagline: "Strategic stress test",
  workspace: "Workspace",
  blankCompany: "+ Blank company",
  demoCopy: "+ Demo copy",
  actingAs: "Acting as · logged on every change",
  fired: (n: number) => `${n} fired`,
  armed: (n: number) => `${n} armed`,
  leadTime: (n: number) => `${n} lead-time`,
  lockIn: "Lock-in",
  lockInRest: " simulation",
  lockInTitle: "Disable transfer stations blocked by active contracts and skill gaps",
  saving: "saving…",
  unsaved: "unsaved",
  rejected: "rejected",
  saved: "saved",
  demoNote: "Online demo. Fictional data; changes reset when you reload.",
  openNav: "Open navigation",
  asOf: "AS OF",
  horizon: (q: number) => `${q}Q HORIZON`,
  loading: "Loading workspace…",
  cannotReach: (m: string) => `Cannot reach API: ${m}. Is the server running (npm run dev)?`,
  newDemo: "New demo workspace created",
  // rationale modal
  rationaleTitle: "Governed change — rationale required",
  rationaleIntro: "These fields encode leadership risk tolerance, value weights, trigger thresholds or the active pathway. The change is logged immutably with your name, a timestamp and this rationale.",
  field: "Field",
  before: "Before",
  after: "After",
  rationalePlaceholder: "Why is this change justified? (min 5 characters)",
  discard: "Discard change",
  logApply: "Log & apply",
  // explainer: hero
  heroLabel: "Strategic stress test",
  heroMain: "Know when your strategy tips",
  heroMuted: "and switch while you still can",
  heroLead: "KAIROS finds the number your plan depends on, watches the signals that move it, and shows how much time is left before switching stops being possible.",
  heroDetail: "Every figure is computed by deterministic code from your workspace. The AI red team only critiques, and it has to cite the evidence.",
  playExplainer: "▶ Play the 60-second explainer",
  openCockpit: "Open the cockpit",
  // explainer: section
  howLabel: "How it works",
  howTitle: "One decision, from the first signal to the pre-committed switch",
  howIntro: "Five chapters follow one trigger through the platform. Change the scenario under the player: the projection, the metro map and the verdict all recompute from the same state.",
  dataset: "DATASET",
  chapters: ["Objective", "Signal", "Scenario", "Consequence", "Action"],
  chaptersNav: "Chapters",
  chapterAria: (i: number, label: string, at: string) => `Chapter ${i}: ${label}, starts at ${at}`,
  explainerRegion: "Interactive explainer",
  play: "Play",
  pause: "Pause",
  restart: "↺ Restart",
  restartAria: "Restart",
  timeline: "Timeline",
  timelineValue: (t: string, d: string, i: number, label: string) => `${t} of ${d}, chapter ${i}: ${label}`,
  speed: "Speed",
  speedAria: "Playback speed",
  scenarioLabel: "Scenario · assumption",
  decayOf: (name: string) => `Decay of ${name}`,
  decayGroup: "Decay scenario",
  scenarios: ["Slower ×0.5", "Observed", "Faster ×1.5"],
  assumeDone: (ids: string, station: string) => `Assume ${ids} done (unblocks ${station})`,
  reopeningActions: "reopening actions",
  driftLine: (obs: string, used: string) => `OBSERVED DRIFT ${obs}/MO · USED ${used}/MO`,
  // explainer: notes and scenes
  exitLabel: (id: string) => `Exit ${id}`,
  tippingPoint: "TIPPING POINT",
  notViable: "not viable",
  today: "TODAY",
  headroom: "HEADROOM",
  leadingSignpost: "LEADING SIGNPOST",
  triggerInRow: (n: number) => `${n} IN A ROW`,
  trigger: "TRIGGER",
  tippingZero: "TIPPING POINT (0% HEADROOM)",
  now: "NOW",
  tipsM: (m: string) => `TIPS M${m}`,
  buildMo: (n: number) => `BUILD ${n} MO`,
  ponrPassed: (m: string) => `PONR PASSED ${m} MO AGO`,
  startBy: (m: string) => `START BY M${m}`,
  months: "MONTHS →",
  tipsQ: (q: string) => `TIPS ${q}`,
  by: "BY",
  preTrigger: (id: string) => `Pre-committed trigger ${id}`,
  budget: "Budget",
  owner: "Owner",
  exit: "Exit",
  status: "Status",
  verdictLabel: "Verdict",
  openLab: "Open in tipping-point lab →",
  metroMap: "Metro map",
  triggerChecklist: "Trigger checklist",
  labNote: "The labs open on the live workspace with observed drift. Explainer scenarios never change your data.",
  // decision card
  currentDecision: "Current decision",
  demoFocus: "Demo data · decision in focus",
  focus: "Decision in focus",
  signal: "Signal",
  tippingRow: "Tipping point",
  ponrRow: "Point of no return",
  inMonths: (m: string) => `in ${m} months`,
  beyondHorizon: "beyond horizon",
  passed: "passed",
  lineTips: (q: string) => `line tips ${q}`,
  nextAction: "Next action",
  ownerLine: (o: string) => `Owner · ${o}`,
  openChecklist: "OPEN TRIGGER CHECKLIST →",
  vs: "vs",
  // missing
  missingIntro: "The explainer follows one trigger through the platform. This workspace still needs:",
};

type Dict = typeof en;

const de: Dict = {
  langName: "Deutsch",
  langToggle: "Sprache",
  nav: {
    explainer: "So funktioniert KAIROS",
    overview: "Cockpit",
    baseline: "Basis & Annahmen",
    tipping: "Kipppunkte & Vorlaufzeit",
    pathways: "Pfad-Netzplan",
    lockin: "Lock-in-Prüfung",
    signposts: "Signale & Trigger",
    stress: "Stresstest & Werte",
    governance: "Red Team & Protokoll",
  },
  navLabel: "Module",
  tagline: "Strategischer Stresstest",
  workspace: "Arbeitsbereich",
  blankCompany: "+ Leeres Unternehmen",
  demoCopy: "+ Demo-Kopie",
  actingAs: "Handelnd als · bei jeder Änderung protokolliert",
  fired: (n) => `${n} ausgelöst`,
  armed: (n) => `${n} scharf`,
  leadTime: (n) => `${n} Vorlaufzeit`,
  lockIn: "Lock-in",
  lockInRest: "-Simulation",
  lockInTitle: "Umstiegspunkte deaktivieren, die durch laufende Verträge und Kompetenzlücken blockiert sind",
  saving: "speichert…",
  unsaved: "ungespeichert",
  rejected: "abgelehnt",
  saved: "gespeichert",
  demoNote: "Online-Demo. Fiktive Daten; Änderungen gehen beim Neuladen verloren.",
  openNav: "Navigation öffnen",
  asOf: "STAND",
  horizon: (q) => `${q}Q HORIZONT`,
  loading: "Arbeitsbereich wird geladen…",
  cannotReach: (m) => `API nicht erreichbar: ${m}. Läuft der Server (npm run dev)?`,
  newDemo: "Neuer Demo-Arbeitsbereich angelegt",
  rationaleTitle: "Gesteuerte Änderung – Begründung erforderlich",
  rationaleIntro: "Diese Felder legen die Risikotoleranz der Führung, Wertgewichte, Trigger-Schwellen oder den aktiven Pfad fest. Die Änderung wird unveränderlich mit Ihrem Namen, einem Zeitstempel und dieser Begründung protokolliert.",
  field: "Feld",
  before: "Vorher",
  after: "Nachher",
  rationalePlaceholder: "Warum ist diese Änderung gerechtfertigt? (mind. 5 Zeichen)",
  discard: "Änderung verwerfen",
  logApply: "Protokollieren & anwenden",
  heroLabel: "Strategischer Stresstest",
  heroMain: "Erkennen, wann Ihre Strategie kippt",
  heroMuted: "und umsteigen, solange es noch geht",
  heroLead: "KAIROS findet die Kennzahl, an der Ihr Plan hängt, beobachtet die Signale, die sie bewegen, und zeigt, wie viel Zeit bleibt, bevor ein Umstieg nicht mehr möglich ist.",
  heroDetail: "Jede Zahl wird von deterministischem Code aus Ihrem Arbeitsbereich berechnet. Das KI-Red-Team übt nur Kritik und muss seine Belege zitieren.",
  playExplainer: "▶ 60-Sekunden-Erklärung abspielen",
  openCockpit: "Cockpit öffnen",
  howLabel: "So funktioniert es",
  howTitle: "Eine Entscheidung, vom ersten Signal bis zum vorab vereinbarten Umstieg",
  howIntro: "Fünf Kapitel verfolgen einen Trigger durch die Plattform. Ändern Sie das Szenario unter dem Player: Projektion, Netzplan und Urteil werden aus demselben Zustand neu berechnet.",
  dataset: "DATENSATZ",
  chapters: ["Ziel", "Signal", "Szenario", "Folge", "Handlung"],
  chaptersNav: "Kapitel",
  chapterAria: (i, label, at) => `Kapitel ${i}: ${label}, beginnt bei ${at}`,
  explainerRegion: "Interaktive Erklärung",
  play: "Abspielen",
  pause: "Pause",
  restart: "↺ Neu starten",
  restartAria: "Neu starten",
  timeline: "Zeitleiste",
  timelineValue: (t, d, i, label) => `${t} von ${d}, Kapitel ${i}: ${label}`,
  speed: "Tempo",
  speedAria: "Wiedergabetempo",
  scenarioLabel: "Szenario · Annahme",
  decayOf: (name) => `Rückgang von „${name}“`,
  decayGroup: "Rückgangsszenario",
  scenarios: ["Langsamer ×0,5", "Beobachtet", "Schneller ×1,5"],
  assumeDone: (ids, station) => `Annehmen: ${ids} erledigt (gibt ${station} frei)`,
  reopeningActions: "Öffnungsmaßnahmen",
  driftLine: (obs, used) => `BEOBACHTETE DRIFT ${obs}/MON · VERWENDET ${used}/MON`,
  exitLabel: (id) => `Ausstieg ${id}`,
  tippingPoint: "KIPPPUNKT",
  notViable: "nicht tragfähig",
  today: "HEUTE",
  headroom: "SPIELRAUM",
  leadingSignpost: "FRÜHINDIKATOR",
  triggerInRow: (n) => `${n}× IN FOLGE`,
  trigger: "TRIGGER",
  tippingZero: "KIPPPUNKT (0 % SPIELRAUM)",
  now: "JETZT",
  tipsM: (m) => `KIPPT M${m}`,
  buildMo: (n) => `AUFBAU ${n} MON`,
  ponrPassed: (m) => `PONR VOR ${m} MON ÜBERSCHRITTEN`,
  startBy: (m) => `START BIS M${m}`,
  months: "MONATE →",
  tipsQ: (q) => `KIPPT ${q}`,
  by: "DURCH",
  preTrigger: (id) => `Vorab vereinbarter Trigger ${id}`,
  budget: "Budget",
  owner: "Verantwortlich",
  exit: "Ausstieg",
  status: "Status",
  verdictLabel: "Urteil",
  openLab: "Im Kipppunkt-Labor öffnen →",
  metroMap: "Netzplan",
  triggerChecklist: "Trigger-Checkliste",
  labNote: "Die Labore öffnen den echten Arbeitsbereich mit der beobachteten Drift. Szenarien der Erklärung ändern Ihre Daten nie.",
  currentDecision: "Aktuelle Entscheidung",
  demoFocus: "Demodaten · Entscheidung im Fokus",
  focus: "Entscheidung im Fokus",
  signal: "Signal",
  tippingRow: "Kipppunkt",
  ponrRow: "Point of No Return",
  inMonths: (m) => `in ${m} Monaten`,
  beyondHorizon: "jenseits des Horizonts",
  passed: "überschritten",
  lineTips: (q) => `Linie kippt ${q}`,
  nextAction: "Nächster Schritt",
  ownerLine: (o) => `Verantwortlich · ${o}`,
  openChecklist: "TRIGGER-CHECKLISTE ÖFFNEN →",
  vs: "vs.",
  missingIntro: "Die Erklärung verfolgt einen Trigger durch die Plattform. Diesem Arbeitsbereich fehlt noch:",
};

const DICTS: Record<Lang, Dict> = { en, de };

// ---------------------------------------------------------------- context

interface I18n {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: Dict;
  fmt: Fmt;
}
const Ctx = createContext<I18n | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(KEY, lang);
    } catch {
      /* ignore */
    }
  }, [lang]);
  const value = useMemo(() => ({ lang, setLang: setLangState, t: DICTS[lang], fmt: makeFmt(lang) }), [lang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const c = useContext(Ctx);
  if (!c) throw new Error("useI18n outside LangProvider");
  return c;
}

/** EN | DE segmented toggle for the header. */
export function LangToggle() {
  const { lang, setLang, t } = useI18n();
  return (
    <div role="group" aria-label={`${t.langToggle} / ${lang === "de" ? "Language" : "Sprache"}`} className="flex overflow-hidden rounded-lg border border-line-strong">
      {(["en", "de"] as const).map((l) => (
        <button
          key={l}
          lang={l}
          aria-pressed={lang === l}
          title={DICTS[l].langName}
          onClick={() => setLang(l)}
          className={`num px-2.5 py-1 text-[11px] font-bold tracking-[0.08em] uppercase transition ${lang === l ? "bg-mint text-bg" : "text-dim hover:text-ink"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
