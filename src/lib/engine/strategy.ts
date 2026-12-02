import { CATALOG_BY_SYMBOL } from "../config/assets";
import type { AssetQuote, Mandate, MandateType, RiskConfig } from "../types";
import { fitAllocation } from "./risk";

/** Deterministic Portfolio Strategist used when no LLM is configured (and as the LLM's safety net). */

const MANDATE_THEMES: Record<MandateType, string[]> = {
  long_term_growth: ["growth", "large_cap"],
  technology: ["tech", "cloud"],
  ai_semis: ["ai", "semis"],
  diversified_large_cap: ["large_cap", "value"],
  custom: [],
};

export function themeScore(symbol: string, mandate: MandateType): number {
  const themes = CATALOG_BY_SYMBOL[symbol]?.themes ?? [];
  return 1 + 0.5 * MANDATE_THEMES[mandate].filter((t) => themes.includes(t)).length;
}

/**
 * Weights proportional to mandate-theme fit, restricted to assets with usable reference data, then fitted to
 * the agent's concentration limits. No price-momentum or invented signals are used.
 */
export function deterministicAllocation(
  mandate: Mandate,
  risk: RiskConfig,
  quotes: AssetQuote[],
): { weights: Record<string, number> | null; rationale: Record<string, string>; skipped: string[] } {
  const bySym = new Map(quotes.map((q) => [q.symbol, q]));
  const eligible = mandate.universe.filter((s) => bySym.get(s)?.reference.price != null);
  const skipped = mandate.universe.filter((s) => !eligible.includes(s));
  const raw = Object.fromEntries(eligible.map((s) => [s, themeScore(s, mandate.type)]));
  const weights = fitAllocation(raw, risk);
  const rationale: Record<string, string> = {};
  for (const s of eligible) {
    const meta = CATALOG_BY_SYMBOL[s];
    const matched = MANDATE_THEMES[mandate.type].filter((t) => meta?.themes.includes(t));
    rationale[s] = matched.length
      ? `${meta?.name ?? s} matches mandate themes (${matched.join(", ").replace("_", "-")}); weight scaled by theme fit and capped at ${risk.maxAssetAllocationPct}%.`
      : `${meta?.name ?? s} is in the mandate universe; equal-weighted baseline within limits.`;
  }
  return { weights, rationale, skipped };
}
