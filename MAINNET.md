# AfterBell on Base mainnet — runbook

This takes AfterBell from testnet to **real funds on Base**. Follow it in order, and don't skip the fork dry run (step 4).

> ⚠️ The contracts are experimental and have **not been independently audited**. Until they are, keep treasuries small, use conservative limits, and tell users plainly that this is real money at risk.

## What changes on mainnet

| | Base Sepolia | Base mainnet |
|---|---|---|
| Denomination | AfterBell test USD (no value) | Canonical **USDC** `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |
| Stock tokens | AfterBell test tokens | **Verified tokenized-stock contracts you supply** |
| Execution route | Simulation adapter | **`UniswapV3Adapter`** → Uniswap V3 SwapRouter02 |
| Minimum output | From the simulation adapter's quote | **Fresh reference price − max slippage** (default 1%). Worse fills revert. |
| When trades can execute | Any time | **Only while reference prices are fresh and executable** (market open). Otherwise the app refuses to build the trade. |
| UI | Testnet badges | "Real funds" badge plus an explicit risk acknowledgement before deploying, depositing, approving or executing |

---

## 0. Go / no-go checklist

- [ ] You have the **verified tokenized-stock contract addresses** for Base, from the official Base Stocks resources or the issuer's documentation. Never use addresses from search results or DEX listings.
- [ ] For each token: the contract is verified on Basescan, you know its **decimals**, and you have checked whether transfers are **restricted** (KYC/allowlist). If they are, the issuer must allowlist the treasury and adapter addresses, or every deposit and swap will fail.
- [ ] Each USDC ↔ stock pair has a **Uniswap V3 pool on Base with real liquidity**, and you know its fee tier (100 / 500 / 3000 / 10000).
- [ ] A **working reference-price source**: `PYTH_HERMES_API_KEY` (or another Hermes endpoint) and/or the official Base Tokenized Stocks API. Without fresh prices, mainnet trades are refused.
- [ ] A **Safe multisig** on Base to own the protocol, and a separate **guardian** address for emergency pause.
- [ ] Ideally, an independent **audit** of `contracts/src`.

## 1. Prepare wallets

1. Create a Safe at https://app.safe.global on **Base**. This becomes `FINAL_OWNER`.
2. Pick a guardian address (a hot wallet or a second Safe) that can pause treasuries in an emergency. This becomes `GUARDIAN`.
3. Import a deployer key into Foundry's encrypted keystore and fund it with roughly 0.005 ETH on Base:
   ```bash
   cast wallet import afterbell-mainnet-deployer --interactive
   ```

## 2. Gather and verify addresses

1. Verify the **Uniswap V3 SwapRouter02** address on Base in Uniswap's official deployment docs. Confirm it has code:
   ```bash
   cast code <SWAP_ROUTER_02> --rpc-url https://mainnet.base.org | head -c 20
   ```
2. For each stock token, confirm its decimals:
   ```bash
   cast call <TOKEN> "decimals()(uint8)" --rpc-url https://mainnet.base.org
   ```
3. Confirm a pool exists at your fee tier. `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` is the Uniswap V3 factory on Base; verify that address in Uniswap's docs too. A result of `0x000…000` means there's no pool.
   ```bash
   cast call <UNISWAP_V3_FACTORY> "getPool(address,address,uint24)(address)" 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 <TOKEN> 3000 --rpc-url https://mainnet.base.org
   ```

## 3. Build and test

```bash
git clone --recurse-submodules https://github.com/TeevincsCrypt/afterbell && cd afterbell/contracts && forge test
```

All tests should pass (47 at the time of writing).

## 4. Dry run on a mainnet fork (free, no real funds)

Run anvil as a fork of Base mainnet:

```bash
anvil --fork-url https://mainnet.base.org --chain-id 8453
```

In a second terminal, run the real deploy command against the fork (use the same env vars as step 5; `0xac09…ff80` is anvil's built-in test key):

```bash
cd contracts && CONFIRM_MAINNET=true SUPPORTED_ASSETS=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913,<STOCK_1>,<STOCK_2> UNISWAP_V3_ROUTER=<SWAP_ROUTER_02> STOCK_POOL_FEE=3000 GUARDIAN=<GUARDIAN> forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
```

If it fails here, it would have failed on mainnet. Fix it before moving on. Delete `contracts/deployments/8453.json` afterwards, because the fork run writes it too.

## 5. Deploy to Base mainnet

```bash
cd contracts && CONFIRM_MAINNET=true SUPPORTED_ASSETS=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913,<STOCK_1>,<STOCK_2> UNISWAP_V3_ROUTER=<SWAP_ROUTER_02> STOCK_POOL_FEE=3000 GUARDIAN=<GUARDIAN> FINAL_OWNER=<SAFE_ADDRESS> forge script script/Deploy.s.sol --rpc-url https://mainnet.base.org --account afterbell-mainnet-deployer --broadcast --verify --etherscan-api-key <BASESCAN_API_KEY>
```

The script refuses to run on chain 8453 unless `CONFIRM_MAINNET=true` is set, canonical USDC is in `SUPPORTED_ASSETS`, and every address has contract code. It deploys and registers `UniswapV3Adapter` and enables USDC↔stock pairs at `STOCK_POOL_FEE`. If a pair uses a different fee tier, the Safe sets it afterwards with `setPoolFee(USDC, TOKEN, fee)`.

## 6. Hand ownership to the Safe

The script starts a **two-step** ownership transfer. In the Safe UI, use the Transaction Builder to call `acceptOwnership()` on both the **AgentRegistry** and the **UniswapV3Adapter** (addresses are in `contracts/deployments/8453.json`). Then verify:

```bash
cast call <AGENT_REGISTRY> "owner()(address)" --rpc-url https://mainnet.base.org
```

## 7. Configure the app (Vercel → Settings → Environment Variables)

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_AFTERBELL_DEPLOYMENT_8453` | Output of `npm run deployment:env 8453` (run from the repo root) |
| `NEXT_PUBLIC_DEFAULT_CHAIN_ID` | `8453` |
| `TOKENIZED_STOCKS_JSON` | `{"NVDA":{"8453":"0x…"},"AAPL":{"8453":"0x…"}}`, with exactly the verified addresses you allowlisted |
| `PYTH_HERMES_API_KEY` (and/or `BASE_STOCKS_API_URL` + key) | Fresh reference prices are **required** for mainnet execution |
| `BASE_RPC_URL` | A dedicated Base RPC (Alchemy, QuickNode, Coinbase CDP…) — the public RPC is rate limited |
| `NEXT_PUBLIC_BASE_RPC_URL` | Optional public RPC for the browser |
| `MAINNET_MAX_SLIPPAGE_BPS` | Optional. Default `100` (1%); allowed range 10–500 |

