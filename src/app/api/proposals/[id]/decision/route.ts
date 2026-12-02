import { z } from "zod";
import { body, handler } from "@/lib/server/http";
import { audit, getAgent, HttpError, newId, nowIso } from "@/lib/server/repo";
import { getStore } from "@/lib/server/store";
import { approvalMessage, verifyWalletSignature } from "@/lib/server/verify";
import { buildExecutionRoute } from "@/lib/onchain/actions";
import type { ApprovalRecord, Proposal, SimulatedHoldings } from "@/lib/types";

const Input = z.object({
  action: z.enum(["approve", "reject"]),
  note: z.string().trim().max(500).optional(),
  signature: z.string().regex(/^0x[0-9a-fA-F]+$/).optional(),
});

/**
 * Owner decision on a proposal.
 *  - Demo: approval runs a labelled simulation against simulated holdings. No transaction is sent.
 *  - Live: the owner must sign the decision message with the session wallet. Approval then either
 *    (a) returns the exact onchain actions for the owner to submit (route available), or
 *    (b) records the signed approval only — nothing is executed — when no execution route exists.
 */
export const POST = handler<{ id: string }>(async ({ req, principal, params }) => {
  const { action, note, signature } = await body(req, Input);
  const store = getStore();
  const proposal = await store.get<Proposal>("rebalancing_proposals", params.id, principal.ownerId);
  if (!proposal) throw new HttpError(404, "Proposal not found");
  if (proposal.status !== "pending") throw new HttpError(409, `Proposal is ${proposal.status.replace("_", " ")}.`);
  if (Date.parse(proposal.expiresAt) < Date.now()) throw new HttpError(409, "Proposal has expired.");
  const agent = await getAgent(principal, proposal.agentId);

  let signedMessage: string | undefined;
  if (principal.mode === "live") {
    if (!principal.wallet || !signature) throw new HttpError(400, "A wallet signature is required for live decisions.");
    signedMessage = approvalMessage(action, proposal);
    const ok = await verifyWalletSignature(principal.wallet, signedMessage, signature as `0x${string}`, agent.treasury.onchain.chainId ?? agent.treasury.chainId);
    if (!ok) throw new HttpError(401, "Decision signature could not be verified.");
  }
  const actor = principal.wallet ?? "demo-owner";
  const origin = agent.mode === "demo" ? "simulated" : "api";
  const record: ApprovalRecord = { id: newId(), ownerId: principal.ownerId, agentId: agent.id, proposalId: proposal.id, createdAt: nowIso(), action, actor, note, signature, signedMessage, origin };
  await store.insert("approval_records", record);
  proposal.decision = { by: actor, at: nowIso(), action, note, signature };

  if (action === "reject") {
    proposal.status = "rejected";
    await store.update("rebalancing_proposals", proposal);
    await audit(principal, { agentId: agent.id, actor: "owner", type: "proposal.rejected", message: `Owner rejected "${proposal.title}"${note ? `: ${note}` : "."}`, origin, data: { proposalId: proposal.id } });
    return { proposal };
  }

  if (agent.mode === "demo") {
    const h = await store.get<SimulatedHoldings>("simulated_holdings", agent.id, principal.ownerId);
    if (!h) throw new HttpError(409, "Simulated holdings missing");
    for (const t of proposal.trades) {
      const signed = t.side === "buy" ? 1 : -1;
      h.quantities[t.symbol] = Math.max(0, Math.round(((h.quantities[t.symbol] ?? 0) + signed * t.quantity) * 1e4) / 1e4);
      h.cashUsd = Math.round((h.cashUsd - signed * t.estValueUsd) * 100) / 100;
    }
    await store.update("simulated_holdings", h);
    proposal.status = "executed_simulated";
    proposal.execution = { ...proposal.execution, mode: "simulation", route: "Demo simulation", note: "Simulated execution at simulated prices. No transaction was sent." };
    await store.update("rebalancing_proposals", proposal);
    await audit(principal, { agentId: agent.id, actor: "owner", type: "proposal.approved", message: `Owner approved "${proposal.title}".`, origin, data: { proposalId: proposal.id } });
    for (const t of proposal.trades) {
      await audit(principal, { agentId: agent.id, actor: "system", type: "trade.simulated", message: `SIMULATED ${t.side.toUpperCase()} ${t.quantity} ${t.symbol} ≈ $${t.estValueUsd.toLocaleString("en-US")} — no transaction sent.`, origin, data: { proposalId: proposal.id } });
    }
    return { proposal };
  }

  const route = await buildExecutionRoute(agent, proposal);
  if (route.available && route.actions) {
    proposal.execution = { ...proposal.execution, mode: "onchain", route: route.routeName ?? "onchain", chainId: route.chainId, actions: route.actions, actionsHash: route.actionsHash, note: route.reason };
    proposal.status = "approved";
    await store.update("rebalancing_proposals", proposal);
    await audit(principal, { agentId: agent.id, actor: "owner", type: "proposal.approved", message: `Owner signed approval of "${proposal.title}". Submit the onchain approval to execute.`, origin, data: { proposalId: proposal.id } });
    return { proposal, route };
  }
  proposal.status = "approved";
  proposal.execution = { ...proposal.execution, mode: "record_only", route: "None", note: route.reason };
  await store.update("rebalancing_proposals", proposal);
  await audit(principal, { agentId: agent.id, actor: "owner", type: "proposal.approved", message: `Owner signed approval of "${proposal.title}". Not executed: ${route.reason}`, origin, data: { proposalId: proposal.id } });
  return { proposal, route };
});
