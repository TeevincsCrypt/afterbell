"use client";

import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import { coinbaseWallet, injectedWallet, metaMaskWallet, rainbowWallet, walletConnectWallet } from "@rainbow-me/rainbowkit/wallets";
import { createConfig, http } from "wagmi";
import { base, baseSepolia, foundry } from "wagmi/chains";

const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "";
const localEnabled = process.env.NEXT_PUBLIC_ENABLE_LOCAL_CHAIN === "true";

// WalletConnect-based wallets are only offered when a WalletConnect project id is configured.
const wallets = projectId
  ? [coinbaseWallet, metaMaskWallet, rainbowWallet, walletConnectWallet, injectedWallet]
  : [coinbaseWallet, injectedWallet];

coinbaseWallet.preference = "all";

const connectors = connectorsForWallets([{ groupName: "Wallets", wallets }], {
  appName: "AfterBell",
  projectId: projectId || "afterbell-no-walletconnect",
});

export const wagmiConfig = localEnabled
  ? createConfig({
      connectors,
      chains: [baseSepolia, base, foundry],
      transports: {
        [baseSepolia.id]: http(process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL),
        [base.id]: http(process.env.NEXT_PUBLIC_BASE_RPC_URL),
        [foundry.id]: http("http://127.0.0.1:8545"),
      },
      ssr: true,
    })
  : createConfig({
      connectors,
      chains: [baseSepolia, base],
      transports: {
        [baseSepolia.id]: http(process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL),
        [base.id]: http(process.env.NEXT_PUBLIC_BASE_RPC_URL),
      },
      ssr: true,
    });
