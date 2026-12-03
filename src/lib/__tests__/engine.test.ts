import { describe, expect, it } from "vitest";
import { buildPortfolio, planRebalance } from "../engine/portfolio";
import { checkAllocation, checkTrades, fitAllocation, sectorExposure } from "../engine/risk";
import { deterministicAllocation } from "../engine/strategy";
import { assessFreshness, usableForProposal } from "../market/freshness";
import { scanQuotes, classifyGap } from "../market/scanner";
import { isMarketOpen } from "../market/session";
import { simulatedQuotes } from "../market/demo";
import { canonicalJson, mandateHash } from "../mandate";
import type { AssetQuote, RiskConfig } from "../types";

const risk: RiskConfig = {
  maxAssetAllocationPct: 35,
  maxSectorExposurePct: 40,
  maxDrawdownPct: 15,
  maxTradeUsd: 6000,
  maxDailyUsd: 15000,
  maxDataAgeHours: 24,
  driftThresholdPct: 5,
  autoPropose: true,
  requireHumanApproval: true,
};

function quote(symbol: string, price: number | null, ageSec = 60, session: AssetQuote["session"] = "open"): AssetQuote {
  const ts = price == null ? null : new Date(Date.now() - ageSec * 1000).toISOString();
  const reference = { price, timestamp: ts, source: "test", origin: "api" as const, status: price == null ? ("unavailable" as const) : ("ok" as const) };
  return {
    symbol,
    name: symbol,
    sector: "x",
    themes: [],
    token: { address: null, chainId: null, source: null, label: "", isTestnetMock: false },
    reference,
    dex: { price: null, timestamp: null, source: "test", origin: "unavailable", status: "not_configured" },
    session,
    freshness: assessFreshness(reference, session),
  };
}

const prices = { NVDA: 180, MSFT: 500, GOOG: 250, AAPL: 230 };
const targets = { NVDA: 30, MSFT: 25, GOOG: 25, AAPL: 20 };
const actual = { NVDA: 40, MSFT: 23, GOOG: 22, AAPL: 15 };
const quantities = Object.fromEntries(Object.entries(actual).map(([s, w]) => [s, (50_000 * w) / 100 / prices[s as keyof typeof prices]]));
const quotes = Object.entries(prices).map(([s, p]) => quote(s, p));

describe("rebalancing (spec scenario 40/23/22/15 -> 30/25/25/20)", () => {
  const p = buildPortfolio("a", { cashUsd: 0, quantities, balanceOrigin: "onchain", cashOrigin: "onchain" }, quotes, targets);

  it("computes current weights from balances and prices", () => {
    expect(p.totalValueUsd).toBeCloseTo(50_000, 0);
    expect(p.positions.find((x) => x.symbol === "NVDA")?.weightPct).toBeCloseTo(40, 1);
  });

  it("detects drift and proposes sells first, then buys back to target", () => {
    const plan = planRebalance(p, quotes, risk);
    expect(plan.needsRebalance).toBe(true);
    expect(plan.maxDriftPct).toBeCloseTo(10, 1);
    expect(plan.trades[0]).toMatchObject({ symbol: "NVDA", side: "sell" });
    expect(plan.trades.map((t) => t.symbol).sort()).toEqual(["AAPL", "GOOG", "MSFT", "NVDA"]);
    for (const [s, w] of Object.entries(targets)) expect(plan.after[s]).toBeCloseTo(w, 0);
    expect(plan.trades.every((t) => t.estValueUsd <= risk.maxTradeUsd)).toBe(true);
  });

  it("caps trades at the max trade limit and the daily limit", () => {
    const plan = planRebalance(p, quotes, { ...risk, maxTradeUsd: 2000, maxDailyUsd: 3000 });
    expect(plan.trades.every((t) => t.estValueUsd <= 2000.01)).toBe(true);
    expect(plan.trades.reduce((s, t) => s + t.estValueUsd, 0)).toBeLessThanOrEqual(3000.01);
  });

  it("never sizes a trade from stale or missing prices", () => {
    const q2 = [quote("NVDA", 180, 3 * 86_400, "open"), quote("MSFT", null), quote("GOOG", 250), quote("AAPL", 230)];
    const p2 = buildPortfolio("a", { cashUsd: 0, quantities, balanceOrigin: "onchain", cashOrigin: "onchain" }, q2, targets);
    const plan = planRebalance(p2, q2, risk);
    expect(p2.totalValueUsd).toBeNull(); // MSFT unpriced => no fabricated total
    expect(plan.trades).toHaveLength(0);
  });

  it("does nothing inside the drift threshold", () => {
    const qs = Object.fromEntries(Object.entries(targets).map(([s, w]) => [s, (50_000 * w) / 100 / prices[s as keyof typeof prices]]));
    const p3 = buildPortfolio("a", { cashUsd: 0, quantities: qs, balanceOrigin: "onchain", cashOrigin: "onchain" }, quotes, targets);
    expect(planRebalance(p3, quotes, risk).needsRebalance).toBe(false);
  });
});

