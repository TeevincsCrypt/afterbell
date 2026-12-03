"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useSignMessage } from "wagmi";
import { ArrowDownRight, ArrowUpRight, Check, FileText, Inbox, ShieldCheck, X } from "lucide-react";
import { api, useApi } from "@/lib/client/api";
import { useSession } from "@/lib/client/session";
import { friendlyError, useProposalExecution } from "@/lib/client/onchain";
import { cn } from "@/lib/cn";
import { chainName, getDeployment, isMainnet } from "@/lib/config/chains";
import { RealFundsConfirm } from "@/components/agents/real-funds";
import { dateTime, num, timeAgo, timeUntil, titleCase, usd } from "@/lib/format";
import { PageHeader } from "@/components/shell/app-shell";
import { TxStatus } from "@/components/agents/treasury-panel";
import { RiskChecks, ReportView } from "@/components/agents/report-view";
import { WeightShift, colorMap } from "@/components/charts/charts";
import { Address, AgentAvatar, Modal, OriginBadge } from "@/components/ui/bits";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorNote, Notice, Skeleton, Textarea } from "@/components/ui/primitives";
import type { Agent, OnchainTreasury, PortfolioView, Proposal, ProposalStatus, ResearchReport } from "@/lib/types";

type ListItem = Proposal & { agent: { id: string; name: string; avatar: string; mode: string; onchain: OnchainTreasury } | null };
interface Detail {
  proposal: Proposal;
  agent: Agent;
  portfolio: PortfolioView;
  report: ResearchReport | null;
  route: { available: boolean; reason: string; actions?: Proposal["execution"]["actions"]; routeName?: string; isTestnet?: boolean };
  messages: { approve: string; reject: string };
}

const STATUS: Record<ProposalStatus, { label: string; tone: "blue" | "green" | "red" | "amber" | "neutral" | "violet" }> = {
  pending: { label: "Pending review", tone: "blue" },
  approved: { label: "Approved", tone: "green" },
  awaiting_execution: { label: "Approved onchain", tone: "violet" },
  executed: { label: "Executed onchain", tone: "green" },
  executed_simulated: { label: "Executed (simulated)", tone: "amber" },
  rejected: { label: "Rejected", tone: "red" },
  expired: { label: "Expired", tone: "neutral" },
};

export default function ApprovalsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Approvals />
    </Suspense>
  );
}

