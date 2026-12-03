"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { ArrowDownToLine, ArrowUpFromLine, Droplets, Landmark, Pause, Play, Rocket } from "lucide-react";
import { chainName, configuredChainIds, denominationFor, explorerTx, getDeployment, isMainnet } from "@/lib/config/chains";
import { RealFundsConfirm } from "./real-funds";
import { PHASE_LABEL, useDeployTreasury, useTreasuryOps } from "@/lib/client/onchain";
import { usd } from "@/lib/format";
import { Address, Modal, OriginBadge } from "@/components/ui/bits";
import { Badge, Button, Card, CardHeader, Field, Input, Notice } from "@/components/ui/primitives";
import type { Agent } from "@/lib/types";
import type { AgentDetail } from "./use-agent";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 text-[13px]">
      <span className="text-muted">{label}</span>
      <span className="min-w-0 text-right text-ink-2">{children}</span>
    </div>
  );
}

export function TxStatus({ phase, error, hash, chainId }: { phase: keyof typeof PHASE_LABEL; error: string | null; hash: string | null; chainId?: number }) {
  if (phase === "idle") return null;
  const href = hash ? explorerTx(chainId, hash) : null;
  return (
    <Notice tone={phase === "error" ? "red" : phase === "done" ? "green" : "blue"} className="mt-3">
      {phase === "error" ? error : PHASE_LABEL[phase]}{" "}
      {href && (
        <a className="font-medium underline" href={href} target="_blank" rel="noreferrer">
          View transaction
        </a>
      )}
    </Notice>
  );
}

export function DeployTreasuryCard({ agent }: { agent: Agent }) {
  const qc = useQueryClient();
  const { isConnected } = useAccount();
  const chains = configuredChainIds();
  const [chainId, setChainId] = useState<number>(chains.includes(agent.treasury.chainId) ? agent.treasury.chainId : chains[0]);
  const d = useDeployTreasury(agent, () => qc.invalidateQueries());
  const [ack, setAck] = useState(false);
  if (agent.mode === "demo") return null;
  if (chains.length === 0) {
    return (
      <Notice tone="amber" title="Onchain treasury unavailable" icon={<Rocket className="h-4 w-4" />}>
        AfterBell contracts are not configured for any network in this deployment, so this agent exists offchain only. See README → Contract deployment.
      </Notice>
    );
  }
  const busy = !["idle", "done", "error"].includes(d.phase);
  return (
    <div className="rounded-2xl border border-brand-100 bg-brand-50/60 p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white"><Rocket className="h-4 w-4" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-ink">Deploy the onchain treasury</div>
          <p className="mt-0.5 text-[13px] text-muted">
            Registers this agent in AgentRegistry with its mandate hash and deploys a dedicated treasury owned by your wallet. Limits are enforced by the contract.
          </p>
          {isMainnet(chainId) && <RealFundsConfirm className="mt-3" checked={ack} onChange={setAck} action="Deploying a treasury that will hold your assets" />}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {chains.length > 1 && (
              <select value={chainId} onChange={(e) => setChainId(Number(e.target.value))} className="h-9 rounded-full border border-line glass px-3 text-[13px]">
                {chains.map((c) => <option key={c} value={c}>{chainName(c)}</option>)}
              </select>
            )}
            <Button variant="accent" size="sm" disabled={!isConnected || (isMainnet(chainId) && !ack)} loading={busy} onClick={() => d.deploy(chainId)}>
              Deploy on {chainName(chainId)}
            </Button>
            {getDeployment(chainId)?.testnetMocks && <Badge tone="amber">Testnet tokens — not real stocks</Badge>}
          </div>
          {d.skipped.length > 0 && <p className="mt-2 text-xs text-warn">No verified token on this network for: {d.skipped.join(", ")} — research only for those assets.</p>}
          <TxStatus phase={d.phase} error={d.error} hash={d.hash} chainId={chainId} />
        </div>
      </div>
    </div>
  );
}

