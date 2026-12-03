# AfterBell — Autonomous Stock Treasury Protocol

> **The stock market closes. Intelligence doesn't.**

AfterBell lets you create AI agents that each run **their own tokenized-stock treasury on Base**. Each agent has an owner, a mandate, target allocations and risk limits that smart contracts enforce. Agents research the market, propose allocations and rebalancing trades, and **nothing executes without the owner's explicit approval**.

Built for **Base Stocks Maxxing Season** — primary track *Agentic Stock Finance*, secondary *Programmable Stock Markets*.

```
AI research → Strategy proposal → Risk validation → Owner approval → Smart-contract execution
 (LLM + data)   (LLM, fitted by code)  (deterministic)   (wallet signature)  (ApprovalManager → AgentTreasury)
```

---

## What's in the repo

| Path | What it is |
|---|---|
| `contracts/` | Foundry project: `AgentRegistry`, `AgentTreasury` (EIP-1167 clone per agent), `ApprovalManager`, `StrategyRegistry`, testnet-only mocks, deploy script, 41 tests |
| `src/app/` | Next.js 16 app (App Router): landing page, dashboard, agent wizard, agent pages, approval center, markets, settings, and API routes |
| `src/lib/engine/` | Agent roles: Market Researcher, Portfolio Strategist, Risk Analyst, Rebalancing Agent (Groq + deterministic engine) |
| `src/lib/market/` | Market-data adapter layer (Base Tokenized Stocks API, Pyth Hermes, DexScreener, demo simulation), freshness rules, integrity scanner |
| `src/lib/server/` | SIWE sessions, persistence (Supabase or local file store), repositories |
| `src/lib/onchain/` | Generated ABIs, server-side receipt verification, execution-route builder |
| `supabase/migrations/` | Postgres schema with RLS |
| `scripts/e2e/live-flow.mjs` | End-to-end test of the live onchain flow against Anvil |

---

## 1. Features

**Product**
- Landing page, plus a **demo workspace** you can open without a wallet. It contains two example agents, a simulated portfolio, a research report built by the real engine, a drift alert, and a rebalancing proposal you can approve or reject. Every simulated value is labelled *Simulated*.
- **Dashboard** (`/dashboard`): total treasury value, active agents, allocated assets, pending approvals, exposure donut, value history (recorded snapshots only), risk alerts, an agent activity feed, and a **command bar** that runs research or a drift check for any agent.
- **Agent creation wizard** (`/agents/new`), 5 steps: identity → mandate & eligible stocks → treasury & target weights (suggest from mandate / equal weight) → risk limits (safe defaults; human approval locked on) → review, with the mandate hash shown. In live mode it then **deploys the onchain treasury** and marks it confirmed only after the server has verified the receipt.
- **Top navigation bar** on every page: Dashboard, Agents (dropdown of your agents + `/agents` index), Approvals (pending count), Markets, Settings, wallet control and Create agent; collapses to a menu on mobile.
- **Agent pages** (`/agents/[id]`, `/portfolio`, `/research`, `/activity`): treasury card (address, owner, onchain ID, mandate hash, pause state, remaining daily limit), fund / withdraw / emergency pause / testnet faucet, current-vs-target charts, holdings table with the **origin of every number** (Onchain / API / Simulated / Unavailable) and its freshness, research reports, and the audit timeline with verified transactions and signed decisions.
- **Approval Center** (`/approvals`): trades, current → expected weights, reasoning, risk checks, price timestamps, smart-contract execution details (route, ApprovalManager, nonce, report hash, action hash), plus Approve / Reject / View details.
- **Markets & integrity scanner** (`/markets`): reference vs DEX price, % difference, reference timestamp, freshness, market session, liquidity. Each finding gets a severity and an explanation, and the summary can optionally be written by the LLM. No finding is ever labelled arbitrage, and outages are collapsed into a single finding.
- **Stock-backed credit** appears on the landing page only, as a clearly labelled *upcoming* capability with its prerequisites. It is not implemented.

**Agent engine**
- The **Market Researcher, Portfolio Strategist, Risk Analyst and Rebalancing Agent** run as separate server-side roles. They use Groq with JSON mode and zod validation, and fall back to a deterministic engine that is always labelled.
- The LLM only *suggests*. Deterministic code fits weights to per-asset and per-sector caps, checks the mandate universe, data age, trade and daily limits and drawdown. Any **fail** blocks the proposal.
- **Sources are attached by code** from the adapters that actually returned data. The model cannot add sources, and the prompts forbid inventing prices or news.
- Every report includes: summary, observations, assets considered, proposed allocations, reasoning, risk assessment, sources, timestamp, confidence (model-estimated, not a probability of profit), data freshness, and the next action.
- Rebalancing reads live balances, computes drift, excludes assets with missing or stale prices, sells first, and caps trades by max trade, available cash and the **remaining onchain daily volume**. It creates a pending proposal with risk checks.

