import "server-only";
import { serverEnv } from "../server/env";
import type { DexPoint, PricePoint } from "../types";

/**
 * Market-data adapter layer. Each adapter returns explicit statuses (ok / unavailable / error /
 * not_configured) instead of throwing, so the UI can always show *why* a number is missing.
 * Adapters never fabricate values.
 */

export interface ReferenceAdapter {
  id: string;
  name: string;
  fetch(symbols: string[]): Promise<{ prices: Record<string, PricePoint>; schedules: Record<string, string> }>;
}

export interface DexAdapter {
  id: string;
  name: string;
  fetch(tokens: { symbol: string; address: string }[]): Promise<Record<string, DexPoint>>;
}

const TIMEOUT_MS = 8000;

async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: "application/json", ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText || (await res.text()).slice(0, 80)}`.trim());
  return res.json();
}

// ------------------------------------------------------------------ Pyth (reference prices)

interface PythFeed {
  id: string;
  attributes: { symbol?: string; schedule?: string; description?: string };
}
interface PythParsed {
  id: string;
  price: { price: string; conf: string; expo: number; publish_time: number };
  ema_price?: { price: string; conf: string; expo: number; publish_time: number };
}

const feedCache = new Map<string, { id: string | null; schedule?: string; at: number }>();

export class PythReferenceAdapter implements ReferenceAdapter {
  id = "pyth";
  name = "Pyth Network (Hermes)";
  private headers(): Record<string, string> {
    return serverEnv.pythApiKey ? { authorization: `Bearer ${serverEnv.pythApiKey}` } : {};
  }

  /** Resolve feed ids dynamically from Pyth's catalogue — no hardcoded feed ids. */
  private async resolve(symbol: string) {
    const cached = feedCache.get(symbol);
    if (cached && Date.now() - cached.at < 24 * 3600_000) return cached;
    const feeds = (await getJson(
      `${serverEnv.pythHermesUrl}/v2/price_feeds?query=${encodeURIComponent(symbol)}&asset_type=equity`,
      this.headers(),
    )) as PythFeed[];
    const match = feeds.find((f) => f.attributes.symbol === `Equity.US.${symbol}/USD`);
    const entry = { id: match ? `0x${match.id.replace(/^0x/, "")}` : null, schedule: match?.attributes.schedule, at: Date.now() };
    feedCache.set(symbol, entry);
    return entry;
  }

  async fetch(symbols: string[]) {
    const prices: Record<string, PricePoint> = {};
    const schedules: Record<string, string> = {};
    const base = { source: this.name, origin: "unavailable" as const, price: null, timestamp: null };
    let resolved: { symbol: string; id: string | null; schedule?: string }[];
    try {
      resolved = await Promise.all(symbols.map(async (s) => ({ symbol: s, ...(await this.resolve(s)) })));
    } catch (e) {
      for (const s of symbols) prices[s] = { ...base, status: "error", error: `Feed lookup failed: ${(e as Error).message}` };
      return { prices, schedules };
    }
    const withId = resolved.filter((r) => r.id);
    for (const r of resolved) {
      if (r.schedule) schedules[r.symbol] = r.schedule;
      if (!r.id) prices[r.symbol] = { ...base, status: "unavailable", error: "No Pyth equity feed for this symbol" };
    }
    if (withId.length === 0) return { prices, schedules };
    try {
      const qs = withId.map((r) => `ids[]=${r.id}`).join("&");
      const url = `${serverEnv.pythHermesUrl}/v2/updates/price/latest?${qs}&parsed=true&ignore_invalid_price_ids=true`;
      const data = (await getJson(url, this.headers())) as { parsed?: PythParsed[] };
      const byId = new Map((data.parsed ?? []).map((p) => [`0x${p.id.replace(/^0x/, "")}`, p]));
      for (const r of withId) {
        const p = byId.get(r.id!);
        if (!p) {
          prices[r.symbol] = { ...base, status: "unavailable", error: "Feed returned no update" };
          continue;
        }
        const scale = (v: string, expo: number) => Number(v) * 10 ** expo;
        prices[r.symbol] = {
          price: scale(p.price.price, p.price.expo),
          confidence: scale(p.price.conf, p.price.expo),
          emaPrice: p.ema_price ? scale(p.ema_price.price, p.ema_price.expo) : null,
          timestamp: new Date(p.price.publish_time * 1000).toISOString(),
          source: this.name,
          origin: "api",
          status: "ok",
          url: `https://www.pyth.network/price-feeds/equity-us-${r.symbol.toLowerCase()}-usd`,
        };
      }
    } catch (e) {
      const msg = (e as Error).message;
      for (const r of withId) {
        prices[r.symbol] = {
          ...base,
          status: "error",
          error: msg.startsWith("401") ? "Pyth Hermes rejected the request (401). Set PYTH_HERMES_API_KEY or PYTH_HERMES_URL." : `Price fetch failed: ${msg}`,
        };
      }
    }
    return { prices, schedules };
  }
}

