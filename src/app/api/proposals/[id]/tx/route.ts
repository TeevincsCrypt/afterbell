import { z } from "zod";
import { body, handler, requireLive } from "@/lib/server/http";
import { TxHash } from "@/lib/schemas";
import { audit, getAgent, HttpError, newId, nowIso } from "@/lib/server/repo";
import { getStore } from "@/lib/server/store";
import { verifyApprovalTx } from "@/lib/onchain/server";
import { approvalManagerAbi } from "@/lib/onchain/abis";
import { publicClient } from "@/lib/onchain/server";
import type { Proposal, TransactionRecord } from "@/lib/types";

const Input = z.object({ kind: z.enum(["propose_and_approve", "execute", "reject"]), hash: TxHash });

/** Record an ApprovalManager transaction after verifying its receipt and events onchain. */
export const POST = handler<{ id: string }>(async ({ req, principal, params }) => {
  requireLive(principal);
  const { kind, hash } = await body(req, Input);
  const store = getStore();
  const proposal = await store.get<Proposal>("rebalancing_proposals", params.id, principal.ownerId);
  if (!proposal) throw new HttpError(404, "Proposal not found");
  const agent = await getAgent(principal, proposal.agentId);
  const chainId = proposal.execution.chainId;
  const agentOnchainId = agent.treasury.onchain.agentId;
  if (!chainId || !agentOnchainId) throw new HttpError(409, "Proposal has no onchain route");

  const res = await verifyApprovalTx(chainId, hash, { kind, agentId: agentOnchainId, nonce: proposal.nonce, proposalId: proposal.execution.onchainProposalId, owner: principal.wallet });
  const rec: TransactionRecord = { id: newId(), ownerId: principal.ownerId, agentId: agent.id, proposalId: proposal.id, createdAt: nowIso(), kind, chainId, hash, status: res.ok ? "confirmed" : "failed", blockNumber: res.blockNumber };
  await store.insert("transaction_records", rec);
  proposal.execution.txs.push({ label: kind, hash, chainId, status: rec.status, blockNumber: rec.blockNumber });
  if (!res.ok) {
    await store.update("rebalancing_proposals", proposal);
    await audit(principal, { agentId: agent.id, actor: "system", type: `onchain.${kind}.failed`, message: `Onchain ${kind.replace(/_/g, " ")} failed: ${res.error}`, origin: "onchain", txHash: hash, chainId });
    throw new HttpError(422, res.error);
  }
  if (kind === "propose_and_approve") {
    // Confirm the onchain proposal commits to exactly the actions the owner approved.
    const client = publicClient(chainId)!;
    const { getDeployment } = await import("@/lib/config/chains");
    const onchain = await client.readContract({ address: getDeployment(chainId)!.approvalManager, abi: approvalManagerAbi, functionName: "getProposal", args: [BigInt(res.proposalId)] });
    if (onchain.actionsHash.toLowerCase() !== proposal.execution.actionsHash?.toLowerCase()) {
      await audit(principal, { agentId: agent.id, actor: "system", type: "onchain.mismatch", message: "Onchain proposal actions do not match the approved actions. Execution blocked in the app.", origin: "onchain", txHash: hash, chainId });
      throw new HttpError(422, "Onchain actions hash mismatch");
    }
    proposal.execution.onchainProposalId = res.proposalId;
    proposal.status = "awaiting_execution";
  } else if (kind === "execute") {
    proposal.status = "executed";
  } else {
    proposal.status = "rejected";
  }
  await store.update("rebalancing_proposals", proposal);
  const msg = { propose_and_approve: `Approval recorded onchain as proposal #${res.proposalId}.`, execute: `Proposal #${res.proposalId} executed onchain by the treasury.`, reject: `Proposal #${res.proposalId} rejected onchain.` }[kind];
  await audit(principal, { agentId: agent.id, actor: "owner", type: `onchain.${kind}`, message: msg, origin: "onchain", txHash: hash, chainId });
  return { proposal };
});