**Security**
- **SIWE (EIP-4361)** sign-in. Nonces are single-use, domain-bound and expire. EOA signatures are checked locally, and smart-wallet (ERC-1271/6492) signatures through RPC. Ownership always comes from HMAC-signed httpOnly cookies, never from request bodies.
- **Live approvals and rejections are wallet-signed**. The signature is verified server-side and stored in the approval record.
- The server **holds no keys**. It only reads chain state and verifies receipts and events (owner, mandate hash, nonce, exact `actionsHash`) before it records anything.
- API keys are server-only, inputs are validated with zod, and security headers are set.

### Smart contracts (`contracts/src`)

| Contract | Responsibilities |
|---|---|
| `AgentRegistry` | Registers agents, binds them to their owner, stores the mandate hash and status, and deploys a dedicated `AgentTreasury` clone. The admin curates verified assets and swap adapters but **cannot move funds or approve anything**. |
| `AgentTreasury` | Per-agent treasury. Handles deposits (balance-delta accounting, so fee-on-transfer tokens are measured correctly) and owner-only withdrawals to the owner (**still available while paused**). Also: asset allowlist (must be registry-verified), **max trade amount** and **max daily volume** enforced onchain, emergency pause (owner or guardian; only the owner can unpause), and `ReentrancyGuard`. It makes no arbitrary calls: only `swap` on allowlisted adapters, with balance checks before and after and slippage enforcement. Every action must route through the denomination asset (USDC). |
| `ApprovalManager` | The only execution path. `propose` (owner or a designated proposer key that can *only* propose), `proposeAndApprove`, `approve`, `reject` (including revoking an approval), and `execute` (owner only). Expiry capped at 7 days, per-agent nonce replay protection, a one-way status machine, and execution must match the approved `keccak256(abi.encode(actions))`. Emits full action data. |
| `StrategyRegistry` | Append-only, owner-approved strategy versions (`configHash`, URI) with activation and rollback. |
| `adapters/UniswapV3Adapter` | Mainnet execution route: single-hop exact-input swaps via Uniswap V3 SwapRouter02 (router passed at deploy). Only owner-enabled pairs/fee tiers; pulls exactly the input, sends output straight to the treasury, and resets allowance to 0. |
| `testnet/TestnetAssets` | **Base Sepolia / local only** (the deploy script enforces this): mintable test tokens named "(not a real stock)", a daily tUSD faucet, and a `TestnetSwapAdapter` simulation venue that uses operator-set prices. |

There is **no AI operator role** anywhere. The AI cannot approve, execute, withdraw or change limits.

---

## 2. What needs credentials / configuration

| Feature | Without configuration | To enable |
|---|---|---|
| LLM research and commentary | Deterministic rule-based engine, labelled in every report | `GROQ_API_KEY` (optionally `GROQ_MODEL`) |
| Durable multi-instance persistence | Local JSON file store (`.data/`, or `/tmp` on Vercel, which is **ephemeral** and labelled as such in Settings) | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` + run the migration |
| Base Tokenized Stocks API (token registry, reference/NAV prices) | Not called; the Markets page shows "not configured" | `BASE_STOCKS_API_URL` (+ `BASE_STOCKS_API_KEY`, `BASE_STOCKS_API_ASSETS_PATH`). See note below. |
| Reference prices (Pyth Hermes) | Requests go to the public endpoint. If Hermes refuses (we observed HTTP 401 from this build environment), prices show as **unavailable**; nothing is fabricated | `PYTH_HERMES_API_KEY` and/or `PYTH_HERMES_URL` |
| DEX prices (DexScreener, Base pools) | Only queried for **verified** token addresses | Verified addresses via the Base API or `TOKENIZED_STOCKS_JSON` |
| Company news for the Researcher | No news is used, and prompts forbid mentioning any | `FINNHUB_API_KEY` |
| Onchain treasuries | Agents are saved offchain; the UI explains why | Deploy the contracts and set `NEXT_PUBLIC_AFTERBELL_DEPLOYMENT_<chainId>` |
| WalletConnect wallets | Coinbase Wallet (incl. Smart Wallet) and injected browser wallets | `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` |

> **Base Tokenized Stocks API note.** `base.org` was not reachable from the environment this was built in, so the official API's endpoint paths and field names could not be confirmed. The adapter (`src/lib/market/adapters.ts → BaseTokenizedStocksAdapter`) reads a configurable list endpoint, accepts the usual spellings (`symbol/ticker`, `address/contractAddress`, `referencePrice/navPrice`, `updatedAt/timestamp`, …) and **drops anything it cannot validate** (non-hex addresses, non-finite prices). Check the path and fields against the official docs when you configure it. **No tokenized-stock contract address is hard-coded anywhere in this repo.**

---

## 3. Contract deployment

Prerequisites: [Foundry](https://book.getfoundry.sh/getting-started/installation), and a funded deployer on Base Sepolia (testnet ETH from a Base Sepolia faucet).

```bash
git submodule update --init --recursive
```

```bash
cd contracts && forge build && forge test
```

**Base Sepolia, including the testnet simulation venue** (lets judges run propose → approve → execute with test tokens):

```bash
cd contracts && DEPLOY_TESTNET_MOCKS=true \
  TESTNET_PRICE_NVDA=180000000 TESTNET_PRICE_MSFT=500000000 TESTNET_PRICE_GOOG=250000000 TESTNET_PRICE_AAPL=230000000 \
  forge script script/Deploy.s.sol --rpc-url $BASE_SEPOLIA_RPC_URL --account <keystore-name> --broadcast --verify
