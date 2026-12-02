// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AfterBellBase, FeeToken, EvilAdapter} from "./Base.t.sol";
import {AgentRegistry} from "../src/AgentRegistry.sol";
import {AgentTreasury} from "../src/AgentTreasury.sol";
import {ApprovalManager} from "../src/ApprovalManager.sol";
import {StrategyRegistry} from "../src/StrategyRegistry.sol";
import {RiskLimits, Action, AgentStatus} from "../src/interfaces/IAfterBell.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";

contract RegistryAndTreasuryCreationTest is AfterBellBase {
    function test_createAgent_deploysTreasuryOwnedByCaller() public {
        (uint256 id, AgentTreasury t) = _createAgent(alice);
        assertEq(id, 1);
        assertEq(registry.agentOwner(id), alice);
        assertEq(registry.agentTreasury(id), address(t));
        assertEq(uint8(registry.agentStatus(id)), uint8(AgentStatus.Active));
        assertEq(t.owner(), alice);
        assertEq(t.agentId(), id);
        assertEq(t.approvalManager(), address(manager));
        assertEq(t.denominationAsset(), address(usd));
        assertTrue(t.isAllowedAsset(address(usd)));
        assertTrue(t.isAllowedAsset(address(nvda)));
        assertEq(registry.agentsOf(alice).length, 1);
        assertEq(registry.getAgent(id).mandateHash, keccak256("mandate"));
    }

    function test_eachAgentGetsSeparateTreasury() public {
        (, AgentTreasury a) = _createAgent(alice);
        (, AgentTreasury b) = _createAgent(alice);
        (, AgentTreasury c) = _createAgent(bob);
        assertTrue(address(a) != address(b) && address(b) != address(c));
        assertEq(c.owner(), bob);
    }

    function test_createAgent_revertsForUnsupportedAsset() public {
        address[] memory assets = new address[](1);
        assets[0] = makeAddr("unverifiedStockToken");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AgentTreasury.AssetNotSupported.selector, assets[0]));
        registry.createAgent(keccak256("m"), "", address(usd), assets, _limits());
    }

    function test_createAgent_revertsOnEmptyMandate() public {
        vm.prank(alice);
        vm.expectRevert(AgentRegistry.EmptyMandate.selector);
        registry.createAgent(bytes32(0), "", address(usd), _assets(), _limits());
    }

    function test_createAgent_revertsOnInvalidLimits() public {
        RiskLimits memory l = _limits();
        l.maxDailyVolume = l.maxTradeAmount - 1;
        vm.prank(alice);
        vm.expectRevert(AgentTreasury.InvalidLimits.selector);
        registry.createAgent(keccak256("m"), "", address(usd), _assets(), l);
    }

    function test_treasuryImplementationCannotBeInitialized() public {
        AgentTreasury impl = AgentTreasury(registry.treasuryImplementation());
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        impl.initialize(address(registry), 1, alice, address(manager), address(usd), _assets(), _limits());
    }

    function test_treasuryCannotBeReinitialized() public {
        (, AgentTreasury t) = _createAgent(alice);
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        t.initialize(address(registry), 1, bob, bob, address(usd), _assets(), _limits());
    }

    function test_onlyAdminCuratesAssetsAndAdapters() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        registry.setSupportedAsset(address(0xBEEF), true);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        registry.setAdapter(address(0xBEEF), true);
        vm.stopPrank();
    }

    function test_approvalManagerCanOnlyBeSetOnce() public {
        vm.prank(admin);
        vm.expectRevert(AgentRegistry.ApprovalManagerAlreadySet.selector);
        registry.setApprovalManager(address(0xBEEF));
    }

    function test_agentStatusAndMandate_onlyOwner() public {
        (uint256 id,) = _createAgent(alice);
        vm.prank(bob);
        vm.expectRevert(AgentRegistry.NotAgentOwner.selector);
        registry.setAgentStatus(id, AgentStatus.Paused);
        vm.prank(bob);
        vm.expectRevert(AgentRegistry.NotAgentOwner.selector);
        registry.updateMandate(id, keccak256("x"), "");

        vm.startPrank(alice);
        registry.updateMandate(id, keccak256("v2"), "ipfs://v2");
        registry.setAgentStatus(id, AgentStatus.Retired);
        vm.expectRevert(AgentRegistry.AgentRetired.selector);
        registry.setAgentStatus(id, AgentStatus.Active);
        vm.stopPrank();
        assertEq(registry.getAgent(id).mandateHash, keccak256("v2"));
    }
}