export function TreasuryPanel({ data }: { data: AgentDetail }) {
  const { agent, chain, portfolio } = data;
  const oc = agent.treasury.onchain;
  const qc = useQueryClient();
  const ops = useTreasuryOps(agent, () => qc.invalidateQueries());
  const [dialog, setDialog] = useState<null | "deposit" | "withdraw">(null);
  const [amount, setAmount] = useState("");
  const [ack, setAck] = useState(false);
  const mainnet = isMainnet(oc.chainId);
  const denom = oc.chainId ? denominationFor(oc.chainId) : null;
  const busy = !["idle", "done", "error"].includes(ops.phase);

  return (
    <Card>
      <CardHeader title="Treasury" subtitle="Separate from your wallet balance" icon={<Landmark className="h-4 w-4" />} action={<OriginBadge origin={portfolio.cashOrigin} />} />
      <div className="px-5 pb-5 pt-2">
        <div className="divide-y divide-line/70">
          <Row label={`Cash (${agent.mode === "demo" ? "simulated USD" : denom?.symbol ?? "USDC"})`}>
            <span className="ab-num font-semibold">{usd(portfolio.cashUsd)}</span>
          </Row>
          <Row label="Network">{agent.mode === "demo" ? "Simulation" : oc.chainId ? chainName(oc.chainId) : "—"}</Row>
          <Row label="Treasury address">{oc.treasuryAddress ? <Address value={oc.treasuryAddress} chainId={oc.chainId} /> : <span className="text-subtle">Not deployed</span>}</Row>
          <Row label="Owner">{agent.mode === "demo" ? "Demo owner" : <Address value={agent.ownerId.replace("wallet:", "")} chainId={oc.chainId} />}</Row>
          <Row label="Onchain agent ID">{oc.agentId ? `#${oc.agentId}` : "—"}</Row>
          <Row label="Mandate hash"><span className="font-mono text-[12px]">{agent.mandateHash.slice(0, 10)}…{agent.mandateHash.slice(-6)}</span></Row>
          {oc.txHash && <Row label="Creation tx"><Address value={oc.txHash} chainId={oc.chainId} kind="tx" /></Row>}
          {chain && (
            <>
              <Row label="Contract status">{chain.paused ? <Badge tone="amber">Paused</Badge> : <Badge tone="green">Active</Badge>}</Row>
              <Row label="Daily limit remaining">{usd(chain.dailyRemainingUsd)}</Row>
            </>
          )}
        </div>

        {agent.mode === "demo" && (
          <Notice tone="amber" className="mt-3">Simulated treasury — no contract, no funds. Create an agent in the live workspace to deploy a real treasury on Base.</Notice>
        )}
        {agent.mode === "live" && oc.status !== "confirmed" && <div className="mt-3"><DeployTreasuryCard agent={agent} /></div>}
        {oc.status === "failed" && <Notice tone="red" className="mt-3">Last deployment attempt failed: {oc.error}</Notice>}

        {agent.mode === "live" && oc.status === "confirmed" && (
          <>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button variant="accent" size="sm" onClick={() => { setAmount(""); setDialog("deposit"); }} disabled={busy}><ArrowDownToLine className="h-3.5 w-3.5" /> Fund</Button>
              <Button variant="secondary" size="sm" onClick={() => { setAmount(""); setDialog("withdraw"); }} disabled={busy}><ArrowUpFromLine className="h-3.5 w-3.5" /> Withdraw</Button>
              <Button variant="secondary" size="sm" loading={busy && ops.phase !== "idle"} onClick={() => ops.run(chain?.paused ? "unpause" : "pause")}>
                {chain?.paused ? <><Play className="h-3.5 w-3.5" /> Unpause</> : <><Pause className="h-3.5 w-3.5" /> Emergency pause</>}
              </Button>
              {denom?.symbol === "tUSD" && <Button variant="soft" size="sm" onClick={() => ops.run("faucet")} disabled={busy}><Droplets className="h-3.5 w-3.5" /> Get test tUSD</Button>}
            </div>
            <TxStatus phase={ops.phase} error={ops.error} hash={ops.hash} chainId={oc.chainId} />
          </>
        )}
      </div>

      <Modal
        open={dialog !== null}
        onOpenChange={(v) => !v && setDialog(null)}
        title={dialog === "deposit" ? "Fund treasury" : "Withdraw to owner"}
        description={dialog === "deposit" ? `Moves ${denom?.symbol} from your wallet into the agent treasury (approve + deposit).` : `Sends ${denom?.symbol} from the treasury back to your wallet. Available even while paused.`}
      >
        <Field label={`Amount (${denom?.symbol})`}>
          <Input type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="1000" />
        </Field>
        {denom?.isTestnet && <p className="mt-2 text-xs text-warn">Testnet token with no real value.</p>}
        {mainnet && dialog === "deposit" && <RealFundsConfirm className="mt-3" checked={ack} onChange={setAck} action="Depositing USDC into this treasury" />}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDialog(null)}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={mainnet && dialog === "deposit" && !ack} onClick={async () => { await ops.run(dialog!, amount); setDialog(null); setAck(false); }}>
            {dialog === "deposit" ? "Approve & deposit" : "Withdraw"}
          </Button>
        </div>
      </Modal>
    </Card>
  );
}
