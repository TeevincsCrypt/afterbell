// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {IAgentRegistry, ISwapAdapter, RiskLimits, Action} from "./interfaces/IAfterBell.sol";

/// @title AgentTreasury
/// @notice Dedicated treasury for one AfterBell agent. Deployed as an EIP-1167 clone by the AgentRegistry.
/// @dev Security model:
///  - The owner (a human wallet) is the only party that can withdraw, change limits or allowlists.
///  - The AI has NO onchain role. Trades can only be executed through the ApprovalManager after the owner
///    explicitly approved a proposal whose action hash matches the executed actions.
///  - Only admin-approved swap adapters can be called; no arbitrary external calls.
///  - Balance-delta accounting is used everywhere so fee-on-transfer / non-standard tokens are measured,
///    not assumed.
///  - Withdrawals to the owner stay available while paused so funds can never be trapped.
contract AgentTreasury is Initializable, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    uint16 internal constant BPS = 10_000;

    IAgentRegistry public registry;
    uint256 public agentId;
    address public owner;
    address public approvalManager;
    address public denominationAsset;

    RiskLimits internal _limits;

    mapping(address token => bool) public isAllowedAsset;
    address[] internal _assets;

    uint256 public currentDay;
    uint256 public dailyVolumeUsed;

    event Initialized(uint256 indexed agentId, address indexed owner, address denominationAsset);
    event Deposited(address indexed from, address indexed token, uint256 amount);
    event Withdrawn(address indexed to, address indexed token, uint256 amount);
    event AssetAllowlistUpdated(address indexed token, bool allowed);
    event RiskLimitsUpdated(RiskLimits limits);
    event ActionExecuted(
        uint256 indexed proposalId,
        address indexed adapter,
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOut,
        uint256 notional
    );

    error NotOwner();
    error NotApprovalManager();
    error NotOwnerOrGuardian();
    error AssetNotAllowed(address token);
    error AssetNotSupported(address token);
    error AdapterNotApproved(address adapter);
    error InvalidAction();
    error InvalidLimits();
    error ZeroAmount();
    error TradeLimitExceeded(uint256 notional, uint256 limit);
    error DailyLimitExceeded(uint256 used, uint256 limit);
    error SlippageExceeded(uint256 received, uint256 minimum);
    error OverSpent(uint256 spent, uint256 amountIn);
    error CannotRemoveDenomination();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor() {
        _disableInitializers();
    }

    function initialize(
        address registry_,
        uint256 agentId_,
        address owner_,
        address approvalManager_,
        address denominationAsset_,
        address[] calldata assets_,
        RiskLimits calldata limits_
    ) external initializer {
        registry = IAgentRegistry(registry_);
        agentId = agentId_;
        owner = owner_;
        approvalManager = approvalManager_;
        denominationAsset = denominationAsset_;
        _setAllowed(denominationAsset_, true);
        for (uint256 i; i < assets_.length; ++i) {
            _setAllowed(assets_[i], true);
        }
        _setLimits(limits_);
        emit Initialized(agentId_, owner_, denominationAsset_);
    }

    // ------------------------------------------------------------------ funding

    /// @notice Fund the treasury with an allowlisted asset. Anyone may fund; only the owner may withdraw.
    function deposit(address token, uint256 amount) external nonReentrant whenNotPaused {
        if (amount == 0) revert ZeroAmount();
        if (!isAllowedAsset[token]) revert AssetNotAllowed(token);
        uint256 before = IERC20(token).balanceOf(address(this));
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = IERC20(token).balanceOf(address(this)) - before;
        emit Deposited(msg.sender, token, received);
    }

    /// @notice Withdraw any token to the owner. Intentionally allowed while paused (owner exit path).
    function withdraw(address token, uint256 amount) external onlyOwner nonReentrant {
        if (amount == 0) revert ZeroAmount();
        IERC20(token).safeTransfer(owner, amount);
        emit Withdrawn(owner, token, amount);
    }

    // ------------------------------------------------------------------ configuration

    function setAssetAllowed(address token, bool allowed) external onlyOwner {
        if (!allowed && token == denominationAsset) revert CannotRemoveDenomination();
        _setAllowed(token, allowed);
    }

    function setRiskLimits(RiskLimits calldata limits_) external onlyOwner {
        _setLimits(limits_);
    }

    function pause() external {
        if (msg.sender != owner && msg.sender != registry.guardian()) revert NotOwnerOrGuardian();
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ------------------------------------------------------------------ execution

    /// @notice Execute actions of a proposal that the owner approved in the ApprovalManager.
    /// @dev The ApprovalManager verifies approval, expiry, replay and the action hash before calling.
    function executeActions(uint256 proposalId, Action[] calldata actions) external nonReentrant whenNotPaused {
        if (msg.sender != approvalManager) revert NotApprovalManager();
        for (uint256 i; i < actions.length; ++i) {
            _executeSwap(proposalId, actions[i]);
        }
    }

    function _executeSwap(uint256 proposalId, Action calldata a) internal {
        if (!registry.isApprovedAdapter(a.adapter)) revert AdapterNotApproved(a.adapter);
        if (!isAllowedAsset[a.tokenIn]) revert AssetNotAllowed(a.tokenIn);
        if (!isAllowedAsset[a.tokenOut]) revert AssetNotAllowed(a.tokenOut);
        bool buying = a.tokenIn == denominationAsset;
        bool selling = a.tokenOut == denominationAsset;
        // Exactly one side must be the denomination asset so every action has a measurable notional.
        if (a.tokenIn == a.tokenOut || buying == selling) revert InvalidAction();
        if (a.amountIn == 0 || a.minAmountOut == 0) revert ZeroAmount();
        if (buying && a.amountIn > _limits.maxTradeAmount) revert TradeLimitExceeded(a.amountIn, _limits.maxTradeAmount);

        IERC20 tokenIn = IERC20(a.tokenIn);
        IERC20 tokenOut = IERC20(a.tokenOut);
        uint256 inBefore = tokenIn.balanceOf(address(this));
        uint256 outBefore = tokenOut.balanceOf(address(this));

        tokenIn.forceApprove(a.adapter, a.amountIn);
        ISwapAdapter(a.adapter).swap(a.tokenIn, a.tokenOut, a.amountIn, a.minAmountOut, address(this));
        tokenIn.forceApprove(a.adapter, 0);

        uint256 spent = inBefore - tokenIn.balanceOf(address(this));
        uint256 received = tokenOut.balanceOf(address(this)) - outBefore;
        if (spent > a.amountIn) revert OverSpent(spent, a.amountIn);
        if (received < a.minAmountOut) revert SlippageExceeded(received, a.minAmountOut);

        uint256 notional = buying ? spent : received;
        if (notional > _limits.maxTradeAmount) revert TradeLimitExceeded(notional, _limits.maxTradeAmount);
        _consumeDaily(notional);

        emit ActionExecuted(proposalId, a.adapter, a.tokenIn, a.tokenOut, spent, received, notional);
    }

    function _consumeDaily(uint256 notional) internal {
        uint256 day = block.timestamp / 1 days;
        if (day != currentDay) {
            currentDay = day;
            dailyVolumeUsed = 0;
        }
        uint256 used = dailyVolumeUsed + notional;
        if (used > _limits.maxDailyVolume) revert DailyLimitExceeded(used, _limits.maxDailyVolume);
        dailyVolumeUsed = used;
    }

    // ------------------------------------------------------------------ internal config

    function _setAllowed(address token, bool allowed) internal {
        if (allowed) {
            if (!registry.isSupportedAsset(token)) revert AssetNotSupported(token);
            if (!isAllowedAsset[token]) _assets.push(token);
        }
        isAllowedAsset[token] = allowed;
        emit AssetAllowlistUpdated(token, allowed);
    }

    function _setLimits(RiskLimits calldata l) internal {
        if (
            l.maxTradeAmount == 0 || l.maxDailyVolume < l.maxTradeAmount || l.maxAssetAllocationBps == 0
                || l.maxAssetAllocationBps > BPS || l.maxSectorExposureBps == 0 || l.maxSectorExposureBps > BPS
                || l.maxDrawdownBps > BPS || l.maxDataAgeSeconds == 0
        ) revert InvalidLimits();
        _limits = l;
        emit RiskLimitsUpdated(l);
    }

    // ------------------------------------------------------------------ views

    function riskLimits() external view returns (RiskLimits memory) {
        return _limits;
    }

    /// @notice Assets ever allowlisted (check `isAllowedAsset` for current status).
    function assets() external view returns (address[] memory) {
        return _assets;
    }

    function remainingDailyVolume() external view returns (uint256) {
        if (block.timestamp / 1 days != currentDay) return _limits.maxDailyVolume;
        return _limits.maxDailyVolume - dailyVolumeUsed;
    }
}