function Approvals() {
  const { data, isLoading } = useApi<{ proposals: ListItem[] }>(["proposals"], "/api/proposals");
  const params = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState<"pending" | "history">("pending");
  const all = data?.proposals ?? [];
  const list = all.filter((p) => (tab === "pending" ? ["pending", "approved", "awaiting_execution"].includes(p.status) : !["pending", "approved", "awaiting_execution"].includes(p.status)));
  const selectedId = params.get("p") ?? list[0]?.id ?? null;

  useEffect(() => {
    const sel = all.find((p) => p.id === params.get("p"));
    if (sel && !["pending", "approved", "awaiting_execution"].includes(sel.status)) setTab("history");
  }, [params, all]);

  return (
    <div>
      <PageHeader title="Approval Center" subtitle="Agents propose. You decide. Nothing executes without your explicit approval — and onchain, the ApprovalManager contract enforces it." />
      <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
        <Card className="h-fit p-2">
          <div className="mb-2 flex gap-1 rounded-full bg-white/40 p-1 shadow-[inset_0_1px_2px_rgba(0,30,90,0.08)]">
            {(["pending", "history"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={cn("flex-1 rounded-full py-1.5 text-[13px] font-medium capitalize transition", tab === t ? "glass-lens text-ink" : "text-muted")}>
                {t === "pending" ? `Open (${all.filter((p) => ["pending", "approved", "awaiting_execution"].includes(p.status)).length})` : "History"}
              </button>
            ))}
          </div>
          {isLoading ? (
            <Skeleton className="h-40" />
          ) : list.length === 0 ? (
            <EmptyState icon={<Inbox className="h-5 w-5" />} title={tab === "pending" ? "Nothing to approve" : "No history yet"} body={tab === "pending" ? "When an agent detects drift beyond its threshold, its proposal lands here." : undefined} className="py-10" />
          ) : (
            <ul className="space-y-1">
              {list.map((p) => (
                <li key={p.id}>
                  <button onClick={() => router.replace(`/approvals?p=${p.id}`)} className={cn("w-full rounded-xl p-3 text-left transition", selectedId === p.id ? "bg-brand-50 ring-1 ring-brand-100" : "hover:bg-surface-2")}>
                    <div className="flex items-center gap-2.5">
                      {p.agent && <AgentAvatar avatar={p.agent.avatar} size="sm" />}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold text-ink">{p.agent?.name ?? "Agent"}</div>
                        <div className="truncate text-[12px] text-muted">{p.trades.length} trades · {usd(p.trades.reduce((s, t) => s + t.estValueUsd, 0))}</div>
                      </div>
                      <span className="text-[11px] text-subtle">{timeAgo(p.createdAt)}</span>
                    </div>
                    <div className="mt-2 flex gap-1.5">
                      <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                      <OriginBadge origin={p.origin} />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {selectedId ? <ProposalDetail id={selectedId} /> : <Card><EmptyState icon={<Inbox className="h-5 w-5" />} title="Select a proposal" /></Card>}
      </div>
    </div>
  );
}

function ProposalDetail({ id }: { id: string }) {
  const { data, isLoading, error } = useApi<Detail>(["proposal", id], `/api/proposals/${id}`);
  const qc = useQueryClient();
  const router = useRouter();
  const { mode } = useSession();
  const { signMessageAsync } = useSignMessage();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<null | "approve" | "reject">(null);
  const [err, setErr] = useState<string | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [ack, setAck] = useState(false);
  const exec = useProposalExecution(data?.proposal, () => qc.invalidateQueries());

  if (isLoading) return <Skeleton className="h-[600px] rounded-2xl" />;
  if (error || !data) return <Card><EmptyState title="Proposal unavailable" body={error instanceof Error ? error.message : undefined} /></Card>;
  const { proposal: p, agent, route } = data;
  const colors = colorMap(Object.keys(agent.treasury.targetAllocations));
  const total = p.trades.reduce((s, t) => s + t.estValueUsd, 0);
  const dep = p.execution.chainId ? getDeployment(p.execution.chainId) : getDeployment(agent.treasury.onchain.chainId);
  const execBusy = !["idle", "done", "error"].includes(exec.phase);
  const realFunds = isMainnet(p.execution.chainId);

  async function decide(action: "approve" | "reject") {
    setBusy(action);
    setErr(null);
    try {
      let signature: string | undefined;
      if (mode === "live") signature = await signMessageAsync({ message: data!.messages[action] });
      await api(`/api/proposals/${p.id}/decision`, { body: { action, note: note || undefined, signature } });
      setNote("");
      router.replace(`/approvals?p=${p.id}`); // keep the decided proposal selected
      await qc.invalidateQueries();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="min-w-0 p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <AgentAvatar avatar={agent.avatar} />
          <div>
            <Link href={`/agents/${agent.id}`} className="text-[12.5px] font-medium text-brand hover:underline">{agent.name}</Link>
            <h2 className="text-lg font-semibold tracking-tight text-ink">{p.title}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted">
              <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
              <OriginBadge origin={p.origin} />
              <span>Created {dateTime(p.createdAt)}</span>
              {["pending", "approved", "awaiting_execution"].includes(p.status) && <span>· expires {timeUntil(p.expiresAt)}</span>}
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[12px] text-muted">Estimated notional</div>
          <div className="ab-num text-xl font-semibold text-ink">{usd(total)}</div>
          <div className="text-[11.5px] text-subtle">of {usd(p.totalValueUsd)} treasury</div>
        </div>
      </div>

      {p.origin === "simulated" && <Notice tone="amber" className="mt-4">Demo proposal built from simulated balances and prices. Approving runs a simulation — no transaction is sent.</Notice>}

      {/* Trades */}
      <div className="mt-5 overflow-x-auto rounded-2xl border border-line">
        <table className="w-full min-w-[640px] text-[13px]">
          <thead className="bg-surface-2/70">
            <tr className="text-left text-[11.5px] uppercase tracking-wide text-subtle">
              <th className="px-4 py-2.5">Asset</th><th className="px-3 py-2.5">Action</th><th className="px-3 py-2.5 text-right">Amount</th><th className="px-3 py-2.5 text-right">Est. price</th><th className="px-3 py-2.5 text-right">Est. value</th><th className="px-3 py-2.5">Price data</th><th className="px-3 py-2.5">Why</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {p.trades.map((t) => (
              <tr key={t.symbol} className="align-top">
                <td className="px-4 py-3 font-semibold text-ink">{t.symbol}</td>
                <td className="px-3 py-3">
                  <Badge tone={t.side === "buy" ? "green" : "red"} icon={t.side === "buy" ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}>{t.side.toUpperCase()}</Badge>
                </td>
                <td className="ab-num px-3 py-3 text-right">{num(t.quantity)}</td>
                <td className="ab-num px-3 py-3 text-right">{usd(t.estPriceUsd)}</td>
                <td className="ab-num px-3 py-3 text-right font-medium">{usd(t.estValueUsd)}</td>
                <td className="px-3 py-3">
                  <OriginBadge origin={t.priceOrigin} />
                  <div className="mt-1 text-[11px] text-subtle">{t.priceTimestamp ? dateTime(t.priceTimestamp) : "—"}</div>
                </td>
                <td className="min-w-[180px] whitespace-normal px-3 py-3 text-[12.5px] text-muted">
                  {t.reason}
                  <div className="mt-1 flex flex-wrap gap-1">{t.riskChecks.map((c) => <Badge key={c}>{c}</Badge>)}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <section>
          <h3 className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-subtle">Current → expected portfolio</h3>
          <div className="space-y-3">
            {Object.keys(p.before).map((s) => (
              <WeightShift key={s} symbol={s} before={p.before[s]} after={p.after[s] ?? 0} target={agent.treasury.targetAllocations[s] ?? 0} color={colors[s]} />
            ))}
          </div>
          <p className="mt-2 text-[11.5px] text-subtle">Faded bar = current weight · solid = after execution · tick = target.</p>
          <h3 className="mb-2 mt-6 text-[12px] font-semibold uppercase tracking-wide text-subtle">Reasoning</h3>
          <p className="whitespace-pre-line text-[13.5px] leading-relaxed text-ink-2">{p.reasoning}</p>
          <p className="mt-1 text-[11.5px] text-subtle">Engine: {p.engine.provider === "groq" ? `Groq ${p.engine.model}` : "deterministic rebalancer"}</p>
        </section>
        <section>
          <h3 className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-subtle">Risk assessment · {p.risk.verdict.toUpperCase()}</h3>
          <RiskChecks risk={p.risk} />
        </section>
      </div>

      {/* Smart contract execution details */}
      <section className="mt-6 rounded-2xl border border-line bg-surface-2/60 p-4">
        <h3 className="flex items-center gap-2 text-[13px] font-semibold text-ink"><ShieldCheck className="h-4 w-4 text-brand" /> Smart contract execution</h3>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-[12.5px] sm:grid-cols-2">
          <div className="flex justify-between gap-2"><dt className="text-muted">Mode</dt><dd className="text-ink-2">{titleCase(p.execution.mode)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted">Route</dt><dd className="text-right text-ink-2">{p.status === "pending" ? (route.available ? route.routeName : "None available") : p.execution.route}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted">Network</dt><dd className="text-ink-2">{agent.mode === "demo" ? "—" : chainName(agent.treasury.onchain.chainId ?? agent.treasury.chainId)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted">ApprovalManager</dt><dd>{dep ? <Address value={dep.approvalManager} chainId={dep.chainId} /> : "—"}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted">Treasury</dt><dd>{agent.treasury.onchain.treasuryAddress ? <Address value={agent.treasury.onchain.treasuryAddress} chainId={agent.treasury.onchain.chainId} /> : "—"}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted">Onchain proposal</dt><dd className="text-ink-2">{p.execution.onchainProposalId ? `#${p.execution.onchainProposalId}` : "—"}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted">Nonce (replay guard)</dt><dd className="font-mono text-ink-2">{p.nonce.slice(0, 10)}…</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted">Report hash</dt><dd className="font-mono text-ink-2">{p.reportHash.slice(0, 10)}…</dd></div>
        </dl>
        {(p.status === "pending" ? route.reason : p.execution.note) && <p className="mt-3 text-[12.5px] text-muted">{p.status === "pending" ? route.reason : p.execution.note}</p>}
        {route.isTestnet && <Badge tone="amber" className="mt-2">Testnet simulation adapter — test tokens, not real stocks</Badge>}
        {p.execution.txs.length > 0 && (
          <ul className="mt-3 space-y-1">
            {p.execution.txs.map((t) => (
              <li key={t.hash} className="flex items-center justify-between text-[12.5px]">
                <span className="capitalize text-ink-2">{t.label.replace(/_/g, " ")}</span>
                <span className="flex items-center gap-2"><Badge tone={t.status === "confirmed" ? "green" : "red"}>{t.status}</Badge><Address value={t.hash} chainId={t.chainId} kind="tx" /></span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Decision */}
      {p.status === "pending" && (
        <section className="mt-6">
          <Textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} placeholder="Optional note for the audit log" className="min-h-[64px]" />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="primary" size="lg" loading={busy === "approve"} disabled={busy !== null} onClick={() => decide("approve")}>
              <Check className="h-4 w-4" /> Approve
            </Button>
            <Button variant="danger" size="lg" loading={busy === "reject"} disabled={busy !== null} onClick={() => decide("reject")}>
              <X className="h-4 w-4" /> Reject
            </Button>
            <Button variant="ghost" size="lg" onClick={() => setShowReport(true)} disabled={!data.report}>
              <FileText className="h-4 w-4" /> View details
            </Button>
            <span className="text-[12px] text-subtle">{mode === "live" ? "You'll sign the decision with your wallet (no funds move)." : "Demo: approval simulates execution."}</span>
          </div>
          {err && <ErrorNote error={err} className="mt-3" />}
        </section>
      )}

      {mode === "live" && p.status === "approved" && p.execution.actions && !p.execution.onchainProposalId && agent.treasury.onchain.agentId && (
        <section className="mt-6">
          <Notice tone="blue" title="Step 2 — record your approval onchain">ApprovalManager.proposeAndApprove commits the exact actions (hash {p.execution.actionsHash?.slice(0, 10)}…) under your wallet. Execution is a separate step.</Notice>
          {realFunds && <RealFundsConfirm className="mt-3" checked={ack} onChange={setAck} action="Approving these swaps onchain" />}
          <Button className="mt-3" variant="accent" loading={execBusy} disabled={realFunds && !ack} onClick={() => exec.run("propose_and_approve", agent.treasury.onchain.agentId!)}>Submit onchain approval</Button>
          <TxStatus phase={exec.phase} error={exec.error} hash={exec.hash} chainId={p.execution.chainId} />
        </section>
      )}
      {mode === "live" && p.status === "awaiting_execution" && (
        <section className="mt-6">
          {realFunds && <RealFundsConfirm className="mb-3" checked={ack} onChange={setAck} action="Executing these swaps" />}
          <Notice tone="blue" title="Step 3 — execute">The treasury executes only these approved actions through the allowlisted adapter, enforcing trade and daily limits onchain.</Notice>
          <div className="mt-3 flex gap-2">
            <Button variant="accent" loading={execBusy} disabled={realFunds && !ack} onClick={() => exec.run("execute", agent.treasury.onchain.agentId!)}>Execute onchain</Button>
            <Button variant="danger" disabled={execBusy} onClick={() => exec.run("reject", agent.treasury.onchain.agentId!)}>Revoke approval</Button>
          </div>
          <TxStatus phase={exec.phase} error={exec.error} hash={exec.hash} chainId={p.execution.chainId} />
        </section>
      )}
      {p.decision && (
        <p className="mt-5 text-[12.5px] text-muted">
          {p.decision.action === "approve" ? "Approved" : "Rejected"} by <span className="font-mono">{p.decision.by.startsWith("0x") ? `${p.decision.by.slice(0, 8)}…` : p.decision.by}</span> {timeAgo(p.decision.at)}
          {p.decision.note && <> — “{p.decision.note}”</>}
          {p.decision.signature && <> · signed</>}
        </p>
      )}

      <Modal open={showReport} onOpenChange={setShowReport} title="Research behind this proposal" description="Latest report for this agent" wide>
        {data.report ? <ReportView report={data.report} agent={agent} /> : <p className="text-sm text-muted">No report.</p>}
      </Modal>
    </Card>
  );
}
