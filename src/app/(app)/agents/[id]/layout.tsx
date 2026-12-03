"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pause, Play } from "lucide-react";
import { cn } from "@/lib/cn";
import { api } from "@/lib/client/api";
import { chainName, isMainnet } from "@/lib/config/chains";
import { useAgent, useAgentId } from "@/components/agents/use-agent";
import { AgentAvatar, OriginBadge } from "@/components/ui/bits";
import { Badge, Button, EmptyState, ErrorNote, Skeleton, buttonStyles } from "@/components/ui/primitives";

const TABS = [
  { href: "", label: "Overview" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/research", label: "Research" },
  { href: "/activity", label: "Activity" },
];

export default function AgentLayout({ children }: { children: React.ReactNode }) {
  const id = useAgentId();
  const pathname = usePathname();
  const { data, isLoading, error } = useAgent();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  if (isLoading) return <Skeleton className="h-28 rounded-2xl" />;
  if (error || !data)
    return (
      <EmptyState
        title="Agent not found"
        body={error instanceof Error ? error.message : "This agent does not exist in your workspace."}
        action={<Link href="/dashboard" className={buttonStyles({ variant: "secondary" })}>Back to dashboard</Link>}
      />
    );
  const { agent } = data;
  const oc = agent.treasury.onchain;

  return (
    <div>
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between animate-fade-up">
        <div className="flex min-w-0 items-center gap-4">
          <AgentAvatar avatar={agent.avatar} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-semibold tracking-tight text-ink">{agent.name}</h1>
              <Badge tone={agent.status === "active" ? "green" : "amber"}>{agent.status}</Badge>
              {agent.mode === "demo" ? (
                <OriginBadge origin="simulated" />
              ) : oc.status === "confirmed" ? (
                <>
                  <Badge tone="blue">Onchain · {chainName(oc.chainId)}</Badge>
                  {isMainnet(oc.chainId) && <Badge tone="red">Real funds</Badge>}
                </>
              ) : (
                <Badge tone="neutral">{oc.status === "pending" ? "Deployment pending" : oc.status === "failed" ? "Deployment failed" : "Not deployed onchain"}</Badge>
              )}
            </div>
            <p className="mt-1 line-clamp-1 text-sm text-muted">{agent.objective}</p>
          </div>
        </div>
        <Button
          size="sm"
          variant="secondary"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setErr(null);
            try {
              await api(`/api/agents/${id}`, { method: "PATCH", body: { status: agent.status === "active" ? "paused" : "active" } });
              await qc.invalidateQueries();
            } catch (e) {
              setErr(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          {agent.status === "active" ? <><Pause className="h-3.5 w-3.5" /> Pause agent</> : <><Play className="h-3.5 w-3.5" /> Resume agent</>}
        </Button>
      </div>
      <ErrorNote error={err} className="mb-4" />
      <div className="mb-6 flex gap-1 overflow-x-auto glass rounded-full border p-1 shadow-soft sm:inline-flex">
        {TABS.map((t) => {
          const href = `/agents/${id}${t.href}`;
          const active = t.href === "" ? pathname === href : pathname.startsWith(href);
          return (
            <Link key={t.label} href={href} className={cn("rounded-full px-4 py-1.5 text-[13px] font-medium transition", active ? "glass-lens text-ink" : "text-muted hover:text-ink")}>
              {t.label}
            </Link>
          );
        })}
      </div>
      {children}
    </div>
  );
}