```

Prices are in tUSD base units (6 decimals). Set them from current reference prices; they are test fixtures for the simulation venue, not market data. Update them later with:

```bash
cast send <testnetSwapAdapter> "setPrice(address,uint256)" <tNVDA> 181250000 --rpc-url $BASE_SEPOLIA_RPC_URL --account <keystore-name>
```

**Base mainnet** (no mocks; allowlist only assets you have verified, e.g. canonical USDC plus tokenized stocks from official Base resources):

```bash
cd contracts && SUPPORTED_ASSETS=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913,<verified stock tokens> GUARDIAN=<multisig> \
  forge script script/Deploy.s.sol --rpc-url $BASE_RPC_URL --account <keystore-name> --broadcast --verify
```

The script writes `contracts/deployments/<chainId>.json`. Turn it into the app's env line:

```bash
npm run deployment:env 84532
```

Paste the printed `NEXT_PUBLIC_AFTERBELL_DEPLOYMENT_84532='…'` into `.env.local` (and into Vercel). If you change the contracts, regenerate the ABIs:

```bash
npm run contracts:build && npm run contracts:abis
```

> **Base mainnet:** follow **[MAINNET.md](MAINNET.md)**. The deploy script can register a `UniswapV3Adapter` (pass `UNISWAP_V3_ROUTER`), and mainnet swaps use minimum outputs anchored to fresh reference prices. If no adapter is registered, approvals are signed and recorded but nothing executes.

---

## 4. Environment variables

Copy `.env.example` to `.env.local`. Every variable is documented inline. The minimum for a production deployment is:

```
SESSION_SECRET=<openssl rand -hex 32>
```

Everything else is optional and turns on the integrations in the table above. `NEXT_PUBLIC_*` values are public by design; every other variable is read only on the server (`src/lib/server/env.ts`).

---

## 5. Database setup (Supabase)

1. Create a Supabase project.
2. Run `supabase/migrations/20261202000000_afterbell_schema.sql`, either in the SQL editor or with:

   ```bash
   supabase db push
   ```

3. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` on the server. The service-role key must never be exposed to the browser.

Tables: `users`, `wallet_profiles`, `agents` (mandate and treasury metadata, also exposed through the `agent_mandates` and `treasury_metadata` views), `portfolio_snapshots`, `simulated_holdings` (demo only), `research_reports`, `risk_alerts`, `rebalancing_proposals`, `approval_records` (with signatures), `transaction_records`, and `audit_logs` (append-only via trigger).

RLS is enabled and forced on every table, and `anon` has no access. The server accesses the tables with the service role, always scoped by an `owner_id` derived from the SIWE session. Optional `authenticated` read policies match a JWT `wallet_address` claim. The migration has been applied and RLS behaviour verified on PostgreSQL 16, using a stub `auth.jwt()`.

---

## 6. Running locally

```bash
npm install
```

```bash
cp .env.example .env.local
```

```bash
npm run dev
```

Open http://localhost:3000. Click **"No wallet? Try the simulated demo"** for the judge flow, or connect a wallet on Base Sepolia.

**Full local chain (Anvil):**

```bash
anvil
```

