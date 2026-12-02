import "server-only";
import { getStore } from "../server/store";
import type { Principal } from "../server/session";
import { audit, newId } from "../server/repo";
import { mandateHash } from "../mandate";
import { simulatedQuotes } from "../market/demo";
import { runRebalanceCheck, runResearch } from "../engine/orchestrator";
import type { Agent, PortfolioSnapshot, RiskConfig, SimulatedHoldings } from "../types";

/**
 * Seeds the demo workspace for a demo session. Everything created here is labelled origin "simulated".
 * The research report and rebalancing proposal are produced by the real engine running on simulated data.
 */

interface DemoSpec {
  name: string;
  avatar: string;
  description: string;
  objective: string;
  mandateType: Agent["mandate"]["type"];
  targets: Record<string, number>;
  actualWeights: Record<string, number>;
  totalUsd: number;
  cashPct: number;
  risk: RiskConfig;
  ageDays: number;
}

const baseRisk: RiskConfig = {
  maxAssetAllocationPct: 35,
  maxSectorExposurePct: 40,
  maxDrawdownPct: 15,
  maxTradeUsd: 6_000,
  maxDailyUsd: 15_000,
  maxDataAgeHours: 24,
  driftThresholdPct: 5,
  autoPropose: true,
  requireHumanApproval: true,
};

const SPECS: DemoSpec[] = [
  {
    name: "AI Infrastructure Hunter",
    avatar: "cpu",
    description: "Tracks the companies building compute, chips and cloud capacity for AI.",
    objective: "Long-term exposure to AI infrastructure leaders with disciplined concentration limits.",
    mandateType: "ai_semis",
    targets: { NVDA: 30, MSFT: 25, GOOG: 25, AAPL: 20 },
    actualWeights: { NVDA: 40, MSFT: 23, GOOG: 22, AAPL: 15 },
    totalUsd: 50_000,
    cashPct: 0,
    risk: baseRisk,
    ageDays: 21,
  },
  {
    name: "Blue Chip Operator",
    avatar: "shield",
    description: "Diversified large-cap core holdings across sectors.",
    objective: "Stable large-cap exposure with sector diversification.",
    mandateType: "diversified_large_cap",
    targets: { AAPL: 20, MSFT: 20, JPM: 20, V: 20, AMZN: 20 },
    actualWeights: { AAPL: 21, MSFT: 19.5, JPM: 19, V: 20.5, AMZN: 18 },
    totalUsd: 24_000,
    cashPct: 2,
    risk: { ...baseRisk, maxAssetAllocationPct: 25, maxSectorExposurePct: 45, maxTradeUsd: 3_000, maxDailyUsd: 8_000 },
    ageDays: 9,
  },
];

export async function seedDemo(p: Principal) {
  const store = getStore();
  if ((await store.list<Agent>("agents", { ownerId: p.ownerId }, 1)).length > 0) return;

  for (const [idx, spec] of SPECS.entries()) {
    const symbols = Object.keys(spec.targets);
    const prices = Object.fromEntries(simulatedQuotes(symbols).map((q) => [q.symbol, q.reference.price!]));
    const created = new Date(Date.now() - spec.ageDays * 86_400_000).toISOString();
    const mandate = { type: spec.mandateType, universe: symbols, notes: "Demo mandate" };
    const agent: Agent = {
      id: newId(),
      ownerId: p.ownerId,
      mode: "demo",
      name: spec.name,
      avatar: spec.avatar,
      description: spec.description,
      objective: spec.objective,
      mandate,
      treasury: { chainId: 84532, denomination: "USDC", initialFundingUsd: spec.totalUsd, targetAllocations: spec.targets, onchain: { status: "not_deployed" } },
      risk: spec.risk,
      status: "active",
      mandateHash: mandateHash({ name: spec.name, objective: spec.objective, mandate, targetAllocations: spec.targets, risk: spec.risk }),
      createdAt: created,
      updatedAt: created,
    };
    await store.insert("agents", agent);

    const investable = spec.totalUsd * (1 - spec.cashPct / 100);
    const sumW = Object.values(spec.actualWeights).reduce((a, b) => a + b, 0);
    const quantities = Object.fromEntries(
      symbols.map((s) => [s, Math.round(((investable * spec.actualWeights[s]) / sumW / prices[s]) * 1e4) / 1e4]),
    );
    const holdings: SimulatedHoldings = { id: agent.id, ownerId: p.ownerId, agentId: agent.id, createdAt: created, cashUsd: spec.totalUsd * (spec.cashPct / 100), quantities };
    await store.insert("simulated_holdings", holdings);

    // Simulated value history (labelled simulated) ending near today's simulated value.
    for (let d = spec.ageDays; d >= 1; d--) {
      const wobble = 1 - 0.0045 * d + 0.012 * Math.sin(d * 1.7 + idx);
      const snap: PortfolioSnapshot = {
        id: newId(),
        ownerId: p.ownerId,
        agentId: agent.id,
        createdAt: new Date(Date.now() - d * 86_400_000).toISOString(),
        totalValueUsd: Math.round(spec.totalUsd * wobble * 100) / 100,
        cashUsd: holdings.cashUsd,
        weights: spec.actualWeights,
        origin: "simulated",
      };
      await store.insert("portfolio_snapshots", snap);
    }
    await audit(p, { agentId: agent.id, actor: "owner", type: "agent.created", message: `Demo agent "${agent.name}" created with a simulated treasury (no onchain deployment).`, origin: "simulated" });
    await audit(p, { agentId: agent.id, actor: "system", type: "treasury.funded", message: `Simulated treasury funded with $${spec.totalUsd.toLocaleString("en-US")} (demo funds, not real).`, origin: "simulated" });

    await runResearch(p, agent);
    await runRebalanceCheck(p, agent);
  }
}

export async function resetDemo(p: Principal) {
  await getStore().deleteOwner(p.ownerId);
  await seedDemo(p);
}