// ------------------------------------------------------------------ Base Tokenized Stocks API

export interface BaseStockAsset {
  symbol: string;
  name?: string;
  address?: `0x${string}`;
  chainId?: number;
  referencePrice?: number;
  referenceTimestamp?: string;
  raw: Record<string, unknown>;
}

const pick = (o: Record<string, unknown>, keys: string[]) => keys.map((k) => o[k]).find((v) => v !== undefined && v !== null);

/**
 * Adapter for the official Base Tokenized Stocks API (see https://www.base.org/stocksmaxxing).
 * The base URL, assets path and key are configured via env. The response parser accepts the common field
 * spellings and ignores anything it cannot validate (addresses must be 20-byte hex, prices finite numbers).
 * Verify the endpoint path and field names against the official documentation when configuring.
 */
export class BaseTokenizedStocksAdapter {
  id = "base_stocks_api";
  name = "Base Tokenized Stocks API";
  configured = Boolean(serverEnv.baseStocksApiUrl);
  private cache: { at: number; assets: BaseStockAsset[] } | null = null;

  async list(): Promise<{ assets: BaseStockAsset[]; status: "ok" | "not_configured" | "error"; error?: string }> {
    if (!this.configured) return { assets: [], status: "not_configured" };
    if (this.cache && Date.now() - this.cache.at < 60_000) return { assets: this.cache.assets, status: "ok" };
    try {
      const headers: Record<string, string> = serverEnv.baseStocksApiKey
        ? { authorization: `Bearer ${serverEnv.baseStocksApiKey}`, "x-api-key": serverEnv.baseStocksApiKey }
        : {};
      const json = (await getJson(`${serverEnv.baseStocksApiUrl}${serverEnv.baseStocksAssetsPath}`, headers)) as unknown;
      const list = (Array.isArray(json) ? json : ((json as Record<string, unknown>).data ?? (json as Record<string, unknown>).assets ?? (json as Record<string, unknown>).stocks ?? [])) as Record<string, unknown>[];
      const assets: BaseStockAsset[] = [];
      for (const o of list) {
        const symbol = String(pick(o, ["symbol", "ticker", "underlyingSymbol", "underlying_symbol"]) ?? "").toUpperCase();
        if (!symbol) continue;
        const addr = pick(o, ["address", "contractAddress", "contract_address", "tokenAddress", "token_address"]);
        const price = Number(pick(o, ["referencePrice", "reference_price", "navPrice", "nav_price", "price"]));
        const ts = pick(o, ["referenceTimestamp", "reference_timestamp", "updatedAt", "updated_at", "timestamp", "asOf", "as_of"]);
        assets.push({
          symbol: String(pick(o, ["underlyingSymbol", "underlying_symbol"]) ?? symbol).toUpperCase(),
          name: pick(o, ["name", "companyName", "company_name"]) as string | undefined,
          address: typeof addr === "string" && /^0x[0-9a-fA-F]{40}$/.test(addr) ? (addr as `0x${string}`) : undefined,
          chainId: Number(pick(o, ["chainId", "chain_id"])) || undefined,
          referencePrice: Number.isFinite(price) && price > 0 ? price : undefined,
          referenceTimestamp: ts ? new Date(typeof ts === "number" && ts < 1e12 ? ts * 1000 : (ts as string)).toISOString() : undefined,
          raw: o,
        });
      }
      this.cache = { at: Date.now(), assets };
      return { assets, status: "ok" };
    } catch (e) {
      return { assets: [], status: "error", error: (e as Error).message };
    }
  }
}

