import type { AssetQuote, DataOrigin, PortfolioView, Position, ProposedTrade, RiskConfig } from "../types";
import { usableForProposal } from "../market/freshness";

/** Pure portfolio math — no I/O, fully unit-tested. */

export interface HoldingsInput {
  cashUsd: number;
  quantities: Record<string, number>;
  balanceOrigin: DataOrigin;
  cashOrigin: DataOrigin;
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export function buildPortfolio(
  agentId: string,
  holdings: HoldingsInput,
  quotes: AssetQuote[],
  targets: Record<string, number>,
  notes: string[] = [],
): PortfolioView {
  const bySym = new Map(quotes.map((q) => [q.symbol, q]));
  const symbols = Array.from(new Set([...Object.keys(targets), ...Object.keys(holdings.quantities)]));
  let unpriced = false;
  const positions: Position[] = symbols.map((symbol) => {
    const q = bySym.get(symbol);
    const qty = holdings.quantities[symbol] ?? 0;
    const price = q?.reference.price ?? null;
    if (price == null && qty > 0) unpriced = true;
    return {
      symbol,
      quantity: qty,
      priceUsd: price,
      priceTimestamp: q?.reference.timestamp ?? null,
      priceOrigin: q?.reference.origin ?? "unavailable",
      balanceOrigin: holdings.balanceOrigin,
      valueUsd: price == null ? (qty === 0 ? 0 : null) : round(qty * price),
      weightPct: null,
      targetPct: targets[symbol] ?? 0,
      tokenAddress: q?.token.address ?? null,
    };
  });
  const invested = positions.reduce((s, p) => s + (p.valueUsd ?? 0), 0);
  const total = unpriced ? null : round(invested + holdings.cashUsd);
  for (const p of positions) {
    p.weightPct = total && total > 0 && p.valueUsd != null ? round((p.valueUsd / total) * 100) : total === 0 ? 0 : null;
  }
  if (unpriced) notes.push("Some positions have no available price, so total value and weights cannot be computed.");
  return {
    agentId,
    asOf: new Date().toISOString(),
    cashUsd: round(holdings.cashUsd),
    cashOrigin: holdings.cashOrigin,
    totalValueUsd: total,
    positions: positions.sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0)),
    origin: holdings.balanceOrigin,
    notes,
  };
}

export interface DriftRow {
  symbol: string;
  currentPct: number;
  targetPct: number;
  driftPct: number;
}

export function computeDrift(p: PortfolioView): DriftRow[] {
  return p.positions
    .map((x) => ({ symbol: x.symbol, currentPct: x.weightPct ?? 0, targetPct: x.targetPct, driftPct: round((x.weightPct ?? 0) - x.targetPct) }))
    .sort((a, b) => Math.abs(b.driftPct) - Math.abs(a.driftPct));
}

export interface RebalancePlan {
  drift: DriftRow[];
  maxDriftPct: number;
  needsRebalance: boolean;
  trades: ProposedTrade[];
  excluded: { symbol: string; reason: string }[];
  before: Record<string, number>;
  after: Record<string, number>;
  totalValueUsd: number;
}

/**
 * Compute trades that move the portfolio back to target weights.
 * - Assets without a usable price (missing, or older than the agent's max data age) are excluded, not guessed.
 * - Each trade is capped at maxTradeUsd; cumulative notional is capped at maxDailyUsd (remainder deferred).
 * - Sells are sized first so buys never exceed available cash.
 */
