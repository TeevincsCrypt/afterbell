"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Landmark, Lock, ShieldCheck, Sparkles, Target, UserRound, Wand2 } from "lucide-react";
import { MANDATES, STOCK_CATALOG } from "@/lib/config/assets";
import { chainName, configuredChainIds, DEFAULT_CHAIN_ID, denominationFor, getDeployment } from "@/lib/config/chains";
import { fitAllocation, sectorExposure } from "@/lib/engine/risk";
import { themeScore } from "@/lib/engine/strategy";
import { mandateHash } from "@/lib/mandate";
import { CreateAgentSchema } from "@/lib/schemas";
import { api } from "@/lib/client/api";
import { useSession } from "@/lib/client/session";
import { cn } from "@/lib/cn";
import { usd } from "@/lib/format";
import { DeployTreasuryCard } from "@/components/agents/treasury-panel";
import { AVATAR_KEYS, AgentAvatar, AvatarIcon, Spark } from "@/components/ui/bits";
import { Badge, Button, Card, ErrorNote, Field, Input, Notice, Switch, Textarea, buttonStyles } from "@/components/ui/primitives";
import type { Agent, MandateType, RiskConfig } from "@/lib/types";

const STEPS = [
  { title: "Agent identity", icon: UserRound },
  { title: "Investment mandate", icon: Target },
  { title: "Treasury setup", icon: Landmark },
  { title: "Risk configuration", icon: ShieldCheck },
  { title: "Review & create", icon: Check },
];

const NAME_IDEAS = ["AI Infrastructure Hunter", "Blue Chip Operator", "Tech Momentum Agent", "Long-Term Growth Treasury"];

const DEFAULT_RISK: RiskConfig = {
  maxAssetAllocationPct: 35,
  maxSectorExposurePct: 50,
  maxDrawdownPct: 15,
  maxTradeUsd: 2_500,
  maxDailyUsd: 10_000,
  maxDataAgeHours: 24,
  driftThresholdPct: 5,
  autoPropose: true,
  requireHumanApproval: true,
};

function suggest(universe: string[], mandate: MandateType, risk: RiskConfig): Record<string, number> | null {
  return fitAllocation(Object.fromEntries(universe.map((s) => [s, themeScore(s, mandate)])), risk);
}

