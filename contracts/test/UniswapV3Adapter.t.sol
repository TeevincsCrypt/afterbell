// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AfterBellBase} from "./Base.t.sol";
import {AgentTreasury} from "../src/AgentTreasury.sol";
import {UniswapV3Adapter, IV3SwapRouter} from "../src/adapters/UniswapV3Adapter.sol";
import {TestnetToken} from "../src/testnet/TestnetAssets.sol";
import {Action} from "../src/interfaces/IAfterBell.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @dev Minimal stand-in for SwapRouter02: pulls tokenIn from the caller and mints tokenOut at a fixed rate
///      (1e18 = 1:1 in base units), enforcing amountOutMinimum like the real router ("Too little received").
contract MockV3Router is IV3SwapRouter {
    mapping(address => mapping(address => uint256)) public rate; // tokenIn => tokenOut => out per 1e18 in
    uint24 public lastFee;

    function setRate(address a, address b, uint256 r) external {
        rate[a][b] = r;
    }

    function exactInputSingle(ExactInputSingleParams calldata p) external payable returns (uint256 out) {
        IERC20(p.tokenIn).transferFrom(msg.sender, address(this), p.amountIn);
        out = p.amountIn * rate[p.tokenIn][p.tokenOut] / 1e18;
        require(out >= p.amountOutMinimum, "Too little received");
        lastFee = p.fee;
        TestnetToken(p.tokenOut).mint(p.recipient, out);
    }
}

contract UniswapV3AdapterTest is AfterBellBase {
    MockV3Router internal router;
    UniswapV3Adapter internal uni;
    uint256 internal id;
    AgentTreasury internal t;

    function setUp() public override {
        super.setUp();
        router = new MockV3Router();
        uni = new UniswapV3Adapter(router, admin);
        vm.startPrank(admin);
        registry.setAdapter(address(uni), true);
        nvda.setMinter(address(router), true);
        usd.setMinter(address(router), true);
        uni.setPoolFee(address(usd), address(nvda), 3000);
        vm.stopPrank();
        // 100 USD (6 dec) per NVDA (18 dec): 1e6 base units of USD -> 1e16 NVDA units
        router.setRate(address(usd), address(nvda), 1e28);
        router.setRate(address(nvda), address(usd), 1e8);
        (id, t) = _createAgent(alice);
        _fund(alice, t, 20_000 * USD);
    }

    function _uniBuy(uint256 usdAmount, uint256 minOut) internal view returns (Action[] memory a) {
        a = new Action[](1);
        a[0] = Action(address(uni), address(usd), address(nvda), usdAmount, minOut);
    }

    function test_buyAndSellThroughTreasury() public {
        Action[] memory b = _uniBuy(1_000 * USD, 9.9e18);
        vm.startPrank(alice);
        uint256 p1 = manager.proposeAndApprove(id, b, "r", "n1", uint64(block.timestamp + 1 days));
        manager.execute(p1, b);
        assertEq(nvda.balanceOf(address(t)), 10e18);
        assertEq(router.lastFee(), 3000);

        Action[] memory s = new Action[](1);
        s[0] = Action(address(uni), address(nvda), address(usd), 5e18, 490 * USD);
        uint256 p2 = manager.proposeAndApprove(id, s, "r", "n2", uint64(block.timestamp + 1 days));
        manager.execute(p2, s);
        vm.stopPrank();
        assertEq(nvda.balanceOf(address(t)), 5e18);
        assertEq(usd.balanceOf(address(t)), 19_500 * USD);
        // adapter keeps nothing and leaves no allowance behind
        assertEq(usd.balanceOf(address(uni)), 0);
        assertEq(nvda.balanceOf(address(uni)), 0);
        assertEq(IERC20(address(usd)).allowance(address(uni), address(router)), 0);
    }

    function test_minOutEnforced() public {
        Action[] memory b = _uniBuy(1_000 * USD, 10.1e18); // asks for more than the pool gives
        vm.startPrank(alice);
        uint256 pid = manager.proposeAndApprove(id, b, "r", "n1", uint64(block.timestamp + 1 days));
        vm.expectRevert(bytes("Too little received"));
        manager.execute(pid, b);
        vm.stopPrank();
        assertEq(usd.balanceOf(address(t)), 20_000 * USD);
    }

    function test_pairMustBeEnabled() public {
        vm.prank(admin);
        uni.setPoolFee(address(usd), address(nvda), 0);
        Action[] memory b = _uniBuy(1_000 * USD, 1);
        vm.startPrank(alice);
        uint256 pid = manager.proposeAndApprove(id, b, "r", "n1", uint64(block.timestamp + 1 days));
        vm.expectRevert(abi.encodeWithSelector(UniswapV3Adapter.PairNotEnabled.selector, address(usd), address(nvda)));
        manager.execute(pid, b);
        vm.stopPrank();
    }

    function test_treasuryLimitsStillApply() public {
        Action[] memory b = _uniBuy(5_001 * USD, 1);
        vm.startPrank(alice);
        uint256 pid = manager.proposeAndApprove(id, b, "r", "n1", uint64(block.timestamp + 1 days));
        vm.expectRevert(abi.encodeWithSelector(AgentTreasury.TradeLimitExceeded.selector, 5_001 * USD, 5_000 * USD));
        manager.execute(pid, b);
        vm.stopPrank();
    }

    function test_onlyOwnerConfigures_andFeeTiersValidated() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        uni.setPoolFee(address(usd), address(msft), 500);
        vm.startPrank(admin);
        vm.expectRevert(abi.encodeWithSelector(UniswapV3Adapter.InvalidFee.selector, uint24(2500)));
        uni.setPoolFee(address(usd), address(msft), 2500);
        uni.setPoolFee(address(msft), address(usd), 500); // order-independent key
        vm.stopPrank();
        assertEq(uni.poolFee(address(usd), address(msft)), 500);
    }

    function test_rescueOnlyOwner() public {
        vm.prank(admin);
        usd.mint(address(uni), 5 * USD);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        uni.rescue(address(usd), alice, 5 * USD);
        vm.prank(admin);
        uni.rescue(address(usd), admin, 5 * USD);
        assertEq(usd.balanceOf(address(uni)), 0);
    }
}
