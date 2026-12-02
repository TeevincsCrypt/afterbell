"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Info, Radar, RefreshCw, Sparkles } from "lucide-react";
import { useApi } from "@/lib/client/api";
import { useSession } from "@/lib/client/session";
import { cn } from "@/lib/cn";
import { pct, timeAgo, usd } from "@/lib/format";
import { PageHeader } from "@/components/shell/app-shell";
import { FreshnessBadge, OriginBadge } from "@/components/ui/bits";
import { Badge, Button, Card, CardHeader, EmptyState, Notice, Skeleton } from "@/components/ui/primitives";
import type { AssetQuote, IntegrityFinding } from "@/lib/types";

interface MarketsData {
  view: "live" | "simulated";
  asOf: string;
  quotes: AssetQuote[];
  providers: { id: string; name: string; role: string; status: string; detail: string }[];
  findings: IntegrityFinding[];
  summary: { text: string; engine: string } | null;
}

const SEV_TONE = { high: "red", medium: "amber", low: "blue", info: "neutral" } as const;
const TYPE_LABEL: Record<IntegrityFinding["type"], string> = {
  price_gap: "Reference / DEX gap",
  stale_reference: "Stale reference",
  market_closed: "Market closed",
  missing_reference: "Missing reference",
  missing_dex: "No DEX price",
  unusual_move: "Unusual move",
  low_liquidity: "Thin liquidity",
};

