"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, CircleX, ExternalLink } from "lucide-react";
import { api } from "@/lib/client/api";
import { dateTime, pct } from "@/lib/format";
import { cn } from "@/lib/cn";
import { FreshnessBadge, OriginBadge } from "@/components/ui/bits";
import { Badge, Button, ErrorNote, Notice } from "@/components/ui/primitives";
import type { Agent, RiskAssessment, ResearchReport } from "@/lib/types";

export function RiskChecks({ risk }: { risk: RiskAssessment }) {
  return (
    <div>
      <ul className="space-y-1.5">
        {risk.checks.map((c) => (
          <li key={c.id} className="flex items-start gap-2.5 rounded-xl bg-surface-2/70 px-3 py-2 text-[13px]">
            {c.status === "pass" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-up" /> : c.status === "warn" ? <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" /> : <CircleX className="mt-0.5 h-4 w-4 shrink-0 text-down" />}
            <div className="min-w-0">
              <div className="font-medium text-ink">{c.label} <span className={cn("ml-1 text-[11px] font-semibold uppercase", c.status === "pass" ? "text-up" : c.status === "warn" ? "text-warn" : "text-down")}>{c.status}</span></div>
              <div className="text-muted">{c.detail}</div>
            </div>
          </li>
        ))}
      </ul>
      {risk.commentary && <p className="mt-3 text-[13px] leading-relaxed text-ink-2"><span className="font-semibold">Risk Analyst: </span>{risk.commentary}</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line/70 pt-5">
      <h4 className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-subtle">{title}</h4>
      {children}
    </section>
  );
}

export function ReportView({ report, agent }: { report: ResearchReport; agent: Agent }) {
  const qc = useQueryClient();
  const [adopting, setAdopting] = useState(false);
  const [adopted, setAdopted] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const targetsEqual = report.proposedAllocations.every((a) => agent.treasury.targetAllocations[a.symbol] === a.targetPct) && report.proposedAllocations.length === Object.keys(agent.treasury.targetAllocations).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="dark">{report.engine.provider === "groq" ? `Groq · ${report.engine.model}` : "Rule-based engine"}</Badge>
        <Badge tone="violet">Confidence {report.confidence}/100</Badge>
        <FreshnessBadge status={report.dataFreshness.status} title={report.dataFreshness.detail} />
        <OriginBadge origin={report.origin} />
        <span className="text-[12px] text-subtle">{dateTime(report.createdAt)}</span>
      </div>
      {report.engine.note && <Notice tone="neutral">{report.engine.note}</Notice>}
      {report.focus && <p className="text-[13px] text-muted">Focus: “{report.focus}”</p>}
      <p className="text-[15px] leading-relaxed text-ink">{report.summary}</p>
      <p className="text-[12px] text-subtle">{report.confidenceNote}</p>

      <Section title="Market observations">
        <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] text-ink-2">
          {report.observations.map((o, i) => <li key={i}>{o}</li>)}
        </ul>
        <p className="mt-2 text-[12px] text-subtle">Data freshness: {report.dataFreshness.detail}</p>
      </Section>

      <Section title="Proposed allocation">
        {report.proposedAllocations.length === 0 ? (
          <p className="text-sm text-muted">No feasible allocation within the mandate limits.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-[13px]">
              <thead>
                <tr className="text-left text-[11.5px] uppercase tracking-wide text-subtle">
                  <th className="py-2">Asset</th><th className="py-2 text-right">Current</th><th className="py-2 text-right">Proposed</th><th className="py-2 pl-5">Why</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {report.proposedAllocations.map((a) => (
                  <tr key={a.symbol}>
                    <td className="py-2.5 font-semibold text-ink">{a.symbol}</td>
                    <td className="ab-num py-2.5 text-right text-muted">{pct(a.currentPct)}</td>
                    <td className="ab-num py-2.5 text-right font-semibold text-ink">{pct(a.targetPct)}</td>
                    <td className="py-2.5 pl-5 text-muted">{a.rationale}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-[13px] leading-relaxed text-ink-2"><span className="font-semibold">Strategist: </span>{report.reasoning}</p>
        {report.risk.verdict !== "fail" && report.proposedAllocations.length > 0 && (
          <div className="mt-3 flex items-center gap-3">
            <Button
              size="sm"
              variant={adopted || targetsEqual ? "secondary" : "primary"}
              disabled={adopted || targetsEqual}
              loading={adopting}
              onClick={async () => {
                setAdopting(true);
                setErr(null);
                try {
                  await api(`/api/agents/${agent.id}`, { method: "PATCH", body: { targetAllocations: Object.fromEntries(report.proposedAllocations.map((a) => [a.symbol, a.targetPct])), reportId: report.id } });
                  setAdopted(true);
                  await qc.invalidateQueries();
                } catch (e) {
                  setErr(e);
                } finally {
                  setAdopting(false);
                }
              }}
            >
              {targetsEqual ? "Matches current targets" : adopted ? "Adopted as target" : "Adopt as target allocation"}
            </Button>
            <span className="text-[12px] text-subtle">Adopting changes targets only; trades still require approval.</span>
          </div>
        )}
        <ErrorNote error={err} className="mt-2" />
      </Section>

      <Section title="Assets considered">
        <div className="grid gap-3 md:grid-cols-2">
          {report.assetsConsidered.map((a) => (
            <div key={a.symbol} className="rounded-xl border border-line bg-surface-2/60 p-3.5">
              <div className="text-sm font-semibold text-ink">{a.symbol}</div>
              <p className="mt-1 text-[12.5px] text-muted">{a.thesis}</p>
              {a.signals.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{a.signals.map((s, i) => <Badge key={i} tone="green">{s}</Badge>)}</div>}
              {a.concerns.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{a.concerns.map((s, i) => <Badge key={i} tone="amber">{s}</Badge>)}</div>}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Risk assessment">
        <RiskChecks risk={report.risk} />
      </Section>

      <Section title="Data sources (attached by the system, not the model)">
        <ul className="space-y-1.5 text-[13px]">
          {report.sources.length === 0 && <li className="text-muted">No external data sources returned data.</li>}
          {report.sources.map((s, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <OriginBadge origin={s.origin} />
              <span className="text-ink-2">{s.name}</span>
              <span className="text-subtle">· {s.kind.replace(/_/g, " ")} · retrieved {dateTime(s.retrievedAt)}</span>
              {s.url && <a href={s.url} target="_blank" rel="noreferrer" className="text-brand"><ExternalLink className="h-3.5 w-3.5" /></a>}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Suggested next action">
        <p className="text-[13.5px] text-ink-2">{report.nextAction}</p>
      </Section>
    </div>
  );
}
