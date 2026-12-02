import { handler } from "@/lib/server/http";
import { getPortfolio, listAgents, refreshExpiry } from "@/lib/server/repo";
import { getStore } from "@/lib/server/store";
import type { AuditEvent, PortfolioSnapshot, Proposal, RiskAlert } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = handler(async ({ principal }) => {
  const store = getStore();
  const agents = await listAgents(principal);
  const [portfolios, proposals, events, alerts, snapshots] = await Promise.all([
    Promise.all(agents.map(async (a) => ({ agent: a, ...(await getPortfolio(principal, a)) }))),
    store.list<Proposal>("rebalancing_proposals", { ownerId: principal.ownerId }, 200),
    store.list<AuditEvent>("audit_logs", { ownerId: principal.ownerId }, 40),
    store.list<RiskAlert>("risk_alerts", { ownerId: principal.ownerId }, 100),
    store.list<PortfolioSnapshot>("portfolio_snapshots", { ownerId: principal.ownerId }, 2000),
  ]);
  await refreshExpiry(principal, proposals);

  const exposure: Record<string, { valueUsd: number; origin: string }> = {};
  let total = 0;
  let unknown = false;
  let cash = 0;
  for (const { portfolio } of portfolios) {
    if (portfolio.totalValueUsd == null) unknown = true;
    total += portfolio.totalValueUsd ?? 0;
    cash += portfolio.cashUsd;
    for (const pos of portfolio.positions) {
      if (!pos.valueUsd) continue;
      exposure[pos.symbol] ??= { valueUsd: 0, origin: pos.balanceOrigin };
      exposure[pos.symbol].valueUsd += pos.valueUsd;
    }
  }
  // Aggregate history: sum each agent's snapshot per day (only days where every agent has a snapshot).
  const byDay = new Map<string, Map<string, number>>();
  for (const s of snapshots) {
    const day = s.createdAt.slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, new Map());
    byDay.get(day)!.set(s.agentId, s.totalValueUsd);
  }
  const history = [...byDay.entries()]
    .filter(([, m]) => m.size === agents.length && agents.length > 0)
    .map(([day, m]) => ({ day, totalValueUsd: Math.round([...m.values()].reduce((a, b) => a + b, 0) * 100) / 100 }))
    .sort((a, b) => a.day.localeCompare(b.day));

  return {
    mode: principal.mode,
    agents: portfolios.map(({ agent, portfolio }) => ({
      id: agent.id,
      name: agent.name,
      avatar: agent.avatar,
      status: agent.status,
      mandate: agent.mandate.type,
      onchain: agent.treasury.onchain,
      totalValueUsd: portfolio.totalValueUsd,
      origin: portfolio.origin,
      maxDriftPct: portfolio.positions.reduce((m, p) => Math.max(m, Math.abs((p.weightPct ?? 0) - p.targetPct)), 0),
    })),
    totals: { valueUsd: unknown ? null : Math.round(total * 100) / 100, cashUsd: Math.round(cash * 100) / 100, allocatedUsd: Math.round((total - cash) * 100) / 100 },
    exposure: Object.entries(exposure).map(([symbol, v]) => ({ symbol, ...v })).sort((a, b) => b.valueUsd - a.valueUsd),
    pendingApprovals: proposals.filter((p) => p.status === "pending").length,
    alerts: alerts.filter((a) => !a.resolved).slice(0, 10),
    events,
    history,
    historyOrigin: snapshots.some((s) => s.origin === "simulated") ? "simulated" : "onchain",
  };
});
