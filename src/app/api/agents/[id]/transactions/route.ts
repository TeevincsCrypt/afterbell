import { z } from "zod";
import { body, handler, requireLive } from "@/lib/server/http";
import { TxHash } from "@/lib/schemas";
import { audit, getAgent, HttpError, newId, nowIso } from "@/lib/server/repo";
import { getStore } from "@/lib/server/store";
import { verifyTreasuryTx } from "@/lib/onchain/server";
import type { TransactionRecord } from "@/lib/types";

const Input = z.object({ kind: z.enum(["deposit", "withdraw", "pause", "unpause"]), hash: TxHash, note: z.string().max(200).optional() });

/** Record a treasury transaction after the server has verified its receipt onchain. */
export const POST = handler<{ id: string }>(async ({ req, principal, params }) => {
  requireLive(principal);
  const agent = await getAgent(principal, params.id);
  const { kind, hash, note } = await body(req, Input);
  const oc = agent.treasury.onchain;
  if (oc.status !== "confirmed" || !oc.treasuryAddress || !oc.chainId) throw new HttpError(409, "Treasury not deployed");
  const res = await verifyTreasuryTx(oc.chainId, hash, oc.treasuryAddress, principal.wallet, kind === "deposit");
  const rec: TransactionRecord = { id: newId(), ownerId: principal.ownerId, agentId: agent.id, createdAt: nowIso(), kind, chainId: oc.chainId, hash, status: res.ok ? "confirmed" : "failed", blockNumber: res.blockNumber };
  await getStore().insert("transaction_records", rec);
  await audit(principal, { agentId: agent.id, actor: "owner", type: `treasury.${kind}`, message: res.ok ? `Treasury ${kind} confirmed${note ? ` (${note})` : ""}.` : `Treasury ${kind} failed: ${res.error}`, origin: "onchain", txHash: hash, chainId: oc.chainId });
  if (!res.ok) throw new HttpError(422, res.error);
  return { record: rec };
});