You can remove `NEXT_PUBLIC_AFTERBELL_DEPLOYMENT_84532` if you no longer want testnet in the UI. **Redeploy** after changing `NEXT_PUBLIC_*` variables.

## 8. Smoke test with tiny amounts

1. Create an agent on **Base** with low limits (e.g. max trade $20, daily $50).
2. Deploy its treasury. Acknowledge the real-funds warning and confirm the transaction.
3. Deposit **$10–20 USDC**.
4. While the US market is open, run **Check drift**. A proposal appears with buys sized from fresh reference prices.
5. Approve: sign the decision, submit the onchain approval, then **Execute**. Check the transaction on Basescan.
6. Confirm the stock balance appears under **Portfolio** (labelled Onchain), then **Withdraw** to confirm the owner exit path.

## 9. Operations and emergency

- **Pause one treasury:** the owner or the `GUARDIAN` calls `pause()` on that treasury. Owner withdrawals keep working while paused.
- **Stop all execution protocol-wide:** the Safe calls `AgentRegistry.setAdapter(<adapter>, false)`.
- **Delist a token:** the Safe calls `AgentRegistry.setSupportedAsset(<token>, false)`.
- **Disable one pair:** the Safe calls `UniswapV3Adapter.setPoolFee(USDC, <token>, 0)`.
- The protocol admin **cannot** move user funds, approve proposals or change agent limits.

## Residual risks to disclose

- **Unaudited contracts.**
- **Tokenized-stock issuer risk:** redemption, transfer restrictions, corporate actions.
- **Thin DEX liquidity.** Oracle-anchored minimum outputs make bad fills revert rather than execute, but a revert still costs gas.
- **Reference prices only update during market hours**, so execution is unavailable outside them by design.
- **Per-asset and sector limits are enforced by the server's risk engine.** Trade size, daily volume, allowlists, adapters, approvals and pause are enforced onchain.
