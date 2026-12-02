import { z } from "zod";
import { body, handler } from "@/lib/server/http";
import { audit, getAgent, getPortfolio, refreshExpiry } from "@/lib/server/repo";
import { getStore } from "@/lib/server/store";
import { checkAllocation } from "@/lib/engine/risk";
import { computeDrift } from "@/lib/engine/portfolio";
import { HttpError } from "@/lib/server/repo";
import { mandateHash } from "@/lib/mandate";
import type { PortfolioSnapshot, Proposal, ResearchReport, RiskAlert } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = handler<{ id: string }>(async ({ principal, params }) => {
  const agent = await getAgent(principal, params.id);
  const store = getStore();
  const [{ portfolio, quotes, chain }, alerts, proposals, snapshots, reports] = await Promise.all([
    getPortfolio(principal, agent),
    store.list<RiskAlert>("risk_alerts", { ownerId: principal.ownerId, agentId: agent.id }, 50),
    store.list<Proposal>("rebalancing_proposals", { ownerId: principal.ownerId, agentId: agent.id }, 50),
    store.list<PortfolioSnapshot>("portfolio_snapshots", { ownerId: principal.ownerId, agentId: agent.id }, 400),
    store.list<ResearchReport>("research_reports", { ownerId: principal.ownerId, agentId: agent.id }, 1),
  ]);
  await refreshExpiry(principal, proposals);
  return {
    agent,
    portfolio,
    drift: computeDrift(portfolio),
    quotes,
    chain: chain ?? null,
    alerts: alerts.filter((a) => !a.resolved),
    proposals,
    snapshots: snapshots.reverse(),
    latestReport: reports[0] ?? null,
  };
});

const Patch = z.union([
  z.object({ status: z.enum(["active", "paused"]) }),
  z.object({ targetAllocations: z.record(z.string(), z.number().min(0).max(100)), reportId: z.string().optional() }),
  z.object({ resolveAlert: z.string() }),
]);

export const PATCH = handler<{ id: string }>(async ({ req, principal, params }) => {
  const agent = await getAgent(principal, params.id);
  const input = await body(req, Patch);
  const store = getStore();
  const origin = agent.mode === "demo" ? "simulated" : "api";
  if ("resolveAlert" in input) {
    const alert = await store.get<RiskAlert>("risk_alerts", input.resolveAlert, principal.ownerId);
    if (!alert || alert.agentId !== agent.id) throw new HttpError(404, "Alert not found");
    await store.update("risk_alerts", { ...alert, resolved: true });
    await audit(principal, { agentId: agent.id, actor: "owner", type: "alert.resolved", message: `Owner dismissed alert: ${alert.message}`, origin });
    return { ok: true };
  }
  if ("status" in input) {
    agent.status = input.status;
    await audit(principal, { agentId: agent.id, actor: "owner", type: `agent.${input.status}`, message: `Agent ${input.status === "paused" ? "paused — no new proposals" : "resumed"}.`, origin });
  } else {
    const targets = Object.fromEntries(Object.entries(input.targetAllocations).filter(([, w]) => w > 0));
    const fails = checkAllocation(targets, agent.mandate, agent.risk).filter((c) => c.status === "fail");
    if (fails.length) throw new HttpError(400, fails.map((f) => `${f.label}: ${f.detail}`).join("; "));
    agent.treasury.targetAllocations = targets;
    agent.mandateHash = mandateHash({ name: agent.name, objective: agent.objective, mandate: agent.mandate, targetAllocations: targets, risk: agent.risk });
    await audit(principal, { agentId: agent.id, actor: "owner", type: "strategy.adopted", message: `Owner adopted a new target allocation${input.reportId ? " from a research report" : ""}. New mandate hash ${agent.mandateHash.slice(0, 10)}…`, origin, data: { targets } });
  }
  agent.updatedAt = new Date().toISOString();
  await store.update("agents", agent);
  return { agent };
});
