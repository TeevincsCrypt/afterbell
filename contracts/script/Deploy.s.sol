// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {AgentRegistry} from "../src/AgentRegistry.sol";
import {ApprovalManager} from "../src/ApprovalManager.sol";
import {StrategyRegistry} from "../src/StrategyRegistry.sol";
import {UniswapV3Adapter, IV3SwapRouter} from "../src/adapters/UniswapV3Adapter.sol";
import {TestnetToken, TestnetSwapAdapter} from "../src/testnet/TestnetAssets.sol";
import {IAgentRegistry} from "../src/interfaces/IAfterBell.sol";

/// @notice Deploys the AfterBell protocol.
///
/// Environment:
///   GUARDIAN                 optional, defaults to deployer (emergency pause authority)
///   SUPPORTED_ASSETS         comma-separated VERIFIED token addresses to allowlist (USDC + tokenized stocks
///                            confirmed against official Base resources). Required on Base mainnet and must
///                            include canonical USDC.
///   UNISWAP_V3_ROUTER        optional. Uniswap V3 SwapRouter02 address (verify against Uniswap's official
///                            Base deployments). Deploys + registers the UniswapV3Adapter execution route.
///   STOCK_POOL_FEE           optional, with UNISWAP_V3_ROUTER: fee tier (100/500/3000/10000) enabled for every
///                            USDC <> stock pair in SUPPORTED_ASSETS. Only set if those pools exist at that tier.
///   FINAL_OWNER              optional. Starts a two-step ownership transfer of the registry and adapter (e.g.
///                            to a Safe multisig). The new owner must call acceptOwnership().
///   CONFIRM_MAINNET          must be "true" to deploy on Base mainnet (8453). Real funds.
///   DEPLOY_TESTNET_MOCKS     optional bool. Base Sepolia (84532) / local (31337) only. Deploys clearly labelled
///                            test tokens + a simulation swap adapter so the full flow can be exercised.
///   TESTNET_PRICE_<SYMBOL>   optional, price of 1 test token in tUSD base units (6 decimals) for the
///                            simulation adapter, e.g. TESTNET_PRICE_NVDA=180250000.
contract Deploy is Script {
    string[4] internal SYMBOLS = ["NVDA", "MSFT", "GOOG", "AAPL"];
    address internal constant BASE_USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    uint256 internal constant BASE_MAINNET = 8453;

    function run() external {
        address deployer = msg.sender;
        address guardian = vm.envOr("GUARDIAN", deployer);
        address finalOwner = vm.envOr("FINAL_OWNER", address(0));
        address uniRouter = vm.envOr("UNISWAP_V3_ROUTER", address(0));
        uint256 stockFee = vm.envOr("STOCK_POOL_FEE", uint256(0));
        bool mocks = vm.envOr("DEPLOY_TESTNET_MOCKS", false);
        address[] memory supported = vm.envOr("SUPPORTED_ASSETS", ",", new address[](0));

        if (mocks) require(block.chainid == 84532 || block.chainid == 31337, "mocks: Base Sepolia/local only");
        if (block.chainid == BASE_MAINNET) {
            require(vm.envOr("CONFIRM_MAINNET", false), "Set CONFIRM_MAINNET=true to deploy on Base mainnet (real funds)");
            bool hasUsdc;
            for (uint256 i; i < supported.length; ++i) {
                if (supported[i] == BASE_USDC) hasUsdc = true;
                require(supported[i].code.length > 0, "SUPPORTED_ASSETS: address has no contract code");
            }
            require(hasUsdc, "SUPPORTED_ASSETS must include canonical Base USDC");
            if (uniRouter != address(0)) require(uniRouter.code.length > 0, "UNISWAP_V3_ROUTER has no contract code");
        }

        vm.startBroadcast();
        AgentRegistry registry = new AgentRegistry(deployer, guardian);
        ApprovalManager manager = new ApprovalManager(IAgentRegistry(address(registry)));
        StrategyRegistry strategies = new StrategyRegistry(IAgentRegistry(address(registry)));
        registry.setApprovalManager(address(manager));
        for (uint256 i; i < supported.length; ++i) {
            registry.setSupportedAsset(supported[i], true);
        }

        string memory json = "deployment";
        vm.serializeUint(json, "chainId", block.chainid);
        vm.serializeAddress(json, "agentRegistry", address(registry));
        vm.serializeAddress(json, "approvalManager", address(manager));
        vm.serializeAddress(json, "strategyRegistry", address(strategies));
        vm.serializeAddress(json, "treasuryImplementation", registry.treasuryImplementation());

        UniswapV3Adapter uni;
        if (uniRouter != address(0)) {
            uni = _deployUniswapAdapter(registry, uniRouter, deployer, supported, stockFee);
            vm.serializeAddress(json, "swapAdapter", address(uni));
            vm.serializeString(json, "swapAdapterKind", "uniswap-v3");
        }
        if (mocks) _deployMocks(registry, deployer, json);

        if (finalOwner != address(0)) {
            registry.transferOwnership(finalOwner);
            if (address(uni) != address(0)) uni.transferOwnership(finalOwner);
        }
        string memory out = vm.serializeBool(json, "testnetMocks", mocks);
        vm.stopBroadcast();

        string memory path = string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(out, path);
        console2.log("AgentRegistry   ", address(registry));
        console2.log("ApprovalManager ", address(manager));
        console2.log("StrategyRegistry", address(strategies));
        if (address(uni) != address(0)) console2.log("UniswapV3Adapter", address(uni));
        if (finalOwner != address(0)) console2.log("Pending owner (must acceptOwnership)", finalOwner);
        console2.log("Deployment file ", path);
    }

    function _deployUniswapAdapter(
        AgentRegistry registry,
        address router,
        address deployer,
        address[] memory supported,
        uint256 stockFee
    ) internal returns (UniswapV3Adapter uni) {
        uni = new UniswapV3Adapter(IV3SwapRouter(router), deployer);
        registry.setAdapter(address(uni), true);
        if (stockFee == 0) return uni;
        address usdc = block.chainid == BASE_MAINNET ? BASE_USDC : supported.length > 0 ? supported[0] : address(0);
        for (uint256 i; i < supported.length; ++i) {
            if (supported[i] != usdc) uni.setPoolFee(usdc, supported[i], uint24(stockFee));
        }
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
