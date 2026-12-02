import { body, handler } from "@/lib/server/http";
import { CreateAgentSchema } from "@/lib/schemas";
import { audit, listAgents, newId, nowIso } from "@/lib/server/repo";
import { getStore } from "@/lib/server/store";
import { mandateHash } from "@/lib/mandate";
import { checkAllocation } from "@/lib/engine/risk";
import { HttpError } from "@/lib/server/repo";
import type { Agent, SimulatedHoldings } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = handler(async ({ principal }) => ({ agents: await listAgents(principal) }));

export const POST = handler(async ({ req, principal }) => {
  const raw = await body(req, CreateAgentSchema);
  const input = { ...raw, description: raw.description ?? "", mandate: { ...raw.mandate, notes: raw.mandate.notes ?? "" } };
  const targets = Object.fromEntries(Object.entries(input.treasury.targetAllocations).filter(([, w]) => w > 0));
  const sectorCheck = checkAllocation(targets, input.mandate, input.risk).find((c) => c.id === "max_sector");
  if (sectorCheck?.status === "fail") throw new HttpError(400, `Sector limit violated: ${sectorCheck.detail}`);

  const now = nowIso();
  const agent: Agent = {
    id: newId(),
    ownerId: principal.ownerId,
    mode: principal.mode,
    name: input.name,
    avatar: input.avatar,
    description: input.description,
    objective: input.objective,
    mandate: input.mandate,
    treasury: {
      chainId: input.treasury.chainId,
      denomination: "USDC",
      initialFundingUsd: input.treasury.initialFundingUsd,
      targetAllocations: targets,
      onchain: { status: "not_deployed" },
    },
    risk: { ...input.risk, requireHumanApproval: true },
    status: "active",
    mandateHash: mandateHash({ name: input.name, objective: input.objective, mandate: input.mandate, targetAllocations: targets, risk: { ...input.risk, requireHumanApproval: true } }),
    createdAt: now,
    updatedAt: now,
  };
  const store = getStore();
  await store.insert("agents", agent);
  const origin = principal.mode === "demo" ? "simulated" : "api";
  if (principal.mode === "demo") {
    // Demo agents get a simulated cash treasury equal to the planned funding (clearly labelled).
    const h: SimulatedHoldings = { id: agent.id, ownerId: principal.ownerId, agentId: agent.id, createdAt: now, cashUsd: input.treasury.initialFundingUsd, quantities: {} };
    await store.insert("simulated_holdings", h);
  }
  await audit(principal, { agentId: agent.id, actor: "owner", type: "agent.created", message: `Agent "${agent.name}" created. Mandate hash ${agent.mandateHash.slice(0, 10)}…`, origin });
  return { agent };
});
