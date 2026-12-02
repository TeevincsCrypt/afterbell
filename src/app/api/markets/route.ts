import { handler } from "@/lib/server/http";
import { getLiveQuotes, simulatedQuotes } from "@/lib/market/service";
import { scanQuotes } from "@/lib/market/scanner";
import { STOCK_CATALOG } from "@/lib/config/assets";
import { CommentaryOutput, callJson, llmConfigured } from "@/lib/engine/llm";

export const dynamic = "force-dynamic";

/** Market data + integrity scan. `?view=simulated` returns the labelled demo scenario. `?explain=1` adds an LLM summary. */
export const GET = handler(
  async ({ req }) => {
    const url = new URL(req.url);
    const view = url.searchParams.get("view") === "simulated" ? "simulated" : "live";
    const symbols = STOCK_CATALOG.map((s) => s.symbol);
    const { quotes, providers } =
      view === "simulated"
        ? { quotes: simulatedQuotes(symbols), providers: [{ id: "demo", name: "AfterBell demo simulation", role: "Simulated scenario", status: "ok", detail: "Illustrative data, not market data" }] }
        : await getLiveQuotes(symbols);
    const findings = scanQuotes(quotes);
    let summary: { text: string; engine: string } | null = null;
    if (url.searchParams.get("explain") === "1" && llmConfigured() && findings.length) {
      const res = await callJson(
        CommentaryOutput,
        "Role: Market Integrity Analyst. Summarise the scanner findings for a treasury owner in 3-5 sentences. Explain likely benign causes (market closure, liquidity, stale data). Never call a gap an arbitrage opportunity. Output JSON {commentary}.",
        JSON.stringify({ view, findings: findings.slice(0, 15) }),
      );
      if (res.ok) summary = { text: res.data.commentary, engine: res.model };
    }
    return { view, asOf: new Date().toISOString(), quotes, providers, findings, summary };
  },
  { auth: false },
);
