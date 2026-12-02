import "server-only";
import { verifyMessage } from "viem";
import { publicClient } from "../onchain/server";
import { baseSepolia } from "viem/chains";

/**
 * Verify that `address` signed `message`. EOAs are verified locally (ECDSA recovery). Smart-contract wallets
 * (e.g. Coinbase Smart Wallet, ERC-1271 / ERC-6492) are verified through the chain's RPC.
 */
export async function verifyWalletSignature(address: `0x${string}`, message: string, signature: `0x${string}`, chainId: number): Promise<boolean> {
  try {
    if (await verifyMessage({ address, message, signature })) return true;
  } catch {
    /* fall through to contract-wallet verification */
  }
  const client = publicClient(chainId) ?? publicClient(baseSepolia.id);
  if (!client) return false;
  try {
    return await client.verifyMessage({ address, message, signature });
  } catch {
    return false;
  }
}

export function approvalMessage(action: "approve" | "reject", proposal: { id: string; reportHash: string; nonce: string; title: string }) {
  return [
    "AfterBell owner decision",
    `Action: ${action.toUpperCase()}`,
    `Proposal: ${proposal.title}`,
    `Proposal ID: ${proposal.id}`,
    `Report hash: ${proposal.reportHash}`,
    `Nonce: ${proposal.nonce}`,
    "Signing this message does not move funds.",
  ].join("\n");
}
