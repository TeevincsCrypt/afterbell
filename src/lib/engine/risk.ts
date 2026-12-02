import { CATALOG_BY_SYMBOL } from "../config/assets";
import { usableForProposal } from "../market/freshness";
import type { AssetQuote, CheckStatus, Mandate, ProposedTrade, RiskAssessment, RiskCheck, RiskConfig } from "../types";

/**
 * Deterministic Risk Analyst. The LLM can comment on a strategy, but only this code decides whether a
 * strategy or trade set violates the mandate. A "fail" blocks the proposal from being created.
 */

export function sectorExposure(weights: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [s, w] of Object.entries(weights)) {
    const sector = CATALOG_BY_SYMBOL[s]?.sector ?? "Unknown";
    out[sector] = (out[sector] ?? 0) + w;
  }
  return out;
}

export function verdictOf(checks: RiskCheck[]): CheckStatus {
  if (checks.some((c) => c.status === "fail")) return "fail";
  if (checks.some((c) => c.status === "warn")) return "warn";
  return "pass";
}

export function checkAllocation(weights: Record<string, number>, mandate: Mandate, risk: RiskConfig): RiskCheck[] {
  const checks: RiskCheck[] = [];
  const sum = Object.values(weights).reduce((a, b) => a + b, 0);
  checks.push({
    id: "allocation_sum",
    label: "Weights sum to 100%",
    status: Math.abs(sum - 100) <= 0.5 ? "pass" : "fail",
    detail: `Total ${sum.toFixed(2)}%`,
  });
  const over = Object.entries(weights).filter(([, w]) => w > risk.maxAssetAllocationPct + 1e-9);
  checks.push({
    id: "max_asset",
    label: `Max ${risk.maxAssetAllocationPct}% per asset`,
    status: over.length ? "fail" : "pass",
    detail: over.length ? over.map(([s, w]) => `${s} ${w.toFixed(1)}%`).join(", ") : "All assets within limit",
  });
  const sectors = Object.entries(sectorExposure(weights)).filter(([, w]) => w > risk.maxSectorExposurePct + 1e-9);
  checks.push({
    id: "max_sector",
    label: `Max ${risk.maxSectorExposurePct}% per sector`,
    status: sectors.length ? "fail" : "pass",
    detail: sectors.length ? sectors.map(([s, w]) => `${s} ${w.toFixed(1)}%`).join(", ") : "All sectors within limit",
  });
  const outside = Object.keys(weights).filter((s) => weights[s] > 0 && !mandate.universe.includes(s));
  checks.push({
    id: "mandate_universe",
    label: "Assets within mandate universe",
    status: outside.length ? "fail" : "pass",
    detail: outside.length ? `Outside mandate: ${outside.join(", ")}` : `${Object.keys(weights).length} eligible assets`,
  });
  return checks;
}

export function checkData(symbols: string[], quotes: AssetQuote[], risk: RiskConfig): RiskCheck {
  const bySym = new Map(quotes.map((q) => [q.symbol, q]));
  const bad: string[] = [];
  const estimates: string[] = [];
  for (const s of symbols) {
    const q = bySym.get(s);
    if (!q) {
      bad.push(`${s}: no data`);
      continue;
    }
    const u = usableForProposal(q, risk.maxDataAgeHours);
    if (!u.ok) bad.push(`${s}: ${u.reason}`);
    else if (!q.freshness.executable) estimates.push(s);
  }
  const status: CheckStatus = bad.length ? (bad.length === symbols.length ? "fail" : "warn") : estimates.length ? "warn" : "pass";
  return {
    id: "data_freshness",
    label: `Price data within ${risk.maxDataAgeHours}h`,
    status,
    detail: bad.length
      ? `Unusable: ${bad.join("; ")}`
      : estimates.length
        ? `Prices are last reference prints (market closed or not fresh) for ${estimates.join(", ")} — values are estimates, not executable quotes`
        : "All prices fresh",
  };
}

