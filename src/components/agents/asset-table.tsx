"use client";

import { cn } from "@/lib/cn";
import { num, pct, timeAgo, usd } from "@/lib/format";
import { FreshnessBadge, OriginBadge } from "@/components/ui/bits";
import type { AssetQuote, PortfolioView } from "@/lib/types";

export function AssetTable({ portfolio, quotes, colors }: { portfolio: PortfolioView; quotes: AssetQuote[]; colors?: Record<string, string> }) {
  const q = new Map(quotes.map((x) => [x.symbol, x]));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[11.5px] font-medium uppercase tracking-wide text-subtle">
            <th className="px-5 py-2.5">Asset</th>
            <th className="px-3 py-2.5 text-right">Balance</th>
            <th className="px-3 py-2.5 text-right">Value</th>
            <th className="px-3 py-2.5 text-right">Weight</th>
            <th className="px-3 py-2.5 text-right">Target</th>
            <th className="px-3 py-2.5 text-right">Diff</th>
            <th className="px-3 py-2.5 text-right">Latest price</th>
            <th className="px-3 py-2.5">Data</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line/70">
          {portfolio.positions.map((p) => {
            const quote = q.get(p.symbol);
            const diff = p.weightPct == null ? null : p.weightPct - p.targetPct;
            return (
              <tr key={p.symbol} className="hover:bg-surface-2/60">
                <td className="px-5 py-3">
                  <div className="flex items-center gap-2.5">
                    {colors && <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: colors[p.symbol] }} />}
                    <div>
                      <div className="font-semibold text-ink">{p.symbol}</div>
                      <div className="text-[11.5px] text-muted">{quote?.name}</div>
                    </div>
                  </div>
                </td>
                <td className="ab-num px-3 py-3 text-right">
                  <div>{num(p.quantity)}</div>
                  <div className="mt-0.5 flex justify-end"><OriginBadge origin={p.balanceOrigin} /></div>
                </td>
                <td className="ab-num px-3 py-3 text-right font-medium">{usd(p.valueUsd)}</td>
                <td className="ab-num px-3 py-3 text-right">{pct(p.weightPct)}</td>
                <td className="ab-num px-3 py-3 text-right text-muted">{pct(p.targetPct)}</td>
                <td className={cn("ab-num px-3 py-3 text-right font-medium", diff == null ? "text-subtle" : Math.abs(diff) >= 5 ? "text-warn" : "text-muted")}>{pct(diff, 1, true)}</td>
                <td className="ab-num px-3 py-3 text-right">
                  <div>{usd(p.priceUsd)}</div>
                  <div className="text-[11px] text-subtle" title={p.priceTimestamp ?? undefined}>{p.priceTimestamp ? timeAgo(p.priceTimestamp) : "no timestamp"}</div>
                </td>
                <td className="px-3 py-3">
                  <div className="flex flex-col items-start gap-1">
                    <OriginBadge origin={p.priceOrigin} />
                    {quote && <FreshnessBadge status={quote.freshness.status} title={quote.freshness.detail} />}
                  </div>
                </td>
              </tr>
            );
          })}
          <tr className="bg-surface-2/50">
            <td className="px-5 py-3 font-semibold text-ink">Cash</td>
            <td className="px-3 py-3 text-right"><OriginBadge origin={portfolio.cashOrigin} /></td>
            <td className="ab-num px-3 py-3 text-right font-medium">{usd(portfolio.cashUsd)}</td>
            <td className="ab-num px-3 py-3 text-right">{portfolio.totalValueUsd ? pct((portfolio.cashUsd / portfolio.totalValueUsd) * 100) : "—"}</td>
            <td className="ab-num px-3 py-3 text-right text-muted">0.0%</td>
            <td colSpan={3} />
          </tr>
        </tbody>
      </table>
    </div>
  );
}
