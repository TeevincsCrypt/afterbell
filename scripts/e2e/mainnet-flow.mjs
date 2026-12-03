// E2E test of the REAL-FUNDS code path against the simulated Base mainnet from mainnet-sim.sh
// (chain id 8453, USDC stand-in at the canonical address, UniswapV3Adapter -> mock router).
// Requires: anvil (8453) on :8546, scripts/e2e/mock-hermes.mjs, and the app started with .mainnet-sim.env.
import fs from "node:fs";
import { createPublicClient, createWalletClient, http, parseUnits, formatUnits, erc20Abi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { createSiweMessage } from "viem/siwe";

const BASE_URL = process.argv[2] ?? "http://localhost:3100";
const RPC = "http://127.0.0.1:8546";
const env = Object.fromEntries(fs.readFileSync("scripts/e2e/.mainnet-sim.env", "utf8").trim().split("\n").map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^'|'$/g, "")]; }));
const dep = JSON.parse(env.NEXT_PUBLIC_AFTERBELL_DEPLOYMENT_8453);
const stocks = Object.fromEntries(Object.entries(JSON.parse(env.TOKENIZED_STOCKS_JSON)).map(([s, m]) => [s, m["8453"]]));
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const art = (f, n) => JSON.parse(fs.readFileSync(`contracts/out/${f}/${n}.json`, "utf8")).abi;
const registryAbi = art("AgentRegistry.sol", "AgentRegistry");
const managerAbi = art("ApprovalManager.sol", "ApprovalManager");
const treasuryAbi = art("AgentTreasury.sol", "AgentTreasury");
const tokenAbi = art("TestnetAssets.sol", "TestnetToken");
const routerAbi = art("UniswapV3Adapter.t.sol", "MockV3Router");

const chain = { ...base, rpcUrls: { default: { http: [RPC] } } };
const ADMIN = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const OWNER = privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a");
const pub = createPublicClient({ chain, transport: http(RPC) });
const owner = createWalletClient({ account: OWNER, chain, transport: http(RPC) });
const admin = createWalletClient({ account: ADMIN, chain, transport: http(RPC) });

