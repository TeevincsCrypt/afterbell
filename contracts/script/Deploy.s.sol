// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {AgentRegistry} from "../src/AgentRegistry.sol";
import {ApprovalManager} from "../src/ApprovalManager.sol";
import {StrategyRegistry} from "../src/StrategyRegistry.sol";
import {TestnetToken, TestnetSwapAdapter} from "../src/testnet/TestnetAssets.sol";
import {IAgentRegistry} from "../src/interfaces/IAfterBell.sol";

/// @notice Deploys the AfterBell protocol.
///
/// Environment:
///   GUARDIAN                 optional, defaults to deployer (emergency pause authority)
///   SUPPORTED_ASSETS         optional, comma-separated VERIFIED token addresses to allowlist (e.g. USDC and
///                            tokenized-stock contracts confirmed against official Base resources)
///   DEPLOY_TESTNET_MOCKS     optional bool. Base Sepolia (84532) / local (31337) only. Deploys clearly labelled
///                            test tokens + a simulation swap adapter so the full flow can be exercised.
///   TESTNET_PRICE_<SYMBOL>   optional, price of 1 test token in tUSD base units (6 decimals) for the
///                            simulation adapter, e.g. TESTNET_PRICE_NVDA=180250000. Sync these from real
///                            reference prices; unset prices make swaps for that token revert.
contract Deploy is Script {
    string[4] internal SYMBOLS = ["NVDA", "MSFT", "GOOG", "AAPL"];

    function run() external {
        address deployer = msg.sender;
        address guardian = vm.envOr("GUARDIAN", deployer);
        bool mocks = vm.envOr("DEPLOY_TESTNET_MOCKS", false);
        if (mocks) require(block.chainid == 84532 || block.chainid == 31337, "mocks: Base Sepolia/local only");

        vm.startBroadcast();
        AgentRegistry registry = new AgentRegistry(deployer, guardian);
        ApprovalManager manager = new ApprovalManager(IAgentRegistry(address(registry)));
        StrategyRegistry strategies = new StrategyRegistry(IAgentRegistry(address(registry)));
        registry.setApprovalManager(address(manager));

        address[] memory supported = vm.envOr("SUPPORTED_ASSETS", ",", new address[](0));
        for (uint256 i; i < supported.length; ++i) {
            registry.setSupportedAsset(supported[i], true);
        }

        string memory json = "deployment";
        vm.serializeUint(json, "chainId", block.chainid);
        vm.serializeAddress(json, "agentRegistry", address(registry));
        vm.serializeAddress(json, "approvalManager", address(manager));
        vm.serializeAddress(json, "strategyRegistry", address(strategies));
        vm.serializeAddress(json, "treasuryImplementation", registry.treasuryImplementation());

        if (mocks) _deployMocks(registry, deployer, json);
        string memory out = vm.serializeBool(json, "testnetMocks", mocks);
        vm.stopBroadcast();

        string memory path = string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(out, path);
        console2.log("AgentRegistry   ", address(registry));
        console2.log("ApprovalManager ", address(manager));
        console2.log("StrategyRegistry", address(strategies));
        console2.log("Deployment file ", path);
    }

    function _deployMocks(AgentRegistry registry, address deployer, string memory json) internal {
        TestnetToken usd = new TestnetToken("AfterBell Testnet USD (no value)", "tUSD", 6, 25_000e6, deployer);
        TestnetSwapAdapter adapter = new TestnetSwapAdapter(address(usd), deployer);
        usd.setMinter(address(adapter), true);
        registry.setSupportedAsset(address(usd), true);
        registry.setAdapter(address(adapter), true);
        vm.serializeAddress(json, "testnetUSD", address(usd));
        vm.serializeAddress(json, "testnetSwapAdapter", address(adapter));
        string memory tokensOut;
        for (uint256 i; i < SYMBOLS.length; ++i) {
            tokensOut = _deployStock(registry, adapter, deployer, SYMBOLS[i]);
        }
        vm.serializeString(json, "testnetStocks", tokensOut);
    }

    function _deployStock(AgentRegistry registry, TestnetSwapAdapter adapter, address deployer, string memory sym)
        internal
        returns (string memory)
    {
        TestnetToken t = new TestnetToken(
            string.concat("AfterBell Testnet ", sym, " (not a real stock)"), string.concat("t", sym), 18, 0, deployer
        );
        t.setMinter(address(adapter), true);
        registry.setSupportedAsset(address(t), true);
        uint256 price = vm.envOr(string.concat("TESTNET_PRICE_", sym), uint256(0));
        if (price > 0) adapter.setPrice(address(t), price);
        return vm.serializeAddress("tokens", sym, address(t));
    }
}
