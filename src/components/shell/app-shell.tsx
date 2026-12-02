"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount } from "wagmi";
import {
  ChevronDown, ChevronUp, FlaskConical, Inbox, LayoutGrid, LineChart, Menu, Plus, RotateCcw, Settings, ShieldCheck, Wallet, X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { useApi, api } from "@/lib/client/api";
import { useSession } from "@/lib/client/session";
import { AgentAvatar, Logo, Spark } from "@/components/ui/bits";
import { Badge, Button, buttonStyles, ErrorNote } from "@/components/ui/primitives";
import { shortAddr } from "@/lib/format";
import { useQueryClient } from "@tanstack/react-query";
import type { Agent, Proposal } from "@/lib/types";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutGrid },
  { href: "/approvals", label: "Approvals", icon: Inbox, badge: "approvals" as const },
  { href: "/markets", label: "Markets", icon: LineChart },
  { href: "/settings", label: "Settings", icon: Settings },
];

function useNavData(enabled: boolean) {
  const agents = useApi<{ agents: Agent[] }>(["agents"], enabled ? "/api/agents" : null);
  const proposals = useApi<{ proposals: Proposal[] }>(["proposals"], enabled ? "/api/proposals" : null);
  return { agents: agents.data?.agents ?? [], pending: proposals.data?.proposals.filter((p) => p.status === "pending").length ?? 0 };
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { ready, mode, session } = useSession();
  const { agents, pending } = useNavData(ready);
  const [open, setOpen] = useState(true);

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-6 pb-5">
        <Link href="/" onClick={onNavigate}>
          <Logo />
        </Link>
      </div>
      <nav className="space-y-0.5 px-3">
        {NAV.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] transition",
                active ? "bg-white font-medium text-ink shadow-soft ring-1 ring-line" : "text-muted hover:bg-white/70 hover:text-ink",
              )}
            >
              <item.icon className={cn("h-4 w-4", active ? "text-brand" : "text-subtle")} />
              <span className="flex-1">{item.label}</span>
              {item.badge && pending > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-navy px-1.5 text-[11px] font-semibold text-white">{pending}</span>}
            </Link>
          );
        })}
      </nav>

      <div className="mt-6 px-3">
        <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between px-3 py-1.5 text-[12.5px] font-semibold text-ink-2">
          Your agents
          {open ? <ChevronUp className="h-3.5 w-3.5 text-subtle" /> : <ChevronDown className="h-3.5 w-3.5 text-subtle" />}
        </button>
        {open && (
          <div className="mt-1 space-y-0.5">
            {agents.map((a) => {
              const active = pathname.startsWith(`/agents/${a.id}`);
              return (
                <Link
                  key={a.id}
                  href={`/agents/${a.id}`}
                  onClick={onNavigate}
                  className={cn("flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-[13px] transition", active ? "bg-white text-ink shadow-soft ring-1 ring-line" : "text-muted hover:bg-white/70 hover:text-ink")}
                >
                  <AgentAvatar avatar={a.avatar} size="sm" />
                  <span className="truncate">{a.name}</span>
                </Link>
              );
            })}
            <Link href="/agents/new" onClick={onNavigate} className="flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-[13px] text-brand hover:bg-white/70">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-dashed border-brand-200">
                <Plus className="h-3.5 w-3.5" />
              </span>
              New agent
            </Link>
          </div>
        )}
      </div>

      <div className="mt-auto p-3">
        <AccountCard mode={mode} wallet={session?.wallet?.address} onNavigate={onNavigate} />
      </div>
    </div>
  );
}