contract TreasuryTest is AfterBellBase {
    uint256 internal id;
    AgentTreasury internal t;

    function setUp() public override {
        super.setUp();
        (id, t) = _createAgent(alice);
    }

    function test_deposit_creditsTreasury() public {
        _fund(alice, t, 10_000 * USD);
        assertEq(usd.balanceOf(address(t)), 10_000 * USD);
    }

    function test_deposit_anyoneCanFund() public {
        _fund(bob, t, 1_000 * USD);
        assertEq(usd.balanceOf(address(t)), 1_000 * USD);
    }

    function test_deposit_revertsForNonAllowlistedAsset() public {
        FeeToken other = new FeeToken();
        other.mint(alice, 100);
        vm.startPrank(alice);
        other.approve(address(t), 100);
        vm.expectRevert(abi.encodeWithSelector(AgentTreasury.AssetNotAllowed.selector, address(other)));
        t.deposit(address(other), 100);
        vm.stopPrank();
    }

    function test_deposit_revertsOnZero() public {
        vm.prank(alice);
        vm.expectRevert(AgentTreasury.ZeroAmount.selector);
        t.deposit(address(usd), 0);
    }

    function test_deposit_measuresFeeOnTransferTokens() public {
        FeeToken fee = new FeeToken();
        vm.prank(admin);
        registry.setSupportedAsset(address(fee), true);
        vm.prank(alice);
        t.setAssetAllowed(address(fee), true);
        fee.mint(alice, 1000);
        vm.startPrank(alice);
        fee.approve(address(t), 1000);
        vm.expectEmit(true, true, false, true, address(t));
        emit AgentTreasury.Deposited(alice, address(fee), 990);
        t.deposit(address(fee), 1000);
        vm.stopPrank();
        assertEq(fee.balanceOf(address(t)), 990);
    }

    function test_withdraw_onlyOwner_toOwner() public {
        _fund(bob, t, 1_000 * USD);
        vm.prank(bob);
        vm.expectRevert(AgentTreasury.NotOwner.selector);
        t.withdraw(address(usd), 1);

        uint256 before = usd.balanceOf(alice);
        vm.prank(alice);
        t.withdraw(address(usd), 400 * USD);
        assertEq(usd.balanceOf(alice) - before, 400 * USD);
        assertEq(usd.balanceOf(address(t)), 600 * USD);
    }

    function test_unauthorizedConfigChangesRevert() public {
        vm.startPrank(bob);
        vm.expectRevert(AgentTreasury.NotOwner.selector);
        t.setAssetAllowed(address(nvda), false);
        vm.expectRevert(AgentTreasury.NotOwner.selector);
        t.setRiskLimits(_limits());
        vm.expectRevert(AgentTreasury.NotOwnerOrGuardian.selector);
        t.pause();
        vm.stopPrank();
    }

    function test_executeActions_onlyApprovalManager() public {
        _fund(alice, t, 10_000 * USD);
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        vm.prank(alice); // even the owner cannot bypass the approval flow
        vm.expectRevert(AgentTreasury.NotApprovalManager.selector);
        t.executeActions(1, a);
    }

    function test_allowlist_ownerCanRestrictButNotAddUnsupported() public {
        vm.startPrank(alice);
        t.setAssetAllowed(address(msft), false);
        assertFalse(t.isAllowedAsset(address(msft)));
        vm.expectRevert(abi.encodeWithSelector(AgentTreasury.AssetNotSupported.selector, address(0xBEEF)));
        t.setAssetAllowed(address(0xBEEF), true);
        vm.expectRevert(AgentTreasury.CannotRemoveDenomination.selector);
        t.setAssetAllowed(address(usd), false);
        vm.stopPrank();
    }

    function test_pause_blocksDepositsAndExecution_butNotWithdrawals() public {
        _fund(alice, t, 10_000 * USD);
        vm.prank(guardian);
        t.pause();
        assertTrue(t.paused());

        vm.startPrank(alice);
        usd.approve(address(t), 1);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        t.deposit(address(usd), 1);
        t.withdraw(address(usd), 1_000 * USD); // owner exit path stays open
        vm.stopPrank();

        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        vm.prank(alice);
        uint256 pid = manager.proposeAndApprove(id, a, bytes32("r"), bytes32("n1"), uint64(block.timestamp + 1 days));
        vm.prank(alice);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        manager.execute(pid, a);

        vm.prank(guardian);
        vm.expectRevert(AgentTreasury.NotOwner.selector); // guardian can pause, only owner can unpause
        t.unpause();
        vm.prank(alice);
        t.unpause();
        vm.prank(alice);
        manager.execute(pid, a);
        assertGt(nvda.balanceOf(address(t)), 0);
    }
}