export function planRebalance(p: PortfolioView, quotes: AssetQuote[], risk: RiskConfig, minTradeUsd = 10, dailyRemainingUsd?: number | null): RebalancePlan {
  const drift = computeDrift(p);
  const maxDriftPct = drift.reduce((m, d) => Math.max(m, Math.abs(d.driftPct)), 0);
  const before = Object.fromEntries(p.positions.map((x) => [x.symbol, x.weightPct ?? 0]));
  const total = p.totalValueUsd ?? 0;
  const empty: RebalancePlan = { drift, maxDriftPct, needsRebalance: false, trades: [], excluded: [], before, after: before, totalValueUsd: total };
  if (!p.totalValueUsd || p.totalValueUsd <= 0) return empty;

  const bySym = new Map(quotes.map((q) => [q.symbol, q]));
  const excluded: RebalancePlan["excluded"] = [];
  const candidates: { pos: (typeof p.positions)[number]; delta: number; q: AssetQuote }[] = [];
  for (const pos of p.positions) {
    const q = bySym.get(pos.symbol);
    if (!q) {
      excluded.push({ symbol: pos.symbol, reason: "no market data" });
      continue;
    }
    const usable = usableForProposal(q, risk.maxDataAgeHours);
    if (!usable.ok) {
      excluded.push({ symbol: pos.symbol, reason: usable.reason });
      continue;
    }
    const delta = (pos.targetPct / 100) * total - (pos.valueUsd ?? 0);
    if (Math.abs(delta) >= minTradeUsd) candidates.push({ pos, delta, q });
  }
  const needsRebalance = maxDriftPct >= risk.driftThresholdPct;
  if (!needsRebalance) return { ...empty, excluded };

  const trades: ProposedTrade[] = [];
  // Use the onchain remaining daily volume when known, so proposals never exceed what the treasury will accept today.
  let dailyLeft = dailyRemainingUsd != null ? Math.min(risk.maxDailyUsd, dailyRemainingUsd) : risk.maxDailyUsd;
  let cash = p.cashUsd;
  const ordered = [...candidates.filter((c) => c.delta < 0).sort((a, b) => a.delta - b.delta), ...candidates.filter((c) => c.delta > 0).sort((a, b) => b.delta - a.delta)];
  for (const c of ordered) {
    const price = c.q.reference.price!;
    let notional = Math.abs(c.delta);
    const checks: string[] = [];
    if (notional > risk.maxTradeUsd) {
      notional = risk.maxTradeUsd;
      checks.push(`capped at max trade $${risk.maxTradeUsd.toLocaleString("en-US")}`);
    }
    if (c.delta > 0 && notional > cash) {
      notional = Math.max(0, cash);
      checks.push("limited by available cash");
    }
    if (notional > dailyLeft) {
      notional = Math.max(0, dailyLeft);
      checks.push("limited by daily transaction limit");
    }
    if (notional < minTradeUsd) {
      excluded.push({ symbol: c.pos.symbol, reason: checks.at(-1) ?? "below minimum trade size" });
      continue;
    }
    const side = c.delta < 0 ? "sell" : "buy";
    const quantity = Math.floor((notional / price) * 1e4) / 1e4;
    const value = round(quantity * price);
    if (side === "sell") cash += value;
    else cash -= value;
    dailyLeft -= value;
    checks.push(c.q.freshness.executable ? "price fresh" : `estimate only: ${c.q.freshness.status.replace("_", " ")}`);
    trades.push({
      symbol: c.pos.symbol,
      side,
      quantity,
      estPriceUsd: price,
      estValueUsd: value,
      reason: `${c.pos.symbol} is ${round(c.pos.weightPct ?? 0)}% vs ${c.pos.targetPct}% target (${c.delta < 0 ? "over" : "under"}weight by ${Math.abs(round((c.pos.weightPct ?? 0) - c.pos.targetPct))}pp).`,
      priceTimestamp: c.q.reference.timestamp,
      priceOrigin: c.q.reference.origin,
      riskChecks: checks,
    });
  }
  const after = applyTrades(p, trades);
  return { drift, maxDriftPct, needsRebalance, trades, excluded, before, after, totalValueUsd: total };
}

export function applyTrades(p: PortfolioView, trades: ProposedTrade[]): Record<string, number> {
  const values = new Map(p.positions.map((x) => [x.symbol, x.valueUsd ?? 0]));
  let cash = p.cashUsd;
  for (const t of trades) {
    const signed = t.side === "buy" ? t.estValueUsd : -t.estValueUsd;
    values.set(t.symbol, (values.get(t.symbol) ?? 0) + signed);
    cash -= signed;
  }
  const total = [...values.values()].reduce((a, b) => a + b, 0) + cash;
  return Object.fromEntries([...values.entries()].map(([s, v]) => [s, total > 0 ? round((v / total) * 100) : 0]));
}
