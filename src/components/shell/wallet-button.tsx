"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { AlertTriangle, ChevronDown, Wallet } from "lucide-react";
import { cn } from "@/lib/cn";
import { buttonStyles } from "@/components/ui/primitives";

/** Wallet control styled to match the pill navigation (RainbowKit handles connect / account / chain modals). */
export function WalletButton({ className }: { className?: string }) {
  return (
    <ConnectButton.Custom>
      {({ account, chain, openAccountModal, openChainModal, openConnectModal, mounted }) => {
        const ready = mounted;
        const connected = ready && account && chain;
        return (
          <div className={cn(!ready && "pointer-events-none opacity-0", className)} aria-hidden={!ready}>
            {!connected ? (
              <button onClick={openConnectModal} className={buttonStyles({ variant: "secondary", size: "sm" })}>
                <Wallet className="h-3.5 w-3.5 text-brand" /> Connect wallet
              </button>
            ) : chain.unsupported ? (
              <button onClick={openChainModal} className={buttonStyles({ variant: "danger", size: "sm" })}>
                <AlertTriangle className="h-3.5 w-3.5" /> Wrong network
              </button>
            ) : (
              <span className="flex items-center gap-1">
                <button onClick={openChainModal} className={cn(buttonStyles({ variant: "secondary", size: "sm" }), "px-2.5")} title={chain.name} aria-label={`Network: ${chain.name}`}>
                  {chain.hasIcon && chain.iconUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={chain.iconUrl} alt="" className="h-4 w-4 rounded-full" />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-brand" />
                  )}
                  <span className="hidden xl:inline">{chain.name}</span>
                  <ChevronDown className="h-3 w-3 text-subtle" />
                </button>
                <button onClick={openAccountModal} className={buttonStyles({ variant: "secondary", size: "sm" })}>
                  <span className="h-2 w-2 rounded-full bg-up" />
                  <span className="font-mono text-[12.5px]">{account.displayName}</span>
                </button>
              </span>
            )}
          </div>
        );
      }}
    </ConnectButton.Custom>
  );
}