contract ApprovalAndExecutionTest is AfterBellBase {
    uint256 internal id;
    AgentTreasury internal t;

    function setUp() public override {
        super.setUp();
        (id, t) = _createAgent(alice);
        _fund(alice, t, 20_000 * USD);
    }

    function _propose(Action[] memory a, bytes32 nonce) internal returns (uint256 pid) {
        vm.prank(alice);
        pid = manager.propose(id, a, keccak256("report"), nonce, uint64(block.timestamp + 1 days));
    }

    function test_fullFlow_propose_approve_execute() public {
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        uint256 pid = _propose(a, "n1");
        assertEq(uint8(manager.statusOf(pid)), uint8(ApprovalManager.Status.Pending));

        vm.prank(alice);
        manager.approve(pid);
        assertEq(uint8(manager.statusOf(pid)), uint8(ApprovalManager.Status.Approved));

        vm.prank(alice);
        manager.execute(pid, a);
        assertEq(uint8(manager.statusOf(pid)), uint8(ApprovalManager.Status.Executed));
        assertEq(nvda.balanceOf(address(t)), 10e18); // 1000 USD / 100 USD
        assertEq(usd.balanceOf(address(t)), 19_000 * USD);
        assertEq(t.dailyVolumeUsed(), 1_000 * USD);
    }

    function test_sellFlow_countsReceivedNotional() public {
        Action[] memory b = _buy(address(msft), 4_000 * USD);
        vm.startPrank(alice);
        uint256 p1 = manager.proposeAndApprove(id, b, "r", "n1", uint64(block.timestamp + 1 days));
        manager.execute(p1, b);
        Action[] memory s = _sell(address(msft), 5e18); // 5 * 400 = 2000 USD
        uint256 p2 = manager.proposeAndApprove(id, s, "r", "n2", uint64(block.timestamp + 1 days));
        manager.execute(p2, s);
        vm.stopPrank();
        assertEq(msft.balanceOf(address(t)), 5e18);
        assertEq(t.dailyVolumeUsed(), 6_000 * USD);
    }

    function test_designatedProposerCanOnlyPropose() public {
        vm.prank(alice);
        manager.setProposer(id, proposerKey);
        Action[] memory a = _buy(address(nvda), 1_000 * USD);

        vm.prank(proposerKey);
        uint256 pid = manager.propose(id, a, "r", "n1", uint64(block.timestamp + 1 days));

        vm.startPrank(proposerKey);
        vm.expectRevert(ApprovalManager.NotAgentOwner.selector);
        manager.approve(pid);
        vm.expectRevert(ApprovalManager.NotAgentOwner.selector);
        manager.execute(pid, a);
        vm.expectRevert(ApprovalManager.NotAgentOwner.selector);
        manager.proposeAndApprove(id, a, "r", "n2", uint64(block.timestamp + 1 days));
        vm.expectRevert(AgentTreasury.NotOwner.selector);
        t.withdraw(address(usd), 1);
        vm.stopPrank();
    }

    function test_unauthorizedCannotProposeApproveOrReject() public {
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        vm.prank(bob);
        vm.expectRevert(ApprovalManager.NotAuthorizedProposer.selector);
        manager.propose(id, a, "r", "n1", uint64(block.timestamp + 1 days));

        uint256 pid = _propose(a, "n1");
        vm.startPrank(bob);
        vm.expectRevert(ApprovalManager.NotAgentOwner.selector);
        manager.approve(pid);
        vm.expectRevert(ApprovalManager.NotAgentOwner.selector);
        manager.reject(pid, "no");
        vm.stopPrank();
    }

    function test_reject_preventsExecution() public {
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        uint256 pid = _propose(a, "n1");
        vm.prank(alice);
        manager.reject(pid, keccak256("too concentrated"));
        assertEq(uint8(manager.statusOf(pid)), uint8(ApprovalManager.Status.Rejected));

        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(ApprovalManager.InvalidStatus.selector, ApprovalManager.Status.Rejected));
        manager.approve(pid);
        vm.expectRevert(abi.encodeWithSelector(ApprovalManager.InvalidStatus.selector, ApprovalManager.Status.Rejected));
        manager.execute(pid, a);
        vm.stopPrank();
    }

    function test_ownerCanRevokeApprovalBeforeExecution() public {
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        vm.startPrank(alice);
        uint256 pid = manager.proposeAndApprove(id, a, "r", "n1", uint64(block.timestamp + 1 days));
        manager.reject(pid, "changed mind");
        vm.expectRevert(abi.encodeWithSelector(ApprovalManager.InvalidStatus.selector, ApprovalManager.Status.Rejected));
        manager.execute(pid, a);
        vm.stopPrank();
    }

    function test_expiredProposalCannotBeApprovedOrExecuted() public {
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        uint256 pid = _propose(a, "n1");
        vm.prank(alice);
        uint256 pid2 = manager.proposeAndApprove(id, a, "r", "n2", uint64(block.timestamp + 1 days));

        vm.warp(block.timestamp + 1 days + 1);
        assertEq(uint8(manager.statusOf(pid)), uint8(ApprovalManager.Status.Expired));
        assertEq(uint8(manager.getProposal(pid2).status), uint8(ApprovalManager.Status.Expired));

        vm.startPrank(alice);
        vm.expectRevert(ApprovalManager.ProposalExpired.selector);
        manager.approve(pid);
        vm.expectRevert(ApprovalManager.ProposalExpired.selector);
        manager.execute(pid2, a);
        vm.stopPrank();
    }

    function test_invalidExpiryRejected() public {
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        vm.startPrank(alice);
        vm.expectRevert(ApprovalManager.InvalidExpiry.selector);
        manager.propose(id, a, "r", "n1", uint64(block.timestamp));
        vm.expectRevert(ApprovalManager.InvalidExpiry.selector);
        manager.propose(id, a, "r", "n1", uint64(block.timestamp + 8 days));
        vm.stopPrank();
    }

    function test_replay_executedProposalCannotRunTwice() public {
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        vm.startPrank(alice);
        uint256 pid = manager.proposeAndApprove(id, a, "r", "n1", uint64(block.timestamp + 1 days));
        manager.execute(pid, a);
        vm.expectRevert(abi.encodeWithSelector(ApprovalManager.InvalidStatus.selector, ApprovalManager.Status.Executed));
        manager.execute(pid, a);
        vm.stopPrank();
    }

    function test_replay_nonceCannotBeReused() public {
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        _propose(a, "same");
        vm.prank(alice);
        vm.expectRevert(ApprovalManager.NonceAlreadyUsed.selector);
        manager.propose(id, a, "r", "same", uint64(block.timestamp + 1 days));
    }

    function test_executeRequiresExactApprovedActions() public {
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        vm.prank(alice);
        uint256 pid = manager.proposeAndApprove(id, a, "r", "n1", uint64(block.timestamp + 1 days));
        Action[] memory tampered = _buy(address(nvda), 4_000 * USD);
        vm.prank(alice);
        vm.expectRevert(ApprovalManager.ActionsMismatch.selector);
        manager.execute(pid, tampered);
    }

    function test_tradeLimit_enforced() public {
        Action[] memory a = _buy(address(nvda), 5_001 * USD);
        vm.startPrank(alice);
        uint256 pid = manager.proposeAndApprove(id, a, "r", "n1", uint64(block.timestamp + 1 days));
        vm.expectRevert(abi.encodeWithSelector(AgentTreasury.TradeLimitExceeded.selector, 5_001 * USD, 5_000 * USD));
        manager.execute(pid, a);
        vm.stopPrank();
    }

    function test_tradeLimit_enforcedOnSellProceeds() public {
        // Buy 8 MSFT over two trades (3,200 USD), then try to sell all 8 (3,200 USD) with a lowered limit.
        Action[] memory b = _buy(address(msft), 3_200 * USD);
        vm.startPrank(alice);
        uint256 p1 = manager.proposeAndApprove(id, b, "r", "n1", uint64(block.timestamp + 1 days));
        manager.execute(p1, b);
        RiskLimits memory l = _limits();
        l.maxTradeAmount = 3_000 * USD;
        t.setRiskLimits(l);
        Action[] memory s = _sell(address(msft), 8e18);
        uint256 p2 = manager.proposeAndApprove(id, s, "r", "n2", uint64(block.timestamp + 1 days));
        vm.expectRevert(abi.encodeWithSelector(AgentTreasury.TradeLimitExceeded.selector, 3_200 * USD, 3_000 * USD));
        manager.execute(p2, s);
        vm.stopPrank();
    }

    function test_dailyLimit_enforcedAndResetsNextDay() public {
        Action[] memory a = _buy(address(nvda), 5_000 * USD);
        Action[] memory b = _buy(address(msft), 4_000 * USD);
        vm.startPrank(alice);
        uint256 p1 = manager.proposeAndApprove(id, a, "r", "n1", uint64(block.timestamp + 2 days));
        manager.execute(p1, a);
        uint256 p2 = manager.proposeAndApprove(id, b, "r", "n2", uint64(block.timestamp + 2 days));
        vm.expectRevert(abi.encodeWithSelector(AgentTreasury.DailyLimitExceeded.selector, 9_000 * USD, 8_000 * USD));
        manager.execute(p2, b);
        assertEq(t.remainingDailyVolume(), 3_000 * USD);

        vm.warp(block.timestamp + 1 days);
        assertEq(t.remainingDailyVolume(), 8_000 * USD);
        manager.execute(p2, b);
        vm.stopPrank();
        assertEq(t.dailyVolumeUsed(), 4_000 * USD);
    }

    function test_unapprovedAdapterRejected() public {
        vm.prank(admin);
        registry.setAdapter(address(adapter), false);
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        vm.startPrank(alice);
        uint256 pid = manager.proposeAndApprove(id, a, "r", "n1", uint64(block.timestamp + 1 days));
        vm.expectRevert(abi.encodeWithSelector(AgentTreasury.AdapterNotApproved.selector, address(adapter)));
        manager.execute(pid, a);
        vm.stopPrank();
    }

    function test_nonAllowlistedAssetCannotBeTraded() public {
        vm.prank(alice);
        t.setAssetAllowed(address(nvda), false);
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        vm.startPrank(alice);
        uint256 pid = manager.proposeAndApprove(id, a, "r", "n1", uint64(block.timestamp + 1 days));
        vm.expectRevert(abi.encodeWithSelector(AgentTreasury.AssetNotAllowed.selector, address(nvda)));
        manager.execute(pid, a);
        vm.stopPrank();
    }

    function test_stockToStockSwapRejected() public {
        Action[] memory a = new Action[](1);
        a[0] = Action(address(adapter), address(nvda), address(msft), 1e18, 1);
        vm.startPrank(alice);
        uint256 pid = manager.proposeAndApprove(id, a, "r", "n1", uint64(block.timestamp + 1 days));
        vm.expectRevert(AgentTreasury.InvalidAction.selector);
        manager.execute(pid, a);
        vm.stopPrank();
    }

    function test_maliciousAdapter_slippageAndReentrancyBlocked() public {
        EvilAdapter evil = new EvilAdapter();
        vm.prank(admin);
        registry.setAdapter(address(evil), true);
        Action[] memory a = new Action[](1);
        a[0] = Action(address(evil), address(usd), address(nvda), 1_000 * USD, 1);

        evil.configure(address(t), false);
        vm.startPrank(alice);
        uint256 p1 = manager.proposeAndApprove(id, a, "r", "n1", uint64(block.timestamp + 1 days));
        vm.expectRevert(abi.encodeWithSelector(AgentTreasury.SlippageExceeded.selector, 0, 1));
        manager.execute(p1, a);
        vm.stopPrank();

        evil.configure(address(t), true);
        vm.startPrank(alice);
        uint256 p2 = manager.proposeAndApprove(id, a, "r", "n2", uint64(block.timestamp + 1 days));
        vm.expectRevert(); // ReentrancyGuardReentrantCall
        manager.execute(p2, a);
        vm.stopPrank();
        assertEq(usd.balanceOf(address(t)), 20_000 * USD);
    }

    function test_pausedAgentCannotExecuteOrPropose() public {
        Action[] memory a = _buy(address(nvda), 1_000 * USD);
        vm.startPrank(alice);
        uint256 pid = manager.proposeAndApprove(id, a, "r", "n1", uint64(block.timestamp + 1 days));
        registry.setAgentStatus(id, AgentStatus.Paused);
        vm.expectRevert(ApprovalManager.AgentNotActive.selector);
        manager.execute(pid, a);
        vm.expectRevert(ApprovalManager.AgentNotActive.selector);
        manager.propose(id, a, "r", "n2", uint64(block.timestamp + 1 days));
        vm.stopPrank();
    }

    function testFuzz_tradeLimitNeverExceeded(uint256 amount) public {
        amount = bound(amount, 1 * USD, 20_000 * USD);
        Action[] memory a = _buy(address(nvda), amount);
        vm.startPrank(alice);
        uint256 pid = manager.proposeAndApprove(id, a, "r", "fuzz", uint64(block.timestamp + 1 days));
        if (amount > 5_000 * USD) vm.expectRevert();
        manager.execute(pid, a);
        vm.stopPrank();
        assertLe(t.dailyVolumeUsed(), 5_000 * USD);
    }
}

contract StrategyRegistryTest is AfterBellBase {
    function test_recordAndActivateVersions() public {
        (uint256 id,) = _createAgent(alice);
        vm.startPrank(alice);
        uint256 v1 = strategies.recordStrategy(id, keccak256("ai-infra"), keccak256("cfg1"), "ipfs://1");
        uint256 v2 = strategies.recordStrategy(id, keccak256("ai-infra"), keccak256("cfg2"), "ipfs://2");
        assertEq(v1, 1);
        assertEq(v2, 2);
        assertEq(strategies.activeVersion(id), 2);
        strategies.activateVersion(id, 1);
        assertEq(strategies.activeStrategy(id).configHash, keccak256("cfg1"));
        assertEq(strategies.getVersion(id, 2).approvedBy, alice);
        vm.expectRevert(StrategyRegistry.UnknownVersion.selector);
        strategies.activateVersion(id, 3);
        vm.stopPrank();

        vm.prank(bob);
        vm.expectRevert(StrategyRegistry.NotAgentOwner.selector);
        strategies.recordStrategy(id, keccak256("x"), keccak256("y"), "");
    }
}
