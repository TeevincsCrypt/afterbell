"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ArrowRight, ArrowUp, Bot, Building2, CheckCircle2, CircleDollarSign, Clock3, Cpu, FileSearch, FlaskConical, GitBranch, Inbox, Landmark,
  LayoutGrid, LineChart, Lock, PauseCircle, Radar, Scale, Search, Settings, ShieldCheck, Sparkles, Target, User, Wallet,
} from "lucide-react";
import { useSession } from "@/lib/client/session";
import { cn } from "@/lib/cn";
import { AgentAvatar, Logo, Spark } from "@/components/ui/bits";
import { Badge, Button, buttonStyles } from "@/components/ui/primitives";

const GITHUB = "https://github.com/TeevincsCrypt/afterbell";
const DOCS = `${GITHUB}#readme`;

function useLaunchDemo() {
  const { switchMode } = useSession();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    launch: async () => {
      setBusy(true);
      try {
        await switchMode("demo");
        router.push("/dashboard");
      } finally {
        setBusy(false);
      }
    },
  };
}

function Nav() {
  const demo = useLaunchDemo();
  return (
    <header className="sticky top-0 z-30 border-b border-white/60 bg-white/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link href="/"><Logo /></Link>
        <nav className="hidden items-center gap-7 text-[13.5px] text-muted md:flex">
          <a href="#protocol" className="hover:text-ink">Protocol</a>
          <a href="#how" className="hover:text-ink">How it works</a>
          <a href="#security" className="hover:text-ink">Security</a>
          <a href="#base" className="hover:text-ink">Base</a>
          <a href={DOCS} target="_blank" rel="noreferrer" className="hover:text-ink">Docs</a>
        </nav>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" className="hidden sm:inline-flex" loading={demo.busy} onClick={demo.launch}>Launch demo</Button>
          <Link href="/agents/new" className={buttonStyles({ variant: "primary", size: "sm" })}>Create Your Agent</Link>
        </div>
      </div>
    </header>
  );
}

/* ----------------------------------------------------------------- hero product frame */

function MiniSidebar() {
  const items = [
    { icon: LayoutGrid, label: "Dashboard", active: true },
    { icon: Inbox, label: "Approvals", badge: "1" },
    { icon: LineChart, label: "Markets" },
    { icon: Settings, label: "Settings" },
  ];
  return (
    <aside className="hidden w-[210px] shrink-0 flex-col border-r border-line/70 bg-surface-2/70 p-4 lg:flex">
      <Logo />
      <ul className="mt-7 space-y-1 text-[13px]">
        {items.map((i) => (
          <li key={i.label} className={cn("flex items-center gap-2.5 rounded-xl px-3 py-2", i.active ? "bg-white font-medium text-ink shadow-soft ring-1 ring-line" : "text-muted")}>
            <i.icon className={cn("h-4 w-4", i.active ? "text-brand" : "text-subtle")} />
            <span className="flex-1">{i.label}</span>
            {i.badge && <span className="flex h-5 w-5 items-center justify-center rounded-full bg-navy text-[10.5px] font-semibold text-white">{i.badge}</span>}
          </li>
        ))}
      </ul>
      <div className="mt-6 px-3 text-[12px] font-semibold text-ink-2">Your agents</div>
      <ul className="mt-2 space-y-1 text-[12.5px] text-muted">
        <li className="flex items-center gap-2 px-3 py-1.5"><AgentAvatar avatar="cpu" size="sm" /> AI Infrastructure…</li>
        <li className="flex items-center gap-2 px-3 py-1.5"><AgentAvatar avatar="shield" size="sm" /> Blue Chip Operator</li>
      </ul>
      <div className="mt-auto rounded-2xl bg-gradient-to-b from-brand-100/80 to-brand-50 p-3 ring-1 ring-brand-100">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-brand shadow-soft"><Wallet className="h-4 w-4" /></span>
          <div className="text-[12px]"><div className="font-semibold text-ink">0x7a3…91c2</div><div className="text-muted">Verified owner</div></div>
        </div>
        <div className={cn(buttonStyles({ variant: "primary", size: "sm" }), "mt-3 w-full")}>Create agent</div>
      </div>
    </aside>
  );
}

