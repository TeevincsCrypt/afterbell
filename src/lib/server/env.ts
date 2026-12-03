import "server-only";
import { base, baseSepolia, foundry } from "viem/chains";

/** Server-only configuration. Secrets are read here and never sent to the client. */
export const serverEnv = {
  sessionSecret: process.env.SESSION_SECRET ?? "",
  groqApiKey: process.env.GROQ_API_KEY ?? "",
  groqModel: process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile",
  supabaseUrl: process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  pythHermesUrl: (process.env.PYTH_HERMES_URL ?? "https://hermes.pyth.network").replace(/\/$/, ""),
  pythApiKey: process.env.PYTH_HERMES_API_KEY ?? "",
  baseStocksApiUrl: (process.env.BASE_STOCKS_API_URL ?? "").replace(/\/$/, ""),
  baseStocksApiKey: process.env.BASE_STOCKS_API_KEY ?? "",
  baseStocksAssetsPath: process.env.BASE_STOCKS_API_ASSETS_PATH ?? "/assets",
  tokenizedStocksJson: process.env.TOKENIZED_STOCKS_JSON ?? "",
  dexScreenerEnabled: process.env.DEXSCREENER_ENABLED !== "false",
  finnhubApiKey: process.env.FINNHUB_API_KEY ?? "",
  /** Max slippage vs fresh reference price for real-funds swaps (basis points). Default 1%. */
  mainnetMaxSlippageBps: Math.min(500, Math.max(10, Number(process.env.MAINNET_MAX_SLIPPAGE_BPS ?? 100) || 100)),
  rpc: {
    [base.id]: process.env.BASE_RPC_URL ?? "https://mainnet.base.org",
    [baseSepolia.id]: process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org",
    [foundry.id]: process.env.LOCAL_RPC_URL ?? "http://127.0.0.1:8545",
  } as Record<number, string>,
  dataDir: process.env.AFTERBELL_DATA_DIR ?? (process.env.VERCEL ? "/tmp/afterbell" : ".data"),
};

let warned = false;
export function getSessionSecret(): string {
  if (serverEnv.sessionSecret.length >= 32) return serverEnv.sessionSecret;
  if (process.env.NODE_ENV === "production" && process.env.AFTERBELL_ALLOW_DEV_SECRET !== "true") {
    throw new Error("SESSION_SECRET (>= 32 chars) is required in production.");
  }
  if (!warned) {
    console.warn("[afterbell] SESSION_SECRET not set — using an insecure development secret.");
    warned = true;
  }
  return "afterbell-insecure-development-secret-change-me";
}
