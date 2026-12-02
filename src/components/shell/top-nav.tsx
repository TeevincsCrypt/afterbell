"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronDown, FlaskConical, Inbox, LayoutGrid, LineChart, Menu, Plus, Settings, Users, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useApi } from "@/lib/client/api";
import { useSession } from "@/lib/client/session";
import { AgentAvatar, Logo } from "@/components/ui/bits";
import { Badge, buttonStyles } from "@/components/ui/primitives";
import type { Agent, Proposal } from "@/lib/types";
import { WalletButton } from "./wallet-button";

const DOCS = "https://github.com/TeevincsCrypt/afterbell#readme";

const LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutGrid },
  { href: "/agents", label: "Agents", icon: Users, dropdown: true },
  { href: "/approvals", label: "Approvals", icon: Inbox, badge: true },
  { href: "/markets", label: "Markets", icon: LineChart },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

function useNavData() {
  const { ready } = useSession();
  const agents = useApi<{ agents: Agent[] }>(["agents"], ready ? "/api/agents" : null);
  const proposals = useApi<{ proposals: Proposal[] }>(["proposals"], ready ? "/api/proposals" : null);
  return { agents: agents.data?.agents ?? [], pending: proposals.data?.proposals.filter((p) => p.status === "pending").length ?? 0, ready };
}

function isActive(pathname: string, href: string) {
  if (href === "/agents") return pathname === "/agents" || (pathname.startsWith("/agents/") && pathname !== "/agents/new");
  return pathname === href || pathname.startsWith(`${href}/`);
}