export default function MarketsPage() {
  const { mode } = useSession();
  const [view, setView] = useState<"live" | "simulated">(mode === "demo" ? "simulated" : "live");
  const [explain, setExplain] = useState(false);
  const { data, isLoading, isFetching, refetch } = useApi<MarketsData>(["markets", view, explain], `/api/markets?view=${view}${explain ? "&explain=1" : ""}`);
  const [showInfo, setShowInfo] = useState(false);
  useEffect(() => setView(mode === "demo" ? "simulated" : "live"), [mode]);
  const noLiveData = view === "live" && data && data.quotes.every((q) => q.reference.price == null);

  return (
    <div>
      <PageHeader
        title="Markets & integrity scanner"
        subtitle="Tokenized-stock reference prices, DEX prices and data freshness. A reference price and a DEX price are different things — and a stale reference is never an executable price."
        actions={
          <>
            <div className="flex rounded-full border border-line bg-surface-2 p-1">
              {(["live", "simulated"] as const).map((v) => (
                <button key={v} onClick={() => setView(v)} className={cn("rounded-full px-3.5 py-1.5 text-[13px] font-medium capitalize", view === v ? "bg-white text-ink shadow-soft" : "text-muted")}>
                  {v === "live" ? "Live data" : "Simulated scenario"}
                </button>
              ))}
            </div>
            <Button size="sm" variant="secondary" onClick={() => refetch()} loading={isFetching}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>
          </>
        }
      />

      {view === "simulated" && <Notice tone="amber" className="mb-5" title="Simulated scenario">Illustrative data used by the demo workspace. Not market data — shown so the scanner can be explored without live feeds.</Notice>}

      {/* Providers */}
      <div className="mb-5 grid gap-3 md:grid-cols-3">
        {(data?.providers ?? []).map((p) => (
          <Card key={p.id} className="p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-ink">{p.name}</span>
              <Badge tone={p.status === "ok" ? "green" : p.status === "degraded" ? "amber" : p.status === "not_configured" ? "neutral" : "red"}>{p.status.replace("_", " ")}</Badge>
            </div>
            <div className="mt-1 text-[12px] text-muted">{p.role}</div>
            <div className="mt-2 text-[12px] text-subtle">{p.detail}</div>
          </Card>
        ))}
        {isLoading && Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
      </div>

      {noLiveData && (
        <Notice tone="neutral" className="mb-5" icon={<Info className="h-4 w-4" />} title="Live reference data is unavailable right now">
          No provider returned prices, so nothing is shown as a price. Configure providers in the environment (see Settings) or explore the simulated scenario.
        </Notice>
      )}

      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Supported assets" subtitle={data ? `As of ${new Date(data.asOf).toLocaleTimeString()}` : undefined} />
          <div className="mt-3 overflow-x-auto pb-2">
            <table className="w-full min-w-[820px] text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[11.5px] uppercase tracking-wide text-subtle">
                  <th className="px-5 py-2.5">Asset</th>
                  <th className="px-3 py-2.5">Token contract</th>
                  <th className="px-3 py-2.5 text-right">Reference</th>
                  <th className="px-3 py-2.5 text-right">DEX</th>
                  <th className="px-3 py-2.5 text-right">Diff</th>
                  <th className="px-3 py-2.5">Freshness</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {isLoading && <tr><td colSpan={6} className="p-5"><Skeleton className="h-40" /></td></tr>}
                {data?.quotes.map((q) => {
                  const diff = q.reference.price && q.dex.price ? ((q.dex.price - q.reference.price) / q.reference.price) * 100 : null;
                  return (
                    <tr key={q.symbol} className="align-top hover:bg-surface-2/60">
                      <td className="px-5 py-3">
                        <div className="font-semibold text-ink">{q.symbol}</div>
                        <div className="text-[11.5px] text-muted">{q.name}</div>
                        <div className="text-[11px] text-subtle">{q.sector}</div>
                      </td>
                      <td className="px-3 py-3 text-[12px]">
                        {q.token.address ? <span className="font-mono">{q.token.address.slice(0, 8)}…{q.token.address.slice(-4)}</span> : <span className="text-subtle">Not configured</span>}
                        <div className={cn("mt-0.5 text-[11px]", q.token.isTestnetMock ? "text-warn" : "text-subtle")}>{q.token.label}</div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="ab-num font-medium text-ink">{usd(q.reference.price)}</div>
                        <div className="text-[11px] text-subtle" title={q.reference.timestamp ?? undefined}>{q.reference.timestamp ? timeAgo(q.reference.timestamp) : q.reference.error ? "error" : "—"}</div>
                        <div className="mt-1 flex justify-end"><OriginBadge origin={q.reference.origin} /></div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="ab-num font-medium text-ink">{usd(q.dex.price)}</div>
                        <div className="text-[11px] text-subtle">{q.dex.liquidityUsd ? `liq. ${usd(q.dex.liquidityUsd, { compact: true })}` : q.dex.status === "not_configured" ? "no token" : "—"}</div>
                      </td>
                      <td className={cn("ab-num px-3 py-3 text-right font-medium", diff == null ? "text-subtle" : Math.abs(diff) >= 2 ? "text-warn" : "text-muted")}>{pct(diff, 2, true)}</td>
                      <td className="px-3 py-3">
                        <FreshnessBadge status={q.freshness.status} title={q.freshness.detail} />
                        <div className="mt-1 text-[11px] text-subtle">{q.session === "open" ? "Market open" : q.session === "closed" ? "Market closed" : ""}</div>
                        <div className="mt-0.5 text-[11px] text-subtle">{q.freshness.executable ? "Executable reference" : "Not executable"}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader
              title="Market integrity scanner"
              subtitle="Dislocations, stale data and liquidity concerns"
              icon={<Radar className="h-4 w-4" />}
              action={
                <Button size="sm" variant="soft" onClick={() => setExplain(true)} loading={explain && isFetching} disabled={explain && !!data?.summary}>
                  <Sparkles className="h-3.5 w-3.5" /> AI summary
                </Button>
              }
            />
            <div className="px-5 pt-3">
              {explain && data && !data.summary && !isFetching && <p className="text-[12px] text-subtle">AI summary unavailable (GROQ_API_KEY not configured or no findings). Deterministic explanations are shown per finding.</p>}
              {data?.summary && <Notice tone="blue" title={`Summary · ${data.summary.engine}`}>{data.summary.text}</Notice>}
            </div>
            <ul className="mt-3 space-y-2 px-5 pb-5">
              {data && data.findings.length === 0 && <EmptyState title="No findings" body="Nothing unusual in the available data." className="py-6" />}
              {data?.findings.map((f, i) => (
                <li key={i} className="rounded-xl border border-line bg-white p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-ink">{f.symbol}</span>
                    <Badge tone={SEV_TONE[f.severity]}>{f.severity}</Badge>
                    <span className="text-[12px] text-muted">{TYPE_LABEL[f.type]}</span>
                    <span className="ml-auto"><OriginBadge origin={f.origin} /></span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-[11.5px]">
                    <div><div className="text-subtle">Reference</div><div className="ab-num font-medium text-ink">{usd(f.referencePrice)}</div></div>
                    <div><div className="text-subtle">DEX</div><div className="ab-num font-medium text-ink">{usd(f.dexPrice)}</div></div>
                    <div><div className="text-subtle">{f.type === "unusual_move" ? "vs EMA" : "Difference"}</div><div className="ab-num font-medium text-ink">{pct(f.diffPct, 2, true)}</div></div>
                  </div>
                  <div className="mt-1.5 text-[11px] text-subtle">Reference time: {f.referenceTimestamp ? new Date(f.referenceTimestamp).toLocaleString() : "—"} · {f.freshness.replace("_", " ")}</div>
                  <p className="mt-2 text-[12.5px] leading-snug text-ink-2">{f.explanation}</p>
                </li>
              ))}
            </ul>
          </Card>
          <button onClick={() => setShowInfo((v) => !v)} className="flex items-center gap-2 text-[12.5px] font-medium text-brand"><AlertTriangle className="h-3.5 w-3.5" /> How classification works</button>
          {showInfo && (
            <Card className="p-4 text-[12.5px] text-muted">
              Gaps under 0.5% are ignored; 0.5–2% low, 2–5% medium, ≥5% high. Pools under $50k liquidity are flagged. Moves ≥3% vs the feed&apos;s EMA are flagged as unusual. Outside market hours the reference is the last closing print and is labelled not executable. No finding is an arbitrage signal.
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
