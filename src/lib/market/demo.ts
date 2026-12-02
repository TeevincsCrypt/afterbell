import { CATALOG_BY_SYMBOL } from "../config/assets";
import type { AssetQuote, DexPoint, PricePoint } from "../types";
import { assessFreshness } from "./freshness";

/**
 * SIMULATED market data for the demo workspace only.
 * These values are illustrative fixtures, never market data, and every object produced here carries
 * origin: "simulated". Production code paths (live workspace, /markets live view) never read this module.
 */
const SIM_BASE: Record<string, number> = {
  NVDA: 180,
  MSFT: 500,
  GOOG: 250,
  AAPL: 230,
  AMZN: 220,
  META: 700,
  AMD: 160,
  AVGO: 330,
  TSM: 240,
  TSLA: 400,
  ORCL: 250,
  JPM: 290,
  V: 340,
  COIN: 320,
};

/** Scenario knobs that make the integrity scanner demo interesting. */
const SIM_DEX_PREMIUM: Record<string, number | null> = {
  NVDA: 0.027, // DEX trades 2.7% above reference
  MSFT: -0.004,
  GOOG: 0.011,
  AAPL: null, // no DEX pool in the simulation
  TSLA: -0.058,
  COIN: 0.009,
};
const SIM_STALE_HOURS: Record<string, number> = { TSLA: 120 };
const SIM_LAST_CLOSE_HOURS = 3;
/** EMA offset: a large gap between last print and its moving average triggers the "unusual move" check. */
const SIM_EMA_SHIFT: Record<string, number> = { NVDA: -0.034 };
const SIM_LIQUIDITY: Record<string, number> = { NVDA: 1_850_000, MSFT: 920_000, GOOG: 640_000, TSLA: 38_000, COIN: 210_000 };

function wave(symbol: string, t: number): number {
  const seed = [...symbol].reduce((a, c) => a + c.charCodeAt(0), 0);
  const bucket = Math.floor(t / (15 * 60_000));
  return 1 + 0.006 * Math.sin(bucket / 3 + seed) + 0.003 * Math.cos(bucket / 7 + seed * 2);
}

export function simulatedPrice(symbol: string, t = Date.now()): number {
  return Math.round((SIM_BASE[symbol] ?? 100) * wave(symbol, t) * 100) / 100;
}

export function simulatedQuotes(symbols: string[], now = Date.now()): AssetQuote[] {
  return symbols.map((symbol) => {
    const meta = CATALOG_BY_SYMBOL[symbol] ?? { symbol, name: symbol, sector: "Unknown", themes: [] };
    const staleH = SIM_STALE_HOURS[symbol] ?? 0;
    const ts = new Date(now - (staleH || SIM_LAST_CLOSE_HOURS) * 3600_000);
    // Reference (closing) prints are static while the market is closed; only DEX prices move.
    const price = SIM_BASE[symbol] ?? 100;
    const dexDrift = simulatedPrice(symbol, now) / price;
    const reference: PricePoint = {
      price,
      timestamp: ts.toISOString(),
      source: "AfterBell demo simulation",
      origin: "simulated",
      status: "ok",
      confidence: Math.round(price * 0.0008 * 100) / 100,
      emaPrice: Math.round(price * (1 + (SIM_EMA_SHIFT[symbol] ?? 0)) * 100) / 100,
    };
    const prem = SIM_DEX_PREMIUM[symbol];
    const dex: DexPoint =
      prem === undefined || prem === null
        ? { price: null, timestamp: null, source: "AfterBell demo simulation", origin: "simulated", status: "unavailable", error: "No simulated DEX pool" }
        : {
            price: Math.round(price * dexDrift * (1 + prem) * 100) / 100,
            timestamp: new Date(now - 20_000).toISOString(),
            source: "AfterBell demo simulation",
            origin: "simulated",
            status: "ok",
            liquidityUsd: SIM_LIQUIDITY[symbol] ?? 100_000,
            volume24hUsd: (SIM_LIQUIDITY[symbol] ?? 100_000) * 0.4,
            pairUrl: null,
            dex: "simulated-pool",
          };
    // The demo narrative runs "after the bell": the simulated market is closed.
    const session: AssetQuote["session"] = "closed";
    return {
      symbol,
      name: meta.name,
      sector: meta.sector,
      themes: meta.themes,
      token: { address: null, chainId: null, source: null, label: "Simulated demo asset", isTestnetMock: false },
      reference,
      dex,
      session,
      freshness: assessFreshness(reference, session, now),
    };
  });
}
