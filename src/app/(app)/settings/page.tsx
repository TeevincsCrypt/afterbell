"use client";

import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { FlaskConical, KeyRound, LogOut, Network, Plug, ShieldCheck } from "lucide-react";
import { useSession } from "@/lib/client/session";
import { chainName, configuredChainIds, getDeployment } from "@/lib/config/chains";
import { PageHeader } from "@/components/shell/app-shell";
import { Address, StoreBadge } from "@/components/ui/bits";
import { Badge, Button, Card, CardHeader, Notice } from "@/components/ui/primitives";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 text-[13px] sm:flex-row sm:items-center sm:justify-between">
      <span className="text-muted">{label}</span>
      <span className="text-ink-2">{children}</span>
    </div>
  );
}

export default function SettingsPage() {
  const { session, mode, switchMode, switching, signOut, signIn, signingIn, ready } = useSession();
  const { isConnected, chainId } = useAccount();
  const chains = configuredChainIds();
  const i = session?.integrations;

  return (
    <div className="max-w-4xl">
      <PageHeader title="Settings" subtitle="Wallet, workspace and integration status." />
      <div className="space-y-5">
        <Card>
          <CardHeader title="Wallet & session" icon={<ShieldCheck className="h-4 w-4" />} />
          <div className="divide-y divide-line/70 px-5 pb-3 pt-2">
            <Row label="Workspace">
              <span className="flex items-center gap-2">
                <Badge tone={mode === "demo" ? "amber" : "blue"}>{mode === "demo" ? "Demo (simulated)" : "Live"}</Badge>
                <Button size="sm" variant="secondary" loading={switching} onClick={() => switchMode(mode === "demo" ? "live" : "demo")}>
                  {mode === "demo" ? "Switch to live" : <><FlaskConical className="h-3.5 w-3.5" /> Open demo</>}
                </Button>
              </span>
            </Row>
            <Row label="Connected wallet"><ConnectButton showBalance={false} chainStatus="full" accountStatus="address" /></Row>
            <Row label="Verified owner">{session?.wallet ? <Address value={session.wallet.address} chainId={session.wallet.chainId} /> : <span className="text-subtle">Not verified</span>}</Row>
            {isConnected && mode === "live" && !ready && <Row label="Verification"><Button size="sm" variant="accent" loading={signingIn} onClick={signIn}>Verify with signature</Button></Row>}
            {session?.wallet && <Row label="Sign out"><Button size="sm" variant="danger" onClick={signOut}><LogOut className="h-3.5 w-3.5" /> Sign out & disconnect</Button></Row>}
          </div>
        </Card>

        <Card>
          <CardHeader title="Networks & contracts" icon={<Network className="h-4 w-4" />} subtitle="Addresses come from deployment configuration — none are assumed." />
          <div className="px-5 pb-4 pt-2">
            {chains.length === 0 ? (
              <Notice tone="amber" className="mt-2">No AfterBell deployment is configured. Agents can be created and researched offchain; onchain treasuries need the contracts deployed (README → Contract deployment).</Notice>
            ) : (
              chains.map((c) => {
                const d = getDeployment(c)!;
                return (
                  <div key={c} className="mt-2 rounded-xl border border-line p-3">
                    <div className="mb-1 flex items-center gap-2 text-[13px] font-semibold text-ink">{chainName(c)} {d.testnetMocks && <Badge tone="amber">testnet mocks</Badge>} {chainId === c && <Badge tone="green">connected</Badge>}</div>
                    <div className="divide-y divide-line/70">
                      <Row label="AgentRegistry"><Address value={d.agentRegistry} chainId={c} /></Row>
                      <Row label="ApprovalManager"><Address value={d.approvalManager} chainId={c} /></Row>
                      <Row label="StrategyRegistry"><Address value={d.strategyRegistry} chainId={c} /></Row>
                      {d.testnetSwapAdapter && <Row label="Testnet swap adapter"><Address value={d.testnetSwapAdapter} chainId={c} /></Row>}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Integrations" icon={<Plug className="h-4 w-4" />} subtitle="Server-side only. API keys never reach the browser." />
          <div className="divide-y divide-line/70 px-5 pb-3 pt-2">
            <Row label="Persistence">{i ? <StoreBadge kind={i.store.kind} durable={i.store.durable} /> : "—"}</Row>
            <Row label="AI engine">{i?.llm ? <Badge tone="green">Groq · {i.llm.model}</Badge> : <Badge>Rule-based (set GROQ_API_KEY)</Badge>}</Row>
            <Row label="Base Tokenized Stocks API">{i?.baseStocksApi ? <Badge tone="green">Configured</Badge> : <Badge>Not configured (BASE_STOCKS_API_URL)</Badge>}</Row>
            <Row label="Reference prices">{i ? <span className="font-mono text-[12px]">{i.pyth}</span> : "—"}</Row>
            <Row label="Company news">{i?.news ? <Badge tone="green">Finnhub</Badge> : <Badge>Not configured (FINNHUB_API_KEY)</Badge>}</Row>
          </div>
        </Card>

        <Card>
          <CardHeader title="Security model" icon={<KeyRound className="h-4 w-4" />} />
          <ul className="list-disc space-y-1.5 px-10 pb-5 pt-3 text-[13px] text-ink-2">
            <li>AfterBell never asks for, stores or transmits private keys or seed phrases.</li>
            <li>Ownership is proven with a Sign-In With Ethereum signature, verified on the server.</li>
            <li>The AI has no onchain role. Only your wallet can approve, execute, withdraw or change limits.</li>
            <li>Trade and daily limits, asset allowlists and pause are enforced by the treasury contract.</li>
            <li>AI output is not financial advice and confidence scores are not probabilities of profit.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
