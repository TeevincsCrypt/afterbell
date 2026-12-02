import { handler } from "@/lib/server/http";
import { getAgent, getPortfolio, HttpError, refreshExpiry } from "@/lib/server/repo";
import { getStore } from "@/lib/server/store";
import { buildExecutionRoute } from "@/lib/onchain/actions";
import { approvalMessage } from "@/lib/server/verify";
import type { Proposal, ResearchReport } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = handler<{ id: string }>(async ({ principal, params }) => {
  const store = getStore();
  const proposal = await store.get<Proposal>("rebalancing_proposals", params.id, principal.ownerId);
  if (!proposal) throw new HttpError(404, "Proposal not found");
  await refreshExpiry(principal, [proposal]);
  const agent = await getAgent(principal, proposal.agentId);
  const [{ portfolio }, reports] = await Promise.all([
    getPortfolio(principal, agent),
    store.list<ResearchReport>("research_reports", { ownerId: principal.ownerId, agentId: agent.id }, 1),
  ]);
  const route =
    proposal.status === "pending" ? await buildExecutionRoute(agent, proposal) : { available: Boolean(proposal.execution.actions), reason: proposal.execution.note ?? proposal.execution.route };
  return {
    proposal,
    agent,
    portfolio,
    report: reports[0] ?? null,
    route,
    messages: { approve: approvalMessage("approve", proposal), reject: approvalMessage("reject", proposal) },
  };
});