```bash
cd contracts && DEPLOY_TESTNET_MOCKS=true forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
```

Then, in `.env.local`, set `NEXT_PUBLIC_ENABLE_LOCAL_CHAIN=true` and add the output of `npm run deployment:env 31337`.

---

## 7. Tests

| Suite | Command | Result |
|---|---|---|
| Foundry (contracts) | `npm run contracts:test` | **47 passed** (registry, treasury creation, unauthorized access, deposits incl. fee-on-transfer, allowlists, trade limit (buy and sell), daily limit + reset, approve, reject/revoke, expiry, replay (nonce + double execute), exact-action hash, paused agent, emergency pause, malicious adapter (slippage + reentrancy), fuzzed trade limit, strategy versions, Uniswap V3 adapter: buy/sell via treasury, min-out, pair allowlist, limits, admin-only config, no leftover funds/allowance) |
| Unit (engine, data integrity, sessions) | `npm test` | **18 passed**: the spec's 40/23/22/15 → 30/25/25/20 rebalance, trade/daily caps, no trades from stale or missing prices, allocation fitting, mandate checks, drawdown block, closed-market non-executability, gap classification, Pyth schedule parsing, mandate-hash determinism, tamper-proof session tokens |
| Live E2E (Anvil) | `node scripts/e2e/live-flow.mjs` with Anvil, the deployed contracts, and the app running (`PYTH_HERMES_URL=http://127.0.0.1:4555` + `node scripts/e2e/mock-hermes.mjs` for deterministic test prices) | **Passed**: SIWE (forged signature rejected) → create agent → wrong-mandate deployment rejected → treasury confirmed from receipt → faucet, approve, deposit → rebalance proposal → unsigned and wrong-message approvals rejected → signed approval → `proposeAndApprove` (action hash cross-checked) → `execute` → $15k daily limit defers the rest → next day completes to exactly 30/25/25/20 onchain → signed rejection; rejected proposals can't be approved |
| Mainnet-simulation E2E | `scripts/e2e/mainnet-sim.sh` then `node scripts/e2e/mainnet-flow.mjs` (anvil `--chain-id 8453` on :8546, mock Hermes, app with `.mainnet-sim.env`) | **Passed**: real deploy script in mainnet mode (CONFIRM_MAINNET, canonical USDC address, UniswapV3Adapter) → treasury on chain 8453 → 1,000 USDC deposit → route with minOut = reference − 1% → manipulated pool (−3%) **reverts with funds untouched** → fair pool executes to 30/25/25/20 → owner withdrawal |
| Browser demo flow | Playwright against `next build && next start` | **Passed, 0 console errors**: landing → demo → treasury → research → drift proposal → approve → executed (simulated) → audit history → wizard creates an agent → drift proposal |
| Type check / build | `npm run typecheck`, `npm run build` | Clean |

---

## 8. Deployment (Vercel)

1. Import the repository in Vercel (framework: Next.js; root: repo root).
2. Add the environment variables: at minimum `SESSION_SECRET`, plus Supabase for durable data and Groq for the LLM engine, `NEXT_PUBLIC_AFTERBELL_DEPLOYMENT_84532` and your RPC URLs.
3. Deploy. Without Supabase the demo still works, but its data lives in `/tmp` and resets on cold starts (labelled in Settings).

---

## 9. Known limitations

- **Mainnet execution depends on your configuration:** verified tokenized-stock addresses, Uniswap V3 pools with liquidity, and a fresh reference-price source (see MAINNET.md). The `UniswapV3Adapter` is tested against a mock router only; run the mainnet-fork dry run before using real funds.
- **Base Tokenized Stocks API schema unverified** (`base.org` was unreachable from the build environment); see the note in section 2.
- **Pyth Hermes** returned HTTP 401 from the build environment. Live reference prices therefore show "unavailable" until a key or alternative endpoint is configured; nothing is filled in.
- **Per-asset, sector and drawdown limits** are recorded onchain but enforced by the server-side risk engine, because valuing positions onchain requires an oracle integration. Trade and daily limits, allowlists, adapters, approvals and pause *are* enforced onchain.
- The **designated proposer key** (`ApprovalManager.setProposer`) is supported by the contracts, but the app does not run an autonomous proposer service. Proposals are registered onchain by the owner's `proposeAndApprove`.
- **Testnet tokens** are valued at the underlying stock's reference price for illustration, and this is labelled.
- **Stock-backed credit** is design-only.
- The contracts have not been audited.

---

AfterBell is experimental software and not investment advice. AI analysis does not guarantee returns.