export function checkTrades(trades: ProposedTrade[], risk: RiskConfig, drawdownPct: number | null): RiskCheck[] {
  const checks: RiskCheck[] = [];
  const maxTrade = trades.reduce((m, t) => Math.max(m, t.estValueUsd), 0);
  const total = trades.reduce((s, t) => s + t.estValueUsd, 0);
  checks.push({
    id: "trade_limit",
    label: `Each trade ≤ $${risk.maxTradeUsd.toLocaleString("en-US")}`,
    status: maxTrade <= risk.maxTradeUsd + 0.01 ? "pass" : "fail",
    detail: `Largest trade $${maxTrade.toLocaleString("en-US", { maximumFractionDigits: 2 })}`,
  });
  checks.push({
    id: "daily_limit",
    label: `Daily total ≤ $${risk.maxDailyUsd.toLocaleString("en-US")}`,
    status: total <= risk.maxDailyUsd + 0.01 ? "pass" : "fail",
    detail: `Proposal total $${total.toLocaleString("en-US", { maximumFractionDigits: 2 })}`,
  });
  if (drawdownPct != null) {
    const buys = trades.some((t) => t.side === "buy");
    const breached = drawdownPct > risk.maxDrawdownPct;
    checks.push({
      id: "drawdown",
      label: `Drawdown ≤ ${risk.maxDrawdownPct}%`,
      status: breached && buys ? "fail" : breached ? "warn" : "pass",
      detail: `Current drawdown from recorded peak ${drawdownPct.toFixed(2)}%${breached ? " — new buys blocked" : ""}`,
    });
  }
  checks.push({
    id: "human_approval",
    label: "Owner approval required",
    status: "pass",
    detail: "No trade executes without the owner's approval (enforced by the ApprovalManager contract).",
  });
  return checks;
}

export function assess(checks: RiskCheck[], commentary: string): RiskAssessment {
  return { verdict: verdictOf(checks), checks, commentary };
}

/**
 * Fit a weight vector to the mandate: cap single assets and sectors, redistribute the excess to assets with
 * headroom, and round to 0.5%. Returns null when the limits make 100% allocation impossible.
 */
export function fitAllocation(raw: Record<string, number>, risk: RiskConfig): Record<string, number> | null {
  const syms = Object.keys(raw).filter((s) => raw[s] > 0);
  if (syms.length === 0) return null;
  if (syms.length * risk.maxAssetAllocationPct < 100) return null;
  let w: Record<string, number> = {};
  const sum = syms.reduce((a, s) => a + raw[s], 0);
  for (const s of syms) w[s] = (raw[s] / sum) * 100;

  for (let iter = 0; iter < 50; iter++) {
    let excess = 0;
    const capped = new Set<string>();
    for (const s of syms) {
      if (w[s] > risk.maxAssetAllocationPct) {
        excess += w[s] - risk.maxAssetAllocationPct;
        w[s] = risk.maxAssetAllocationPct;
        capped.add(s);
      }
    }
    const sectors = sectorExposure(w);
    for (const [sector, exp] of Object.entries(sectors)) {
      if (exp > risk.maxSectorExposurePct) {
        const members = syms.filter((s) => (CATALOG_BY_SYMBOL[s]?.sector ?? "Unknown") === sector);
        const factor = risk.maxSectorExposurePct / exp;
        for (const s of members) {
          excess += w[s] * (1 - factor);
          w[s] *= factor;
          capped.add(s);
        }
      }
    }
    if (excess < 1e-6) break;
    const open = syms.filter((s) => !capped.has(s) && w[s] < risk.maxAssetAllocationPct);
    const openSum = open.reduce((a, s) => a + w[s], 0);
    if (open.length === 0) return null;
    for (const s of open) w[s] += openSum > 0 ? (excess * w[s]) / openSum : excess / open.length;
  }
  // round to 0.5 and repair the sum on the asset with most headroom
  w = Object.fromEntries(syms.map((s) => [s, Math.round(w[s] * 2) / 2]));
  const diff = 100 - Object.values(w).reduce((a, b) => a + b, 0);
  if (Math.abs(diff) > 1e-9) {
    const target = [...syms].sort((a, b) => (diff > 0 ? w[a] - w[b] : w[b] - w[a]))[0];
    w[target] = Math.round((w[target] + diff) * 2) / 2;
  }
  const checks = checkAllocation(w, { type: "custom", universe: syms, notes: "" }, risk);
  return checks.every((c) => c.status === "pass") ? w : null;
}
