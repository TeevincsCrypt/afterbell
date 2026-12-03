import { base, baseSepolia, foundry } from "viem/chains";
import type { Chain } from "viem";

/**
 * Network + deployment configuration. Deployment addresses come ONLY from environment variables produced
 * by `npm run deployment:env` after `forge script` — nothing here claims a deployment exists.
 */

export const SUPPORTED_CHAINS: Chain[] = [baseSepolia, base];
export const LOCAL_CHAIN_ENABLED = process.env.NEXT_PUBLIC_ENABLE_LOCAL_CHAIN === "true";

/** Canonical Circle USDC contracts. */
export const USDC_ADDRESSES: Record<number, `0x${string}`> = {
  [base.id]: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  [baseSepolia.id]: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
};

export interface Deployment {
  chainId: number;
  agentRegistry: `0x${string}`;
  approvalManager: `0x${string}`;
  strategyRegistry: `0x${string}`;
  treasuryImplementation?: `0x${string}`;
  testnetMocks?: boolean;
  testnetUSD?: `0x${string}`;
  testnetSwapAdapter?: `0x${string}`;
  testnetStocks?: Record<string, `0x${string}`>;
  /** Production execution route (e.g. UniswapV3Adapter on Base mainnet). */
  swapAdapter?: `0x${string}`;
  swapAdapterKind?: string;
}

// NEXT_PUBLIC_* values must be referenced literally so Next.js can inline them in the client bundle.
const RAW_DEPLOYMENTS: Record<number, string | undefined> = {
  [baseSepolia.id]: process.env.NEXT_PUBLIC_AFTERBELL_DEPLOYMENT_84532,
  [base.id]: process.env.NEXT_PUBLIC_AFTERBELL_DEPLOYMENT_8453,
  [foundry.id]: process.env.NEXT_PUBLIC_AFTERBELL_DEPLOYMENT_31337,
};

const isAddr = (v: unknown): v is `0x${string}` => typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v);

export function getDeployment(chainId: number | undefined): Deployment | null {
  if (!chainId) return null;
  const raw = RAW_DEPLOYMENTS[chainId];
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Deployment;
    if (!isAddr(d.agentRegistry) || !isAddr(d.approvalManager) || !isAddr(d.strategyRegistry)) return null;
    if (d.testnetMocks && chainId === base.id) return null; // never accept mocks on mainnet
    return { ...d, chainId };
  } catch {
    return null;
  }
}

export function configuredChainIds(): number[] {
  return Object.keys(RAW_DEPLOYMENTS)
    .map(Number)
    .filter((id) => getDeployment(id) !== null);
}

export function getChain(chainId: number): Chain | undefined {
  return [base, baseSepolia, foundry].find((c) => c.id === chainId);
}

export const DEFAULT_CHAIN_ID = Number(process.env.NEXT_PUBLIC_DEFAULT_CHAIN_ID ?? baseSepolia.id);

/** Denomination token for a chain: AfterBell test USD when testnet mocks are deployed, else canonical USDC. */
export function denominationFor(chainId: number): { address: `0x${string}` | null; symbol: "USDC" | "tUSD"; decimals: number; isTestnet: boolean } {
  const d = getDeployment(chainId);
  if (d?.testnetMocks && d.testnetUSD) return { address: d.testnetUSD, symbol: "tUSD", decimals: 6, isTestnet: true };
  return { address: USDC_ADDRESSES[chainId] ?? null, symbol: "USDC", decimals: 6, isTestnet: chainId !== base.id };
}

export function explorerTx(chainId: number | undefined, hash: string): string | null {
  if (chainId === base.id) return `https://basescan.org/tx/${hash}`;
  if (chainId === baseSepolia.id) return `https://sepolia.basescan.org/tx/${hash}`;
  return null;
}

export function explorerAddress(chainId: number | undefined, addr: string): string | null {
  if (chainId === base.id) return `https://basescan.org/address/${addr}`;
  if (chainId === baseSepolia.id) return `https://sepolia.basescan.org/address/${addr}`;
  return null;
}

export const isMainnet = (chainId: number | undefined) => chainId === base.id;

export function chainName(chainId: number | undefined): string {
  if (chainId === base.id) return "Base";
  if (chainId === baseSepolia.id) return "Base Sepolia";
  if (chainId === foundry.id) return "Local (Anvil)";
  return chainId ? `Chain ${chainId}` : "—";
}
