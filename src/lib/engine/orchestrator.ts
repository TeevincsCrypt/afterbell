import "server-only";
import { CATALOG_BY_SYMBOL } from "../config/assets";
import { fetchCompanyNews } from "../market/adapters";
import { fmtAge } from "../market/freshness";
import { getStore } from "../server/store";
import type { Principal } from "../server/session";
import { audit, drawdownPct, getPortfolio, newId, nowIso, raiseAlert } from "../server/repo";
import { hashJson, idToBytes32 } from "../mandate";
import type { Agent, AssetQuote, EngineInfo, FreshnessStatus, PortfolioView, Proposal, ResearchReport, SourceRef } from "../types";
import { CommentaryOutput, ResearcherOutput, StrategistOutput, callJson, llmConfigured } from "./llm";
import { planRebalance, type RebalancePlan } from "./portfolio";
import { assess, checkAllocation, checkData, checkTrades, fitAllocation } from "./risk";
import { deterministicAllocation } from "./strategy";

/**
 * Agent orchestration: Market Researcher -> Portfolio Strategist -> Risk Analyst -> (Rebalancing Agent).
 * The LLM produces narrative analysis and *suggested* weights; deterministic code validates every number,
 * enforces the mandate, and alone decides whether a proposal may be created. Sources are attached by code
 * from the adapters that were actually called — the model cannot add sources.
 */

const r1 = (n: number) => Math.round(n * 10) / 10;

function marketDigest(quotes: AssetQuote[]) {
  return quotes.map((q) => ({
    symbol: q.symbol,
    name: q.name,
    sector: q.sector,
    referencePrice: q.reference.price,
    referenceTime: q.reference.timestamp,
    referenceAge: q.freshness.ageSeconds != null ? fmtAge(q.freshness.ageSeconds) : null,
    freshness: q.freshness.status,
    emaPrice: q.reference.emaPrice ?? null,
    vsEmaPct: q.reference.price && q.reference.emaPrice ? r1(((q.reference.price - q.reference.emaPrice) / q.reference.emaPrice) * 100) : null,
    dexPrice: q.dex.price,
    dexVsRefPct: q.dex.price && q.reference.price ? r1(((q.dex.price - q.reference.price) / q.reference.price) * 100) : null,
    marketSession: q.session,
    dataOrigin: q.reference.origin,
  }));
}

function overallFreshness(quotes: AssetQuote[]): { status: FreshnessStatus; detail: string } {
  if (quotes.some((q) => q.reference.origin === "simulated")) return { status: "simulated", detail: "All market data in this report is simulated demo data." };
  const priced = quotes.filter((q) => q.reference.price != null);
  if (priced.length === 0) return { status: "unavailable", detail: "No reference prices were available; analysis is limited to mandate structure." };
  const order: FreshnessStatus[] = ["unavailable", "stale", "market_closed", "aging", "fresh"];
  const worst = quotes.reduce<FreshnessStatus>((w, q) => (order.indexOf(q.freshness.status) < order.indexOf(w) ? q.freshness.status : w), "fresh");
  const missing = quotes.length - priced.length;
  return { status: worst, detail: `${priced.length}/${quotes.length} assets priced; worst status: ${worst.replace("_", " ")}${missing ? `; ${missing} missing` : ""}.` };
}

function sourcesFor(quotes: AssetQuote[], newsStatus: string, newsCount: number): SourceRef[] {
  const at = nowIso();
  const seen = new Map<string, SourceRef>();
  for (const q of quotes) {
    if (q.reference.status === "ok") seen.set(`ref:${q.reference.source}`, { name: q.reference.source, kind: q.reference.origin === "simulated" ? "simulation" : "reference_price", retrievedAt: at, origin: q.reference.origin, url: q.reference.origin === "api" ? q.reference.url : undefined });
    if (q.dex.status === "ok") seen.set(`dex:${q.dex.source}`, { name: q.dex.source, kind: q.dex.origin === "simulated" ? "simulation" : "dex_price", retrievedAt: at, origin: q.dex.origin });
    if (q.token.address) seen.set(`tok:${q.token.label}`, { name: q.token.label, kind: "token_registry", retrievedAt: at, origin: "api" });
  }
  if (newsStatus === "ok" && newsCount > 0) seen.set("news", { name: `Finnhub company news (${newsCount} headlines)`, kind: "news", retrievedAt: at, origin: "api", url: "https://finnhub.io" });
  return [...seen.values()];
}