describe("risk analyst", () => {
  it("fits allocations to per-asset and per-sector caps", () => {
    const w = fitAllocation({ NVDA: 10, AMD: 10, AVGO: 10, MSFT: 1, GOOG: 1 }, { ...risk, maxAssetAllocationPct: 30, maxSectorExposurePct: 50 })!;
    expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 5);
    expect(Math.max(...Object.values(w))).toBeLessThanOrEqual(30);
    expect(sectorExposure(w)["Semiconductors"]).toBeLessThanOrEqual(50);
  });

  it("returns null when limits make full allocation impossible", () => {
    expect(fitAllocation({ NVDA: 1, MSFT: 1 }, risk)).toBeNull();
  });

  it("fails allocations outside the mandate universe or over limits", () => {
    const checks = checkAllocation({ NVDA: 50, TSLA: 50 }, { type: "custom", universe: ["NVDA"], notes: "" }, risk);
    expect(checks.find((c) => c.id === "max_asset")?.status).toBe("fail");
    expect(checks.find((c) => c.id === "mandate_universe")?.status).toBe("fail");
  });

  it("blocks new buys past the drawdown threshold", () => {
    const t = [{ symbol: "NVDA", side: "buy" as const, quantity: 1, estPriceUsd: 100, estValueUsd: 100, reason: "", priceTimestamp: null, priceOrigin: "api" as const, riskChecks: [] }];
    expect(checkTrades(t, risk, 20).find((c) => c.id === "drawdown")?.status).toBe("fail");
    expect(checkTrades(t, risk, 5).find((c) => c.id === "drawdown")?.status).toBe("pass");
  });

  it("deterministic strategist only allocates to priced assets within limits", () => {
    const qs = [quote("NVDA", 180), quote("MSFT", 500), quote("GOOG", 250), quote("AAPL", 230), quote("AMD", null)];
    const r = deterministicAllocation({ type: "ai_semis", universe: ["NVDA", "MSFT", "GOOG", "AAPL", "AMD"], notes: "" }, risk, qs);
    expect(r.skipped).toEqual(["AMD"]);
    expect(Object.keys(r.weights!)).not.toContain("AMD");
    expect(Math.max(...Object.values(r.weights!))).toBeLessThanOrEqual(35);
  });
});

describe("market data integrity", () => {
  it("never marks a closed-market price as executable", () => {
    const q = quote("NVDA", 180, 3 * 3600, "closed");
    expect(q.freshness.status).toBe("market_closed");
    expect(q.freshness.executable).toBe(false);
    expect(usableForProposal(q, 24).ok).toBe(true);
    expect(usableForProposal(q, 1).ok).toBe(false);
  });

  it("classifies gaps without calling them arbitrage", () => {
    expect(classifyGap(0.3)).toBe("info");
    expect(classifyGap(2.7)).toBe("medium");
    expect(classifyGap(6)).toBe("high");
    const findings = scanQuotes(simulatedQuotes(["NVDA", "TSLA", "AAPL"]));
    const gap = findings.find((f) => f.symbol === "NVDA" && f.type === "price_gap")!;
    expect(gap.explanation).toMatch(/not a guaranteed arbitrage/);
    expect(findings.some((f) => f.symbol === "TSLA" && f.type === "stale_reference")).toBe(true);
    expect(findings.some((f) => f.symbol === "TSLA" && f.type === "low_liquidity")).toBe(true);
    expect(findings.find((f) => f.symbol === "AAPL" && f.type === "price_gap")).toBeUndefined();
    expect(findings.every((f) => f.origin === "simulated")).toBe(true);
  });

  it("parses Pyth trading schedules including holidays", () => {
    const s = "America/New_York;0930-1600,0930-1600,0930-1600,0930-1600,0930-1600,C,C;1225/C";
    expect(isMarketOpen(s, new Date("2026-12-02T15:00:00Z"))).toBe(true); // Wed 10:00 ET
    expect(isMarketOpen(s, new Date("2026-12-02T22:00:00Z"))).toBe(false); // Wed 17:00 ET
    expect(isMarketOpen(s, new Date("2026-12-05T15:00:00Z"))).toBe(false); // Saturday
    expect(isMarketOpen(s, new Date("2026-12-25T15:00:00Z"))).toBe(false); // holiday
  });
});

describe("mandate hashing", () => {
  it("is deterministic regardless of key order", () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
    const m = { type: "ai_semis" as const, universe: ["NVDA"], notes: "" };
    const a = mandateHash({ name: "x", objective: "y", mandate: m, targetAllocations: { NVDA: 100 }, risk });
    const b = mandateHash({ objective: "y", name: "x", targetAllocations: { NVDA: 100 }, mandate: m, risk });
    expect(a).toBe(b);
    expect(a).not.toBe(mandateHash({ name: "x", objective: "y", mandate: m, targetAllocations: { NVDA: 100 }, risk: { ...risk, maxTradeUsd: 1 } }));
  });
});

import { oracleMinOut } from "../onchain/minout";

describe("oracle-anchored minimum output (mainnet swaps)", () => {
  it("buys: $1,000 at $180 with 1% slippage -> >= 5.5 tokens (18 decimals)", () => {
    const out = oracleMinOut({ side: "buy", amountIn: 1_000_000_000n, priceUsd: 180, tokenDecimals: 18, usdDecimals: 6, slippageBps: 100 });
    expect(Number(out) / 1e18).toBeCloseTo((1000 / 180) * 0.99, 9);
  });
  it("sells: 2.5 tokens at $500 with 0.5% slippage -> >= $1,243.75", () => {
    const out = oracleMinOut({ side: "sell", amountIn: 2_500_000_000_000_000_000n, priceUsd: 500, tokenDecimals: 18, usdDecimals: 6, slippageBps: 50 });
    expect(out).toBe(1_243_750_000n);
  });
  it("handles non-18-decimal stock tokens and rejects bad inputs", () => {
    expect(oracleMinOut({ side: "buy", amountIn: 230_000_000n, priceUsd: 230, tokenDecimals: 8, usdDecimals: 6, slippageBps: 0 })).toBe(100_000_000n);
    expect(() => oracleMinOut({ side: "buy", amountIn: 1n, priceUsd: 0, tokenDecimals: 18, usdDecimals: 6, slippageBps: 100 })).toThrow();
  });
});
