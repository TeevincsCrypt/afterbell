"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FileText, Sparkles } from "lucide-react";
import { api, useApi } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { timeAgo } from "@/lib/format";
import { useAgent, useAgentId } from "@/components/agents/use-agent";
import { ReportView } from "@/components/agents/report-view";
import { Badge, Button, Card, EmptyState, ErrorNote, Input, Skeleton } from "@/components/ui/primitives";
import type { ResearchReport } from "@/lib/types";

export default function ResearchPage() {
  const id = useAgentId();
  const { data: agentData } = useAgent();
  const { data, isLoading } = useApi<{ reports: ResearchReport[] }>(["reports", id], `/api/agents/${id}/research`);
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState("");
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const qc = useQueryClient();
  const reports = data?.reports ?? [];
  const report = reports.find((r) => r.id === selected) ?? reports[0];

  async function run() {
    setRunning(true);
    setErr(null);
    try {
      const r = await api<{ report: ResearchReport }>(`/api/agents/${id}/research`, { body: { focus: focus || undefined } });
      setSelected(r.report.id);
      setFocus("");
      await qc.invalidateQueries();
    } catch (e) {
      setErr(e);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-5">
      <Card className="p-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input value={focus} onChange={(e) => setFocus(e.target.value.slice(0, 300))} placeholder="Optional focus for the Market Researcher, e.g. “semiconductor concentration risk”" onKeyDown={(e) => e.key === "Enter" && run()} />
          <Button variant="primary" size="lg" loading={running} onClick={run} disabled={agentData?.agent.status !== "active"}>
            <Sparkles className="h-4 w-4" /> Run research
          </Button>
        </div>
        {running && <p className="mt-2 text-xs text-muted">Market Researcher → Portfolio Strategist → Risk Analyst. Using only data the system actually retrieved.</p>}
        <ErrorNote error={err} className="mt-2" />
      </Card>

      {isLoading || !agentData ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : reports.length === 0 ? (
        <Card><EmptyState icon={<FileText className="h-5 w-5" />} title="No research yet" body="Run the research pipeline to get a market review and a proposed allocation for this mandate." /></Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
          <Card className="h-fit p-2">
            <ul className="space-y-1">
              {reports.map((r) => (
                <li key={r.id}>
                  <button onClick={() => setSelected(r.id)} className={cn("w-full rounded-xl px-3 py-2.5 text-left transition", report?.id === r.id ? "bg-brand-50 ring-1 ring-brand-100" : "hover:bg-surface-2")}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-ink">{r.engine.provider === "groq" ? "LLM report" : "Rule-based report"}</span>
                      <span className="text-[11px] text-subtle">{timeAgo(r.createdAt)}</span>
                    </div>
                    <div className="mt-1 flex gap-1">
                      <Badge tone={r.risk.verdict === "pass" ? "green" : r.risk.verdict === "warn" ? "amber" : "red"}>{r.risk.verdict}</Badge>
                      <Badge tone="violet">{r.confidence}/100</Badge>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-5 sm:p-6">{report && <ReportView report={report} agent={agentData.agent} />}</Card>
        </div>
      )}
    </div>
  );
}
