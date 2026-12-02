"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useAccount } from "wagmi";
import { FlaskConical, RotateCcw, ShieldCheck, Wallet } from "lucide-react";
import { api } from "@/lib/client/api";
import { useSession } from "@/lib/client/session";
import { Spark } from "@/components/ui/bits";
import { Button, ErrorNote } from "@/components/ui/primitives";
import { useQueryClient } from "@tanstack/react-query";
import { TopNav } from "./top-nav";
import { WalletButton } from "./wallet-button";

function DemoBanner() {
  const { mode, switchMode, switching } = useSession();
  const qc = useQueryClient();
  const [resetting, setResetting] = useState(false);
  if (mode !== "demo") return null;
  return (
    <div className="px-3 pt-2 sm:px-5">
      <div className="ab-sim-stripes mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-2 rounded-2xl border border-warn/25 bg-warn-50/70 px-4 py-1.5 text-[12.5px] text-warn shadow-soft backdrop-blur-xl">
      <span className="flex items-center gap-2 font-medium">
        <FlaskConical className="h-3.5 w-3.5" /> Demo workspace — balances, prices and executions are simulated. No real funds or transactions.
      </span>
      <span className="flex gap-1.5">
        <Button
          size="sm"
          variant="ghost"
          className="h-7 text-warn hover:bg-white/50 hover:text-warn"
          loading={resetting}
          onClick={async () => {
            setResetting(true);
            try {
              await api("/api/demo/reset", { method: "POST" });
              await qc.invalidateQueries();
            } finally {
              setResetting(false);
            }
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset demo
        </Button>
        <Button size="sm" variant="secondary" className="h-7" loading={switching} onClick={() => switchMode("live")}>
          Exit to live
        </Button>
      </span>
      </div>
    </div>
  );
}

const PUBLIC_PATHS = ["/markets", "/settings"];

export function AuthGate({ children }: { children: ReactNode }) {
  const { ready, mode, loading, session, signIn, signingIn, signInError, switchMode, switching, walletMismatch } = useSession();
  const { isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();
  const pathname = usePathname();
  if (PUBLIC_PATHS.includes(pathname)) return <>{children}</>;
  if (loading) return <div className="flex h-[60vh] items-center justify-center"><Spark size={64} className="animate-pulse" /></div>;
  if (ready) return <>{children}</>;
  if (mode === "demo" && !session?.demo) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center text-center">
        <Spark size={96} />
        <Button className="mt-6" variant="primary" loading={switching} onClick={() => switchMode("demo")}>Open demo workspace</Button>
      </div>
    );
  }
  return (
    <div className="flex min-h-[72vh] flex-col items-center justify-center px-4 text-center animate-fade-up">
      <Spark size={112} />
      <h1 className="mt-4 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Connect your Base wallet</h1>
      <p className="mt-3 max-w-md text-[15px] text-muted">
        Your wallet is the owner of every agent treasury you create. AfterBell verifies ownership with a signature — it never asks for keys or spending permissions.
      </p>
      <div className="mt-7 flex flex-col items-center gap-3">
        {!isConnected ? (
          <Button variant="accent" size="lg" onClick={openConnectModal}>
            <Wallet className="h-4 w-4" /> Connect wallet
          </Button>
        ) : (
          <Button variant="accent" size="lg" loading={signingIn} onClick={signIn}>
            <ShieldCheck className="h-4 w-4" /> {walletMismatch ? "Wallet changed — verify again" : "Verify wallet ownership"}
          </Button>
        )}
        {isConnected && <WalletButton />}
        {signInError && <ErrorNote error={signInError} className="max-w-md" />}
        <div className="mt-4 flex items-center gap-2 text-sm text-muted">
          <span>No wallet or crypto?</span>
          <Button variant="soft" size="sm" loading={switching} onClick={() => switchMode("demo")}>
            <FlaskConical className="h-3.5 w-3.5" /> Explore the demo
          </Button>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="ab-backdrop min-h-screen">
      <TopNav />
      <DemoBanner />
      <main className="mx-auto w-full max-w-[1400px] px-4 pb-16 pt-6 sm:px-6 lg:pt-8">{children}</main>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between animate-fade-up">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
