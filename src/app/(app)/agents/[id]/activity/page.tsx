"use client";

import { useState } from "react";
import { useApi } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { chainName } from "@/lib/config/chains";
import { dateTime } from "@/lib/format";
import { useAgentId } from "@/components/agents/use-agent";
import { ACTOR_META, ActorChip } from "@/components/agents/activity-feed";
import { Address, OriginBadge } from "@/components/ui/bits";
import { Badge, Card, CardHeader, EmptyState, Skeleton } from "@/components/ui/primitives";
import type { Actor, ApprovalRecord, AuditEvent, TransactionRecord } from "@/lib/types";

export default function ActivityPage() {
  const id = useAgentId();
  const { data, isLoading } = useApi<{ events: AuditEvent[]; approvals: ApprovalRecord[]; transactions: TransactionRecord[] }>(["activity", id], `/api/agents/${id}/activity`);
  const [actor, setActor] = useState<Actor | "all">("all");
  if (isLoading || !data) return <Skeleton className="h-96 rounded-2xl" />;
  const events = actor === "all" ? data.events : data.events.filter((e) => e.actor === actor);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <Card>
        <CardHeader title="Audit log" subtitle="Every agent and owner action, newest first" />
        <div className="flex flex-wrap gap-1.5 px-5 pt-4">
          {(["all", "owner", "researcher", "strategist", "risk_analyst", "rebalancer", "system"] as const).map((a) => (
            <button key={a} onClick={() => setActor(a)} className={cn("rounded-full border px-3 py-1 text-[12px] transition", actor === a ? "border-brand-200 bg-brand-50 text-brand-700" : "border-line text-muted hover:text-ink")}>
              {a === "all" ? "All" : ACTOR_META[a].label}
            </button>
          ))}
        </div>
        <ol className="relative mt-4 px-5 pb-5">
          {events.length === 0 && <li className="py-6 text-sm text-subtle">No events.</li>}
          {events.map((e, i) => (
            <li key={e.id} className="relative flex gap-3 pb-5">
              {i < events.length - 1 && <span className="absolute left-[13px] top-8 h-[calc(100%-24px)] w-px bg-line" />}
              <ActorChip actor={e.actor} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-ink">{ACTOR_META[e.actor].label}</span>
                  <span className="font-mono text-[11px] text-subtle">{e.type}</span>
                  <span className="ml-auto text-[11.5px] text-subtle">{dateTime(e.createdAt)}</span>
                </div>
                <p className="mt-0.5 text-[13px] text-ink-2">{e.message}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <OriginBadge origin={e.origin} />
                  {e.txHash && <Address value={e.txHash} chainId={e.chainId} kind="tx" />}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </Card>
      <div className="space-y-5">
        <Card>
          <CardHeader title="Onchain transactions" subtitle="Recorded only after the server verified the receipt" />
          <ul className="mt-3 divide-y divide-line/70 pb-2">
            {data.transactions.length === 0 ? (
              <li><EmptyState title="No transactions" body="Treasury deployments, deposits and approvals appear here once confirmed onchain." className="py-8" /></li>
            ) : (
              data.transactions.map((t) => (
                <li key={t.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium capitalize text-ink">{t.kind.replace(/_/g, " ")}</span>
                    <Badge tone={t.status === "confirmed" ? "green" : "red"}>{t.status}</Badge>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[12px] text-muted">
                    <Address value={t.hash} chainId={t.chainId} kind="tx" />
                    <span>{chainName(t.chainId)} · block {t.blockNumber ?? "—"}</span>
                  </div>
                </li>
              ))
            )}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Owner decisions" subtitle="Approvals and rejections, with wallet signatures in live mode" />
          <ul className="mt-3 divide-y divide-line/70 pb-2">
            {data.approvals.length === 0 && <li className="px-5 py-4 text-sm text-subtle">No decisions yet.</li>}
            {data.approvals.map((a) => (
              <li key={a.id} className="px-5 py-3 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone={a.action === "approve" ? "green" : "red"}>{a.action}</Badge>
                  <span className="text-[11.5px] text-subtle">{dateTime(a.createdAt)}</span>
                </div>
                {a.note && <p className="mt-1 text-muted">“{a.note}”</p>}
                <div className="mt-1 flex items-center gap-2 text-[11.5px] text-subtle">
                  <OriginBadge origin={a.origin} />
                  {a.signature ? <span className="font-mono">sig {a.signature.slice(0, 12)}…</span> : <span>demo — unsigned</span>}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
