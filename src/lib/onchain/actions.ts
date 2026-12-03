import "server-only";
import { encodeAbiParameters, erc20Abi, keccak256, parseUnits } from "viem";
import { denominationFor, getDeployment } from "../config/chains";
import { getLiveQuotes, resolveTokens } from "../market/service";
import { serverEnv } from "../server/env";
import { oracleMinOut } from "./minout";
import { publicClient } from "./server";
import { testnetSwapAdapterAbi, uniswapV3AdapterAbi } from "./abis";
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

const SLIPPAGE_BPS = 100n; // 1% (testnet simulation adapter)

/**
 * Build the exact onchain actions for a proposal, or explain why no route exists.
 *  - Base Sepolia / local: AfterBell's simulation adapter with test tokens.
 *  - Base mainnet: the registered UniswapV3Adapter. Minimum outputs are anchored to FRESH reference prices
 *    (see minout.ts); if any reference price is not executable (stale, market closed, missing), no route is built.
 */
export async function buildExecutionRoute(agent: Agent, proposal: Proposal): Promise<ExecutionRoute> {
  if (agent.mode === "demo") return { available: false, reason: "Demo workspace — execution is simulated, no transaction is sent." };
  const oc = agent.treasury.onchain;
  if (oc.status !== "confirmed" || !oc.chainId || !oc.agentId) return { available: false, reason: "This agent has no confirmed onchain treasury." };
  const dep = getDeployment(oc.chainId);
  if (!dep) return { available: false, reason: "AfterBell contracts are not configured for this network." };
  if (dep.testnetSwapAdapter) return testnetRoute(agent, proposal, dep.testnetSwapAdapter);
  if (dep.swapAdapter) return mainnetRoute(agent, proposal, dep.swapAdapter);
  return { available: false, reason: "No execution venue is registered for this network. Approval is recorded; nothing is executed." };
}

async function common(agent: Agent, proposal: Proposal) {
  const chainId = agent.treasury.onchain.chainId!;
  const denom = denominationFor(chainId);
  const tokens = await resolveTokens(proposal.trades.map((t) => t.symbol), chainId);
  const missing = proposal.trades.filter((t) => !tokens[t.symbol]?.address).map((t) => t.symbol);
  const client = publicClient(chainId);
  return { chainId, denom, tokens, missing, client };
}

function done(agent: Agent, actions: OnchainAction[], routeName: string, reason: string, isTestnet: boolean): ExecutionRoute {
  const oc = agent.treasury.onchain;
  return {
    available: true,
    reason,
    chainId: oc.chainId,
    approvalManager: getDeployment(oc.chainId)!.approvalManager,
    agentOnchainId: oc.agentId,
    routeName,
    actions,
    actionsHash: hashActions(actions),
    isTestnet,
  };
}

async function testnetRoute(agent: Agent, proposal: Proposal, adapter: `0x${string}`): Promise<ExecutionRoute> {
  const { denom, tokens, missing, client } = await common(agent, proposal);
  if (missing.length || !denom.address) return { available: false, reason: `No token contract on this network for ${missing.join(", ")}.` };
  if (!client) return { available: false, reason: "No RPC configured for this network." };
  const actions: OnchainAction[] = [];
  try {
    for (const t of proposal.trades) {
      const token = tokens[t.symbol].address!;
      const tokenIn = t.side === "buy" ? denom.address : token;
      const tokenOut = t.side === "buy" ? token : denom.address;
      const amountIn = t.side === "buy" ? parseUnits(t.estValueUsd.toFixed(denom.decimals), denom.decimals) : parseUnits(t.quantity.toFixed(4), 18);
      const quoted = await client.readContract({ address: adapter, abi: testnetSwapAdapterAbi, functionName: "quote", args: [tokenIn, tokenOut, amountIn] });
      const minOut = (quoted * (10_000n - SLIPPAGE_BPS)) / 10_000n;
      actions.push({ adapter, tokenIn, tokenOut, amountIn: amountIn.toString(), minAmountOut: minOut.toString() });
    }
  } catch (e) {
    return { available: false, reason: `Testnet adapter could not quote (${(e as Error).message.split("\n")[0]}). Prices may not be set.` };
  }
  return done(agent, actions, "AfterBell TestnetSwapAdapter", "Base Sepolia simulation adapter (test tokens, not real stocks).", true);
}

async function mainnetRoute(agent: Agent, proposal: Proposal, adapter: `0x${string}`): Promise<ExecutionRoute> {
  const { denom, tokens, missing, client } = await common(agent, proposal);
  if (missing.length || !denom.address) return { available: false, reason: `No verified token contract on Base for ${missing.join(", ")}.` };
  if (!client) return { available: false, reason: "No RPC configured for Base." };
  const { quotes } = await getLiveQuotes(proposal.trades.map((t) => t.symbol));
  const bySym = new Map(quotes.map((q) => [q.symbol, q]));
  const notExecutable = proposal.trades.filter((t) => !bySym.get(t.symbol)?.freshness.executable);
  if (notExecutable.length) {
    return {
      available: false,
      reason: `Real-funds execution needs a fresh, executable reference price. Not available now for ${notExecutable
        .map((t) => `${t.symbol} (${bySym.get(t.symbol)?.freshness.status.replace("_", " ") ?? "no data"})`)
        .join(", ")}. Try again while the market is open.`,
    };
  }
  const slippageBps = serverEnv.mainnetMaxSlippageBps;
  const actions: OnchainAction[] = [];
  try {
    for (const t of proposal.trades) {
      const token = tokens[t.symbol].address!;
      const fee = await client.readContract({ address: adapter, abi: uniswapV3AdapterAbi, functionName: "poolFee", args: [denom.address, token] });
      if (!fee) return { available: false, reason: `${t.symbol}/USDC is not enabled on the Uniswap adapter (admin must call setPoolFee).` };
      const decimals = await client.readContract({ address: token, abi: erc20Abi, functionName: "decimals" });
      const tokenIn = t.side === "buy" ? denom.address : token;
      const tokenOut = t.side === "buy" ? token : denom.address;
      const amountIn = t.side === "buy" ? parseUnits(t.estValueUsd.toFixed(denom.decimals), denom.decimals) : parseUnits(t.quantity.toFixed(Math.min(4, decimals)), decimals);
      const minOut = oracleMinOut({ side: t.side, amountIn, priceUsd: bySym.get(t.symbol)!.reference.price!, tokenDecimals: decimals, usdDecimals: denom.decimals, slippageBps });
      if (minOut <= 0n) return { available: false, reason: `${t.symbol}: trade too small to execute.` };
      actions.push({ adapter, tokenIn, tokenOut, amountIn: amountIn.toString(), minAmountOut: minOut.toString() });
    }
  } catch (e) {
    return { available: false, reason: `Could not prepare mainnet route (${(e as Error).message.split("\n")[0]}).` };
  }
  return done(
    agent,
    actions,
    "Uniswap V3 on Base",
    `REAL FUNDS on Base mainnet. Minimum outputs are set ${slippageBps / 100}% below fresh reference prices; worse fills revert.`,
    false,
  );
}
