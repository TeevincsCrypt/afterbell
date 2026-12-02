// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Risk limits enforced (or recorded for offchain enforcement) by an agent treasury.
/// @dev Amounts are denominated in the treasury's denomination asset base units (e.g. USDC = 6 decimals).
struct RiskLimits {
    /// Maximum notional of a single executed action, in denomination units. Enforced onchain.
    uint256 maxTradeAmount;
    /// Maximum cumulative notional executed per UTC day, in denomination units. Enforced onchain.
    uint256 maxDailyVolume;
    /// Maximum portfolio weight of one asset (basis points). Recorded onchain, enforced by the offchain
    /// risk engine because valuing positions needs a price oracle (see docs: future oracle module).
    uint16 maxAssetAllocationBps;
    /// Maximum exposure to one sector (basis points). Recorded onchain, enforced offchain.
    uint16 maxSectorExposureBps;
    /// Drawdown threshold that halts new proposals (basis points). Recorded onchain, enforced offchain.
    uint16 maxDrawdownBps;
    /// Maximum acceptable age of price data used to build a proposal. Recorded onchain, enforced offchain.
    uint32 maxDataAgeSeconds;
}

/// @notice A single swap action. Every action must route through the treasury's denomination asset:
/// exactly one of `tokenIn` / `tokenOut` is the denomination asset.
struct Action {
    address adapter;
    address tokenIn;
    address tokenOut;
    uint256 amountIn;
    uint256 minAmountOut;
}

enum AgentStatus {
    None,
    Active,
    Paused,
    Retired
}

interface IAgentRegistry {
    function isSupportedAsset(address token) external view returns (bool);
    function isApprovedAdapter(address adapter) external view returns (bool);
    function guardian() external view returns (address);
    function approvalManager() external view returns (address);
    function agentOwner(uint256 agentId) external view returns (address);
    function agentTreasury(uint256 agentId) external view returns (address);
    function agentStatus(uint256 agentId) external view returns (AgentStatus);
}

interface IAgentTreasury {
    function executeActions(uint256 proposalId, Action[] calldata actions) external;
}

/// @notice Swap adapters are allowlisted by the protocol admin. The treasury never performs arbitrary calls;
/// it only calls `swap` on an approved adapter and verifies balance deltas itself.
interface ISwapAdapter {
    function swap(address tokenIn, address tokenOut, uint256 amountIn, uint256 minAmountOut, address recipient)
        external
        returns (uint256 amountOut);
}
