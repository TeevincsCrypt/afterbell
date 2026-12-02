"use client";

import { useAgent } from "@/components/agents/use-agent";
import { AssetTable } from "@/components/agents/asset-table";
import { AllocationDonut, CurrentVsTarget, Legend, ValueHistory, colorMap } from "@/components/charts/charts";
import { OriginBadge } from "@/components/ui/bits";
import { Card, CardHeader, Notice, Skeleton } from "@/components/ui/primitives";
import { usd } from "@/lib/format";

export default function PortfolioPage() {
  const { data } = useAgent();
  if (!data) return <Skeleton className="h-96 rounded-2xl" />;
  const { agent, portfolio, quotes, snapshots, drift } = data;
  const symbols = Object.keys(agent.treasury.targetAllocations);
  const colors = colorMap(symbols);
  const current = portfolio.positions.map((p) => ({ symbol: p.symbol, value: p.weightPct ?? 0 }));
  const target = symbols.map((s) => ({ symbol: s, value: agent.treasury.targetAllocations[s] }));
  const historyOrigin = snapshots.some((s) => s.origin === "simulated") ? "simulated" : snapshots.length ? "onchain" : "unavailable";

  return (
    <div className="space-y-5">
      {portfolio.notes.map((n) => (
        <Notice key={n} tone={agent.mode === "demo" ? "amber" : "neutral"}>{n}</Notice>
      ))}
      <div className="grid gap-5 md:grid-cols-2">
        <Card>
          <CardHeader title="Current allocation" subtitle="Share of total treasury value" action={<OriginBadge origin={portfolio.origin} />} />
          <div className="grid grid-cols-[160px_1fr] items-center gap-5 p-5">
            <AllocationDonut data={current} colors={colors} height={160} centerValue={usd(portfolio.totalValueUsd, { compact: true })} centerLabel="treasury" />
            <Legend items={current} colors={colors} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Target allocation" subtitle="Owner-approved strategy" />
          <div className="grid grid-cols-[160px_1fr] items-center gap-5 p-5">
            <AllocationDonut data={target} colors={colors} height={160} centerValue={String(symbols.length)} centerLabel="assets" />
            <Legend items={target} colors={colors} />
          </div>
        </Card>
      </div>
      <Card>
        <CardHeader title="Holdings" subtitle="Every value shows where it came from: onchain, API or simulation" />
        <div className="mt-3 pb-2">
          <AssetTable portfolio={portfolio} quotes={quotes} colors={colors} />
        </div>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Treasury value history" subtitle="Hourly snapshots recorded when value is fully priced" action={<OriginBadge origin={historyOrigin} />} />
          <div className="px-3 pb-4 pt-3">
            <ValueHistory points={snapshots.map((s) => ({ t: s.createdAt, value: s.totalValueUsd }))} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Drift from target" subtitle={`Rebalancing proposed above ${agent.risk.driftThresholdPct}pp`} />
          <div className="px-3 pb-4 pt-3">
            <CurrentVsTarget rows={drift.map((d) => ({ symbol: d.symbol, current: d.currentPct, target: d.targetPct }))} height={200} />
          </div>
        </Card>
      </div>
    </div>
  );
}
