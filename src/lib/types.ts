// Core domain types for AfterBell. Every number that is shown to a user carries a DataOrigin so the UI can
// always say whether it came from chain state, an external API, or the demo simulation.

export type DataOrigin = "onchain" | "api" | "simulated" | "unavailable";
export type WorkspaceMode = "live" | "demo";

export type MandateType = "long_term_growth" | "technology" | "ai_semis" | "diversified_large_cap" | "custom";

export interface Mandate {
  type: MandateType;
  universe: string[]; // eligible symbols
  notes: string;
}

export interface RiskConfig {
  maxAssetAllocationPct: number;
  maxSectorExposurePct: number;
  maxDrawdownPct: number;
  maxTradeUsd: number;
  maxDailyUsd: number;
  maxDataAgeHours: number;
  driftThresholdPct: number;
  autoPropose: boolean;
  /** Locked to true in the MVP: every stock transaction needs explicit owner approval. */
  requireHumanApproval: true;
}

export type OnchainStatus = "not_deployed" | "pending" | "confirmed" | "failed";

export interface OnchainTreasury {
  status: OnchainStatus;
  chainId?: number;
  registryAddress?: `0x${string}`;
  agentId?: string; // onchain uint256 as decimal string
  treasuryAddress?: `0x${string}`;
  txHash?: `0x${string}`;
  blockNumber?: string;
  error?: string;
  confirmedAt?: string;
}

export interface TreasuryConfig {
  chainId: number;
  denomination: "USDC" | "tUSD";
  initialFundingUsd: number;
  targetAllocations: Record<string, number>; // symbol -> percent (sums to 100)
  onchain: OnchainTreasury;
}

export type AgentStatus = "active" | "paused" | "retired";

export interface Agent {
  id: string;
  ownerId: string;
  mode: WorkspaceMode;
  name: string;
  avatar: string;
  description: string;
  objective: string;
  mandate: Mandate;
  treasury: TreasuryConfig;
  risk: RiskConfig;
  status: AgentStatus;
  mandateHash: `0x${string}`;
  createdAt: string;
  updatedAt: string;
}

export interface Position {
  symbol: string;
  quantity: number;
  priceUsd: number | null;
  priceTimestamp: string | null;
  priceOrigin: DataOrigin;
  balanceOrigin: DataOrigin;
  valueUsd: number | null;
  weightPct: number | null;
  targetPct: number;
  tokenAddress?: string | null;
}

export interface PortfolioView {
  agentId: string;
  asOf: string;
  cashUsd: number;
  cashOrigin: DataOrigin;
  totalValueUsd: number | null;
  positions: Position[];
  origin: DataOrigin;
  notes: string[];
}

export interface PortfolioSnapshot {
  id: string;
  ownerId: string;
  agentId: string;
  createdAt: string;
  totalValueUsd: number;
  cashUsd: number;
  weights: Record<string, number>;
  origin: DataOrigin;
}

/** Simulated holdings — used only for demo agents. Never shown as live balances. */
export interface SimulatedHoldings {
  id: string; // = agentId
  ownerId: string;
  agentId: string;
  createdAt: string;
  cashUsd: number;
  quantities: Record<string, number>;
}

export type CheckStatus = "pass" | "warn" | "fail";

export interface RiskCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface RiskAssessment {
  verdict: CheckStatus;
  checks: RiskCheck[];
  commentary: string;
}

export interface SourceRef {
  name: string;
  kind: "reference_price" | "dex_price" | "news" | "onchain" | "simulation" | "token_registry";
  url?: string;
  retrievedAt: string;
  origin: DataOrigin;
}

export type FreshnessStatus = "fresh" | "aging" | "stale" | "market_closed" | "unavailable" | "simulated";

export interface EngineInfo {
  provider: "groq" | "deterministic";
  model?: string;
  note?: string;
}

export interface ResearchReport {
  id: string;
  ownerId: string;
  agentId: string;
  createdAt: string;
  focus?: string;
  engine: EngineInfo;
  summary: string;
  observations: string[];
  assetsConsidered: { symbol: string; thesis: string; signals: string[]; concerns: string[] }[];
  proposedAllocations: { symbol: string; targetPct: number; currentPct: number | null; rationale: string }[];
  reasoning: string;
  risk: RiskAssessment;
  sources: SourceRef[];
  confidence: number; // 0-100, model-estimated
  confidenceNote: string;
  dataFreshness: { status: FreshnessStatus; detail: string };
  nextAction: string;
  origin: DataOrigin;
}

export type TradeSide = "buy" | "sell";

