import { z } from "zod";
import { body, handler, requireLive } from "@/lib/server/http";
import { TxHash } from "@/lib/schemas";
import { audit, getAgent, HttpError, newId, nowIso } from "@/lib/server/repo";
import { getStore } from "@/lib/server/store";
import { verifyAgentCreation } from "@/lib/onchain/server";
import type { TransactionRecord } from "@/lib/types";

const Input = z.object({ txHash: TxHash, chainId: z.number().int() });

/**
 * Record the AgentRegistry.createAgent transaction. The server waits for the receipt and decodes the
 * AgentCreated event itself; the treasury is only marked "confirmed" if the event matches this owner and
 * this agent's mandate hash.
 */
export const POST = handler<{ id: string }>(async ({ req, principal, params }) => {
  requireLive(principal);
  const agent = await getAgent(principal, params.id);
  const { txHash, chainId } = await body(req, Input);
  if (agent.treasury.onchain.status === "confirmed") throw new HttpError(409, "Treasury already deployed");
  const store = getStore();
  agent.treasury.onchain = { status: "pending", chainId, txHash };
  await store.update("agents", agent);

  const res = await verifyAgentCreation(chainId, txHash, principal.wallet, agent.mandateHash);
  if (!res.ok) {
    agent.treasury.onchain = { status: "failed", chainId, txHash, error: res.error, blockNumber: "blockNumber" in res ? res.blockNumber : undefined };
    await store.update("agents", agent);
    await audit(principal, { agentId: agent.id, actor: "system", type: "treasury.deploy_failed", message: `Treasury deployment not confirmed: ${res.error}`, origin: "onchain", txHash, chainId });
    throw new HttpError(422, res.error);
  }
  agent.treasury.chainId = chainId;
  agent.treasury.onchain = {
    status: "confirmed",
    chainId,
    txHash,
    agentId: res.agentId,
    treasuryAddress: res.treasury,
    registryAddress: res.registry,
    blockNumber: res.blockNumber,
    confirmedAt: nowIso(),
  };
  agent.updatedAt = nowIso();
  await store.update("agents", agent);
  await store.insert<TransactionRecord>("transaction_records", { id: newId(), ownerId: principal.ownerId, agentId: agent.id, createdAt: nowIso(), kind: "create_agent", chainId, hash: txHash, status: "confirmed", blockNumber: res.blockNumber });
  await audit(principal, { agentId: agent.id, actor: "owner", type: "treasury.deployed", message: `Onchain agent #${res.agentId} registered; treasury ${res.treasury} confirmed in block ${res.blockNumber}.`, origin: "onchain", txHash, chainId });
  return { agent };
});
