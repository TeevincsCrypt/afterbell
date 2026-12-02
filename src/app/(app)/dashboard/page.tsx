"use client";

import Link from "next/link";
import { useMemo } from "react";
import { AlertTriangle, ArrowRight, Inbox, LineChart, Plus, Radar } from "lucide-react";
import { useApi } from "@/lib/client/api";
import { useSession } from "@/lib/client/session";
import { isMarketOpen } from "@/lib/market/session";
import { pct, usd } from "@/lib/format";
import { cn } from "@/lib/cn";
import { AgentAvatar, OriginBadge, Spark } from "@/components/ui/bits";
import { Badge, Card, CardHeader, EmptyState, ErrorNote, Skeleton, Stat, buttonStyles } from "@/components/ui/primitives";
import { AllocationDonut, Legend, ValueHistory, colorMap } from "@/components/charts/charts";
import { CommandBar } from "@/components/agents/command-bar";
import { ActivityFeed } from "@/components/agents/activity-feed";
import type { AuditEvent, DataOrigin, OnchainTreasury, RiskAlert } from "@/lib/types";

interface DashboardData {
  mode: string;
  agents: { id: string; name: string; avatar: string; status: string; mandate: string; onchain: OnchainTreasury; totalValueUsd: number | null; origin: DataOrigin; maxDriftPct: number }[];
  totals: { valueUsd: number | null; cashUsd: number; allocatedUsd: number };
  exposure: { symbol: string; valueUsd: number; origin: DataOrigin }[];
  pendingApprovals: number;
  alerts: RiskAlert[];
  events: AuditEvent[];
  history: { day: string; totalValueUsd: number }[];
  historyOrigin: DataOrigin;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default function DashboardPage() {
  const { data, isLoading, error } = useApi<DashboardData>(["dashboard"], "/api/dashboard");
  const { mode } = useSession();
  const marketOpen = isMarketOpen(undefined);
  const agentNames = useMemo(() => Object.fromEntries((data?.agents ?? []).map((a) => [a.id, a.name])), [data]);
  const exposureTotal = (data?.exposure ?? []).reduce((s, e) => s + e.valueUsd, 0);
  const colors = colorMap((data?.exposure ?? []).map((e) => e.symbol));
  const dataOrigin: DataOrigin = mode === "demo" ? "simulated" : data?.agents.some((a) => a.origin === "onchain") ? "onchain" : "unavailable";

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0">
        {/* Hero */}
        <section className="flex flex-col items-center pt-2 text-center animate-fade-up">
          <Spark size={92} />
          <h1 suppressHydrationWarning className="mt-2 text-[28px] font-semibold tracking-tight text-ink sm:text-[34px]">{greeting()}.</h1>
          <p className="mt-1.5 text-sm text-muted">
            US market is{" "}
            <span className={cn("font-medium", marketOpen ? "text-up" : "text-violet")}>{marketOpen ? "open" : "closed"}</span>
            {marketOpen ? "." : " — your agents keep researching after the bell."}
          </p>

          <div className="mt-6 grid w-full max-w-3xl grid-cols-1 gap-3 sm:grid-cols-3">
            <QuickCard href="/agents/new" icon={<Plus className="h-5 w-5" />} title="Create an agent" body="Define a mandate, treasury and risk rules." />
            <QuickCard
              href="/approvals"
              icon={<Inbox className="h-5 w-5" />}
              title="Review approvals"
              body={data ? `${data.pendingApprovals} proposal${data.pendingApprovals === 1 ? "" : "s"} waiting for you.` : "Agent proposals waiting for you."}
              highlight={(data?.pendingApprovals ?? 0) > 0}
            />
            <QuickCard href="/markets" icon={<Radar className="h-5 w-5" />} title="Scan markets" body="Reference vs DEX prices and data freshness." />
          </div>
          <div className="mt-4 w-full max-w-3xl text-left">
            <CommandBar agents={(data?.agents ?? []).filter((a) => a.status === "active").map((a) => ({ id: a.id, name: a.name }))} />
          </div>
        </section>

        <ErrorNote error={error} className="mt-6" />

        {/* KPIs */}
        <section className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {isLoading || !data ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[98px] rounded-2xl" />)
          ) : (
            <>
              <Stat label="Total treasury value" value={usd(data.totals.valueUsd)} badge={<OriginBadge origin={dataOrigin} />} sub={data.totals.valueUsd == null ? "Some prices unavailable" : `${usd(data.totals.cashUsd)} cash`} />
              <Stat label="Active agents" value={data.agents.filter((a) => a.status === "active").length} sub={`${data.agents.length} total`} />
              <Stat label="Allocated to stocks" value={usd(data.totals.allocatedUsd)} sub={data.totals.valueUsd ? pct((data.totals.allocatedUsd / data.totals.valueUsd) * 100) + " of treasury" : "—"} />
              <Stat label="Pending approvals" value={data.pendingApprovals} sub={data.alerts.length ? `${data.alerts.length} open risk alert${data.alerts.length > 1 ? "s" : ""}` : "No open alerts"} badge={data.pendingApprovals > 0 ? <Badge tone="blue">Action</Badge> : undefined} />
            </>
          )}
        </section>

