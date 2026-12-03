// DAPP metro-map analysis: tipping (sell-by) quarters, station feasibility, route enumeration,
// dead ends under lock-in simulation.
import { leadTimeAnalysis, type LeadTimeResult } from "./economics";
import { blockedStations } from "./lockin";
import type { Pathway, TransferStation, Workspace } from "./types";

export type StationStatus = "AVAILABLE" | "BLOCKED" | "TOO_LATE" | "OUT_OF_HORIZON";

export interface StationAnalysis {
  stationId: string;
  status: StationStatus;
  blockedBy: string[];
  /** Quarter by which the switch is complete (quarter + lead time). */
  completeQuarter: number;
}

export interface Route {
  pathwayIds: string[];
  stationIds: string[];
  outcome: "SURVIVES_HORIZON" | "DEAD_END";
  /** Quarter at which the route's final line tips (null if it survives the horizon). */
  terminalTippingQuarter: number | null;
  totalBudget: number;
}

export interface PathwayAnalysis {
  tippingQuarter: Record<string, number | null>;
  stations: Record<string, StationAnalysis>;
  routes: Route[];
  deadEndPathwayIds: string[];
  lockInSimulation: boolean;
}

export function resolveTippingQuarters(ws: Workspace, leadResults?: LeadTimeResult[]): Record<string, number | null> {
  const results = leadResults ?? computeLeadResults(ws);
  const out: Record<string, number | null> = {};
  for (const p of ws.pathways) {
    if (p.tippingFromLeadTimeId) {
      const r = results.find((x) => x.configId === p.tippingFromLeadTimeId);
      if (r && r.monthsToAtp !== null && Number.isFinite(r.monthsToAtp)) {
        const q = Math.floor(r.monthsToAtp / 3);
        out[p.id] = q < ws.horizonQuarters ? Math.max(0, q) : null;
        continue;
      }
      out[p.id] = p.tippingQuarter;
      continue;
    }
    out[p.id] = p.tippingQuarter !== null && p.tippingQuarter < ws.horizonQuarters ? p.tippingQuarter : null;
  }
  return out;
}

export function computeLeadResults(ws: Workspace): LeadTimeResult[] {
  return ws.leadTimes.flatMap((cfg) => {
    const e = ws.engines.find((x) => x.id === cfg.engineId);
    return e ? [leadTimeAnalysis(cfg, e, ws.floors, ws.readings, ws.horizonQuarters * 3)] : [];
  });
}

export function analyzePathways(ws: Workspace, lockInSimulation: boolean, leadResults?: LeadTimeResult[]): PathwayAnalysis {
  const tipping = resolveTippingQuarters(ws, leadResults);
  const blocks = lockInSimulation ? blockedStations(ws) : [];
  const stations: Record<string, StationAnalysis> = {};
  for (const s of ws.stations) {
    const completeQuarter = s.quarter + Math.ceil(s.switchingLeadMonths / 3);
    const fromTip = tipping[s.fromPathwayId];
    const block = blocks.find((b) => b.stationId === s.id);
    let status: StationStatus = "AVAILABLE";
    if (s.quarter >= ws.horizonQuarters) status = "OUT_OF_HORIZON";
    else if (block) status = "BLOCKED";
    else if (fromTip !== null && fromTip !== undefined && completeQuarter > fromTip) status = "TOO_LATE";
    stations[s.id] = { stationId: s.id, status, blockedBy: block?.blockedBy ?? [], completeQuarter };
  }

  const byId = new Map(ws.pathways.map((p) => [p.id, p]));
  const routes: Route[] = [];
  const primary = ws.pathways.find((p) => p.isPrimary) ?? ws.pathways[0];
  const walk = (line: Pathway, fromQuarter: number, pIds: string[], sIds: string[], budget: number) => {
    const tip = tipping[line.id];
    const exits = ws.stations.filter(
      (s: TransferStation) =>
        s.fromPathwayId === line.id &&
        s.quarter >= fromQuarter &&
        stations[s.id].status === "AVAILABLE" &&
        !pIds.includes(s.toPathwayId) &&
        byId.has(s.toPathwayId),
    );
    // Option A: stay on this line until the horizon / its tipping point.
    routes.push({
      pathwayIds: pIds,
      stationIds: sIds,
      outcome: tip === null || tip === undefined ? "SURVIVES_HORIZON" : "DEAD_END",
      terminalTippingQuarter: tip ?? null,
      totalBudget: budget,
    });
    for (const s of exits) {
      const next = byId.get(s.toPathwayId)!;
      walk(next, Math.max(s.quarter, next.startQuarter), [...pIds, next.id], [...sIds, s.id], budget + s.upfrontBudget);
    }
  };
  if (primary) walk(primary, primary.startQuarter, [primary.id], [], 0);

  const deadEndPathwayIds = ws.pathways
    .filter((p) => {
      const tip = tipping[p.id];
      if (tip === null || tip === undefined) return false;
      return !ws.stations.some((s) => s.fromPathwayId === p.id && stations[s.id].status === "AVAILABLE");
    })
    .map((p) => p.id);

  return { tippingQuarter: tipping, stations, routes, deadEndPathwayIds, lockInSimulation };
}
