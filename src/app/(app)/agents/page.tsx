"use client";

import Link from "next/link";
import { ArrowRight, Plus } from "lucide-react";
import { useApi } from "@/lib/client/api";
import { chainName } from "@/lib/config/chains";
import { cn } from "@/lib/cn";
import { pct, usd } from "@/lib/format";
import { PageHeader } from "@/components/shell/app-shell";
import { AgentAvatar, OriginBadge, Spark } from "@/components/ui/bits";
import { Badge, Card, EmptyState, ErrorNote, Skeleton, buttonStyles } from "@/components/ui/primitives";
import type { DataOrigin, OnchainTreasury } from "@/lib/types";

interface Summary {
  agents: { id: string; name: string; avatar: string; status: string; mandate: string; onchain: OnchainTreasury; totalValueUsd: number | null; origin: DataOrigin; maxDriftPct: number }[];
  mode: string;
}

export default function AgentsPage() {
  const { data, isLoading, error } = useApi<Summary>(["dashboard"], "/api/dashboard");

  return (
    <div>
      <PageHeader
        title="Agents"
        subtitle="Every agent has its own treasury, mandate and risk limits. Select one to see its portfolio, research and activity."
        actions={<Link href="/agents/new" className={buttonStyles({ variant: "primary" })}><Plus className="h-4 w-4" /> Create agent</Link>}
      />
      <ErrorNote error={error} className="mb-4" />
      {isLoading || !data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-48 rounded-2xl" />)}</div>
      ) : data.agents.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Spark size={40} />}
            title="No agents yet"
            body="Create an agent with a mandate, a dedicated treasury and risk limits. It researches tokenized stocks and proposes trades — you approve every one."
            action={<Link href="/agents/new" className={buttonStyles({ variant: "primary" })}><Plus className="h-4 w-4" /> Create agent</Link>}
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.agents.map((a) => (
            <Link key={a.id} href={`/agents/${a.id}`} className="group rounded-2xl border border-line bg-white p-5 shadow-card transition hover:-translate-y-0.5 hover:shadow-float">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <AgentAvatar avatar={a.avatar} />
                  <div className="min-w-0">
                    <div className="truncate text-[15px] font-semibold text-ink">{a.name}</div>
                    <div className="text-[12.5px] capitalize text-muted">{a.mandate.replace(/_/g, " ")}</div>
                  </div>
                </div>
                <Badge tone={a.status === "active" ? "green" : "amber"}>{a.status}</Badge>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <div>
                  <div className="text-[11.5px] text-subtle">Treasury value</div>
                  <div className="ab-num mt-0.5 text-lg font-semibold text-ink">{usd(a.totalValueUsd)}</div>
                </div>
                <div>
                  <div className="text-[11.5px] text-subtle">Max drift</div>
                  <div className={cn("ab-num mt-0.5 text-lg font-semibold", a.maxDriftPct >= 5 ? "text-warn" : "text-ink")}>{pct(a.maxDriftPct)}</div>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-line/70 pt-3 text-[12px] text-muted">
                <span className="flex items-center gap-2">
                  <OriginBadge origin={a.origin} />
                  {a.onchain.status === "confirmed" ? `Onchain · ${chainName(a.onchain.chainId)}` : data.mode === "demo" ? "Simulated treasury" : "Not deployed"}
                </span>
                <ArrowRight className="h-4 w-4 text-subtle transition group-hover:translate-x-0.5 group-hover:text-brand" />
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