let cookies = {};
async function api(path, body, method) {
  const res = await fetch(BASE_URL + path, { method: method ?? (body ? "POST" : "GET"), headers: { "content-type": "application/json", cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") }, body: body ? JSON.stringify(body) : undefined });
  for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const [k, ...v] = kv.split("="); cookies[k] = v.join("="); }
  const json = await res.json();
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${JSON.stringify(json)}`);
  return json;
}
const send = async (w, args) => { const hash = await w.writeContract(args); const r = await pub.waitForTransactionReceipt({ hash }); if (r.status !== "success") throw new Error(`reverted ${args.functionName}`); return hash; };
const step = (s) => console.log(`\n▶ ${s}`);
const assert = (c, m) => { if (!c) throw new Error(`ASSERTION FAILED: ${m}`); console.log(`  ✓ ${m}`); };

await pub.request({ method: "evm_increaseTime", params: [86_401] });
await pub.request({ method: "evm_mine", params: [] });

step("Sign in on chain 8453 and create an agent");
const { nonce } = await api("/api/auth/nonce", {});
const msg = createSiweMessage({ domain: new URL(BASE_URL).host, address: OWNER.address, statement: "Sign in to AfterBell.", uri: BASE_URL, version: "1", chainId: 8453, nonce, issuedAt: new Date() });
await api("/api/auth/verify", { message: msg, signature: await OWNER.signMessage({ message: msg }) });
const { agent } = await api("/api/agents", {
  name: "Mainnet Sim Agent", avatar: "cpu", description: "", objective: "Exercise the real-funds execution path.",
  mandate: { type: "ai_semis", universe: ["NVDA", "MSFT", "GOOG", "AAPL"], notes: "" },
  treasury: { chainId: 8453, initialFundingUsd: 1000, targetAllocations: { NVDA: 30, MSFT: 25, GOOG: 25, AAPL: 20 } },
  risk: { maxAssetAllocationPct: 35, maxSectorExposurePct: 40, maxDrawdownPct: 15, maxTradeUsd: 400, maxDailyUsd: 2000, maxDataAgeHours: 24, driftThresholdPct: 5, autoPropose: true, requireHumanApproval: true },
});
assert(agent.treasury.chainId === 8453, "agent targets Base (8453)");

step("Deploy treasury with canonical USDC + verified stock tokens");
const limits = { maxTradeAmount: parseUnits("400", 6), maxDailyVolume: parseUnits("2000", 6), maxAssetAllocationBps: 3500, maxSectorExposureBps: 4000, maxDrawdownBps: 1500, maxDataAgeSeconds: 86400 };
const h = await send(owner, { address: dep.agentRegistry, abi: registryAbi, functionName: "createAgent", args: [agent.mandateHash, `afterbell://agents/${agent.id}`, USDC, Object.values(stocks), limits] });
const { agent: deployed } = await api(`/api/agents/${agent.id}/onchain`, { txHash: h, chainId: 8453 });
const treasury = deployed.treasury.onchain.treasuryAddress;
assert(deployed.treasury.onchain.status === "confirmed", `treasury ${treasury}`);

step("Fund with 1,000 USDC");
await send(owner, { address: USDC, abi: tokenAbi, functionName: "faucet" });
await send(owner, { address: USDC, abi: erc20Abi, functionName: "approve", args: [treasury, parseUnits("1000", 6)] });
const dh = await send(owner, { address: treasury, abi: treasuryAbi, functionName: "deposit", args: [USDC, parseUnits("1000", 6)] });
await api(`/api/agents/${agent.id}/transactions`, { kind: "deposit", hash: dh });
let detail = await api(`/api/agents/${agent.id}`);
assert(detail.portfolio.cashUsd === 1000 && detail.portfolio.cashOrigin === "onchain", "server reads 1,000 USDC onchain");

step("Proposal + mainnet route with oracle-anchored minimum outputs");
const rb = await api(`/api/agents/${agent.id}/rebalance`, {});
assert(rb.proposal?.status === "pending", rb.proposal?.title ?? rb.message);
const pd = await api(`/api/proposals/${rb.proposal.id}`);
assert(pd.route.available && pd.route.isTestnet === false && /REAL FUNDS/.test(pd.route.reason), `route: ${pd.route.routeName}`);
const prices = { NVDA: 180, MSFT: 500, GOOG: 250, AAPL: 230 };
for (const t of rb.proposal.trades) {
  const a = pd.route.actions.find((x) => x.tokenOut.toLowerCase() === stocks[t.symbol].toLowerCase());
  const expected = (Number(a.amountIn) / 1e6 / prices[t.symbol]) * 0.99;
  assert(Math.abs(Number(a.minAmountOut) / 1e18 - expected) < 1e-9, `${t.symbol}: minOut = ${(Number(a.minAmountOut) / 1e18).toFixed(6)} (reference $${prices[t.symbol]} − 1%)`);
}

step("Manipulated pool (fills 3% worse than reference) -> execution reverts, funds untouched");
const nv = stocks.NVDA;
await send(admin, { address: env.MOCK_ROUTER, abi: routerAbi, functionName: "setRate", args: [USDC, nv, (10n ** 30n / 180n) * 97n / 100n] });
const d1 = await api(`/api/proposals/${rb.proposal.id}/decision`, { action: "approve", signature: await OWNER.signMessage({ message: pd.messages.approve }) });
const acts = d1.proposal.execution.actions.map((a) => ({ ...a, amountIn: BigInt(a.amountIn), minAmountOut: BigInt(a.minAmountOut) }));
const pa = await send(owner, { address: dep.approvalManager, abi: managerAbi, functionName: "proposeAndApprove", args: [BigInt(deployed.treasury.onchain.agentId), acts, d1.proposal.reportHash, d1.proposal.nonce, (await pub.getBlock()).timestamp + 86_400n] });
const afterPa = await api(`/api/proposals/${rb.proposal.id}/tx`, { kind: "propose_and_approve", hash: pa });
const pid = BigInt(afterPa.proposal.execution.onchainProposalId);
let reverted = false;
try { await pub.simulateContract({ account: OWNER, address: dep.approvalManager, abi: managerAbi, functionName: "execute", args: [pid, acts] }); } catch (e) { reverted = /Too little received/.test(e.message); }
assert(reverted, "swap below the oracle-anchored minimum reverts ('Too little received')");
const usdcBal = await pub.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [treasury] });
assert(formatUnits(usdcBal, 6) === "1000", "treasury still holds 1,000 USDC");

step("Fair pool -> execute succeeds");
await send(admin, { address: env.MOCK_ROUTER, abi: routerAbi, functionName: "setRate", args: [USDC, nv, 10n ** 30n / 180n] });
const ex = await send(owner, { address: dep.approvalManager, abi: managerAbi, functionName: "execute", args: [pid, acts] });
const afterEx = await api(`/api/proposals/${rb.proposal.id}/tx`, { kind: "execute", hash: ex });
assert(afterEx.proposal.status === "executed", "executed onchain via UniswapV3Adapter");
detail = await api(`/api/agents/${agent.id}`);
for (const p of detail.portfolio.positions) console.log(`   ${p.symbol.padEnd(5)} qty ${p.quantity.toFixed(6).padStart(10)} weight ${String(p.weightPct).padStart(6)}%  (${p.balanceOrigin})`);
assert(detail.portfolio.positions.filter((p) => p.quantity > 0).length === rb.proposal.trades.length, "purchased positions held onchain");
assert(detail.chain.dailyRemainingUsd <= 2000, `onchain daily remaining: $${detail.chain.dailyRemainingUsd}`);

step("Owner can withdraw");
const nvBefore = await pub.readContract({ address: nv, abi: erc20Abi, functionName: "balanceOf", args: [OWNER.address] });
const wd = await send(owner, { address: treasury, abi: treasuryAbi, functionName: "withdraw", args: [nv, parseUnits("0.1", 18)] });
await api(`/api/agents/${agent.id}/transactions`, { kind: "withdraw", hash: wd });
const nvAfter = await pub.readContract({ address: nv, abi: erc20Abi, functionName: "balanceOf", args: [OWNER.address] });
assert(nvAfter - nvBefore === parseUnits("0.1", 18), "0.1 NVDA token withdrawn to the owner wallet and recorded");
console.log("\nMAINNET-SIM E2E PASSED");
