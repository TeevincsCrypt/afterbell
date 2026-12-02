import { handler } from "@/lib/server/http";
import { getDemoSession, getMode, getWalletSession } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";
import { llmConfigured } from "@/lib/engine/llm";
import { serverEnv } from "@/lib/server/env";

export const dynamic = "force-dynamic";

export const GET = handler(
  async () => {
    const store = getStore();
    return {
      mode: await getMode(),
      wallet: await getWalletSession(),
      demo: Boolean(await getDemoSession()),
      integrations: {
        store: { kind: store.kind, durable: store.durable },
        llm: llmConfigured() ? { provider: "groq", model: serverEnv.groqModel } : null,
        baseStocksApi: Boolean(serverEnv.baseStocksApiUrl),
        pyth: serverEnv.pythHermesUrl,
        news: Boolean(serverEnv.finnhubApiKey),
      },
    };
  },
  { auth: false },
);
