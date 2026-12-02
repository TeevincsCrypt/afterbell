import "server-only";
import { base, baseSepolia, foundry } from "viem/chains";
import { CATALOG_BY_SYMBOL, STOCK_CATALOG } from "../config/assets";
import { getDeployment } from "../config/chains";
import { serverEnv } from "../server/env";
import type { AssetQuote, DexPoint, PricePoint, TokenInfo, WorkspaceMode } from "../types";
import { BaseTokenizedStocksAdapter, DexScreenerAdapter, PythReferenceAdapter } from "./adapters";
import { simulatedQuotes } from "./demo";
import { assessFreshness } from "./freshness";
import { isMarketOpen } from "./session";

const pyth = new PythReferenceAdapter();
const baseApi = new BaseTokenizedStocksAdapter();
const dex = new DexScreenerAdapter();

export interface ProviderStatus {
  id: string;
  name: string;
  role: string;
  status: "ok" | "degraded" | "error" | "not_configured";
  detail: string;
}

let quoteCache: { at: number; key: string; quotes: AssetQuote[]; providers: ProviderStatus[] } | null = null;

function operatorTokens(): Record<string, Record<string, string>> {
  if (!serverEnv.tokenizedStocksJson) return {};
  try {
    return JSON.parse(serverEnv.tokenizedStocksJson) as Record<string, Record<string, string>>;
  } catch {
    console.warn("[afterbell] TOKENIZED_STOCKS_JSON is not valid JSON — ignored");
    return {};
  }
}

/**
 * Resolve the token contract for a symbol on a chain. Order: official Base API -> operator-verified config
 * -> AfterBell testnet mock (Base Sepolia / local only, labelled as not a real stock). Never guessed.
 */
export async function resolveTokens(symbols: string[], chainId: number): Promise<Record<string, TokenInfo>> {
  const out: Record<string, TokenInfo> = {};
  const api = chainId === base.id ? await baseApi.list() : { assets: [] };
  const op = operatorTokens();
  const dep = getDeployment(chainId);
  for (const s of symbols) {
    const fromApi = api.assets.find((a) => a.symbol === s && a.address && (!a.chainId || a.chainId === chainId));
    const fromOp = op[s]?.[String(chainId)];
    const fromMock = (chainId === baseSepolia.id || chainId === foundry.id) && dep?.testnetMocks ? dep.testnetStocks?.[s] : undefined;
    if (fromApi?.address) out[s] = { address: fromApi.address, chainId, source: "base_api", label: "Base Tokenized Stocks API", isTestnetMock: false };
    else if (fromOp && /^0x[0-9a-fA-F]{40}$/.test(fromOp)) out[s] = { address: fromOp as `0x${string}`, chainId, source: "config", label: "Operator-verified address", isTestnetMock: false };
    else if (fromMock) out[s] = { address: fromMock, chainId, source: "testnet_mock", label: `AfterBell testnet token t${s} — not a real stock`, isTestnetMock: true };
    else out[s] = { address: null, chainId, source: null, label: "No verified token contract configured", isTestnetMock: false };
  }
  return out;
}

/** Live quotes from real providers. Missing data is reported as missing — never filled in. */
export async function getLiveQuotes(symbols: string[] = STOCK_CATALOG.map((s) => s.symbol)) {
  const key = symbols.join(",");
  if (quoteCache && quoteCache.key === key && Date.now() - quoteCache.at < 30_000) return quoteCache;

  const [ref, apiList, tokens] = await Promise.all([pyth.fetch(symbols), baseApi.list(), resolveTokens(symbols, base.id)]);
  const mainnetTokens = Object.entries(tokens)
    .filter(([, t]) => t.address && !t.isTestnetMock)
    .map(([symbol, t]) => ({ symbol, address: t.address! }));
  const dexPrices = await dex.fetch(mainnetTokens);

  const now = Date.now();
  const quotes: AssetQuote[] = symbols.map((symbol) => {
    const meta = CATALOG_BY_SYMBOL[symbol] ?? { symbol, name: symbol, sector: "Unknown", themes: [] };
    let reference: PricePoint = ref.prices[symbol] ?? { price: null, timestamp: null, source: pyth.name, origin: "unavailable", status: "unavailable" };
    // Prefer the official Base reference price when the API provides one with a timestamp.
    const apiAsset = apiList.assets.find((a) => a.symbol === symbol);
    if (apiAsset?.referencePrice && apiAsset.referenceTimestamp) {
      reference = { price: apiAsset.referencePrice, timestamp: apiAsset.referenceTimestamp, source: baseApi.name, origin: "api", status: "ok" };
    }
    const d: DexPoint =
      dexPrices[symbol] ??
      ({
        price: null,
        timestamp: null,
        source: dex.name,
        origin: "unavailable",
        status: tokens[symbol]?.address ? "unavailable" : "not_configured",
        error: tokens[symbol]?.address ? "No DEX data" : "No verified Base token contract — DEX price not looked up",
      } as DexPoint);
    const schedule = ref.schedules[symbol];
    const session: AssetQuote["session"] = isMarketOpen(schedule, new Date(now)) ? "open" : "closed";
    return {
      symbol,
      name: apiAsset?.name ?? meta.name,
      sector: meta.sector,
      themes: meta.themes,
      token: tokens[symbol],
      reference,
      dex: d,
      session,
      freshness: assessFreshness(reference, session, now),
    };
  });

  const okRefs = quotes.filter((q) => q.reference.status === "ok").length;
  const firstErr = Object.values(ref.prices).find((p) => p.error)?.error;
  const providers: ProviderStatus[] = [
    {
      id: "pyth",
      name: pyth.name,
      role: "Reference prices",
      status: okRefs === symbols.length ? "ok" : okRefs > 0 ? "degraded" : "error",
      detail: okRefs > 0 ? `${okRefs}/${symbols.length} feeds returned prices` : firstErr ?? "No prices returned",
    },
    {
      id: "base_stocks_api",
      name: baseApi.name,
      role: "Token registry & reference/NAV prices",
      status: apiList.status === "ok" ? "ok" : apiList.status === "not_configured" ? "not_configured" : "error",
      detail:
        apiList.status === "ok"
          ? `${apiList.assets.length} assets listed`
          : apiList.status === "not_configured"
            ? "Set BASE_STOCKS_API_URL (see official Base Stocks resources)"
            : apiList.error ?? "error",
    },
    {
      id: "dexscreener",
      name: dex.name,
      role: "DEX prices & liquidity",
      status: mainnetTokens.length === 0 ? "not_configured" : Object.values(dexPrices).some((p) => p.status === "ok") ? "ok" : "error",
      detail: mainnetTokens.length === 0 ? "Needs verified Base token addresses" : `${mainnetTokens.length} tokens queried`,
    },
  ];
  quoteCache = { at: Date.now(), key, quotes, providers };
  return quoteCache;
}

/** Quotes for a workspace: the demo workspace uses simulated prices; the live workspace uses real providers. */
export async function getQuotesFor(mode: WorkspaceMode, symbols: string[]): Promise<AssetQuote[]> {
  if (mode === "demo") return simulatedQuotes(symbols);
  return (await getLiveQuotes(symbols)).quotes;
}

export { simulatedQuotes };