/** Deterministic research narrative — only states facts computed from the data. */
function deterministicResearch(agent: Agent, quotes: AssetQuote[]) {
  const obs: string[] = [];
  const closed = quotes.filter((q) => q.session === "closed").length;
  if (closed === quotes.length) obs.push("US equity market is closed: reference prices are last closing prints and are not executable quotes.");
  for (const q of quotes) {
    if (q.reference.price == null) obs.push(`${q.symbol}: no reference price available (${q.reference.error ?? "unavailable"}).`);
    if (q.reference.price && q.reference.emaPrice) {
      const m = ((q.reference.price - q.reference.emaPrice) / q.reference.emaPrice) * 100;
      if (Math.abs(m) >= 2) obs.push(`${q.symbol} last price is ${m > 0 ? "+" : ""}${m.toFixed(1)}% vs its moving average.`);
    }
    if (q.dex.price && q.reference.price) {
      const g = ((q.dex.price - q.reference.price) / q.reference.price) * 100;
      if (Math.abs(g) >= 1) obs.push(`${q.symbol} DEX price is ${g > 0 ? "+" : ""}${g.toFixed(1)}% vs reference.`);
    }
  }
  if (obs.length === 0) obs.push("No notable price dislocations in the available data.");
  const assets = quotes.map((q) => {
    const meta = CATALOG_BY_SYMBOL[q.symbol];
    return {
      symbol: q.symbol,
      thesis: `${meta?.name ?? q.symbol} (${meta?.sector ?? "n/a"}) — eligible under the "${agent.mandate.type.replace(/_/g, " ")}" mandate; themes: ${meta?.themes.join(", ") ?? "n/a"}.`,
      signals: q.reference.price != null ? [`Reference $${q.reference.price.toFixed(2)} (${q.freshness.status.replace("_", " ")})`] : [],
      concerns: [
        ...(q.reference.price == null ? ["No reference price"] : []),
        ...(q.freshness.status === "stale" ? ["Stale reference price"] : []),
        ...(!q.token.address && q.reference.origin !== "simulated" ? ["No verified Base token contract — research only"] : []),
      ],
    };
  });
  const priced = quotes.filter((q) => q.reference.price != null).length;
  const confidence = Math.round(35 + 40 * (priced / Math.max(1, quotes.length)) - (closed === quotes.length ? 10 : 0));
  return {
    summary: `Rule-based review of ${quotes.length} mandate assets for ${agent.name}. ${priced}/${quotes.length} have reference prices. No language-model analysis was run (GROQ_API_KEY not configured), so this report contains only computed facts — no news or qualitative claims.`,
    observations: obs.slice(0, 8),
    assets,
    confidence,
    confidenceNote: "Model-estimated from data coverage and freshness. It is not a probability of profit.",
  };
}

