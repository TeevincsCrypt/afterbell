"use client";

import { useMemo, useState } from "react";
import { Bot, Link2, Scale, Search, ShieldCheck, Sparkles, User, Cog } from "lucide-react";
import { cn } from "@/lib/cn";
import { timeAgo } from "@/lib/format";
import { explorerTx } from "@/lib/config/chains";
import { OriginBadge } from "@/components/ui/bits";
import type { Actor, AuditEvent } from "@/lib/types";

export const ACTOR_META: Record<Actor, { label: string; icon: typeof Bot; tone: string }> = {
  owner: { label: "Owner", icon: User, tone: "bg-navy text-white" },
  researcher: { label: "Market Researcher", icon: Sparkles, tone: "bg-brand-50 text-brand" },
  strategist: { label: "Portfolio Strategist", icon: Bot, tone: "bg-violet-50 text-violet" },
  risk_analyst: { label: "Risk Analyst", icon: ShieldCheck, tone: "bg-up-50 text-up" },
  rebalancer: { label: "Rebalancing Agent", icon: Scale, tone: "bg-warn-50 text-warn" },
  system: { label: "System", icon: Cog, tone: "bg-surface-2 text-muted" },
};

export function ActorChip({ actor }: { actor: Actor }) {
  const m = ACTOR_META[actor];
  return (
    <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-2 ring-white", m.tone)} title={m.label}>
      <m.icon className="h-3.5 w-3.5" />
    </span>
  );
}

/** Right-hand activity panel (mirrors the reference design's history rail). */
export function ActivityFeed({ events, agentNames, compact }: { events: AuditEvent[]; agentNames?: Record<string, string>; compact?: boolean }) {
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? events.filter((e) => `${e.message} ${e.type} ${agentNames?.[e.agentId ?? ""] ?? ""}`.toLowerCase().includes(s)) : events;
  }, [events, q, agentNames]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <label className="relative mb-2 block">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search activity…"
          className="h-10 w-full rounded-full border border-line bg-white pl-9 pr-3 text-[13px] placeholder:text-subtle focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand-100"
        />
      </label>
      <ul className={cn("min-h-0 flex-1 divide-y divide-line/70 overflow-y-auto", compact ? "max-h-[520px]" : "")}>
        {filtered.length === 0 && <li className="py-10 text-center text-sm text-subtle">No activity yet.</li>}
        {filtered.map((e) => {
          const href = e.txHash ? explorerTx(e.chainId, e.txHash) : null;
          return (
            <li key={e.id} className="py-3">
              <div className="flex items-start gap-2.5">
                <ActorChip actor={e.actor} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12.5px] font-semibold text-ink">{agentNames?.[e.agentId ?? ""] ?? ACTOR_META[e.actor].label}</span>
                    <span className="shrink-0 text-[11px] text-subtle">{timeAgo(e.createdAt)}</span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-muted">{e.message}</p>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <OriginBadge origin={e.origin} />
                    {href && (
                      <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:underline">
                        <Link2 className="h-3 w-3" /> tx
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
