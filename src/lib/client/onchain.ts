"use client";

import { useCallback, useState } from "react";
import { useAccount, useConfig, useSwitchChain } from "wagmi";
import { readContract, simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { erc20Abi, parseUnits, type Hash } from "viem";
import { agentRegistryAbi, agentTreasuryAbi, approvalManagerAbi, testnetTokenAbi } from "../onchain/abis";
import { denominationFor, getDeployment } from "../config/chains";
import { api } from "./api";
import type { Agent, Proposal, TokenInfo } from "../types";

export type TxPhase = "idle" | "switching" | "preparing" | "signing" | "confirming" | "recording" | "done" | "error";

export function friendlyError(e: unknown): string {
  const msg = (e as { shortMessage?: string; message?: string })?.shortMessage ?? (e as Error)?.message ?? String(e);
  if (/user rejected|denied|rejected the request/i.test(msg)) return "Transaction rejected in wallet.";
  if (/insufficient funds/i.test(msg)) return "Insufficient ETH for gas on this network.";
  return msg.split("\n")[0].slice(0, 280);
}

/** Shared state machine for wallet transactions: switch chain -> sign -> wait for confirmation -> record. */
export function useTxFlow() {
  const config = useConfig();
  const { chainId: connectedChain, address } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const [phase, setPhase] = useState<TxPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [hash, setHash] = useState<Hash | null>(null);

  const ensureChain = useCallback(
    async (chainId: number) => {
      if (connectedChain !== chainId) {
        setPhase("switching");
        await switchChainAsync({ chainId });
      }
    },
    [connectedChain, switchChainAsync],
  );

  const reset = () => {
    setPhase("idle");
    setError(null);
    setHash(null);
  };

  return { config, address, connectedChain, phase, setPhase, error, setError, hash, setHash, ensureChain, reset };
}

export const riskToLimits = (agent: Agent) => ({
  maxTradeAmount: parseUnits(String(agent.risk.maxTradeUsd), 6),
  maxDailyVolume: parseUnits(String(agent.risk.maxDailyUsd), 6),
  maxAssetAllocationBps: Math.round(agent.risk.maxAssetAllocationPct * 100),
  maxSectorExposureBps: Math.round(agent.risk.maxSectorExposurePct * 100),
  maxDrawdownBps: Math.round(agent.risk.maxDrawdownPct * 100),
  maxDataAgeSeconds: Math.round(agent.risk.maxDataAgeHours * 3600),
});

/** Deploy the agent's onchain record + dedicated treasury via AgentRegistry.createAgent. */
export function useDeployTreasury(agent: Agent | undefined, onDone?: () => void) {
  const f = useTxFlow();
  const [skipped, setSkipped] = useState<string[]>([]);

  const deploy = useCallback(
    async (chainId: number) => {
      if (!agent) return;
      f.setError(null);
      try {
        const dep = getDeployment(chainId);
        if (!dep) throw new Error("AfterBell contracts are not configured for this network.");
        const denom = denominationFor(chainId);
        if (!denom.address) throw new Error("No denomination token for this network.");
        await f.ensureChain(chainId);
        f.setPhase("preparing");
        const symbols = Object.keys(agent.treasury.targetAllocations);
        const { tokens } = await api<{ tokens: Record<string, TokenInfo> }>(`/api/tokens?chainId=${chainId}&symbols=${symbols.join(",")}`);
        const candidates = symbols.filter((s) => tokens[s]?.address);
        const supported = await Promise.all(
          candidates.map((s) => readContract(f.config, { chainId, address: dep.agentRegistry, abi: agentRegistryAbi, functionName: "isSupportedAsset", args: [tokens[s].address!] })),
        );
        const assets = candidates.filter((_, i) => supported[i]).map((s) => tokens[s].address!);
        setSkipped(symbols.filter((s) => !candidates.filter((_, i) => supported[i]).includes(s)));
        const denomSupported = await readContract(f.config, { chainId, address: dep.agentRegistry, abi: agentRegistryAbi, functionName: "isSupportedAsset", args: [denom.address] });
        if (!denomSupported) throw new Error(`${denom.symbol} is not on the registry's verified asset list for this network.`);

        const { request } = await simulateContract(f.config, {
          chainId,
          address: dep.agentRegistry,
          abi: agentRegistryAbi,
          functionName: "createAgent",
          args: [agent.mandateHash, `afterbell://agents/${agent.id}`, denom.address, assets, riskToLimits(agent)],
        });
        f.setPhase("signing");
        const hash = await writeContract(f.config, request);
        f.setHash(hash);
        f.setPhase("confirming");
        await waitForTransactionReceipt(f.config, { hash, chainId });
        f.setPhase("recording");
        await api(`/api/agents/${agent.id}/onchain`, { body: { txHash: hash, chainId } });
        f.setPhase("done");
        onDone?.();
      } catch (e) {
        f.setPhase("error");
        f.setError(friendlyError(e));
      }
    },
    [agent, f, onDone],
  );
  return { ...f, deploy, skipped };
}

/** Treasury operations signed by the owner: fund (approve + deposit), withdraw, pause/unpause, testnet faucet. */
export function useTreasuryOps(agent: Agent | undefined, onDone?: () => void) {
  const f = useTxFlow();
  const oc = agent?.treasury.onchain;

  const run = useCallback(
    async (kind: "deposit" | "withdraw" | "pause" | "unpause" | "faucet", amount?: string) => {
      if (!oc?.treasuryAddress || !oc.chainId || !agent) return;
      f.setError(null);
      const chainId = oc.chainId;
      const treasury = oc.treasuryAddress;
      const denom = denominationFor(chainId);
      try {
        await f.ensureChain(chainId);
        f.setPhase("signing");
        let hash: Hash;
        if (kind === "faucet") {
          if (!denom.isTestnet || !denom.address || denom.symbol !== "tUSD") throw new Error("Faucet only exists for AfterBell testnet USD.");
          hash = await writeContract(f.config, { chainId, address: denom.address, abi: testnetTokenAbi, functionName: "faucet" });
          f.setPhase("confirming");
          await waitForTransactionReceipt(f.config, { hash, chainId });
          f.setPhase("done");
          onDone?.();
          return;
        }
        if (kind === "deposit" || kind === "withdraw") {
          const value = parseUnits(amount ?? "0", denom.decimals);
          if (value <= 0n) throw new Error("Enter an amount greater than zero.");
          if (kind === "deposit") {
            const allowance = await readContract(f.config, { chainId, address: denom.address!, abi: erc20Abi, functionName: "allowance", args: [f.address!, treasury] });
            if (allowance < value) {
              const ah = await writeContract(f.config, { chainId, address: denom.address!, abi: erc20Abi, functionName: "approve", args: [treasury, value] });
              f.setPhase("confirming");
              await waitForTransactionReceipt(f.config, { hash: ah, chainId });
              f.setPhase("signing");
            }
            hash = await writeContract(f.config, { chainId, address: treasury, abi: agentTreasuryAbi, functionName: "deposit", args: [denom.address!, value] });
          } else {
            hash = await writeContract(f.config, { chainId, address: treasury, abi: agentTreasuryAbi, functionName: "withdraw", args: [denom.address!, value] });
          }
        } else {
          hash = await writeContract(f.config, { chainId, address: treasury, abi: agentTreasuryAbi, functionName: kind });
        }
        f.setHash(hash);
        f.setPhase("confirming");
        await waitForTransactionReceipt(f.config, { hash, chainId });
        f.setPhase("recording");
        await api(`/api/agents/${agent.id}/transactions`, { body: { kind, hash, note: amount ? `${amount} ${denom.symbol}` : undefined } });
        f.setPhase("done");
        onDone?.();
      } catch (e) {
        f.setPhase("error");
        f.setError(friendlyError(e));
      }
    },
    [agent, oc, f, onDone],
  );
  return { ...f, run };
}

/** Owner approval onchain: ApprovalManager.proposeAndApprove, then execute — each verified by the server. */
export function useProposalExecution(proposal: Proposal | undefined, onDone?: () => void) {
  const f = useTxFlow();
  const run = useCallback(
    async (step: "propose_and_approve" | "execute" | "reject", agentOnchainId: string) => {
      const ex = proposal?.execution;
      if (!proposal || !ex?.chainId || !ex.actions) return;
      const dep = getDeployment(ex.chainId);
      if (!dep) return;
      f.setError(null);
      try {
        await f.ensureChain(ex.chainId);
        f.setPhase("preparing");
        const actions = ex.actions.map((a) => ({ ...a, amountIn: BigInt(a.amountIn), minAmountOut: BigInt(a.minAmountOut) }));
        let hash: Hash;
        const sign = () => f.setPhase("signing");
        if (step === "propose_and_approve") {
          const expiresAt = BigInt(Math.min(Math.floor(Date.parse(proposal.expiresAt) / 1000), Math.floor(Date.now() / 1000) + 6 * 86_400));
          const { request } = await simulateContract(f.config, { chainId: ex.chainId, address: dep.approvalManager, abi: approvalManagerAbi, functionName: "proposeAndApprove", args: [BigInt(agentOnchainId), actions, proposal.reportHash, proposal.nonce, expiresAt] });
          sign();
          hash = await writeContract(f.config, request);
        } else if (step === "execute") {
          const { request } = await simulateContract(f.config, { chainId: ex.chainId, address: dep.approvalManager, abi: approvalManagerAbi, functionName: "execute", args: [BigInt(ex.onchainProposalId!), actions] });
          sign();
          hash = await writeContract(f.config, request);
        } else {
          const { request } = await simulateContract(f.config, { chainId: ex.chainId, address: dep.approvalManager, abi: approvalManagerAbi, functionName: "reject", args: [BigInt(ex.onchainProposalId!), proposal.reportHash] });
          sign();
          hash = await writeContract(f.config, request);
        }
        f.setHash(hash);
        f.setPhase("confirming");
        await waitForTransactionReceipt(f.config, { hash, chainId: ex.chainId });
        f.setPhase("recording");
        await api(`/api/proposals/${proposal.id}/tx`, { body: { kind: step, hash } });
        f.setPhase("done");
        onDone?.();
      } catch (e) {
        f.setPhase("error");
        f.setError(friendlyError(e));
      }
    },
    [proposal, f, onDone],
  );
  return { ...f, run };
}

export const PHASE_LABEL: Record<TxPhase, string> = {
  idle: "",
  switching: "Switching network in your wallet…",
  preparing: "Preparing and simulating transaction…",
  signing: "Confirm in your wallet…",
  confirming: "Waiting for onchain confirmation…",
  recording: "Verifying receipt on the server…",
  done: "Confirmed onchain.",
  error: "Failed.",
};