export async function runResearch(p: Principal, agent: Agent, focus?: string): Promise<ResearchReport> {
  const store = getStore();
  const origin = agent.mode === "demo" ? "simulated" : "api";
  await audit(p, { agentId: agent.id, actor: "researcher", type: "research.started", message: `Market Researcher started${focus ? ` (focus: ${focus.slice(0, 80)})` : ""}.`, origin });

  const { portfolio, quotes } = await getPortfolio(p, agent);
  const universeQuotes = quotes.filter((q) => agent.mandate.universe.includes(q.symbol));
  const news = agent.mode === "demo" ? { items: [], status: "not_configured" as const } : await fetchCompanyNews(agent.mandate.universe);
  const digest = marketDigest(universeQuotes);
  const freshness = overallFreshness(universeQuotes);

  // ---------------- Researcher
  let engine: EngineInfo = { provider: "deterministic", note: llmConfigured() ? undefined : "GROQ_API_KEY not configured — rule-based engine" };
  let research = deterministicResearch(agent, universeQuotes);
  if (llmConfigured()) {
    const res = await callJson(
      ResearcherOutput,
      `Role: Market Researcher. Examine the provided market data${news.items.length ? " and news headlines" : ""} for the agent's eligible tokenized stocks. Identify themes and evidence-backed observations. ${news.items.length ? "" : "No news feed is available: do not reference any news or company events."} Output JSON: {summary, observations[], assets:[{symbol, thesis, signals[], concerns[]}], confidence (0-100), confidenceNote}.`,
      JSON.stringify({
        agent: { name: agent.name, objective: agent.objective, mandate: agent.mandate },
        focus: focus ?? null,
        dataOrigin: origin === "simulated" ? "SIMULATED DEMO DATA — say so in the summary" : "live provider data",
        asOf: nowIso(),
        market: digest,
        news: news.items,
      }),
    );
    if (res.ok) {
      research = { ...res.data, assets: res.data.assets.filter((a) => agent.mandate.universe.includes(a.symbol)) };
      engine = { provider: "groq", model: res.model };
    } else {
      engine = { provider: "deterministic", note: `LLM unavailable (${res.error}); rule-based fallback used` };
    }
  }
  await audit(p, { agentId: agent.id, actor: "researcher", type: "research.completed", message: `Researched ${universeQuotes.length} assets (${engine.provider === "groq" ? engine.model : "rule-based"}).`, origin });

  // ---------------- Strategist
  const currentW = Object.fromEntries(portfolio.positions.map((x) => [x.symbol, x.weightPct]));
  const det = deterministicAllocation(agent.mandate, agent.risk, universeQuotes);
  let weights = det.weights;
  let rationale = det.rationale;
  let reasoning = `Weights are proportional to each asset's fit with the mandate themes, limited to assets with usable reference data, then capped at ${agent.risk.maxAssetAllocationPct}% per asset and ${agent.risk.maxSectorExposurePct}% per sector.${det.skipped.length ? ` Excluded for missing data: ${det.skipped.join(", ")}.` : ""}`;
  let nextAction = "Review the proposed allocation; adopt it as the target to let the Rebalancing Agent track drift against it.";
  if (engine.provider === "groq") {
    const res = await callJson(
      StrategistOutput,
      `Role: Portfolio Strategist. Propose target weights (percent, summing to 100) ONLY across the eligible symbols, respecting maxAssetAllocationPct and maxSectorExposurePct. Explain each pick using only the research provided. Output JSON: {allocations:[{symbol,targetPct,rationale}], reasoning, nextAction}.`,
      JSON.stringify({ mandate: agent.mandate, risk: agent.risk, eligible: universeQuotes.filter((q) => q.reference.price != null).map((q) => ({ symbol: q.symbol, sector: q.sector })), currentWeights: currentW, currentTargets: agent.treasury.targetAllocations, research }),
    );
    if (res.ok) {
      const raw = Object.fromEntries(res.data.allocations.filter((a) => agent.mandate.universe.includes(a.symbol) && a.targetPct > 0).map((a) => [a.symbol, a.targetPct]));
      const fitted = fitAllocation(raw, agent.risk);
      if (fitted) {
        const adjusted = Object.keys(fitted).some((s) => Math.abs((raw[s] ?? 0) - fitted[s]) > 0.5);
        weights = fitted;
        rationale = Object.fromEntries(res.data.allocations.map((a) => [a.symbol, a.rationale]));
        reasoning = res.data.reasoning + (adjusted ? " (Weights were adjusted by the deterministic risk engine to satisfy concentration limits.)" : "");
        nextAction = res.data.nextAction;
      } else {
        reasoning += " The LLM's suggested weights could not satisfy the mandate limits and were discarded in favour of the rule-based allocation.";
      }
    }
  }
  await audit(p, { agentId: agent.id, actor: "strategist", type: "strategy.proposed", message: weights ? `Proposed allocation across ${Object.keys(weights).length} assets.` : "Could not build an allocation within mandate limits.", origin });

  // ---------------- Risk Analyst
  const checks = weights
    ? [...checkAllocation(weights, agent.mandate, agent.risk), checkData(Object.keys(weights), universeQuotes, agent.risk)]
    : [{ id: "feasible", label: "Feasible allocation", status: "fail" as const, detail: "Limits make a 100% allocation impossible with the eligible, priced assets. Widen the universe or loosen concentration limits." }];
  let commentary = checks.every((c) => c.status === "pass")
    ? "All mandate and data checks passed."
    : `Flags: ${checks.filter((c) => c.status !== "pass").map((c) => `${c.label} — ${c.detail}`).join("; ")}.`;
  if (engine.provider === "groq") {
    const res = await callJson(CommentaryOutput, "Role: Risk Analyst. Comment briefly on concentration, exposure and data reliability for this allocation. Do not change the verdicts. Output JSON {commentary}.", JSON.stringify({ weights, checks, risk: agent.risk, freshness }));
    if (res.ok) commentary = res.data.commentary;
  }
  const risk = assess(checks, commentary);
  await audit(p, { agentId: agent.id, actor: "risk_analyst", type: "risk.assessed", message: `Risk verdict: ${risk.verdict.toUpperCase()}.`, origin });

  const report: ResearchReport = {
    id: newId(),
    ownerId: p.ownerId,
    agentId: agent.id,
    createdAt: nowIso(),
    focus,
    engine,
    summary: research.summary,
    observations: research.observations,
    assetsConsidered: research.assets,
    proposedAllocations: Object.entries(weights ?? {})
      .sort((a, b) => b[1] - a[1])
      .map(([symbol, targetPct]) => ({ symbol, targetPct, currentPct: currentW[symbol] ?? null, rationale: rationale[symbol] ?? "" })),
    reasoning,
    risk,
    sources: sourcesFor(universeQuotes, news.status, news.items.length),
    confidence: Math.round(Math.min(100, Math.max(0, research.confidence))),
    confidenceNote: research.confidenceNote || "Model-estimated confidence in the analysis, not a probability of profit.",
    dataFreshness: freshness,
    nextAction: risk.verdict === "fail" ? "Resolve the failed risk checks before adopting this allocation." : nextAction,
    origin,
  };
  await store.insert("research_reports", report);
  for (const q of universeQuotes) {
    if (q.reference.price == null) await raiseAlert(p, { agentId: agent.id, severity: "medium", type: "missing_data", message: `${q.symbol}: reference price unavailable.`, origin });
    else if (q.freshness.status === "stale") await raiseAlert(p, { agentId: agent.id, severity: "medium", type: "stale_data", message: `${q.symbol}: reference price is stale (${fmtAge(q.freshness.ageSeconds ?? 0)}).`, origin });
  }
  return report;
}

