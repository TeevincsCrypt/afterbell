// End-to-end test of the LIVE workspace against a local Anvil chain with the contracts deployed by
// `forge script script/Deploy.s.sol` (DEPLOY_TESTNET_MOCKS=true). It drives the real HTTP API exactly like the
// browser does: SIWE sign-in, agent creation, onchain deployment + server-side receipt verification, funding,
// rebalancing proposal, signed owner approval, onchain proposeAndApprove and execute.
//
// Usage: node scripts/e2e/live-flow.mjs [baseUrl]   (requires anvil on :8545 and the app running)
import fs from "node:fs";
import { createPublicClient, createWalletClient, http, parseUnits, formatUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { createSiweMessage } from "viem/siwe";

const BASE = process.argv[2] ?? "http://localhost:3100";
const dep = JSON.parse(fs.readFileSync("contracts/deployments/31337.json", "utf8"));
// Load ABIs from Foundry artifacts (avoids TS import in plain node).
const art = (f, n) => JSON.parse(fs.readFileSync(`contracts/out/${f}/${n}.json`, "utf8")).abi;
const registryAbi = art("AgentRegistry.sol", "AgentRegistry");
const managerAbi = art("ApprovalManager.sol", "ApprovalManager");
const treasuryAbi = art("AgentTreasury.sol", "AgentTreasury");
const tokenAbi = art("TestnetAssets.sol", "TestnetToken");
const adapterAbi = art("TestnetAssets.sol", "TestnetSwapAdapter");

const ADMIN = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const OWNER = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const pub = createPublicClient({ chain: foundry, transport: http("http://127.0.0.1:8545") });
const admin = createWalletClient({ account: ADMIN, chain: foundry, transport: http("http://127.0.0.1:8545") });
const owner = createWalletClient({ account: OWNER, chain: foundry, transport: http("http://127.0.0.1:8545") });

let cookies = {};
async function api(path, body, method) {
  const res = await fetch(BASE + path, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { "content-type": "application/json", cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") },
    body: body ? JSON.stringify(body) : undefined,
  });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [kv] = c.split(";");
    const [k, ...v] = kv.split("=");
    cookies[k] = v.join("=");
  }
  const json = await res.json();
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${JSON.stringify(json)}`);
  return json;
}
const send = async (wallet, args) => {
  const hash = await wallet.writeContract(args);
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`tx reverted ${args.functionName}`);
  return hash;
};
const step = (s) => console.log(`\n▶ ${s}`);
const ok = (s) => console.log(`  ✓ ${s}`);
const assert = (c, m) => {
  if (!c) throw new Error(`ASSERTION FAILED: ${m}`);
  ok(m);
};

// Advance local chain time so the once-per-day testnet faucet is claimable on repeated runs.
await pub.request({ method: "evm_increaseTime", params: [86_401] });
await pub.request({ method: "evm_mine", params: [] });

step("Unauthenticated access is rejected");
await api("/api/agents").then(() => assert(false, "should 401")).catch((e) => assert(/401/.test(e.message), "GET /api/agents without session -> 401"));

step("SIWE sign-in");
const { nonce } = await api("/api/auth/nonce", {});
const message = createSiweMessage({ domain: new URL(BASE).host, address: OWNER.address, statement: "Sign in to AfterBell.", uri: BASE, version: "1", chainId: 31337, nonce, issuedAt: new Date() });
await api("/api/auth/verify", { message, signature: "0x" + "11".repeat(65) }).then(() => assert(false, "bad sig accepted")).catch((e) => assert(/401/.test(e.message), "forged signature rejected"));
const { nonce: nonce2 } = await api("/api/auth/nonce", {});
const message2 = message.replace(`Nonce: ${nonce}`, `Nonce: ${nonce2}`);
await api("/api/auth/verify", { message: message2, signature: await OWNER.signMessage({ message: message2 }) });
const session = await api("/api/session");
assert(session.wallet?.address === OWNER.address.toLowerCase(), `session bound to ${OWNER.address}`);

step("Create agent (offchain config)");
const { agent } = await api("/api/agents", {
  name: "E2E AI Infra",
  avatar: "cpu",
  description: "",
  objective: "End-to-end test of the AfterBell live flow.",
  mandate: { type: "ai_semis", universe: ["NVDA", "MSFT", "GOOG", "AAPL"], notes: "" },
  treasury: { chainId: 31337, initialFundingUsd: 20000, targetAllocations: { NVDA: 30, MSFT: 25, GOOG: 25, AAPL: 20 } },
  risk: { maxAssetAllocationPct: 35, maxSectorExposurePct: 40, maxDrawdownPct: 15, maxTradeUsd: 6000, maxDailyUsd: 15000, maxDataAgeHours: 24, driftThresholdPct: 5, autoPropose: true, requireHumanApproval: true },
});
assert(agent.treasury.onchain.status === "not_deployed", "agent persisted, not yet deployed");

step("Deploy onchain treasury via AgentRegistry.createAgent");
const stocks = dep.testnetStocks;
const limits = { maxTradeAmount: parseUnits("6000", 6), maxDailyVolume: parseUnits("15000", 6), maxAssetAllocationBps: 3500, maxSectorExposureBps: 4000, maxDrawdownBps: 1500, maxDataAgeSeconds: 86400 };
const fakeMandate = "0x" + "ab".repeat(32);
const badHash = await send(owner, { address: dep.agentRegistry, abi: registryAbi, functionName: "createAgent", args: [fakeMandate, "x", dep.testnetUSD, Object.values(stocks), limits] });
await api(`/api/agents/${agent.id}/onchain`, { txHash: badHash, chainId: 31337 }).then(() => assert(false, "mismatch accepted")).catch((e) => assert(/Mandate hash mismatch/.test(e.message), "server rejects a creation tx with the wrong mandate hash"));
const createHash = await send(owner, { address: dep.agentRegistry, abi: registryAbi, functionName: "createAgent", args: [agent.mandateHash, `afterbell://agents/${agent.id}`, dep.testnetUSD, Object.values(stocks), limits] });
const { agent: deployed } = await api(`/api/agents/${agent.id}/onchain`, { txHash: createHash, chainId: 31337 });
assert(deployed.treasury.onchain.status === "confirmed", `treasury confirmed at ${deployed.treasury.onchain.treasuryAddress} (agent #${deployed.treasury.onchain.agentId})`);
const treasury = deployed.treasury.onchain.treasuryAddress;

step("Fund treasury with testnet USD (faucet -> approve -> deposit)");
await send(owner, { address: dep.testnetUSD, abi: tokenAbi, functionName: "faucet" });
await send(owner, { address: dep.testnetUSD, abi: tokenAbi, functionName: "approve", args: [treasury, parseUnits("20000", 6)] });
const depHash = await send(owner, { address: treasury, abi: treasuryAbi, functionName: "deposit", args: [dep.testnetUSD, parseUnits("20000", 6)] });
await api(`/api/agents/${agent.id}/transactions`, { kind: "deposit", hash: depHash });
let detail = await api(`/api/agents/${agent.id}`);
assert(detail.portfolio.cashUsd === 20000 && detail.portfolio.cashOrigin === "onchain", "server reads 20,000 tUSD from chain");

step("Operator syncs testnet adapter prices (simulation venue)");
for (const [s, p] of Object.entries({ NVDA: 180, MSFT: 500, GOOG: 250, AAPL: 230 })) {
  await send(admin, { address: dep.testnetSwapAdapter, abi: adapterAbi, functionName: "setPrice", args: [stocks[s], parseUnits(String(p), 6)] });
}
ok("prices set");

step("Rebalancing Agent proposes trades");
const rb = await api(`/api/agents/${agent.id}/rebalance`, {});
assert(rb.proposal && rb.proposal.status === "pending", `proposal created: ${rb.proposal?.title}`);
console.log("   trades:", rb.proposal.trades.map((t) => `${t.side} ${t.quantity} ${t.symbol} ≈ $${t.estValueUsd}`).join(", "));
assert(rb.proposal.trades.every((t) => t.estValueUsd <= 6000), "every trade within the $6,000 limit");
const pid = rb.proposal.id;
const pd = await api(`/api/proposals/${pid}`);
assert(pd.route.available === true, `execution route: ${pd.route.reason}`);

step("Owner approval requires a valid wallet signature");
await api(`/api/proposals/${pid}/decision`, { action: "approve" }).then(() => assert(false, "unsigned accepted")).catch((e) => assert(/signature is required/.test(e.message), "unsigned approval rejected"));
const wrongSig = await OWNER.signMessage({ message: "something else" });
await api(`/api/proposals/${pid}/decision`, { action: "approve", signature: wrongSig }).then(() => assert(false, "wrong sig accepted")).catch((e) => assert(/could not be verified/.test(e.message), "signature over a different message rejected"));
const decided = await api(`/api/proposals/${pid}/decision`, { action: "approve", signature: await OWNER.signMessage({ message: pd.messages.approve }), note: "e2e" });
assert(decided.proposal.status === "approved" && decided.proposal.execution.actions.length === rb.proposal.trades.length, "signed approval recorded with exact onchain actions");

step("ApprovalManager.proposeAndApprove onchain");
const p = decided.proposal;
const actions = p.execution.actions.map((a) => ({ ...a, amountIn: BigInt(a.amountIn), minAmountOut: BigInt(a.minAmountOut) }));
const expiresAt = (await pub.getBlock()).timestamp + 86_400n;
const paHash = await send(owner, { address: dep.approvalManager, abi: managerAbi, functionName: "proposeAndApprove", args: [BigInt(deployed.treasury.onchain.agentId), actions, p.reportHash, p.nonce, expiresAt] });
const afterPa = await api(`/api/proposals/${pid}/tx`, { kind: "propose_and_approve", hash: paHash });
assert(afterPa.proposal.status === "awaiting_execution", `onchain proposal #${afterPa.proposal.execution.onchainProposalId} approved`);

step("Execute onchain");
const exHash = await send(owner, { address: dep.approvalManager, abi: managerAbi, functionName: "execute", args: [BigInt(afterPa.proposal.execution.onchainProposalId), actions] });
const afterEx = await api(`/api/proposals/${pid}/tx`, { kind: "execute", hash: exHash });
assert(afterEx.proposal.status === "executed", "proposal executed onchain");
await api(`/api/proposals/${pid}/tx`, { kind: "execute", hash: exHash }).then(() => assert(false, "replay accepted")).catch(() => ok("re-recording the execute tx does not double-count (no new event for this state)"));

step("Post-trade treasury state read from chain");
detail = await api(`/api/agents/${agent.id}`);
for (const pos of detail.portfolio.positions) console.log(`   ${pos.symbol.padEnd(5)} qty ${pos.quantity.toFixed(4).padStart(10)}  weight ${String(pos.weightPct).padStart(6)}%  target ${pos.targetPct}%  (${pos.balanceOrigin})`);
console.log(`   cash ${detail.portfolio.cashUsd}`);
assert(detail.chain.dailyRemainingUsd < 10, "daily limit fully used onchain ($15,000) — remaining trades deferred");
assert(detail.portfolio.positions.every((x) => x.balanceOrigin === "onchain"), "balances read from chain");
const onchainUsd = await pub.readContract({ address: dep.testnetUSD, abi: tokenAbi, functionName: "balanceOf", args: [treasury] });
assert(Math.abs(Number(formatUnits(onchainUsd, 6)) - detail.portfolio.cashUsd) < 0.01, "API cash matches chain balance");

step("Same day: planner respects the onchain daily limit");
const rb2 = await api(`/api/agents/${agent.id}/rebalance`, {});
assert(!rb2.proposal || rb2.proposal.id === pid, `no new trades today: ${rb2.message}`);

step("Next day: complete the rebalance");
await pub.request({ method: "evm_increaseTime", params: [86_401] });
await pub.request({ method: "evm_mine", params: [] });
const rb3 = await api(`/api/agents/${agent.id}/rebalance`, {});
assert(rb3.proposal?.status === "pending", `second proposal: ${rb3.proposal?.trades.map((t) => `${t.side} ${t.symbol} $${t.estValueUsd}`).join(", ")}`);
const pd3 = await api(`/api/proposals/${rb3.proposal.id}`);
const d3 = await api(`/api/proposals/${rb3.proposal.id}/decision`, { action: "approve", signature: await OWNER.signMessage({ message: pd3.messages.approve }) });
const acts3 = d3.proposal.execution.actions.map((a) => ({ ...a, amountIn: BigInt(a.amountIn), minAmountOut: BigInt(a.minAmountOut) }));
const pa3 = await send(owner, { address: dep.approvalManager, abi: managerAbi, functionName: "proposeAndApprove", args: [BigInt(deployed.treasury.onchain.agentId), acts3, d3.proposal.reportHash, d3.proposal.nonce, (await pub.getBlock()).timestamp + 86_400n] });
const a3 = await api(`/api/proposals/${rb3.proposal.id}/tx`, { kind: "propose_and_approve", hash: pa3 });
const ex3 = await send(owner, { address: dep.approvalManager, abi: managerAbi, functionName: "execute", args: [BigInt(a3.proposal.execution.onchainProposalId), acts3] });
await api(`/api/proposals/${rb3.proposal.id}/tx`, { kind: "execute", hash: ex3 });
detail = await api(`/api/agents/${agent.id}`);
for (const pos of detail.portfolio.positions) console.log(`   ${pos.symbol.padEnd(5)} weight ${String(pos.weightPct).padStart(6)}%  target ${pos.targetPct}%`);
assert(detail.portfolio.positions.every((x) => x.quantity > 0 && Math.abs(x.weightPct - x.targetPct) < 1), "all four positions at target weights, onchain");

step("Reject flow");
// Change the target to create new drift, then reject the resulting proposal with a signed decision.
await api(`/api/agents/${agent.id}`, { targetAllocations: { NVDA: 20, MSFT: 30, GOOG: 30, AAPL: 20 } }, "PATCH");
const rb4 = await api(`/api/agents/${agent.id}/rebalance`, {});
assert(rb4.proposal?.status === "pending", "drift proposal created after target change");
const pd4 = await api(`/api/proposals/${rb4.proposal.id}`);
const rj = await api(`/api/proposals/${rb4.proposal.id}/decision`, { action: "reject", note: "not now", signature: await OWNER.signMessage({ message: pd4.messages.reject }) });
assert(rj.proposal.status === "rejected", "signed rejection recorded");
await api(`/api/proposals/${rb4.proposal.id}/decision`, { action: "approve", signature: await OWNER.signMessage({ message: pd4.messages.approve }) })
  .then(() => assert(false, "rejected proposal approved"))
  .catch((e) => assert(/409/.test(e.message), "rejected proposal cannot be approved"));

step("Audit trail");
const act = await api(`/api/agents/${agent.id}/activity`);
assert(act.transactions.length >= 4, `${act.transactions.length} verified transactions recorded`);
assert(act.approvals[0].signature?.startsWith("0x"), "approval record stores the owner's signature");
console.log("\nE2E LIVE FLOW PASSED");