        {data && data.agents.length === 0 ? (
          <Card className="mt-6">
            <EmptyState
              icon={<Spark size={40} />}
              title="Create your first treasury agent"
              body="An agent gets its own treasury, an investment mandate and risk limits. It researches tokenized stocks and proposes trades — you approve every one."
              action={
                <Link href="/agents/new" className={buttonStyles({ variant: "primary" })}>
                  <Plus className="h-4 w-4" /> Create agent
                </Link>
              }
            />
          </Card>
        ) : (
          <>
            <section className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
              <Card>
                <CardHeader title="Portfolio value" subtitle="Recorded snapshots only — nothing is back-filled" action={data && <OriginBadge origin={data.history.length ? data.historyOrigin : "unavailable"} />} icon={<LineChart className="h-4 w-4" />} />
                <div className="px-3 pb-4 pt-3">{data ? <ValueHistory points={data.history.map((h) => ({ t: h.day, value: h.totalValueUsd }))} /> : <Skeleton className="h-[200px]" />}</div>
              </Card>
              <Card>
                <CardHeader title="Portfolio exposure" subtitle="Across all agent treasuries" />
                <div className="grid grid-cols-[150px_1fr] items-center gap-4 p-5">
                  <AllocationDonut height={150} colors={colors} data={(data?.exposure ?? []).map((e) => ({ symbol: e.symbol, value: exposureTotal ? (e.valueUsd / exposureTotal) * 100 : 0 }))} centerValue={String(data?.exposure.length ?? 0)} centerLabel="assets" />
                  <Legend columns={1} colors={colors} items={(data?.exposure ?? []).slice(0, 8).map((e) => ({ symbol: e.symbol, value: exposureTotal ? (e.valueUsd / exposureTotal) * 100 : 0 }))} />
                </div>
              </Card>
            </section>

            <section className="mt-6">
              <Card>
                <CardHeader title="Agents" subtitle="Each agent owns a separate treasury" action={<Link href="/agents/new" className={buttonStyles({ variant: "secondary", size: "sm" })}><Plus className="h-3.5 w-3.5" /> New</Link>} />
                <div className="mt-3 divide-y divide-line/70">
                  {(data?.agents ?? []).map((a) => (
                    <Link key={a.id} href={`/agents/${a.id}`} className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-surface-2/70">
                      <AgentAvatar avatar={a.avatar} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-ink">{a.name}</span>
                          {a.status !== "active" && <Badge tone="amber">{a.status}</Badge>}
                        </div>
                        <div className="text-[12px] text-muted">{a.mandate.replace(/_/g, " ")} · {a.onchain.status === "confirmed" ? "treasury onchain" : mode === "demo" ? "simulated treasury" : "not deployed"}</div>
                      </div>
                      <div className="hidden text-right sm:block">
                        <div className="ab-num text-sm font-semibold text-ink">{usd(a.totalValueUsd)}</div>
                        <div className={cn("text-[12px]", a.maxDriftPct >= 5 ? "text-warn" : "text-subtle")}>max drift {pct(a.maxDriftPct)}</div>
                      </div>
                      <OriginBadge origin={a.origin} />
                      <ArrowRight className="h-4 w-4 text-subtle" />
                    </Link>
                  ))}
                </div>
              </Card>
            </section>

            {data && data.alerts.length > 0 && (
              <section className="mt-6">
                <Card>
                  <CardHeader title="Risk alerts" icon={<AlertTriangle className="h-4 w-4" />} />
                  <ul className="mt-2 divide-y divide-line/70">
                    {data.alerts.map((al) => (
                      <li key={al.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                        <Badge tone={al.severity === "high" ? "red" : al.severity === "medium" ? "amber" : "neutral"}>{al.severity}</Badge>
                        <span className="flex-1 text-ink-2">{al.message}</span>
                        <Link href={`/agents/${al.agentId}`} className="text-[12px] font-medium text-brand hover:underline">{agentNames[al.agentId] ?? "Agent"}</Link>
                      </li>
                    ))}
                  </ul>
                </Card>
              </section>
            )}
          </>
        )}
      </div>

      {/* Right rail — agent activity */}
      <aside className="xl:sticky xl:top-24 xl:h-[calc(100vh-120px)]">
        <Card className="flex h-full flex-col p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[17px] font-semibold tracking-tight text-ink">Agent activity</h2>
            <Badge tone="blue">Audit log</Badge>
          </div>
          {data ? <ActivityFeed events={data.events} agentNames={agentNames} compact /> : <Skeleton className="h-64" />}
          <Link href="/agents/new" className={cn(buttonStyles({ variant: "primary" }), "mt-3 w-full")}>
            Create new agent
          </Link>
        </Card>
      </aside>
    </div>
  );
}

function QuickCard({ href, icon, title, body, highlight }: { href: string; icon: React.ReactNode; title: string; body: string; highlight?: boolean }) {
  return (
    <Link href={href} className={cn("group rounded-2xl border bg-white p-4 text-left shadow-card transition hover:-translate-y-0.5 hover:shadow-float", highlight ? "border-brand-200" : "border-line")}>
      <div className={cn("flex h-9 w-9 items-center justify-center rounded-xl", highlight ? "bg-brand text-white" : "bg-brand-50 text-brand")}>{icon}</div>
      <div className="mt-4 text-sm font-semibold text-ink">{title}</div>
      <div className="mt-1 text-[12.5px] leading-snug text-muted">{body}</div>
    </Link>
  );
}
