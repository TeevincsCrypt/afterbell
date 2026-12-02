import type { AssetQuote, IntegrityFinding } from "../types";
import { fmtAge } from "./freshness";

/**
 * Market Integrity Scanner — deterministic checks over reference vs DEX data.
 * A gap between a tokenized stock's DEX price and its reference price is NOT an arbitrage signal: it can
 * reflect market closure, mint/redeem frictions, thin liquidity, or stale data. Findings say so.
 */

export const GAP_THRESHOLDS = { low: 0.5, medium: 2, high: 5 } as const;
export const LOW_LIQUIDITY_USD = 50_000;
export const UNUSUAL_MOVE_PCT = 3;

export function classifyGap(absPct: number): IntegrityFinding["severity"] {
  if (absPct >= GAP_THRESHOLDS.high) return "high";
  if (absPct >= GAP_THRESHOLDS.medium) return "medium";
  if (absPct >= GAP_THRESHOLDS.low) return "low";
  return "info";
}

export function scanQuotes(quotes: AssetQuote[]): IntegrityFinding[] {
  const findings: IntegrityFinding[] = [];
  for (const q of quotes) {
    const ref = q.reference.price;
    const dexP = q.dex.price;
    const origin = q.reference.origin === "simulated" || q.dex.origin === "simulated" ? "simulated" : q.reference.origin === "api" ? "api" : "unavailable";
    const base = {
      symbol: q.symbol,
      referencePrice: ref,
      dexPrice: dexP,
      referenceTimestamp: q.reference.timestamp,
      freshness: q.freshness.status,
      origin,
    } as const;

    if (ref == null) {
      findings.push({ ...base, type: "missing_reference", severity: "high", diffPct: null, explanation: `No reference price is available (${q.reference.error ?? "provider returned nothing"}). The agent will not price or trade ${q.symbol} until data returns.` });
      continue;
    }
    if (q.freshness.status === "stale") {
      findings.push({ ...base, type: "stale_reference", severity: "medium", diffPct: null, explanation: `The reference price is ${fmtAge(q.freshness.ageSeconds ?? 0)} old. It must not be treated as a current executable price.` });
    } else if (q.freshness.status === "market_closed") {
      findings.push({ ...base, type: "market_closed", severity: "info", diffPct: null, explanation: `US market is closed. The reference is the last print from ${fmtAge(q.freshness.ageSeconds ?? 0)} ago; DEX trading may continue but reference-based estimates are not executable until the open.` });
    }
    if (dexP == null) {
      if (q.dex.status !== "not_configured") {
        findings.push({ ...base, type: "missing_dex", severity: "low", diffPct: null, explanation: `No DEX price for ${q.symbol} (${q.dex.error ?? "no pool"}). No comparison possible — no value is inferred.` });
      }
    } else {
      const diffPct = ((dexP - ref) / ref) * 100;
      const sev = classifyGap(Math.abs(diffPct));
      if (sev !== "info") {
        const dir = diffPct > 0 ? "premium" : "discount";
        const ctx =
          q.session === "closed"
            ? "The market is closed, so the reference is a stale closing print; DEX prices can drift on news or thin overnight liquidity."
            : "The market is open; a persistent gap may reflect mint/redeem frictions, liquidity, or data latency.";
        findings.push({ ...base, type: "price_gap", severity: sev, diffPct, explanation: `DEX trades at a ${Math.abs(diffPct).toFixed(2)}% ${dir} to reference. ${ctx} This is not a guaranteed arbitrage opportunity.` });
      }
      if (q.dex.liquidityUsd != null && q.dex.liquidityUsd < LOW_LIQUIDITY_USD) {
        findings.push({ ...base, type: "low_liquidity", severity: "medium", diffPct, explanation: `Pool liquidity is about $${Math.round(q.dex.liquidityUsd).toLocaleString("en-US")}; quoted DEX prices may not hold for meaningful size.` });
      }
    }
    if (q.reference.emaPrice) {
      const move = ((ref - q.reference.emaPrice) / q.reference.emaPrice) * 100;
      if (Math.abs(move) >= UNUSUAL_MOVE_PCT) {
        findings.push({ ...base, type: "unusual_move", severity: Math.abs(move) >= 6 ? "high" : "medium", diffPct: move, explanation: `Last price is ${move > 0 ? "+" : ""}${move.toFixed(2)}% vs its exponential moving average — an unusually large move. Review news before acting.` });
      }
    }
  }
  // Collapse a provider-wide outage into one finding instead of one per asset.
  const missing = findings.filter((f) => f.type === "missing_reference");
  if (missing.length >= 4) {
    const rest = findings.filter((f) => f.type !== "missing_reference");
    const reason = quotes.find((q) => q.reference.price == null)?.reference.error ?? "provider returned nothing";
    rest.push({
      ...missing[0],
      symbol: `${missing.length} assets`,
      explanation: `No reference price for ${missing.map((m) => m.symbol).join(", ")} (${reason}). The agents will not price or trade these assets until data returns.`,
    });
    findings.length = 0;
    findings.push(...rest);
  }
  const rank = { high: 0, medium: 1, low: 2, info: 3 };
  return findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
