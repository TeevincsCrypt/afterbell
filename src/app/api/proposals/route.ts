import { handler } from "@/lib/server/http";
import { listAgents, refreshExpiry } from "@/lib/server/repo";
import { getStore } from "@/lib/server/store";
import type { Proposal } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = handler(async ({ principal }) => {
  const store = getStore();
  const [agents, proposals] = await Promise.all([listAgents(principal), store.list<Proposal>("rebalancing_proposals", { ownerId: principal.ownerId }, 200)]);
  await refreshExpiry(principal, proposals);
  const byId = Object.fromEntries(agents.map((a) => [a.id, { id: a.id, name: a.name, avatar: a.avatar, mode: a.mode, onchain: a.treasury.onchain }]));
  return { proposals: proposals.map((p) => ({ ...p, agent: byId[p.agentId] ?? null })) };
});