function AccountCard({ mode, wallet, onNavigate }: { mode: string; wallet?: string; onNavigate?: () => void }) {
  return (
    <div className="rounded-2xl bg-gradient-to-b from-brand-100/80 to-brand-50 p-3 ring-1 ring-brand-100">
      <div className="flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-brand shadow-soft">
          {mode === "demo" ? <FlaskConical className="h-4 w-4" /> : <Wallet className="h-4 w-4" />}
        </div>
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold text-ink">{mode === "demo" ? "Demo workspace" : wallet ? shortAddr(wallet) : "Not signed in"}</div>
          <div className="truncate text-[11.5px] text-muted">{mode === "demo" ? "Simulated data only" : wallet ? "Verified owner" : "Connect a Base wallet"}</div>
        </div>
      </div>
      <Link href="/agents/new" onClick={onNavigate} className={cn(buttonStyles({ variant: "primary", size: "sm" }), "mt-3 w-full")}>
        <Plus className="h-3.5 w-3.5" /> Create agent
      </Link>
    </div>
  );
}

function DemoBanner() {
  const { mode, switchMode, switching } = useSession();
  const qc = useQueryClient();
  const [resetting, setResetting] = useState(false);
  if (mode !== "demo") return null;
  return (
    <div className="ab-sim-stripes flex flex-wrap items-center justify-between gap-2 border-b border-warn/20 bg-warn-50/80 px-5 py-2 text-[12.5px] text-warn">
      <span className="flex items-center gap-2 font-medium">
        <FlaskConical className="h-3.5 w-3.5" /> Demo workspace — balances, prices and executions are simulated. No real funds or transactions.
      </span>
      <span className="flex gap-1.5">
        <Button
          size="sm"
          variant="ghost"
          className="h-7 text-warn hover:bg-white/60 hover:text-warn"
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
  );
}

const PUBLIC_PATHS = ["/markets", "/settings"];

export function AuthGate({ children }: { children: ReactNode }) {
  const { ready, mode, loading, session, signIn, signingIn, signInError, switchMode, switching, walletMismatch } = useSession();
  const { isConnected } = useAccount();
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
          <ConnectButton label="Connect wallet" showBalance={false} />
        ) : (
          <Button variant="accent" size="lg" loading={signingIn} onClick={signIn}>
            <ShieldCheck className="h-4 w-4" /> {walletMismatch ? "Wallet changed — verify again" : "Verify wallet ownership"}
          </Button>
        )}
        {isConnected && <ConnectButton showBalance={false} chainStatus="icon" accountStatus="address" />}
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
  const [mobileOpen, setMobileOpen] = useState(false);
  const { mode } = useSession();
  return (
    <div className="ab-backdrop min-h-screen p-0 md:p-4 lg:p-6">
      <div className="ab-frame mx-auto flex min-h-screen max-w-[1520px] overflow-hidden md:min-h-[calc(100vh-32px)] md:rounded-[28px] lg:min-h-[calc(100vh-48px)]">
        <aside className="hidden w-[248px] shrink-0 border-r border-line/70 bg-surface-2/70 md:block">
          <div className="sticky top-0 h-[calc(100vh-32px)] lg:h-[calc(100vh-48px)]">
            <Sidebar />
          </div>
        </aside>
        {mobileOpen && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div className="absolute inset-0 bg-navy/20" onClick={() => setMobileOpen(false)} />
            <div className="absolute inset-y-0 left-0 w-[280px] bg-surface-2 shadow-float">
              <button className="absolute right-3 top-6 rounded-full p-1.5 text-muted hover:bg-white" onClick={() => setMobileOpen(false)} aria-label="Close menu">
                <X className="h-4 w-4" />
              </button>
              <Sidebar onNavigate={() => setMobileOpen(false)} />
            </div>
          </div>
        )}
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between border-b border-line/70 px-4 py-3 md:hidden">
            <button onClick={() => setMobileOpen(true)} className="rounded-xl p-2 text-ink hover:bg-white" aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <Logo />
            <span className="w-9" />
          </div>
          <DemoBanner />
          <div className="hidden items-center justify-end gap-2 px-6 pt-4 md:flex lg:px-8">
            {mode === "live" ? <ConnectButton showBalance={false} chainStatus="icon" accountStatus="address" /> : <Badge tone="amber" icon={<FlaskConical className="h-3 w-3" />}>Simulation mode</Badge>}
          </div>
          <div className="flex-1 px-4 pb-10 pt-4 md:px-6 lg:px-8">{children}</div>
        </main>
      </div>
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