function AgentsMenu({ agents, active }: { agents: Agent[]; active: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn(
          "flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13.5px] font-medium transition",
          active || open ? "glass-lens text-ink" : "text-muted hover:text-ink",
        )}
      >
        Agents
        <ChevronDown className={cn("h-3.5 w-3.5 text-subtle transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div role="menu" className="glass-strong absolute left-1/2 top-[calc(100%+14px)] z-50 w-[300px] -translate-x-1/2 rounded-3xl border p-2 shadow-float animate-fade-up">
          <div className="px-3 pb-1.5 pt-2 text-[11.5px] font-semibold uppercase tracking-wide text-subtle">Your agents</div>
          {agents.length === 0 ? (
            <p className="px-3 py-2 text-[13px] text-muted">No agents yet.</p>
          ) : (
            <ul className="max-h-[300px] overflow-y-auto">
              {agents.map((a) => (
                <li key={a.id}>
                  <Link href={`/agents/${a.id}`} role="menuitem" className={cn("flex items-center gap-2.5 rounded-xl px-3 py-2 transition hover:bg-white/60", pathname.startsWith(`/agents/${a.id}`) && "bg-brand-50/80")}>
                    <AgentAvatar avatar={a.avatar} size="sm" />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium text-ink">{a.name}</span>
                      <span className="block truncate text-[11.5px] text-muted">{a.mandate.type.replace(/_/g, " ")} · {a.status}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-1 grid grid-cols-2 gap-1.5 border-t border-line/70 p-1.5 pt-2.5">
            <Link href="/agents" className={buttonStyles({ variant: "secondary", size: "sm" })}>All agents</Link>
            <Link href="/agents/new" className={buttonStyles({ variant: "primary", size: "sm" })}><Plus className="h-3.5 w-3.5" /> New agent</Link>
          </div>
        </div>
      )}
    </div>
  );
}

/** Primary navigation for the whole product (marketing pages and the app). */
export function TopNav({ variant = "app" }: { variant?: "app" | "marketing" }) {
  const pathname = usePathname();
  const { mode, switchMode } = useSession();
  const { agents, pending, ready } = useNavData();
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => setMobileOpen(false), [pathname]);

  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-5">
      <div className="relative mx-auto flex h-16 max-w-[1400px] items-center gap-4 pl-4 pr-3 sm:pl-5">
        {/* Glass lives on a background layer (not an ancestor of the menus) so dropdowns can blur the page behind them. */}
        <div aria-hidden className="glass-strong pointer-events-none absolute inset-0 -z-10 rounded-[26px] border shadow-float" />
        <Link href="/" className="shrink-0" aria-label="AfterBell home">
          <Logo />
        </Link>

        <nav aria-label="Main" className="mx-auto hidden items-center gap-1 rounded-full bg-white/35 p-1 shadow-[inset_0_1px_3px_rgba(0,30,90,0.10),inset_0_0_0_1px_rgba(255,255,255,0.5)] lg:flex">
          {LINKS.map((l) =>
            "dropdown" in l ? (
              <AgentsMenu key={l.href} agents={agents} active={isActive(pathname, l.href)} />
            ) : (
              <Link
                key={l.href}
                href={l.href}
                className={cn(
                  "flex items-center gap-2 rounded-full px-3.5 py-2 text-[13.5px] font-medium transition",
                  isActive(pathname, l.href) ? "glass-lens text-ink" : "text-muted hover:text-ink",
                )}
              >
                {l.label}
                {"badge" in l && pending > 0 && (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-[11px] font-semibold text-white">{pending}</span>
                )}
              </Link>
            ),
          )}
          {variant === "marketing" && (
            <a href={DOCS} target="_blank" rel="noreferrer" className="rounded-full px-3.5 py-2 text-[13.5px] font-medium text-muted hover:text-ink">Docs</a>
          )}
        </nav>

        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          {mode === "demo" ? (
            <span className="hidden sm:block">
              <Badge tone="amber" icon={<FlaskConical className="h-3 w-3" />}>Demo workspace</Badge>
            </span>
          ) : (
            <WalletButton className="hidden sm:block" />
          )}
          <Link href="/agents/new" className={cn(buttonStyles({ variant: "primary", size: "sm" }), "hidden md:inline-flex")}>
            <Plus className="h-3.5 w-3.5" /> Create agent
          </Link>
          <button onClick={() => setMobileOpen((v) => !v)} className="rounded-full p-2 text-ink hover:bg-white/60 lg:hidden" aria-label={mobileOpen ? "Close menu" : "Open menu"} aria-expanded={mobileOpen}>
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="glass-strong mx-auto mt-2 max-w-[1400px] rounded-3xl border px-4 pb-5 pt-3 shadow-float lg:hidden animate-fade-up">
          <nav aria-label="Mobile" className="grid gap-1">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium", isActive(pathname, l.href) ? "glass-lens text-brand-700" : "text-ink-2 hover:bg-white/60")}>
                <l.icon className="h-4 w-4" />
                <span className="flex-1">{l.label}</span>
                {"badge" in l && pending > 0 && <span className="rounded-full bg-brand px-2 text-[11px] font-semibold text-white">{pending}</span>}
              </Link>
            ))}
            <a href={DOCS} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium text-ink-2 hover:bg-white/60">
              <BookOpen className="h-4 w-4" /> Docs
            </a>
          </nav>
          {ready && agents.length > 0 && (
            <div className="mt-3 border-t border-line/70 pt-3">
              <div className="px-3 pb-1 text-[11.5px] font-semibold uppercase tracking-wide text-subtle">Your agents</div>
              {agents.map((a) => (
                <Link key={a.id} href={`/agents/${a.id}`} className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] text-ink-2 hover:bg-white/60">
                  <AgentAvatar avatar={a.avatar} size="sm" /> {a.name}
                </Link>
              ))}
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line/70 pt-4">
            {mode === "demo" ? (
              <button onClick={() => switchMode("live")} className={buttonStyles({ variant: "secondary", size: "sm" })}>Exit demo</button>
            ) : (
              <WalletButton />
            )}
            <Link href="/agents/new" className={buttonStyles({ variant: "primary", size: "sm" })}><Plus className="h-3.5 w-3.5" /> Create agent</Link>
          </div>
        </div>
      )}
    </header>
  );
}