export default function NewAgentPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { mode } = useSession();
  const chains = configuredChainIds();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("cpu");
  const [description, setDescription] = useState("");
  const [objective, setObjective] = useState("");
  const [mandateType, setMandateType] = useState<MandateType>("ai_semis");
  const [universe, setUniverse] = useState<string[]>(MANDATES.find((m) => m.type === "ai_semis")!.defaultUniverse);
  const [notes, setNotes] = useState("");
  const [chainId, setChainId] = useState<number>(chains[0] ?? DEFAULT_CHAIN_ID);
  const [funding, setFunding] = useState(10_000);
  const [risk, setRisk] = useState<RiskConfig>(DEFAULT_RISK);
  const [targets, setTargets] = useState<Record<string, number>>(() => suggest(MANDATES.find((m) => m.type === "ai_semis")!.defaultUniverse, "ai_semis", DEFAULT_RISK) ?? {});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [created, setCreated] = useState<Agent | null>(null);

  const denom = denominationFor(chainId);
  const sum = Object.values(targets).reduce((a, b) => a + b, 0);
  const sectors = sectorExposure(targets);

  const payload = useMemo(
    () => ({
      name: name.trim(),
      avatar,
      description: description.trim(),
      objective: objective.trim(),
      mandate: { type: mandateType, universe, notes },
      treasury: { chainId, initialFundingUsd: funding, targetAllocations: Object.fromEntries(Object.entries(targets).filter(([s, w]) => w > 0 && universe.includes(s))) },
      risk,
    }),
    [name, avatar, description, objective, mandateType, universe, notes, chainId, funding, targets, risk],
  );

  const stepErrors = useMemo(() => {
    const errs: string[] = [];
    if (step === 0) {
      if (payload.name.length < 3) errs.push("Name must be at least 3 characters.");
      if (payload.objective.length < 10) errs.push("Describe the investment objective (at least 10 characters).");
    }
    if (step === 1 && universe.length === 0) errs.push("Select at least one eligible asset.");
    if (step === 1 && universe.length * risk.maxAssetAllocationPct < 100) errs.push(`With a ${risk.maxAssetAllocationPct}% per-asset cap you need at least ${Math.ceil(100 / risk.maxAssetAllocationPct)} assets.`);
    if (step >= 2) {
      const r = CreateAgentSchema.safeParse(payload);
      if (!r.success) errs.push(...r.error.issues.filter((i) => step === 4 || (step === 2 ? i.path[0] === "treasury" : i.path[0] === "risk" || i.path[1] === "targetAllocations")).map((i) => i.message));
      const overSector = Object.entries(sectors).filter(([, w]) => w > risk.maxSectorExposurePct);
      if (step >= 3 && overSector.length) errs.push(`Sector limit exceeded: ${overSector.map(([s, w]) => `${s} ${w}%`).join(", ")}`);
    }
    return Array.from(new Set(errs));
  }, [step, payload, universe, risk, sectors]);

  function pickMandate(t: MandateType) {
    setMandateType(t);
    const u = MANDATES.find((m) => m.type === t)!.defaultUniverse;
    if (u.length) {
      setUniverse(u);
      setTargets(suggest(u, t, risk) ?? {});
    }
  }

  function toggleAsset(s: string) {
    const next = universe.includes(s) ? universe.filter((x) => x !== s) : [...universe, s];
    setUniverse(next);
    setTargets(suggest(next, mandateType, risk) ?? Object.fromEntries(next.map((x) => [x, 0])));
  }

  async function create() {
    setSubmitting(true);
    setError(null);
    try {
      const { agent } = await api<{ agent: Agent }>("/api/agents", { body: payload });
      await qc.invalidateQueries();
      if (mode === "demo" || chains.length === 0) router.push(`/agents/${agent.id}`);
      else setCreated(agent);
    } catch (e) {
      setError(e);
    } finally {
      setSubmitting(false);
    }
  }

  if (created) {
    return (
      <div className="mx-auto max-w-2xl py-6 text-center animate-fade-up">
        <Spark size={96} className="mx-auto" />
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-ink">{created.name} is saved</h1>
        <p className="mt-2 text-sm text-muted">Configuration persisted with mandate hash <span className="font-mono">{created.mandateHash.slice(0, 12)}…</span>. Deploy its onchain treasury now, or later from the agent page.</p>
        <div className="mt-6 text-left"><DeployTreasuryCard agent={created} /></div>
        <Link href={`/agents/${created.id}`} className={cn(buttonStyles({ variant: "secondary" }), "mt-6")}>Go to agent <ArrowRight className="h-4 w-4" /></Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-6 flex items-center gap-3 animate-fade-up">
        <Link href="/dashboard" className={buttonStyles({ variant: "ghost", size: "icon" })} aria-label="Back"><ArrowLeft className="h-4 w-4" /></Link>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Create a treasury agent</h1>
          <p className="text-sm text-muted">Five steps. The mandate and limits you set here are hashed and enforced.</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
        <ol className="flex gap-2 overflow-x-auto lg:flex-col">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <button
                onClick={() => i < step && setStep(i)}
                className={cn(
                  "flex w-full items-center gap-3 whitespace-nowrap rounded-xl px-3 py-2.5 text-left text-[13px] transition",
                  i === step ? "glass-lens font-medium text-ink" : i < step ? "text-ink-2 hover:bg-white/50" : "text-subtle",
                )}
              >
                <span className={cn("flex h-7 w-7 items-center justify-center rounded-full text-[12px]", i < step ? "bg-brand text-white" : i === step ? "bg-navy text-white" : "bg-surface-2 text-subtle ring-1 ring-line")}>
                  {i < step ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                {s.title}
              </button>
            </li>
          ))}
        </ol>

        <Card className="p-5 sm:p-7 animate-fade-up" key={step}>
          {step === 0 && (
            <div className="space-y-5">
              <StepTitle icon={<UserRound className="h-4 w-4" />} title="Agent identity" body="How the agent appears across AfterBell and in its onchain metadata." />
              <Field label="Agent name">
                <Input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} placeholder="e.g. AI Infrastructure Hunter" />
              </Field>
              <div className="-mt-2 flex flex-wrap gap-1.5">
                {NAME_IDEAS.map((n) => (
                  <button key={n} onClick={() => setName(n)} className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[12px] text-muted hover:border-brand-200 hover:text-brand">{n}</button>
                ))}
              </div>
              <div>
                <span className="mb-1.5 block text-[13px] font-medium text-ink-2">Avatar</span>
                <div className="flex flex-wrap gap-2">
                  {AVATAR_KEYS.map((k) => (
                    <button key={k} onClick={() => setAvatar(k)} aria-label={k} className={cn("flex h-11 w-11 items-center justify-center rounded-xl border transition", avatar === k ? "border-brand bg-brand-50 text-brand ring-4 ring-brand-100" : "border-line glass text-muted hover:text-ink")}>
                      <AvatarIcon avatar={k} className="h-5 w-5" />
                    </button>
                  ))}
                </div>
              </div>
              <Field label="Description" hint="Optional — a one-line summary.">
                <Input value={description} onChange={(e) => setDescription(e.target.value.slice(0, 400))} placeholder="Tracks the companies building compute for AI." />
              </Field>
              <Field label="Investment objective">
                <Textarea value={objective} onChange={(e) => setObjective(e.target.value.slice(0, 600))} placeholder="Long-term exposure to AI infrastructure leaders with strict concentration limits." />
              </Field>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <StepTitle icon={<Target className="h-4 w-4" />} title="Investment mandate" body="The mandate bounds what the agent may research and propose." />
              <div className="grid gap-2.5 sm:grid-cols-2">
                {MANDATES.map((m) => (
                  <button key={m.type} onClick={() => pickMandate(m.type)} className={cn("rounded-2xl border p-4 text-left transition", mandateType === m.type ? "border-brand bg-brand-50/60 ring-4 ring-brand-100" : "border-line glass hover:border-line-strong")}>
                    <div className="text-sm font-semibold text-ink">{m.label}</div>
                    <div className="mt-1 text-[12.5px] text-muted">{m.description}</div>
                  </button>
                ))}
              </div>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[13px] font-medium text-ink-2">Eligible tokenized stocks ({universe.length})</span>
                  <span className="text-[12px] text-subtle">Trading requires a verified Base token contract</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {STOCK_CATALOG.map((s) => {
                    const on = universe.includes(s.symbol);
                    return (
                      <button key={s.symbol} onClick={() => toggleAsset(s.symbol)} className={cn("flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition", on ? "border-brand-200 bg-brand-50/60" : "border-line glass hover:border-line-strong")}>
                        <span className={cn("flex h-5 w-5 items-center justify-center rounded-md border", on ? "border-brand bg-brand text-white" : "border-line-strong")}>{on && <Check className="h-3 w-3" />}</span>
                        <span className="min-w-0">
                          <span className="block text-[13px] font-semibold text-ink">{s.symbol}</span>
                          <span className="block truncate text-[11.5px] text-muted">{s.name} · {s.sector}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <Field label="Mandate notes" hint="Optional constraints in plain language, passed to the research agents.">
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 600))} className="min-h-[72px]" placeholder="Avoid adding to positions after >10% weekly moves." />
              </Field>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <StepTitle icon={<Landmark className="h-4 w-4" />} title="Treasury setup" body="Each agent gets its own treasury contract, owned by your wallet." />
              <Notice tone="blue" icon={<Lock className="h-4 w-4" />} title="The treasury is separate from your wallet">
                Funds only enter the treasury when you deposit them. The agent can never pull from your wallet, and only you can withdraw.
              </Notice>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Network">
                  <select value={chainId} onChange={(e) => setChainId(Number(e.target.value))} className="h-11 w-full rounded-xl border border-line glass px-3 text-sm shadow-soft">
                    {(chains.length ? chains : [DEFAULT_CHAIN_ID]).map((c) => <option key={c} value={c}>{chainName(c)}</option>)}
                  </select>
                </Field>
                <Field label="Denomination" hint={denom.symbol === "tUSD" ? "AfterBell testnet USD — no value" : "Circle USDC"}>
                  <Input value={mode === "demo" ? "Simulated USD" : denom.symbol} disabled />
                </Field>
                <Field label="Planned initial funding (USD)" hint={mode === "demo" ? "Demo: simulated cash" : "You deposit after deployment"}>
                  <Input type="number" min={0} value={funding} onChange={(e) => setFunding(Math.max(0, Number(e.target.value)))} />
                </Field>
              </div>
              {mode === "live" && chainId === 8453 && getDeployment(chainId) && (
                <Notice tone="red" title="Base mainnet — real funds">Treasuries on Base hold real USDC and tokenized stocks. The contracts are experimental and unaudited; start with small amounts and conservative limits.</Notice>
              )}
              {mode === "live" && !getDeployment(chainId) && <Notice tone="amber">Contracts are not configured for {chainName(chainId)} in this deployment. The agent will be saved offchain until they are.</Notice>}
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-ink-2">Target portfolio allocation</span>
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="soft" onClick={() => setTargets(suggest(universe, mandateType, risk) ?? targets)}><Wand2 className="h-3.5 w-3.5" /> Suggest from mandate</Button>
                    <Button size="sm" variant="secondary" onClick={() => setTargets(fitAllocation(Object.fromEntries(universe.map((s) => [s, 1])), risk) ?? targets)}>Equal weight</Button>
                  </div>
                </div>
                <div className="space-y-3">
                  {universe.map((s) => {
                    const w = targets[s] ?? 0;
                    return (
                      <div key={s} className="grid grid-cols-[64px_1fr_76px] items-center gap-3">
                        <span className="text-[13px] font-semibold text-ink">{s}</span>
                        <input type="range" className="ab-range w-full" min={0} max={100} step={0.5} value={w} style={{ ["--fill" as string]: `${w}%` }} onChange={(e) => setTargets({ ...targets, [s]: Number(e.target.value) })} aria-label={`${s} target weight`} />
                        <span className={cn("ab-num text-right text-[13px]", w > risk.maxAssetAllocationPct ? "font-semibold text-down" : "text-ink-2")}>{w.toFixed(1)}%</span>
                      </div>
                    );
                  })}
                </div>
                <div className={cn("mt-3 flex items-center justify-between rounded-xl px-3 py-2 text-[13px]", Math.abs(sum - 100) < 0.01 ? "bg-up-50 text-up" : "bg-warn-50 text-warn")}>
                  <span>Total allocated</span>
                  <span className="ab-num font-semibold">{sum.toFixed(1)}%</span>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <StepTitle icon={<ShieldCheck className="h-4 w-4" />} title="Risk configuration" body="Safe defaults are pre-filled. Trade and daily limits are enforced by the treasury contract." />
              <div className="grid gap-4 sm:grid-cols-2">
                <NumField label="Max allocation per asset" suffix="%" value={risk.maxAssetAllocationPct} min={5} max={100} onChange={(v) => setRisk({ ...risk, maxAssetAllocationPct: v })} hint="Risk engine + recorded onchain" />
                <NumField label="Max exposure per sector" suffix="%" value={risk.maxSectorExposurePct} min={10} max={100} onChange={(v) => setRisk({ ...risk, maxSectorExposurePct: v })} hint="Risk engine + recorded onchain" />
                <NumField label="Max drawdown before halting buys" suffix="%" value={risk.maxDrawdownPct} min={1} max={100} onChange={(v) => setRisk({ ...risk, maxDrawdownPct: v })} />
                <NumField label="Rebalance drift threshold" suffix="pp" value={risk.driftThresholdPct} min={1} max={50} onChange={(v) => setRisk({ ...risk, driftThresholdPct: v })} />
                <NumField label="Max trade amount" prefix="$" value={risk.maxTradeUsd} min={1} max={10_000_000} onChange={(v) => setRisk({ ...risk, maxTradeUsd: v })} hint="Enforced onchain per action" />
                <NumField label="Max daily transaction amount" prefix="$" value={risk.maxDailyUsd} min={1} max={50_000_000} onChange={(v) => setRisk({ ...risk, maxDailyUsd: v })} hint="Enforced onchain per UTC day" />
                <NumField label="Minimum data freshness" suffix="h" value={risk.maxDataAgeHours} min={1} max={168} onChange={(v) => setRisk({ ...risk, maxDataAgeHours: v })} hint="Older prices are never used to size trades" />
              </div>
              <div className="space-y-2.5">
                <ToggleRow title="Agent may propose trades automatically" body="When drift exceeds the threshold, the Rebalancing Agent drafts a proposal for your review." checked={risk.autoPropose} onChange={(v) => setRisk({ ...risk, autoPropose: v })} />
                <ToggleRow title="Human approval required" body="Locked on in this version. Every stock transaction needs your explicit approval; the ApprovalManager contract is the only execution path." checked disabled locked />
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <StepTitle icon={<Sparkles className="h-4 w-4" />} title="Review & create" body="Confirm the mandate and permissions. The configuration hash below is what gets recorded onchain." />
              <div className="flex items-center gap-3 rounded-2xl bg-surface-2 p-4">
                <AgentAvatar avatar={avatar} size="lg" />
                <div className="min-w-0">
                  <div className="text-[16px] font-semibold text-ink">{payload.name || "Unnamed agent"}</div>
                  <div className="text-[13px] text-muted">{payload.objective}</div>
                </div>
              </div>
              <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-2">
                <Summary label="Mandate" value={MANDATES.find((m) => m.type === mandateType)?.label} />
                <Summary label="Network" value={mode === "demo" ? "Simulation (demo)" : chainName(chainId)} />
                <Summary label="Targets" value={Object.entries(payload.treasury.targetAllocations).map(([s, w]) => `${s} ${w}%`).join(" · ")} />
                <Summary label="Planned funding" value={`${usd(funding)} ${mode === "demo" ? "(simulated)" : denom.symbol}`} />
                <Summary label="Per-asset / sector cap" value={`${risk.maxAssetAllocationPct}% / ${risk.maxSectorExposurePct}%`} />
                <Summary label="Trade / daily limit" value={`${usd(risk.maxTradeUsd)} / ${usd(risk.maxDailyUsd)}`} />
                <Summary label="Drawdown halt · drift trigger" value={`${risk.maxDrawdownPct}% · ${risk.driftThresholdPct}pp`} />
                <Summary label="Data freshness" value={`≤ ${risk.maxDataAgeHours}h`} />
                <Summary label="Auto-propose" value={risk.autoPropose ? "On" : "Off"} />
                <Summary label="Human approval" value="Required (locked)" />
              </dl>
              <div className="rounded-xl border border-line glass p-3 text-[12px]">
                <span className="text-muted">Mandate hash · </span>
                <span className="break-all font-mono text-ink-2">{CreateAgentSchema.safeParse(payload).success ? mandateHash({ name: payload.name, objective: payload.objective, mandate: payload.mandate, targetAllocations: payload.treasury.targetAllocations, risk }) : "—"}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(sectors).map(([s, w]) => <Badge key={s} tone={w > risk.maxSectorExposurePct ? "red" : "neutral"}>{s} {w}%</Badge>)}
              </div>
              {mode === "live" && chains.length > 0 && <Notice tone="blue">Next, you&apos;ll sign one transaction to register the agent and deploy its treasury on {chainName(chainId)}. Nothing is marked deployed until the transaction is confirmed.</Notice>}
              {mode === "demo" && <Notice tone="amber">Demo workspace: the agent gets a simulated treasury. No transaction is sent.</Notice>}
            </div>
          )}

          {stepErrors.length > 0 && step > 0 && (
            <ul className="mt-5 space-y-1 text-[12.5px] text-down">{stepErrors.map((e) => <li key={e}>• {e}</li>)}</ul>
          )}
          {step === 0 && stepErrors.length > 0 && (name || objective) && <ul className="mt-5 space-y-1 text-[12.5px] text-subtle">{stepErrors.map((e) => <li key={e}>• {e}</li>)}</ul>}
          <ErrorNote error={error} className="mt-4" />

          <div className="mt-7 flex items-center justify-between border-t border-line/70 pt-5">
            <Button variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}><ArrowLeft className="h-4 w-4" /> Back</Button>
            {step < 4 ? (
              <Button variant="primary" onClick={() => setStep((s) => s + 1)} disabled={stepErrors.length > 0}>Continue <ArrowRight className="h-4 w-4" /></Button>
            ) : (
              <Button variant="accent" size="lg" loading={submitting} disabled={stepErrors.length > 0} onClick={create}>Create agent</Button>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

function StepTitle({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand">{icon}</div>
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-ink">{title}</h2>
        <p className="text-[13px] text-muted">{body}</p>
      </div>
    </div>
  );
}

function NumField({ label, value, onChange, min, max, prefix, suffix, hint }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; prefix?: string; suffix?: string; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <div className="relative">
        {prefix && <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-subtle">{prefix}</span>}
        <Input type="number" min={min} max={max} value={value} onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || min)))} className={cn(prefix && "pl-7", suffix && "pr-10")} />
        {suffix && <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-subtle">{suffix}</span>}
      </div>
    </Field>
  );
}

function ToggleRow({ title, body, checked, onChange, disabled, locked }: { title: string; body: string; checked: boolean; onChange?: (v: boolean) => void; disabled?: boolean; locked?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-line glass p-4">
      <div>
        <div className="flex items-center gap-2 text-[13.5px] font-medium text-ink">{title}{locked && <Lock className="h-3.5 w-3.5 text-subtle" />}</div>
        <p className="mt-0.5 text-[12.5px] text-muted">{body}</p>
      </div>
      <Switch checked={checked} onChange={onChange} disabled={disabled} label={title} />
    </div>
  );
}

function Summary({ label, value }: { label: string; value?: string }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-line/60 pb-2">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium text-ink">{value || "—"}</dd>
    </div>
  );
}
