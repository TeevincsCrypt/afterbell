import "server-only";
import { createPublicClient, decodeEventLog, erc20Abi, formatUnits, http, type Hash, type PublicClient } from "viem";
import { denominationFor, getChain, getDeployment } from "../config/chains";
import { serverEnv } from "../server/env";
import { resolveTokens } from "../market/service";
import { agentRegistryAbi, approvalManagerAbi, agentTreasuryAbi } from "./abis";
import type { Agent } from "../types";

/**
 * Server-side chain access. The server never holds keys: it only READS chain state and VERIFIES receipts of
 * transactions the owner signed in their own wallet, so the database can never claim a transaction that did
 * not happen.
 */

const clients = new Map<number, PublicClient>();
export function publicClient(chainId: number): PublicClient | null {
  const chain = getChain(chainId);
  const rpc = serverEnv.rpc[chainId];
  if (!chain || !rpc) return null;
  if (!clients.has(chainId)) clients.set(chainId, createPublicClient({ chain, transport: http(rpc, { timeout: 15_000 }) }) as PublicClient);
  return clients.get(chainId)!;
}

export interface TreasuryState {
  cashUsd: number;
  quantities: Record<string, number>;
  paused: boolean | null;
  dailyRemainingUsd: number | null;
  denomination: string;
  error?: string;
}

export async function readTreasury(agent: Agent): Promise<TreasuryState | null> {
  const oc = agent.treasury.onchain;
  if (oc.status !== "confirmed" || !oc.treasuryAddress || !oc.chainId) return null;
  const client = publicClient(oc.chainId);
  const denom = denominationFor(oc.chainId);
  if (!client || !denom.address) return { cashUsd: 0, quantities: {}, paused: null, dailyRemainingUsd: null, denomination: denom.symbol, error: "No RPC for chain" };
  try {
    const symbols = Object.keys(agent.treasury.targetAllocations);
    const tokens = await resolveTokens(symbols, oc.chainId);
    const withAddr = symbols.filter((s) => tokens[s]?.address);
    // Individual reads (not multicall) so this works on chains without a Multicall3 deployment.
    const settle = async <T,>(fn: () => Promise<T>) => {
      try {
        return { status: "success" as const, result: await fn() };
      } catch (error) {
        return { status: "failure" as const, error };
      }
    };
    const owner = oc.treasuryAddress;
    const [cashRes, tokenRes, pausedRes, remainingRes] = await Promise.all([
      settle(() => client.readContract({ address: denom.address!, abi: erc20Abi, functionName: "balanceOf", args: [owner] })),
      Promise.all(
        withAddr.map(async (s) => ({
          s,
          bal: await settle(() => client.readContract({ address: tokens[s].address!, abi: erc20Abi, functionName: "balanceOf", args: [owner] })),
          dec: await settle(() => client.readContract({ address: tokens[s].address!, abi: erc20Abi, functionName: "decimals" })),
        })),
      ),
      settle(() => client.readContract({ address: owner, abi: agentTreasuryAbi, functionName: "paused" })),
      settle(() => client.readContract({ address: owner, abi: agentTreasuryAbi, functionName: "remainingDailyVolume" })),
    ]);
    if (cashRes.status === "failure") throw cashRes.error;
    const cash = Number(formatUnits(cashRes.result, denom.decimals));
    const quantities: Record<string, number> = {};
    for (const t of tokenRes) {
      if (t.bal.status === "success" && t.dec.status === "success") quantities[t.s] = Number(formatUnits(t.bal.result, Number(t.dec.result)));
    }
    const res = [pausedRes, remainingRes];
    const [paused, remaining] = res;
    return {
      cashUsd: cash,
      quantities,
      paused: paused.status === "success" ? (paused.result as boolean) : null,
      dailyRemainingUsd: remaining.status === "success" ? Number(formatUnits(remaining.result as bigint, denom.decimals)) : null,
      denomination: denom.symbol,
    };
  } catch (e) {
    return { cashUsd: 0, quantities: {}, paused: null, dailyRemainingUsd: null, denomination: denom.symbol, error: (e as Error).message };
  }
}

async function receipt(chainId: number, hash: Hash) {
  const client = publicClient(chainId);
  if (!client) throw new Error("Unsupported chain");
  const r = await client.waitForTransactionReceipt({ hash, timeout: 60_000, confirmations: 1 });
  return { client, r };
}