function MiniActivity() {
  const rows = [
    { icon: Scale, tone: "bg-warn-50 text-warn", who: "Rebalancing Agent", msg: "NVDA 40% vs 30% target. Proposal with 4 trades awaiting approval.", t: "2m" },
    { icon: ShieldCheck, tone: "bg-up-50 text-up", who: "Risk Analyst", msg: "All trades within $6,000 limit. Prices are last close — estimates only.", t: "2m" },
    { icon: Sparkles, tone: "bg-brand-50 text-brand", who: "Market Researcher", msg: "Reviewed 4 assets. NVDA DEX +2.7% vs reference after the close.", t: "3m" },
    { icon: User, tone: "bg-navy text-white", who: "Owner", msg: "Adopted target allocation v2.", t: "1d" },
  ];
  return (
    <aside className="hidden w-[280px] shrink-0 p-3 xl:block">
      <div className="flex h-full flex-col rounded-2xl border border-line bg-white p-4 shadow-card">
        <div className="flex items-center justify-between">
          <span className="text-[15px] font-semibold text-ink">Agent activity</span>
          <Badge tone="amber">Example</Badge>
        </div>
        <div className="mt-3 flex h-9 items-center gap-2 rounded-full border border-line px-3 text-[12.5px] text-subtle"><Search className="h-3.5 w-3.5" /> Search activity…</div>
        <ul className="mt-2 flex-1 divide-y divide-line/70">
          {rows.map((r) => (
            <li key={r.who} className="flex gap-2.5 py-3">
              <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full", r.tone)}><r.icon className="h-3.5 w-3.5" /></span>
              <div className="min-w-0">
                <div className="flex justify-between gap-2 text-[12px]"><span className="font-semibold text-ink">{r.who}</span><span className="text-subtle">{r.t}</span></div>
                <p className="mt-0.5 text-[12px] leading-snug text-muted">{r.msg}</p>
              </div>
            </li>
          ))}
        </ul>
        <div className={cn(buttonStyles({ variant: "primary", size: "sm" }), "w-full")}>Review proposal</div>
      </div>
    </aside>
  );
}

