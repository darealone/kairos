# KAIROS

**Strategic stress test.** KAIROS is Greek for the decisive moment to act. It is a local-first cockpit for challenging operating assumptions before the market does. It calculates hard breaking points, maps adaptive pathways (a metro map in the style of Haasnoot's Dynamic Adaptive Policy Pathways, DAPP), monitors leading signposts, and enforces pre-committed pivots.

**Design:** Aether Hive web style guide: base `#012028`, Manrope for reading, JetBrains Mono for labels and data, mint for actions and passes, amber for review, coral for breaches. Fonts are bundled, so the app runs offline.

**Stack:** React 19 + Vite + TypeScript + Tailwind v4 (UI) · Express 5 + Node built-in SQLite (`node:sqlite`) (API/persistence) · Anthropic Claude API (red-team only) · Vitest.

**Live demo:** https://darealone.github.io/kairos/ runs entirely in the browser with fictional data. Changes reset on reload; the AI red team and webhook need the local version.

## Run it

Requires Node ≥ 22.13 (for built-in `node:sqlite`).

```bash
npm install
cp .env.example .env        # optional: add ANTHROPIC_API_KEY to enable AI red-teaming
npm test                    # 60 unit + integration tests
npm run dev                 # API on :8787, UI on http://localhost:5173
```

Production: `npm run build && npm start` (serves `dist/` from the API on `:8787`).
Static demo: `npm run build:demo` writes `dist-demo/`, with SQLite swapped for an in-memory store (`src/client/demo/`). Pushes to `main` publish it to GitHub Pages.
Reset the demo workspace: `npm run seed:reset`. The ledger and snapshots are append-only, so a reset keeps them.

On first start the database (`./data/dapp.sqlite`) is seeded with **Northwind Analytics (demo)**, a fictional mid-market B2B SaaS company. It has 4 revenue engines, 7 assumptions, 3 lead-time scenarios, 4 pathways, 5 transfer stations, 4 lock-ins, 8 signposts with 10 months of readings, 3 trigger rules (one fired, one armed), 5 correlated uncertainty factors and 2 dissent entries. Use **+ Blank company** for the setup wizard, or import a workspace JSON.

## Interactive explainer

**How KAIROS works** is the first item in the nav. It opens with a hero and a live decision card, then a 60-second player in five chapters: objective, signal, scenario, consequence and action. The player follows one trigger through the platform. In the demo that is T-CTD, from organic click-to-demo decay to the blocked ST-1 exit. It has play/pause, restart, a scrubbable timeline, clickable chapters, speed control and keyboard shortcuts (space, ←/→). With reduced motion on, every scene shows complete.

Every value comes from `src/engine/story.ts`, which reuses the cockpit's engine functions. The scenario controls (decay ×0.5 / observed / ×1.5, and "assume the reopening actions are done") are applied to a cloned workspace. The projection, metro map and verdict recompute from the same state, and your data is never changed. A workspace that lacks the pieces gets an `INSUFFICIENT_DATA` list instead of a story.

## Languages

The EN/DE toggle in the header switches the app shell and the explainer between English and German (`src/client/i18n.tsx`). The choice is kept in `localStorage` (`kairos.lang`); the default follows the browser language. Numbers, percentages and money use the locale's format. Workspace content (names, assumptions, notes) and status codes stay as entered. The module views are English for now.

## Architecture laws, and how they are enforced

| Law | Enforcement |
|---|---|
| Math ≠ language | All economics, ATP, PONR, sensitivity, lock-in scores, trigger evaluation, Monte Carlo and value scoring live in `src/engine/` as pure functions. The LLM receives pre-computed numbers and is told not to do arithmetic. |
| Evidence-bound AI | Claude returns schema-constrained JSON (`messages.parse` + Zod). Every item must cite workspace IDs. Items with no valid IDs are **rejected server-side**, unknown IDs are stripped, and missing data is reported as `INSUFFICIENT_DATA`. |
| Human-in-the-loop | Changes to viability floors, value weights, the cash floor, trigger rules (threshold, operator, periods, hysteresis, budget, owner, enablement, create/delete) and the active pathway return `409 RATIONALE_REQUIRED` until a rationale is supplied. The change is then logged with actor, timestamp and before/after values. |
| Immutability | The `events` table (audit, trigger fires, checklist steps, dissent, AI runs) and the `snapshots` table have SQLite triggers that abort any UPDATE or DELETE. |

## Deterministic formulas (`src/engine/`)

- **Unit economics** (`economics.ts`): new customers = volume × conversion. CAC = spend ÷ new customers. GP/customer = revenue × gross margin. Payback = CAC ÷ GP. Lifetime L = (1 − (1−c)^H) ÷ c, with c = churn and H = horizon cap. LTV = GP × L. Cohort contribution = new customers × LTV − spend − fixed overhead. Contribution margin = cohort contribution ÷ cohort revenue.
- **Viability floors:** payback ≤ max, LTV:CAC ≥ min, contribution margin ≥ min.
- **Adaptation tipping point:** for each driver, holding the others fixed, bisection (200 iterations) finds the value where viability flips. Returns the threshold, the % move and the binding floor, or `BREACHED` / `NO_TIPPING_POINT_IN_RANGE` / `INSUFFICIENT_DATA`.
- **Point of no return:** months to ATP = ln(threshold ÷ current) ÷ ln(1 ∓ drift). PONR = months to ATP − build lead time. Drift is either simulated or estimated from a signpost by log-linear least squares. Status is `NOMINAL` / `LEAD_TIME_WARNING` (PONR ≤ buffer) / `PAST_PONR` / `BREACHED`.
- **Sensitivity:** each driver gets a 10/25/50% adverse shock, ranked by smallest move to ATP.
- **Lock-in exposure** (`lockin.ts`): score = 100 × (0.30·exit cost ÷ 10% of annual revenue + 0.25·switch lead ÷ 12 + 0.30·revenue dependency + 0.15·remaining months ÷ 36), each term clamped to 0–1. A completed option-reopening action halves the score. A lock-in blocks its stations while remaining months exceed the station's quarter × 3.
- **Pathways** (`pathways.ts`): a pathway's tipping quarter comes from its linked lead-time scenario. A station is `BLOCKED` (by a lock-in), `TOO_LATE` (the switch completes after the from-line tips) or `AVAILABLE`. Routes are enumerated depth-first. A dead end is a line that tips with no available exit.
- **Triggers** (`triggers.ts`): one reading per period (the latest recorded wins). A breach adds to the streak and moves the rule to `ARMED`, then to `FIRED` once the streak reaches N. A reading that clears the threshold by the hysteresis band resets the rule to `NOMINAL`. A reading in the dead band holds the state, which prevents flapping. `FIRED` stays latched until a human logs a reset.
- **Monte Carlo** (`stress.ts`): seeded mulberry32 RNG, a Gaussian copula built with Cholesky (non-positive-definite matrices are shrunk automatically), and triangular, uniform or normal marginals. The same random draws are reused across strategies. Each run is a monthly cohort simulation of every engine, plus corporate overhead, bets and switch costs. Adaptive strategies switch when the simulated driver crosses the station rule, then apply the new pathway's effects and factor exposures after the lead time. Outputs: survival probability, cash-trough percentiles and histogram, median cash path, year-1 EBITDA and switch rate.
- **Value shift** (`valueshift.ts`): each objective is min–max normalized across strategies. Score = Σ wᵢ·normᵢ ÷ Σ wᵢ, with ties broken by ID.

## Webhook ingestion

```bash
curl -X POST http://localhost:8787/api/ingest/demo-northwind \
  -H 'content-type: application/json' \
  -H 'x-dapp-token: demo-token-change-me' \
  -H 'x-dapp-source: n8n' \
  -d '{"readings":[{"signpostId":"SP-PAYBACK","period":"2026-12","value":10.6}]}'
```

The endpoint accepts a single object, an array, or `{readings: [...]}`. Triggers are evaluated on every ingest, and each firing writes exactly one immutable `trigger.fired` event with evidence, budget, transfer station, owner and checklist. Rotate the token from the Signposts view (the seeded demo token is public, so rotate it).

## API summary

`GET/POST /api/workspaces` · `GET/PUT /api/workspaces/:id` (PUT returns 409 when a governed change has no rationale) · `POST /api/workspaces/:id/readings` · `POST /api/ingest/:id` · `GET/POST /api/workspaces/:id/events` · `GET/POST /api/workspaces/:id/snapshots[/:sid]` · `GET /api/workspaces/:id/brief?format=md|json&lockin=0|1` · `POST /api/workspaces/:id/redteam` · `POST /api/workspaces/:id/extract-assumptions` · `GET /api/health`

## LLM notes

- The default model is `claude-opus-5-5`. Override it with `DAPP_LLM_MODEL`.
- Requests enable Anthropic's server-side refusal fallback (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`). If the model declines, the API retries on a fallback model instead of failing. To turn this off, remove those two fields in `src/server/llm.ts`.
- Without a key, the LLM endpoints return `503 LLM_NOT_CONFIGURED`. Every deterministic module still works.