/** Verify an AgentRegistry.createAgent transaction: success, right contract, right owner, right mandate. */
export async function verifyAgentCreation(chainId: number, hash: Hash, owner: string, mandateHash: string) {
  const dep = getDeployment(chainId);
  if (!dep) throw new Error("AfterBell is not deployed on this chain");
  const { r } = await receipt(chainId, hash);
  if (r.status !== "success") return { ok: false as const, error: "Transaction reverted", blockNumber: r.blockNumber.toString() };
  for (const log of r.logs) {
    if (log.address.toLowerCase() !== dep.agentRegistry.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: agentRegistryAbi, data: log.data, topics: log.topics });
      if (ev.eventName !== "AgentCreated") continue;
      if (ev.args.owner.toLowerCase() !== owner.toLowerCase()) return { ok: false as const, error: "Agent owner does not match signed-in wallet" };
      if (ev.args.mandateHash.toLowerCase() !== mandateHash.toLowerCase()) return { ok: false as const, error: "Mandate hash mismatch" };
      return {
        ok: true as const,
        agentId: ev.args.agentId.toString(),
        treasury: ev.args.treasury,
        registry: dep.agentRegistry,
        blockNumber: r.blockNumber.toString(),
      };
    } catch {
      /* not our event */
    }
  }
  return { ok: false as const, error: "AgentCreated event not found in transaction" };
}

/** Verify an ApprovalManager transaction and extract the relevant proposal event. */
export async function verifyApprovalTx(
  chainId: number,
  hash: Hash,
  expect: { kind: "propose_and_approve" | "execute" | "reject"; agentId: string; nonce?: string; proposalId?: string; owner: string },
) {
  const dep = getDeployment(chainId);
  if (!dep) throw new Error("AfterBell is not deployed on this chain");
  const { r, client } = await receipt(chainId, hash);
  if (r.status !== "success") return { ok: false as const, error: "Transaction reverted", blockNumber: r.blockNumber.toString() };
  const tx = await client.getTransaction({ hash });
  if (tx.from.toLowerCase() !== expect.owner.toLowerCase()) return { ok: false as const, error: "Transaction not sent by the signed-in wallet" };
  for (const log of r.logs) {
    if (log.address.toLowerCase() !== dep.approvalManager.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: approvalManagerAbi, data: log.data, topics: log.topics });
      if (expect.kind === "propose_and_approve" && ev.eventName === "ProposalCreated") {
        if (ev.args.agentId.toString() !== expect.agentId || ev.args.nonce.toLowerCase() !== expect.nonce?.toLowerCase()) continue;
        return { ok: true as const, proposalId: ev.args.proposalId.toString(), blockNumber: r.blockNumber.toString() };
      }
      if (expect.kind === "execute" && ev.eventName === "ProposalExecuted" && ev.args.proposalId.toString() === expect.proposalId) {
        return { ok: true as const, proposalId: expect.proposalId!, blockNumber: r.blockNumber.toString() };
      }
      if (expect.kind === "reject" && ev.eventName === "ProposalRejected" && ev.args.proposalId.toString() === expect.proposalId) {
        return { ok: true as const, proposalId: expect.proposalId!, blockNumber: r.blockNumber.toString() };
      }
    } catch {
      /* not our event */
    }
  }
  return { ok: false as const, error: "Expected ApprovalManager event not found" };
}

/** Verify a plain treasury transaction (deposit/withdraw/pause) was sent by the owner to this treasury. */
export async function verifyTreasuryTx(chainId: number, hash: Hash, treasury: string, owner: string, allowAnySender = false) {
  const { r, client } = await receipt(chainId, hash);
  const tx = await client.getTransaction({ hash });
  if (!allowAnySender && tx.from.toLowerCase() !== owner.toLowerCase()) return { ok: false as const, error: "Not sent by owner" };
  if (tx.to?.toLowerCase() !== treasury.toLowerCase()) return { ok: false as const, error: "Transaction is not to this treasury" };
  return r.status === "success"
    ? { ok: true as const, blockNumber: r.blockNumber.toString() }
    : { ok: false as const, error: "Transaction reverted", blockNumber: r.blockNumber.toString() };
}