// ------------------------------------------------------------------ DexScreener (DEX prices on Base)

interface DexPair {
  chainId: string;
  dexId: string;
  url: string;
  priceUsd?: string;
  liquidity?: { usd?: number };
  volume?: { h24?: number };
  baseToken: { address: string; symbol: string };
}

export class DexScreenerAdapter implements DexAdapter {
  id = "dexscreener";
  name = "DexScreener (Base pools)";

  async fetch(tokens: { symbol: string; address: string }[]) {
    const out: Record<string, DexPoint> = {};
    if (!serverEnv.dexScreenerEnabled || tokens.length === 0) return out;
    try {
      const addrs = tokens.map((t) => t.address).join(",");
      const pairs = (await getJson(`https://api.dexscreener.com/tokens/v1/base/${addrs}`)) as DexPair[];
      for (const t of tokens) {
        const best = pairs
          .filter((p) => p.chainId === "base" && p.baseToken.address.toLowerCase() === t.address.toLowerCase() && p.priceUsd)
          .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
        out[t.symbol] = best
          ? {
              price: Number(best.priceUsd),
              timestamp: new Date().toISOString(),
              source: `${this.name} · ${best.dexId}`,
              origin: "api",
              status: "ok",
              liquidityUsd: best.liquidity?.usd ?? null,
              volume24hUsd: best.volume?.h24 ?? null,
              pairUrl: best.url,
              dex: best.dexId,
            }
          : { price: null, timestamp: null, source: this.name, origin: "unavailable", status: "unavailable", error: "No Base DEX pool found" };
      }
    } catch (e) {
      for (const t of tokens) {
        out[t.symbol] = { price: null, timestamp: null, source: this.name, origin: "unavailable", status: "error", error: (e as Error).message };
      }
    }
    return out;
  }
}

// ------------------------------------------------------------------ Finnhub (optional company news)

export interface NewsItem {
  symbol: string;
  headline: string;
  source: string;
  url: string;
  datetime: string;
}

export async function fetchCompanyNews(symbols: string[]): Promise<{ items: NewsItem[]; status: "ok" | "not_configured" | "error"; error?: string }> {
  if (!serverEnv.finnhubApiKey) return { items: [], status: "not_configured" };
  const to = new Date();
  const from = new Date(Date.now() - 7 * 86_400_000);
  const d = (x: Date) => x.toISOString().slice(0, 10);
  try {
    const results = await Promise.all(
      symbols.slice(0, 8).map(async (s) => {
        const rows = (await getJson(
          `https://finnhub.io/api/v1/company-news?symbol=${s}&from=${d(from)}&to=${d(to)}`,
          { "X-Finnhub-Token": serverEnv.finnhubApiKey },
        )) as { headline: string; source: string; url: string; datetime: number }[];
        return rows.slice(0, 3).map((r) => ({ symbol: s, headline: r.headline, source: r.source, url: r.url, datetime: new Date(r.datetime * 1000).toISOString() }));
      }),
    );
    return { items: results.flat(), status: "ok" };
  } catch (e) {
    return { items: [], status: "error", error: (e as Error).message };
  }
}
