// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AgentRegistry} from "../src/AgentRegistry.sol";
import {AgentTreasury} from "../src/AgentTreasury.sol";
import {ApprovalManager} from "../src/ApprovalManager.sol";
import {StrategyRegistry} from "../src/StrategyRegistry.sol";
import {TestnetToken, TestnetSwapAdapter} from "../src/testnet/TestnetAssets.sol";
import {RiskLimits, Action, IAgentRegistry, ISwapAdapter} from "../src/interfaces/IAfterBell.sol";

/// @dev ERC-20 that takes a 1% fee on transfer, to prove balance-delta accounting.
contract FeeToken is ERC20 {
    constructor() ERC20("Fee", "FEE") {}

    function mint(address to, uint256 a) external {
        _mint(to, a);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 fee = value / 100;
            super._update(from, address(0xdead), fee);
            value -= fee;
        }
        super._update(from, to, value);
    }
}

/// @dev Adapter that tries to pull more than approved / re-enter the treasury.
contract EvilAdapter is ISwapAdapter {
    address public treasury;
    bool public reenter;

    function configure(address t, bool r) external {
        treasury = t;
        reenter = r;
    }

    function swap(address tokenIn, address, uint256 amountIn, uint256, address) external returns (uint256) {
        if (reenter) {
            Action[] memory a = new Action[](0);
            AgentTreasury(treasury).executeActions(1, a);
        }
        ERC20(tokenIn).transferFrom(msg.sender, address(this), amountIn);
        return 0; // pays nothing -> must trip slippage check
    }
}

abstract contract AfterBellBase is Test {
    AgentRegistry internal registry;
    ApprovalManager internal manager;
    StrategyRegistry internal strategies;
    TestnetToken internal usd;
    TestnetToken internal nvda;
    TestnetToken internal msft;
    TestnetSwapAdapter internal adapter;

    address internal admin = makeAddr("admin");
    address internal guardian = makeAddr("guardian");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal proposerKey = makeAddr("proposer");

    uint256 internal constant USD = 1e6;

    function setUp() public virtual {
        vm.warp(1_750_000_000);
        registry = new AgentRegistry(admin, guardian);
        manager = new ApprovalManager(IAgentRegistry(address(registry)));
        strategies = new StrategyRegistry(IAgentRegistry(address(registry)));

        usd = new TestnetToken("AfterBell Testnet USD", "tUSD", 6, 10_000 * USD, admin);
        nvda = new TestnetToken("AfterBell Testnet NVDA (not a real stock)", "tNVDA", 18, 0, admin);
        msft = new TestnetToken("AfterBell Testnet MSFT (not a real stock)", "tMSFT", 18, 0, admin);
        adapter = new TestnetSwapAdapter(address(usd), admin);

        vm.startPrank(admin);
        registry.setApprovalManager(address(manager));
        registry.setSupportedAsset(address(usd), true);
        registry.setSupportedAsset(address(nvda), true);
        registry.setSupportedAsset(address(msft), true);
        registry.setAdapter(address(adapter), true);
        for (uint256 i; i < 3; ++i) {
            TestnetToken t = i == 0 ? usd : i == 1 ? nvda : msft;
            t.setMinter(address(adapter), true);
        }
        adapter.setPrice(address(nvda), 100 * USD);
        adapter.setPrice(address(msft), 400 * USD);
        usd.mint(alice, 1_000_000 * USD);
        usd.mint(bob, 1_000_000 * USD);
        vm.stopPrank();
    }

    function _limits() internal pure returns (RiskLimits memory) {
        return RiskLimits({
            maxTradeAmount: 5_000 * USD,
            maxDailyVolume: 8_000 * USD,
            maxAssetAllocationBps: 4000,
            maxSectorExposureBps: 6000,
            maxDrawdownBps: 1500,
            maxDataAgeSeconds: 3 days
        });
    }

    function _assets() internal view returns (address[] memory a) {
        a = new address[](2);
        a[0] = address(nvda);
        a[1] = address(msft);
    }

    function _createAgent(address who) internal returns (uint256 id, AgentTreasury t) {
        vm.prank(who);
        address treasury;
        (id, treasury) = registry.createAgent(keccak256("mandate"), "ipfs://mandate", address(usd), _assets(), _limits());
        t = AgentTreasury(treasury);
    }

    function _fund(address who, AgentTreasury t, uint256 amount) internal {
        vm.startPrank(who);
        usd.approve(address(t), amount);
        t.deposit(address(usd), amount);
        vm.stopPrank();
    }

    function _buy(address token, uint256 usdAmount) internal view returns (Action[] memory a) {
        a = new Action[](1);
        a[0] = Action({
            adapter: address(adapter),
            tokenIn: address(usd),
            tokenOut: token,
            amountIn: usdAmount,
            minAmountOut: adapter.quote(address(usd), token, usdAmount) * 99 / 100
        });
    }

    function _sell(address token, uint256 tokenAmount) internal view returns (Action[] memory a) {
        a = new Action[](1);
        a[0] = Action({
            adapter: address(adapter),
            tokenIn: token,
            tokenOut: address(usd),
            amountIn: tokenAmount,
            minAmountOut: adapter.quote(token, address(usd), tokenAmount) * 99 / 100
        });
    }
}
