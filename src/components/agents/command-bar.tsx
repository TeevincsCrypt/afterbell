"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Bot, ChevronDown, Scale, Sparkles } from "lucide-react";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { ErrorNote, Notice } from "@/components/ui/primitives";

/**
 * The command bar from the dashboard: pick an agent, give the Market Researcher an optional focus, and
 * run research or a drift check. Every action hits the real agent pipeline.
 */
export function CommandBar({ agents }: { agents: { id: string; name: string }[] }) {
  const [agentId, setAgentId] = useState(agents[0]?.id ?? "");
  const [focus, setFocus] = useState("");
  const [busy, setBusy] = useState<null | "research" | "rebalance">(null);
  const [result, setResult] = useState<{ text: string; href?: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const qc = useQueryClient();
  const router = useRouter();

  async function run(kind: "research" | "rebalance") {
    if (!agentId) return;
    setBusy(kind);
    setError(null);
    setResult(null);
    try {
      if (kind === "research") {
        await api(`/api/agents/${agentId}/research`, { body: { focus: focus || undefined } });
        setResult({ text: "Research report ready.", href: `/agents/${agentId}/research` });
        setFocus("");
      } else {
        const r = await api<{ message: string; proposal: { id: string } | null }>(`/api/agents/${agentId}/rebalance`, { method: "POST" });
        setResult({ text: r.message, href: r.proposal ? `/approvals?p=${r.proposal.id}` : undefined });
      }
      await qc.invalidateQueries();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="w-full">
      <div className="rounded-2xl border border-line bg-white/85 p-3 shadow-card backdrop-blur">
        <div className="flex items-start gap-2 px-1.5 pt-1">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
          <textarea
            value={focus}
            onChange={(e) => setFocus(e.target.value.slice(0, 300))}
            rows={2}
            disabled={agents.length === 0}
            placeholder={agents.length ? "Give the researcher a focus, e.g. “check concentration in semiconductors” — or just run it." : "Create an agent to start issuing commands."}
            className="w-full resize-none bg-transparent text-sm text-ink placeholder:text-subtle focus:outline-none"
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) run("research");
            }}
          />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="relative inline-flex items-center">
            <Bot className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-muted" />
            <select
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
              disabled={agents.length === 0}
              aria-label="Agent"
              className="h-8 max-w-[220px] appearance-none truncate rounded-full border border-line bg-surface-2 pl-8 pr-8 text-[13px] text-ink-2 hover:border-line-strong focus:outline-none"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 h-3.5 w-3.5 text-muted" />
          </label>
          <button
            onClick={() => run("rebalance")}
            disabled={!agentId || busy !== null}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 text-[13px] text-ink-2 transition hover:border-line-strong disabled:opacity-50"
          >
            <Scale className="h-3.5 w-3.5 text-muted" /> {busy === "rebalance" ? "Checking drift…" : "Check drift"}
          </button>
          <span className="ml-auto text-[11.5px] text-subtle">{busy === "research" ? "Researcher → Strategist → Risk Analyst…" : "⌘↵ to run research"}</span>
          <button
            onClick={() => run("research")}
            disabled={!agentId || busy !== null}
            aria-label="Run research"
            className={cn("flex h-9 w-9 items-center justify-center rounded-full bg-navy text-white shadow-pill transition hover:bg-navy-2 disabled:opacity-50", busy === "research" && "animate-pulse")}
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
      </div>
      {result && (
        <Notice tone="blue" className="mt-3">
          {result.text}{" "}
          {result.href && (
            <button className="font-semibold text-brand underline-offset-2 hover:underline" onClick={() => router.push(result.href!)}>
              Open →
            </button>
          )}
        </Notice>
      )}
      <ErrorNote error={error} className="mt-3" />
    </div>
  );
}