function Hero() {
  const demo = useLaunchDemo();
  return (
    <section className="relative px-4 pb-10 pt-10 sm:px-6 sm:pt-14">
      <div className="mx-auto max-w-7xl">
        <div className="ab-frame flex overflow-hidden rounded-[28px]">
          <MiniSidebar />
          <div className="flex min-w-0 flex-1 flex-col items-center px-5 pb-8 pt-10 text-center sm:px-10 sm:pt-14">
            <Badge tone="blue" className="mb-4">Built on Base · Agentic Stock Finance</Badge>
            <Spark size={120} className="animate-fade-up" />
            <h1 className="mt-3 max-w-3xl text-[34px] font-semibold leading-[1.08] tracking-[-0.025em] text-ink sm:text-[52px] animate-fade-up">
              Your AI agent.<br /><span className="bg-gradient-to-r from-brand to-[#5b93ff] bg-clip-text text-transparent">Its own stock treasury.</span>
            </h1>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted sm:text-[16px] animate-fade-up">
              Create autonomous financial agents that research tokenized stocks, manage portfolios and execute strategies under your rules.
            </p>
            <div className="mt-7 flex flex-col items-center gap-2.5 sm:flex-row animate-fade-up">
              <Link href="/agents/new" className={buttonStyles({ variant: "primary", size: "lg" })}>Create Your Agent <ArrowRight className="h-4 w-4" /></Link>
              <a href="#protocol" className={buttonStyles({ variant: "secondary", size: "lg" })}>Explore the Protocol</a>
            </div>
            <button onClick={demo.launch} disabled={demo.busy} className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-brand hover:underline disabled:opacity-60">
              <FlaskConical className="h-3.5 w-3.5" /> {demo.busy ? "Preparing demo workspace…" : "No wallet? Try the simulated demo"}
            </button>

            <div className="mt-10 grid w-full max-w-3xl grid-cols-1 gap-3 text-left sm:grid-cols-3">
              {[
                { icon: FileSearch, title: "Research", body: "Agents review tokenized-stock data and explain what they see." },
                { icon: Target, title: "Propose", body: "Strategies become allocations and rebalancing trades." },
                { icon: Lock, title: "Enforce", body: "Contracts enforce limits. You approve every trade." },
              ].map((c) => (
                <div key={c.title} className="rounded-2xl border border-line bg-white p-4 shadow-card">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand"><c.icon className="h-[18px] w-[18px]" /></span>
                  <div className="mt-4 text-sm font-semibold text-ink">{c.title}</div>
                  <div className="mt-1 text-[12.5px] leading-snug text-muted">{c.body}</div>
                </div>
              ))}
            </div>
            <div className="mt-4 w-full max-w-3xl rounded-2xl border border-line bg-white/85 p-3 text-left shadow-card">
              <div className="flex items-center gap-2 px-1.5 pt-1 text-[13px] text-subtle"><Sparkles className="h-4 w-4 text-brand" /> Check concentration in semiconductors and propose a rebalance…</div>
              <div className="mt-3 flex items-center gap-2">
                <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 text-[12.5px] text-ink-2"><Bot className="h-3.5 w-3.5 text-muted" /> AI Infrastructure Hunter</span>
                <span className="hidden h-8 items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 text-[12.5px] text-ink-2 sm:inline-flex"><Scale className="h-3.5 w-3.5 text-muted" /> Check drift</span>
                <span className="ml-auto flex h-9 w-9 items-center justify-center rounded-full bg-navy text-white shadow-pill"><ArrowUp className="h-4 w-4" /></span>
              </div>
            </div>
            <p className="mt-3 text-[11.5px] text-subtle">Product preview with example content — not live data.</p>
          </div>
          <MiniActivity />
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------- sections */

function SectionHead({ eyebrow, title, body, id }: { eyebrow: string; title: string; body?: string; id?: string }) {
  return (
    <div id={id} className="mx-auto max-w-2xl scroll-mt-24 text-center">
      <div className="text-[12px] font-semibold uppercase tracking-[0.14em] text-brand">{eyebrow}</div>
      <h2 className="mt-2 text-[28px] font-semibold tracking-tight text-ink sm:text-[36px]">{title}</h2>
      {body && <p className="mt-3 text-[15px] leading-relaxed text-muted">{body}</p>}
    </div>
  );
}

function Explainer() {
  return (
    <section className="px-4 py-20 sm:px-6">
      <SectionHead
        id="protocol"
        eyebrow="The protocol"
        title="Not a chatbot with stock tips. A treasury with a mandate."
        body="Each AfterBell agent is an onchain entity with an owner, a dedicated treasury, an investment mandate and limits the contracts enforce. The agent does the research. You control the money."
      />
      <div className="mx-auto mt-12 grid max-w-6xl gap-4 md:grid-cols-3">
        {[
          { icon: Landmark, title: "A treasury per agent", body: "Every agent is deployed with its own EIP-1167 treasury contract, owned by your wallet and separate from your wallet balance." },
          { icon: Target, title: "A mandate, hashed onchain", body: "Objective, eligible assets, target weights and risk limits are hashed and recorded in the AgentRegistry. Changes are auditable." },
          { icon: Inbox, title: "Proposals, never surprises", body: "Agents turn research into proposals with reasons, prices, timestamps and risk checks. Nothing moves without your approval." },
        ].map((f) => (
          <div key={f.title} className="rounded-3xl border border-line bg-white p-6 shadow-card">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-brand-50 text-brand"><f.icon className="h-5 w-5" /></span>
            <h3 className="mt-5 text-[16px] font-semibold text-ink">{f.title}</h3>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">{f.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    { icon: Sparkles, title: "AI research", body: "The Market Researcher reviews reference prices, DEX prices, freshness and (optionally) news — and cites only what it actually retrieved." },
    { icon: Bot, title: "Strategy proposal", body: "The Portfolio Strategist proposes weights within your mandate and explains each pick." },
    { icon: ShieldCheck, title: "Risk validation", body: "Deterministic checks reject concentration, sector, data-age, trade-size and drawdown violations." },
    { icon: User, title: "Owner approval", body: "You review trades, before/after weights and reasoning, then sign your decision." },
    { icon: Lock, title: "Contract execution", body: "Only approved actions, through allowlisted routes, within onchain trade and daily limits." },
  ];
  return (
    <section id="how" className="scroll-mt-24 bg-white/60 px-4 py-20 sm:px-6">
      <SectionHead eyebrow="How it works" title="From research to execution — with you in the loop" />
      <ol className="mx-auto mt-12 grid max-w-6xl gap-3 md:grid-cols-5">
        {steps.map((s, i) => (
          <li key={s.title} className="relative rounded-3xl border border-line bg-white p-5 shadow-card">
            <div className="flex items-center justify-between">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white"><s.icon className="h-4 w-4" /></span>
              <span className="text-[12px] font-semibold text-subtle">0{i + 1}</span>
            </div>
            <h3 className="mt-4 text-[14.5px] font-semibold text-ink">{s.title}</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{s.body}</p>
            {i < steps.length - 1 && <ArrowRight className="absolute -right-3 top-1/2 z-10 hidden h-5 w-5 -translate-y-1/2 rounded-full bg-white p-0.5 text-brand ring-1 ring-line md:block" />}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Features() {
  const items = [
    { icon: Scale, title: "Drift-aware rebalancing", body: "Detects allocation drift beyond your threshold and sizes trades from the latest usable prices — sells first, capped by limits." },
    { icon: Radar, title: "Market integrity scanner", body: "Flags reference-vs-DEX gaps, stale prints, thin liquidity and unusual moves. Never labelled as arbitrage." },
    { icon: Clock3, title: "Works after the bell", body: "When markets close, agents keep researching and clearly mark closing prints as not executable." },
    { icon: FileSearch, title: "Evidence-first reports", body: "Summary, observations, allocations, risk, sources, confidence and freshness in every report." },
    { icon: PauseCircle, title: "Emergency pause", body: "Owner or protocol guardian can pause a treasury. Owner withdrawals stay available while paused." },
    { icon: CheckCircle2, title: "Complete audit trail", body: "Every agent step, owner decision and verified transaction is recorded and labelled by data origin." },
  ];
  return (
    <section className="px-4 py-20 sm:px-6">
      <SectionHead eyebrow="Treasury agents" title="Meaningful financial work, safely bounded" />
      <div className="mx-auto mt-12 grid max-w-6xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((f) => (
          <div key={f.title} className="rounded-3xl border border-line bg-white p-6 shadow-card">
            <f.icon className="h-5 w-5 text-brand" />
            <h3 className="mt-4 text-[15px] font-semibold text-ink">{f.title}</h3>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{f.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Security() {
  const rows = [
    ["Only the owner can approve, execute, withdraw or change limits", "Onchain"],
    ["Max trade amount and max daily volume", "Onchain"],
    ["Asset allowlist (protocol-verified tokens only)", "Onchain"],
    ["Allowlisted swap adapters — no arbitrary calls", "Onchain"],
    ["Replay protection, expiry, exact-action hashing", "Onchain"],
    ["Emergency pause (owner or guardian)", "Onchain"],
    ["Per-asset / per-sector concentration and drawdown", "Risk engine"],
    ["Price-data freshness requirement", "Risk engine"],
  ];
  return (
    <section id="security" className="scroll-mt-24 bg-white/60 px-4 py-20 sm:px-6">
      <SectionHead eyebrow="Security architecture" title="The AI never holds the keys" body="The AI has no onchain role at all. A designated proposer key can only propose. Smart contracts — not prompts — decide what is allowed." />
      <div className="mx-auto mt-12 grid max-w-6xl items-center gap-6 lg:grid-cols-2">
        <div className="rounded-3xl border border-line bg-white p-6 shadow-card">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center text-[12.5px]">
            <div className="rounded-2xl bg-brand-50 p-4"><Bot className="mx-auto h-5 w-5 text-brand" /><div className="mt-2 font-semibold text-ink">AI agents</div><div className="text-muted">research · propose</div></div>
            <ArrowRight className="h-4 w-4 text-subtle" />
            <div className="rounded-2xl bg-up-50 p-4"><ShieldCheck className="mx-auto h-5 w-5 text-up" /><div className="mt-2 font-semibold text-ink">Risk engine</div><div className="text-muted">validate · block</div></div>
          </div>
          <div className="my-3 flex justify-center"><ArrowRight className="h-4 w-4 rotate-90 text-subtle" /></div>
          <div className="rounded-2xl bg-navy p-4 text-center text-white"><User className="mx-auto h-5 w-5" /><div className="mt-2 text-[13px] font-semibold">Owner wallet</div><div className="text-[12px] text-white/70">signs approval</div></div>
          <div className="my-3 flex justify-center"><ArrowRight className="h-4 w-4 rotate-90 text-subtle" /></div>
          <div className="grid grid-cols-2 gap-3 text-center text-[12.5px]">
            <div className="rounded-2xl border border-brand-100 p-4"><Inbox className="mx-auto h-5 w-5 text-brand" /><div className="mt-2 font-semibold text-ink">ApprovalManager</div><div className="text-muted">expiry · nonce · hash</div></div>
            <div className="rounded-2xl border border-brand-100 p-4"><Landmark className="mx-auto h-5 w-5 text-brand" /><div className="mt-2 font-semibold text-ink">AgentTreasury</div><div className="text-muted">limits · allowlist · pause</div></div>
          </div>
        </div>
        <div className="overflow-hidden rounded-3xl border border-line bg-white shadow-card">
          <table className="w-full text-[13.5px]">
            <thead className="bg-surface-2"><tr className="text-left text-[11.5px] uppercase tracking-wide text-subtle"><th className="px-5 py-3">Guarantee</th><th className="px-5 py-3">Enforced by</th></tr></thead>
            <tbody className="divide-y divide-line/70">
              {rows.map(([g, by]) => (
                <tr key={g}><td className="px-5 py-3 text-ink-2">{g}</td><td className="px-5 py-3"><Badge tone={by === "Onchain" ? "blue" : "violet"}>{by}</Badge></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function BaseIntegration() {
  return (
    <section id="base" className="scroll-mt-24 px-4 py-20 sm:px-6">
      <SectionHead eyebrow="Base integration" title="Built for tokenized stocks on Base" />
      <div className="mx-auto mt-12 grid max-w-6xl gap-4 md:grid-cols-2 lg:grid-cols-4">
        {[
          { icon: Building2, title: "Base contracts", body: "AgentRegistry, AgentTreasury, ApprovalManager and StrategyRegistry — Foundry-tested, targeting Base Sepolia and Base." },
          { icon: Cpu, title: "Tokenized Stocks API", body: "A pluggable adapter for the official Base tokenized-stock resources: token registry and reference prices." },
          { icon: LineChart, title: "Reference & DEX data", body: "Pyth equity reference feeds and Base DEX pools, each with source, timestamp and freshness." },
          { icon: CircleDollarSign, title: "USDC treasuries", body: "Treasuries are denominated in USDC on Base; every trade routes through the denomination asset." },
        ].map((c) => (
          <div key={c.title} className="rounded-3xl border border-line bg-white p-6 shadow-card">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-brand text-white"><c.icon className="h-5 w-5" /></span>
            <h3 className="mt-5 text-[15px] font-semibold text-ink">{c.title}</h3>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{c.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function ExampleInterface() {
  const rows = [
    { s: "NVDA", cur: 40, tgt: 30, c: "#0052ff" },
    { s: "MSFT", cur: 23, tgt: 25, c: "#f47230" },
    { s: "GOOG", cur: 22, tgt: 25, c: "#00b894" },
    { s: "AAPL", cur: 15, tgt: 20, c: "#f2a600" },
  ];
  return (
    <section className="bg-white/60 px-4 py-20 sm:px-6">
      <SectionHead eyebrow="Example agent" title="See drift. Inspect the proposal. Decide." body="An example interface with simulated data — the same flow judges can run end-to-end in the demo workspace." />
      <div className="mx-auto mt-12 max-w-5xl rounded-3xl border border-line bg-white p-6 shadow-float">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3"><AgentAvatar avatar="cpu" /><div><div className="font-semibold text-ink">AI Infrastructure Hunter</div><div className="text-[12.5px] text-muted">AI & semiconductors mandate</div></div></div>
          <div className="flex gap-2"><Badge tone="amber">Simulated example</Badge><Badge tone="red">Drift 10pp</Badge></div>
        </div>
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="space-y-3.5">
            {rows.map((r) => (
              <div key={r.s} className="grid grid-cols-[48px_1fr_92px] items-center gap-3 text-[12.5px]">
                <span className="font-semibold text-ink-2">{r.s}</span>
                <div className="relative h-2.5 rounded-full bg-surface-2 ring-1 ring-line">
                  <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${r.cur * 2}%`, background: r.c }} />
                  <div className="absolute -top-1 h-4.5 w-0.5 rounded bg-navy" style={{ left: `${r.tgt * 2}%` }} />
                </div>
                <span className="ab-num text-right text-muted">{r.cur}% <span className="text-subtle">/ {r.tgt}%</span></span>
              </div>
            ))}
            <p className="text-[11.5px] text-subtle">Bar = current weight · tick = target</p>
          </div>
          <div className="rounded-2xl border border-brand-100 bg-brand-50/50 p-4">
            <div className="text-[13px] font-semibold text-ink">Proposal · 4 trades · ≈ $10,000</div>
            <ul className="mt-3 space-y-1.5 text-[12.5px]">
              <li className="flex justify-between"><span><Badge tone="red">SELL</Badge> NVDA</span><span className="ab-num text-ink-2">≈ $5,000</span></li>
              <li className="flex justify-between"><span><Badge tone="green">BUY</Badge> AAPL</span><span className="ab-num text-ink-2">≈ $2,500</span></li>
              <li className="flex justify-between"><span><Badge tone="green">BUY</Badge> GOOG</span><span className="ab-num text-ink-2">≈ $1,500</span></li>
              <li className="flex justify-between"><span><Badge tone="green">BUY</Badge> MSFT</span><span className="ab-num text-ink-2">≈ $1,000</span></li>
            </ul>
            <div className="mt-4 flex gap-2"><span className={buttonStyles({ variant: "primary", size: "sm" })}>Approve</span><span className={buttonStyles({ variant: "danger", size: "sm" })}>Reject</span></div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Credit() {
  return (
    <section className="px-4 py-20 sm:px-6">
      <div className="mx-auto grid max-w-6xl items-center gap-8 rounded-[28px] border border-line bg-gradient-to-br from-white to-brand-50 p-8 shadow-card md:grid-cols-[1.2fr_1fr] md:p-12">
        <div>
          <Badge tone="violet">Upcoming capability · not live</Badge>
          <h2 className="mt-4 text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">Stock-backed credit for agent treasuries</h2>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">
            A future module would let an eligible treasury borrow against supported tokenized stocks. It will not ship until every prerequisite is real.
          </p>
        </div>
        <ul className="grid grid-cols-2 gap-2 text-[13px]">
          {["Oracle-grade collateral valuation", "Collateral eligibility rules", "Loan-to-value limits", "Liquidation thresholds", "Repayment logic", "Lending liquidity", "Liquidation handling", "Independent audit"].map((x) => (
            <li key={x} className="rounded-xl border border-line bg-white px-3 py-2.5 text-ink-2">{x}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function CTA() {
  const demo = useLaunchDemo();
  return (
    <section className="px-4 pb-16 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col items-center rounded-[28px] bg-navy px-6 py-14 text-center text-white shadow-float">
        <Spark size={84} />
        <h2 className="mt-2 text-[28px] font-semibold tracking-tight sm:text-[36px]">The stock market closes. Intelligence doesn&apos;t.</h2>
        <p className="mt-3 max-w-lg text-[15px] text-white/70">Create an agent with its own treasury, mandate and enforceable permissions — or explore the full flow in the demo.</p>
        <div className="mt-7 flex flex-col gap-2.5 sm:flex-row">
          <Link href="/agents/new" className={cn(buttonStyles({ size: "lg" }), "bg-white text-navy hover:bg-brand-50")}>Create Your Agent</Link>
          <Button size="lg" variant="accent" loading={demo.busy} onClick={demo.launch}>Launch the demo</Button>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-line/70 bg-white/70 px-4 py-10 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 md:flex-row md:items-start md:justify-between">
        <div className="max-w-sm">
          <Logo />
          <p className="mt-3 text-[13px] text-muted">Built for the <a className="font-medium text-brand hover:underline" href="https://www.base.org/stocksmaxxing" target="_blank" rel="noreferrer">Base Stocks Maxxing Season</a> hackathon — Agentic Stock Finance (primary) and Programmable Stock Markets (secondary).</p>
          <p className="mt-3 text-[12px] text-subtle">AfterBell is experimental software. Nothing here is investment advice. AI analysis does not guarantee returns. Testnet tokens have no value.</p>
        </div>
        <div className="grid grid-cols-2 gap-10 text-[13px]">
          <ul className="space-y-2">
            <li className="font-semibold text-ink">Product</li>
            <li><Link href="/dashboard" className="text-muted hover:text-ink">Dashboard</Link></li>
            <li><Link href="/markets" className="text-muted hover:text-ink">Markets</Link></li>
            <li><Link href="/approvals" className="text-muted hover:text-ink">Approvals</Link></li>
          </ul>
          <ul className="space-y-2">
            <li className="font-semibold text-ink">Developers</li>
            <li><a href={DOCS} target="_blank" rel="noreferrer" className="text-muted hover:text-ink">Documentation</a></li>
            <li><a href={GITHUB} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-muted hover:text-ink"><GitBranch className="h-3.5 w-3.5" /> GitHub</a></li>
            <li><a href={`${GITHUB}/tree/main/contracts`} target="_blank" rel="noreferrer" className="text-muted hover:text-ink">Contracts</a></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}

export function Landing() {
  return (
    <div className="ab-backdrop min-h-screen">
      <Nav />
      <Hero />
      <Explainer />
      <HowItWorks />
      <Features />
      <Security />
      <BaseIntegration />
      <ExampleInterface />
      <Credit />
      <CTA />
      <Footer />
    </div>
  );
}
