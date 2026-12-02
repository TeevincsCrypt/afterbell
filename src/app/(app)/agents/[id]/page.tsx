"use client";

import Link from "next/link";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, FileText, Inbox, Scale, Sparkles, X } from "lucide-react";
import { api } from "@/lib/client/api";
import { pct, timeAgo, timeUntil, usd } from "@/lib/format";
import { useAgent } from "@/components/agents/use-agent";
import { TreasuryPanel } from "@/components/agents/treasury-panel";
import { CurrentVsTarget } from "@/components/charts/charts";
import { OriginBadge } from "@/components/ui/bits";
import { Badge, Button, Card, CardHeader, ErrorNote, Notice, Skeleton, Stat, buttonStyles } from "@/components/ui/primitives";

export default function AgentOverview() {
  const { data } = useAgent();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<null | "research" | "rebalance">(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  if (!data) return <Skeleton className="h-96 rounded-2xl" />;
  const { agent, portfolio, drift, alerts, proposals, latestReport } = data;
  const pending = proposals.filter((p) => p.status === "pending");
  const maxDrift = drift[0];

  async function act(kind: "research" | "rebalance") {
    setBusy(kind);
    setErr(null);
    setMsg(null);
    try {
      if (kind === "research") {
        await api(`/api/agents/${agent.id}/research`, { body: {} });
        setMsg("New research report generated.");
      } else {
        const r = await api<{ message: string }>(`/api/agents/${agent.id}/rebalance`, { method: "POST" });
        setMsg(r.message);
      }
      await qc.invalidateQueries();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Treasury value" value={usd(portfolio.totalValueUsd)} badge={<OriginBadge origin={portfolio.origin} />} sub={portfolio.totalValueUsd == null ? "Price data incomplete" : `${usd(portfolio.cashUsd)} cash`} />
        <Stat label="Max allocation drift" value={maxDrift ? pct(Math.abs(maxDrift.driftPct)) : "—"} sub={maxDrift ? `${maxDrift.symbol} vs ${agent.risk.driftThresholdPct}pp threshold` : "No positions"} badge={maxDrift && Math.abs(maxDrift.driftPct) >= agent.risk.driftThresholdPct ? <Badge tone="amber">Drift</Badge> : undefined} />
        <Stat label="Pending approvals" value={pending.length} sub={pending.length ? "Awaiting your decision" : "Nothing to review"} />
        <Stat label="Open risk alerts" value={alerts.length} sub={`${agent.risk.maxAssetAllocationPct}% max per asset`} />
      </div>

      {portfolio.notes.map((n) => (
        <Notice key={n} tone={agent.mode === "demo" ? "amber" : "neutral"}>{n}</Notice>
      ))}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Card>
            <CardHeader
              title="Current vs target allocation"
              subtitle="Target weights are the owner-approved strategy"
              action={<Link href={`/agents/${agent.id}/portfolio`} className={buttonStyles({ variant: "ghost", size: "sm" })}>Portfolio <ArrowRight className="h-3.5 w-3.5" /></Link>}
            />
            <div className="px-3 pb-4 pt-3">
              <CurrentVsTarget rows={drift.map((d) => ({ symbol: d.symbol, current: d.currentPct, target: d.targetPct })).sort((a, b) => b.target - a.target)} />
            </div>
          </Card>

          <Card>
            <CardHeader title="Run the agent" subtitle="Research → strategy → risk validation → proposal. You approve every trade." icon={<Sparkles className="h-4 w-4" />} />
            <div className="flex flex-wrap gap-2 px-5 pb-5 pt-4">
              <Button variant="primary" loading={busy === "research"} disabled={busy !== null || agent.status !== "active"} onClick={() => act("research")}>
                <Sparkles className="h-4 w-4" /> Run research
              </Button>
              <Button variant="secondary" loading={busy === "rebalance"} disabled={busy !== null || agent.status !== "active"} onClick={() => act("rebalance")}>
                <Scale className="h-4 w-4" /> Check drift & propose rebalance
              </Button>
              {agent.status !== "active" && <span className="self-center text-xs text-warn">Agent is paused.</span>}
            </div>
            {(msg || err) ? (
              <div className="px-5 pb-5">
                {msg && <Notice tone="blue">{msg}</Notice>}
                <ErrorNote error={err} />
              </div>
            ) : null}
          </Card>

          {latestReport && (
            <Card>
              <CardHeader
                title="Latest research"
                subtitle={`${timeAgo(latestReport.createdAt)} · ${latestReport.engine.provider === "groq" ? latestReport.engine.model : "rule-based engine"}`}
                icon={<FileText className="h-4 w-4" />}
                action={<Link href={`/agents/${agent.id}/research`} className={buttonStyles({ variant: "ghost", size: "sm" })}>Open <ArrowRight className="h-3.5 w-3.5" /></Link>}
              />
              <div className="px-5 pb-5 pt-3">
                <p className="text-sm leading-relaxed text-ink-2">{latestReport.summary}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge tone="violet">Confidence {latestReport.confidence}/100 (model-estimated)</Badge>
                  <Badge tone={latestReport.risk.verdict === "pass" ? "green" : latestReport.risk.verdict === "warn" ? "amber" : "red"}>Risk {latestReport.risk.verdict}</Badge>
                  <OriginBadge origin={latestReport.origin} />
                </div>
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-5">
          {pending.length > 0 && (
            <Card className="border-brand-200">
              <CardHeader title="Pending proposals" icon={<Inbox className="h-4 w-4" />} />
              <ul className="mt-2 divide-y divide-line/70">
                {pending.map((p) => (
                  <li key={p.id}>
                    <Link href={`/approvals?p=${p.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-surface-2/60">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-ink">{p.title}</div>
                        <div className="text-[12px] text-muted">{usd(p.trades.reduce((s, t) => s + t.estValueUsd, 0))} · expires {timeUntil(p.expiresAt)}</div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-subtle" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <TreasuryPanel data={data} />
          <Card>
            <CardHeader title="Risk alerts" icon={<AlertTriangle className="h-4 w-4" />} />
            <ul className="mt-2 divide-y divide-line/70 pb-2">
              {alerts.length === 0 && <li className="px-5 py-4 text-sm text-subtle">No open alerts.</li>}
              {alerts.map((a) => (
                <li key={a.id} className="flex items-start gap-2.5 px-5 py-3">
                  <Badge tone={a.severity === "high" ? "red" : a.severity === "medium" ? "amber" : "neutral"}>{a.severity}</Badge>
                  <span className="flex-1 text-[13px] text-ink-2">{a.message}</span>
                  <button
                    aria-label="Dismiss alert"
                    className="rounded-md p-1 text-subtle hover:bg-surface-2 hover:text-ink"
                    onClick={async () => {
                      await api(`/api/agents/${agent.id}`, { method: "PATCH", body: { resolveAlert: a.id } });
                      await qc.invalidateQueries();
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Mandate & limits" />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-5 pb-5 pt-4 text-[13px]">
              <div><dt className="text-muted">Mandate</dt><dd className="font-medium capitalize text-ink">{agent.mandate.type.replace(/_/g, " ")}</dd></div>
              <div><dt className="text-muted">Universe</dt><dd className="font-medium text-ink">{agent.mandate.universe.join(", ")}</dd></div>
              <div><dt className="text-muted">Max per asset</dt><dd className="font-medium text-ink">{agent.risk.maxAssetAllocationPct}%</dd></div>
              <div><dt className="text-muted">Max per sector</dt><dd className="font-medium text-ink">{agent.risk.maxSectorExposurePct}%</dd></div>
              <div><dt className="text-muted">Max trade</dt><dd className="font-medium text-ink">{usd(agent.risk.maxTradeUsd)}</dd></div>
              <div><dt className="text-muted">Max daily</dt><dd className="font-medium text-ink">{usd(agent.risk.maxDailyUsd)}</dd></div>
              <div><dt className="text-muted">Drawdown halt</dt><dd className="font-medium text-ink">{agent.risk.maxDrawdownPct}%</dd></div>
              <div><dt className="text-muted">Max data age</dt><dd className="font-medium text-ink">{agent.risk.maxDataAgeHours}h</dd></div>
              <div className="col-span-2"><dt className="text-muted">Execution</dt><dd className="font-medium text-ink">Human approval required for every transaction</dd></div>
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}