export interface ProposedTrade {
  symbol: string;
  side: TradeSide;
  quantity: number;
  estPriceUsd: number;
  estValueUsd: number;
  reason: string;
  priceTimestamp: string | null;
  priceOrigin: DataOrigin;
  riskChecks: string[];
}

export type ProposalStatus =
  | "pending"
  | "approved" // approved by owner, no execution route
  | "awaiting_execution" // approved onchain, execute tx not yet confirmed
  | "executed"
  | "executed_simulated"
  | "rejected"
  | "expired";

export interface TxRecord {
  label: string;
  hash: `0x${string}`;
  chainId: number;
  status: "pending" | "confirmed" | "failed";
  blockNumber?: string;
}

export interface Proposal {
  id: string;
  ownerId: string;
  agentId: string;
  kind: "rebalance" | "allocation";
  createdAt: string;
  expiresAt: string;
  status: ProposalStatus;
  title: string;
  reasoning: string;
  trades: ProposedTrade[];
  before: Record<string, number>;
  after: Record<string, number>;
  totalValueUsd: number;
  risk: RiskAssessment;
  reportId?: string;
  engine: EngineInfo;
  nonce: `0x${string}`;
  reportHash: `0x${string}`;
  execution: {
    mode: "simulation" | "onchain" | "record_only";
    route: string;
    onchainProposalId?: string;
    chainId?: number;
    actions?: { adapter: `0x${string}`; tokenIn: `0x${string}`; tokenOut: `0x${string}`; amountIn: string; minAmountOut: string }[];
    actionsHash?: `0x${string}`;
    txs: TxRecord[];
    note?: string;
  };
  decision?: { by: string; at: string; action: "approve" | "reject"; note?: string; signature?: string };
  origin: DataOrigin;
}

export type Actor = "owner" | "researcher" | "strategist" | "risk_analyst" | "rebalancer" | "system";

export interface AuditEvent {
  id: string;
  ownerId: string;
  agentId?: string;
  createdAt: string;
  actor: Actor;
  type: string;
  message: string;
  origin: DataOrigin;
  txHash?: string;
  chainId?: number;
  data?: Record<string, unknown>;
}

export interface RiskAlert {
  id: string;
  ownerId: string;
  agentId: string;
  createdAt: string;
  severity: "info" | "low" | "medium" | "high";
  type: "drift" | "concentration" | "stale_data" | "missing_data" | "drawdown" | "limit";
  message: string;
  resolved: boolean;
  origin: DataOrigin;
}

export interface ApprovalRecord {
  id: string;
  ownerId: string;
  agentId: string;
  proposalId: string;
  createdAt: string;
  action: "approve" | "reject";
  actor: string;
  note?: string;
  signature?: string;
  signedMessage?: string;
  origin: DataOrigin;
}

export interface TransactionRecord {
  id: string;
  ownerId: string;
  agentId: string;
  proposalId?: string;
  createdAt: string;
  kind: "create_agent" | "propose_and_approve" | "execute" | "reject" | "deposit" | "withdraw" | "pause" | "unpause";
  chainId: number;
  hash: `0x${string}`;
  status: "confirmed" | "failed";
  blockNumber?: string;
}

// ---------------------------------------------------------------- market data

export interface PricePoint {
  price: number | null;
  timestamp: string | null;
  source: string;
  origin: DataOrigin;
  status: "ok" | "unavailable" | "error" | "not_configured";
  error?: string;
  confidence?: number | null;
  emaPrice?: number | null;
  url?: string;
}

export interface DexPoint extends PricePoint {
  liquidityUsd?: number | null;
  volume24hUsd?: number | null;
  pairUrl?: string | null;
  dex?: string | null;
}

export interface TokenInfo {
  address: `0x${string}` | null;
  chainId: number | null;
  source: "config" | "base_api" | "testnet_mock" | null;
  label: string;
  isTestnetMock: boolean;
}

export interface AssetQuote {
  symbol: string;
  name: string;
  sector: string;
  themes: string[];
  token: TokenInfo;
  reference: PricePoint;
  dex: DexPoint;
  session: "open" | "closed" | "unknown";
  freshness: { status: FreshnessStatus; ageSeconds: number | null; executable: boolean; detail: string };
}

export interface IntegrityFinding {
  symbol: string;
  type: "price_gap" | "stale_reference" | "market_closed" | "missing_reference" | "missing_dex" | "unusual_move" | "low_liquidity";
  severity: "info" | "low" | "medium" | "high";
  referencePrice: number | null;
  dexPrice: number | null;
  diffPct: number | null;
  referenceTimestamp: string | null;
  freshness: FreshnessStatus;
  explanation: string;
  origin: DataOrigin;
}
