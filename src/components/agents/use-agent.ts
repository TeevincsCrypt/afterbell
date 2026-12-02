"use client";

import { useParams } from "next/navigation";
import { useApi } from "@/lib/client/api";
import type { Agent, AssetQuote, PortfolioSnapshot, PortfolioView, Proposal, ResearchReport, RiskAlert } from "@/lib/types";
import type { DriftRow } from "@/lib/engine/portfolio";

export interface AgentDetail {
  agent: Agent;
  portfolio: PortfolioView;
  drift: DriftRow[];
  quotes: AssetQuote[];
  chain: { cashUsd: number; quantities: Record<string, number>; paused: boolean | null; dailyRemainingUsd: number | null; denomination: string; error?: string } | null;
  alerts: RiskAlert[];
  proposals: Proposal[];
  snapshots: PortfolioSnapshot[];
  latestReport: ResearchReport | null;
}

export function useAgentId() {
  return (useParams() as { id: string }).id;
}

export function useAgent() {
  const id = useAgentId();
  return useApi<AgentDetail>(["agent", id], `/api/agents/${id}`);
}
