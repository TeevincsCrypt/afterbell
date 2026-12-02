import type { MandateType } from "../types";

/**
 * Candidate universe of US equities that AfterBell agents can research.
 *
 * IMPORTANT: this catalog contains company metadata only. It deliberately contains NO token contract
 * addresses and NO prices. Token addresses are resolved at runtime from (in order):
 *   1. the official Base Tokenized Stocks API (BASE_STOCKS_API_URL), when configured;
 *   2. TOKENIZED_STOCKS_JSON — operator-verified addresses ({"NVDA": {"8453": "0x..."}});
 *   3. AfterBell's own Base Sepolia test tokens (clearly labelled "not a real stock").
 * An asset without a verified token address can be researched but never traded.
 */
export interface StockMeta {
  symbol: string;
  name: string;
  sector: string;
  themes: string[];
}

export const STOCK_CATALOG: StockMeta[] = [
  { symbol: "NVDA", name: "NVIDIA Corporation", sector: "Semiconductors", themes: ["ai", "semis", "tech", "growth"] },
  { symbol: "MSFT", name: "Microsoft Corporation", sector: "Software", themes: ["ai", "cloud", "tech", "large_cap", "growth"] },
  { symbol: "GOOG", name: "Alphabet Inc. (Class C)", sector: "Communication Services", themes: ["ai", "cloud", "tech", "large_cap", "growth"] },
  { symbol: "AAPL", name: "Apple Inc.", sector: "Consumer Technology", themes: ["tech", "large_cap", "growth"] },
  { symbol: "AMZN", name: "Amazon.com, Inc.", sector: "Consumer Discretionary", themes: ["cloud", "ai", "large_cap", "growth"] },
  { symbol: "META", name: "Meta Platforms, Inc.", sector: "Communication Services", themes: ["ai", "tech", "large_cap", "growth"] },
  { symbol: "AMD", name: "Advanced Micro Devices, Inc.", sector: "Semiconductors", themes: ["ai", "semis", "tech", "growth"] },
  { symbol: "AVGO", name: "Broadcom Inc.", sector: "Semiconductors", themes: ["ai", "semis", "tech", "large_cap"] },
  { symbol: "TSM", name: "Taiwan Semiconductor Manufacturing", sector: "Semiconductors", themes: ["ai", "semis", "large_cap"] },
  { symbol: "TSLA", name: "Tesla, Inc.", sector: "Consumer Discretionary", themes: ["tech", "growth"] },
  { symbol: "ORCL", name: "Oracle Corporation", sector: "Software", themes: ["cloud", "ai", "large_cap"] },
  { symbol: "JPM", name: "JPMorgan Chase & Co.", sector: "Financials", themes: ["large_cap", "value"] },
  { symbol: "V", name: "Visa Inc.", sector: "Financials", themes: ["large_cap", "value"] },
  { symbol: "COIN", name: "Coinbase Global, Inc.", sector: "Financials", themes: ["growth", "tech"] },
];

export const CATALOG_BY_SYMBOL: Record<string, StockMeta> = Object.fromEntries(STOCK_CATALOG.map((s) => [s.symbol, s]));

export const MANDATES: { type: MandateType; label: string; description: string; defaultUniverse: string[] }[] = [
  {
    type: "long_term_growth",
    label: "Long-term growth",
    description: "Compounders with durable competitive advantages. Low turnover, patient rebalancing.",
    defaultUniverse: ["MSFT", "GOOG", "AAPL", "AMZN", "META", "NVDA"],
  },
  {
    type: "technology",
    label: "Technology exposure",
    description: "Broad exposure to platform and software leaders across the technology sector.",
    defaultUniverse: ["AAPL", "MSFT", "GOOG", "META", "ORCL", "AMZN"],
  },
  {
    type: "ai_semis",
    label: "AI & semiconductors",
    description: "Companies supplying compute, chips and cloud infrastructure for AI workloads.",
    defaultUniverse: ["NVDA", "MSFT", "GOOG", "AAPL"],
  },
  {
    type: "diversified_large_cap",
    label: "Diversified large-cap",
    description: "Large-cap leaders across sectors to limit single-sector concentration.",
    defaultUniverse: ["AAPL", "MSFT", "JPM", "V", "AMZN", "GOOG"],
  },
  {
    type: "custom",
    label: "Custom portfolio",
    description: "Pick your own eligible assets and target weights.",
    defaultUniverse: [],
  },
];

export const AGENT_AVATARS = ["bell", "cpu", "orbit", "shield", "sparkles", "trending", "layers", "compass"] as const;