// ------------------------------------------------------------------ Rebalancing Agent

export async function runRebalanceCheck(p: Principal, agent: Agent): Promise<{ plan: RebalancePlan; proposal: Proposal | null; portfolio: PortfolioView; message: string }> {
  const store = getStore();
  const origin = agent.mode === "demo" ? "simulated" : agent.treasury.onchain.status === "confirmed" ? "onchain" : "unavailable";
  const { portfolio, quotes, chain } = await getPortfolio(p, agent);
  const plan = planRebalance(portfolio, quotes, agent.risk, 10, chain?.dailyRemainingUsd);
  await audit(p, { agentId: agent.id, actor: "rebalancer", type: "drift.checked", message: `Drift check: max drift ${plan.maxDriftPct.toFixed(1)}pp (threshold ${agent.risk.driftThresholdPct}pp).`, origin, data: { drift: plan.drift } });

  for (const pos of portfolio.positions) {
    if ((pos.weightPct ?? 0) > agent.risk.maxAssetAllocationPct) {
      await raiseAlert(p, { agentId: agent.id, severity: "high", type: "concentration", message: `${pos.symbol} is ${pos.weightPct?.toFixed(1)}% of the treasury, above the ${agent.risk.maxAssetAllocationPct}% limit.`, origin });
    }
  }
  if (portfolio.totalValueUsd == null || portfolio.totalValueUsd <= 0) {
    return { plan, proposal: null, portfolio, message: portfolio.totalValueUsd == null ? "Cannot value the treasury: some prices are unavailable." : "Treasury is empty — fund it before rebalancing." };
  }
  if (!plan.needsRebalance) return { plan, proposal: null, portfolio, message: `Portfolio is within the ${agent.risk.driftThresholdPct}pp drift threshold. No action needed.` };

  const top = plan.drift[0];
  await raiseAlert(p, { agentId: agent.id, severity: Math.abs(top.driftPct) >= 2 * agent.risk.driftThresholdPct ? "high" : "medium", type: "drift", message: `Allocation drift: ${top.symbol} ${top.currentPct.toFixed(1)}% vs ${top.targetPct}% target.`, origin });

  const existing = (await store.list<Proposal>("rebalancing_proposals", { ownerId: p.ownerId, agentId: agent.id }, 20)).find((x) => x.status === "pending" && x.kind === "rebalance");
  if (existing) return { plan, proposal: existing, portfolio, message: "A rebalancing proposal is already awaiting your decision." };
  if (plan.trades.length === 0) return { plan, proposal: null, portfolio, message: `Drift detected, but no trade fits current data and limits (${plan.excluded.map((e) => `${e.symbol}: ${e.reason}`).join("; ")}).` };

  const dd = await drawdownPct(p, agent.id, portfolio.totalValueUsd);
  const checks = [
    ...checkTrades(plan.trades, agent.risk, dd),
    checkData(plan.trades.map((t) => t.symbol), quotes, agent.risk),
    ...checkAllocation(agent.treasury.targetAllocations, agent.mandate, agent.risk).filter((c) => c.id !== "allocation_sum"),
  ];
  const postOver = Object.entries(plan.after).filter(([, w]) => w > agent.risk.maxAssetAllocationPct + 0.5);
  checks.push({ id: "post_trade_concentration", label: "Post-trade concentration", status: postOver.length ? "warn" : "pass", detail: postOver.length ? `Still above limit after trades: ${postOver.map(([s, w]) => `${s} ${w}%`).join(", ")}` : "Within limits after execution" });

  let engine: EngineInfo = { provider: "deterministic" };
  let reasoning = `${plan.drift.filter((d) => Math.abs(d.driftPct) >= 1).map((d) => `${d.symbol} ${d.currentPct.toFixed(1)}% → ${d.targetPct}%`).join(", ")}. Max drift ${plan.maxDriftPct.toFixed(1)}pp exceeds the ${agent.risk.driftThresholdPct}pp threshold. Trades are sized from the latest available reference prices, sells first so buys are funded from proceeds.${plan.excluded.length ? ` Excluded: ${plan.excluded.map((e) => `${e.symbol} (${e.reason})`).join(", ")}.` : ""}`;
  let commentary = checks.filter((c) => c.status !== "pass").map((c) => `${c.label}: ${c.detail}`).join(" ") || "All checks passed.";
  if (llmConfigured()) {
    const res = await callJson(CommentaryOutput, "Role: Rebalancing Agent. In 2-4 sentences explain to the treasury owner why this rebalance is proposed and what risks remain, using only the data given. Output JSON {commentary}.", JSON.stringify({ drift: plan.drift, trades: plan.trades, checks, dataOrigin: origin }));
    if (res.ok) {
      reasoning = `${res.data.commentary}\n\n${reasoning}`;
      engine = { provider: "groq", model: res.model };
    }
  }
  const risk = assess(checks, commentary);
  if (risk.verdict === "fail") {
    await audit(p, { agentId: agent.id, actor: "risk_analyst", type: "proposal.blocked", message: `Rebalance blocked by risk checks: ${checks.filter((c) => c.status === "fail").map((c) => c.label).join(", ")}.`, origin });
    return { plan, proposal: null, portfolio, message: "Rebalance blocked by the Risk Analyst — see risk alerts." };
  }

  const id = newId();
  const proposal: Proposal = {
    id,
    ownerId: p.ownerId,
    agentId: agent.id,
    kind: "rebalance",
    createdAt: nowIso(),
    expiresAt: new Date(Date.now() + 48 * 3600_000).toISOString(),
    status: "pending",
    title: `Rebalance ${agent.name}: ${plan.trades.length} trade${plan.trades.length > 1 ? "s" : ""}`,
    reasoning,
    trades: plan.trades,
    before: plan.before,
    after: plan.after,
    totalValueUsd: plan.totalValueUsd,
    risk,
    engine,
    nonce: idToBytes32(id),
    reportHash: hashJson({ trades: plan.trades, before: plan.before, after: plan.after, reasoning }),
    execution: {
      mode: agent.mode === "demo" ? "simulation" : agent.treasury.onchain.status === "confirmed" ? "onchain" : "record_only",
      route: agent.mode === "demo" ? "Demo simulation (no transaction)" : "Determined at approval",
      txs: [],
    },
    origin,
  };
  await store.insert("rebalancing_proposals", proposal);
  await audit(p, { agentId: agent.id, actor: "rebalancer", type: "proposal.created", message: `Rebalancing proposal created with ${plan.trades.length} trades — awaiting owner approval.`, origin, data: { proposalId: id } });
  return { plan, proposal, portfolio, message: "Rebalancing proposal created. Review it in the Approval Center." };
}
