import "server-only";
import crypto from "node:crypto";
import { getStore } from "./store";
import type { Principal } from "./session";
import { getQuotesFor } from "../market/service";
import { buildPortfolio, type HoldingsInput } from "../engine/portfolio";
import { readTreasury } from "../onchain/server";
import type {
  Actor,
  Agent,
  AssetQuote,
  AuditEvent,
  DataOrigin,
  PortfolioSnapshot,
  PortfolioView,
  Proposal,
  RiskAlert,
  SimulatedHoldings,
} from "../types";

export const newId = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function audit(
  p: Principal,
  e: { agentId?: string; actor: Actor; type: string; message: string; origin: DataOrigin; txHash?: string; chainId?: number; data?: Record<string, unknown> },
) {
  const ev: AuditEvent = { id: newId(), ownerId: p.ownerId, createdAt: nowIso(), ...e };
  await getStore().insert("audit_logs", ev);
  return ev;
}

export async function getAgent(p: Principal, id: string): Promise<Agent> {
  const a = await getStore().get<Agent>("agents", id, p.ownerId);
  if (!a) throw new HttpError(404, "Agent not found");
  return a;
}

export async function listAgents(p: Principal): Promise<Agent[]> {
  return getStore().list<Agent>("agents", { ownerId: p.ownerId });
}

/** Holdings: simulated for demo agents, read from chain for deployed live agents, empty otherwise. */
export async function getHoldings(p: Principal, agent: Agent): Promise<{ holdings: HoldingsInput; notes: string[]; chain?: Awaited<ReturnType<typeof readTreasury>> }> {
  if (agent.mode === "demo") {
    const h = await getStore().get<SimulatedHoldings>("simulated_holdings", agent.id, p.ownerId);
    return {
      holdings: { cashUsd: h?.cashUsd ?? 0, quantities: h?.quantities ?? {}, balanceOrigin: "simulated", cashOrigin: "simulated" },
      notes: ["Demo workspace: balances and prices are simulated. No real assets are held."],
    };
  }
  const chain = await readTreasury(agent);
  if (!chain) {
    return {
      holdings: { cashUsd: 0, quantities: {}, balanceOrigin: "unavailable", cashOrigin: "unavailable" },
      notes: ["Onchain treasury not deployed yet — no balances to read."],
    };
  }
  const notes: string[] = [];
  if (chain.error) notes.push(`Could not read treasury: ${chain.error}`);
  return {
    holdings: { cashUsd: chain.cashUsd, quantities: chain.quantities, balanceOrigin: chain.error ? "unavailable" : "onchain", cashOrigin: chain.error ? "unavailable" : "onchain" },
    notes,
    chain,
  };
}

export async function getPortfolio(p: Principal, agent: Agent, quotes?: AssetQuote[]): Promise<{ portfolio: PortfolioView; quotes: AssetQuote[]; chain?: Awaited<ReturnType<typeof readTreasury>> }> {
  const symbols = Object.keys(agent.treasury.targetAllocations);
  const q = quotes ?? (await getQuotesFor(agent.mode, symbols));
  const { holdings, notes, chain } = await getHoldings(p, agent);
  const portfolio = buildPortfolio(agent.id, holdings, q, agent.treasury.targetAllocations, notes);
  if (agent.mode === "live" && q.some((x) => x.token.isTestnetMock && (holdings.quantities[x.symbol] ?? 0) > 0)) {
    portfolio.notes.push("Testnet tokens are valued at the underlying stock's reference price for illustration only; they have no real value.");
  }
  await maybeSnapshot(p, agent, portfolio);
  return { portfolio, quotes: q, chain };
}

/** Record at most one snapshot per hour, only when the value is fully known. History is never back-filled. */
async function maybeSnapshot(p: Principal, agent: Agent, portfolio: PortfolioView) {
  if (portfolio.totalValueUsd == null || portfolio.origin === "unavailable") return;
  const store = getStore();
  const last = (await store.list<PortfolioSnapshot>("portfolio_snapshots", { ownerId: p.ownerId, agentId: agent.id }, 1))[0];
  if (last && Date.now() - Date.parse(last.createdAt) < 3600_000) return;
  await store.insert<PortfolioSnapshot>("portfolio_snapshots", {
    id: newId(),
    ownerId: p.ownerId,
    agentId: agent.id,
    createdAt: nowIso(),
    totalValueUsd: portfolio.totalValueUsd,
    cashUsd: portfolio.cashUsd,
    weights: Object.fromEntries(portfolio.positions.map((x) => [x.symbol, x.weightPct ?? 0])),
    origin: portfolio.origin,
  });
}

export async function drawdownPct(p: Principal, agentId: string, current: number | null): Promise<number | null> {
  if (current == null) return null;
  const snaps = await getStore().list<PortfolioSnapshot>("portfolio_snapshots", { ownerId: p.ownerId, agentId }, 500);
  const peak = Math.max(current, ...snaps.map((s) => s.totalValueUsd));
  return peak > 0 ? ((peak - current) / peak) * 100 : 0;
}

export async function raiseAlert(p: Principal, a: Omit<RiskAlert, "id" | "ownerId" | "createdAt" | "resolved">) {
  const store = getStore();
  const open = (await store.list<RiskAlert>("risk_alerts", { ownerId: p.ownerId, agentId: a.agentId }, 50)).find(
    (x) => !x.resolved && x.type === a.type && x.message === a.message,
  );
  if (open) return open;
  const alert: RiskAlert = { id: newId(), ownerId: p.ownerId, createdAt: nowIso(), resolved: false, ...a };
  await store.insert("risk_alerts", alert);
  return alert;
}

/** Mark proposals past expiry as expired (lazy expiry on read). */
export async function refreshExpiry(p: Principal, proposals: Proposal[]): Promise<Proposal[]> {
  const store = getStore();
  const now = Date.now();
  for (const pr of proposals) {
    if ((pr.status === "pending" || pr.status === "awaiting_execution") && Date.parse(pr.expiresAt) < now) {
      pr.status = "expired";
      await store.update("rebalancing_proposals", pr);
      await audit(p, { agentId: pr.agentId, actor: "system", type: "proposal.expired", message: `Proposal "${pr.title}" expired without execution.`, origin: pr.origin });
    }
  }
  return proposals;
}
