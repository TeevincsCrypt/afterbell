import "server-only";
import { encodeAbiParameters, keccak256, parseUnits } from "viem";
import { denominationFor, getDeployment } from "../config/chains";
import { resolveTokens } from "../market/service";
import { publicClient } from "./server";
import { testnetSwapAdapterAbi } from "./abis";
import type { Agent, Proposal } from "../types";

export interface OnchainAction {
  adapter: `0x${string}`;
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  amountIn: string; // base units, decimal string
  minAmountOut: string;
}

export interface ExecutionRoute {
  available: boolean;
  reason: string;
  chainId?: number;
  approvalManager?: `0x${string}`;
  agentOnchainId?: string;
  routeName?: string;
  actions?: OnchainAction[];
  actionsHash?: `0x${string}`;
  isTestnet?: boolean;
}

const ACTION_TUPLE = [
  {
    type: "tuple[]",
    components: [
      { name: "adapter", type: "address" },
      { name: "tokenIn", type: "address" },
      { name: "tokenOut", type: "address" },
      { name: "amountIn", type: "uint256" },
      { name: "minAmountOut", type: "uint256" },
    ],
  },
] as const;

export function hashActions(actions: OnchainAction[]): `0x${string}` {
  return keccak256(
    encodeAbiParameters(ACTION_TUPLE, [
      actions.map((a) => ({ ...a, amountIn: BigInt(a.amountIn), minAmountOut: BigInt(a.minAmountOut) })),
    ]),
  );
}

const SLIPPAGE_BPS = 100n; // 1%

/**
 * Build the exact onchain actions for a proposal, or explain why no route exists. The only swap route this
 * MVP ships is AfterBell's Base Sepolia simulation adapter (test tokens). No mainnet tokenized-stock route is
 * enabled until a venue is verified — the UI then records the owner's signed approval without executing.
 */
export async function buildExecutionRoute(agent: Agent, proposal: Proposal): Promise<ExecutionRoute> {
  if (agent.mode === "demo") return { available: false, reason: "Demo workspace — execution is simulated, no transaction is sent." };
  const oc = agent.treasury.onchain;
  if (oc.status !== "confirmed" || !oc.chainId || !oc.agentId) return { available: false, reason: "This agent has no confirmed onchain treasury." };
  const dep = getDeployment(oc.chainId);
  if (!dep) return { available: false, reason: "AfterBell contracts are not configured for this network." };
  if (!dep.testnetSwapAdapter) {
    return { available: false, reason: "No verified tokenized-stock execution venue is integrated on this network yet. Approval is recorded; nothing is executed." };
  }
  const denom = denominationFor(oc.chainId);
  const tokens = await resolveTokens(proposal.trades.map((t) => t.symbol), oc.chainId);
  const missing = proposal.trades.filter((t) => !tokens[t.symbol]?.address).map((t) => t.symbol);
  if (missing.length || !denom.address) return { available: false, reason: `No token contract on this network for ${missing.join(", ")}.` };
  const client = publicClient(oc.chainId);
  if (!client) return { available: false, reason: "No RPC configured for this network." };

  const actions: OnchainAction[] = [];
  try {
    for (const t of proposal.trades) {
      const token = tokens[t.symbol].address!;
      const tokenIn = t.side === "buy" ? denom.address : token;
      const tokenOut = t.side === "buy" ? token : denom.address;
      const amountIn = t.side === "buy" ? parseUnits(t.estValueUsd.toFixed(denom.decimals), denom.decimals) : parseUnits(t.quantity.toFixed(4), 18);
      const quoted = await client.readContract({ address: dep.testnetSwapAdapter, abi: testnetSwapAdapterAbi, functionName: "quote", args: [tokenIn, tokenOut, amountIn] });
      const minOut = (quoted * (10_000n - SLIPPAGE_BPS)) / 10_000n;
      actions.push({ adapter: dep.testnetSwapAdapter, tokenIn, tokenOut, amountIn: amountIn.toString(), minAmountOut: minOut.toString() });
    }
  } catch (e) {
    return { available: false, reason: `Testnet adapter could not quote (${(e as Error).message.split("\n")[0]}). Prices may not be set.` };
  }
  return {
    available: true,
    reason: "Base Sepolia simulation adapter (test tokens, not real stocks).",
    chainId: oc.chainId,
    approvalManager: dep.approvalManager,
    agentOnchainId: oc.agentId,
    routeName: "AfterBell TestnetSwapAdapter",
    actions,
    actionsHash: hashActions(actions),
    isTestnet: true,
  };
}
