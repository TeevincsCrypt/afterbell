// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ISwapAdapter} from "../interfaces/IAfterBell.sol";

/// @notice Uniswap V3 SwapRouter02 (IV3SwapRouter) single-hop interface — the router deployed on Base.
interface IV3SwapRouter {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}

/// @title UniswapV3Adapter
/// @notice Mainnet execution route for AgentTreasury: single-hop exact-input swaps through Uniswap V3.
/// @dev Security notes
///  - The router address is a constructor argument. Verify it against Uniswap's official deployment list for
///    Base before deploying; nothing is hard-coded here.
///  - Only pairs the owner explicitly enables (with a pool fee tier) can be traded.
///  - `minAmountOut` is supplied by the caller (the treasury, from an owner-approved action whose minimum is
///    derived from a fresh reference price) and enforced by the router; the treasury re-checks balance deltas.
///  - The adapter never holds funds between calls: it pulls exactly the input from the caller, swaps, sends
///    output straight to `recipient`, and resets the router allowance to zero.
contract UniswapV3Adapter is ISwapAdapter, Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IV3SwapRouter public immutable router;
    mapping(bytes32 pairKey => uint24 fee) internal _poolFee;

    event PoolFeeSet(address indexed tokenA, address indexed tokenB, uint24 fee);
    event Swapped(address indexed caller, address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut, address recipient);
    event Rescued(address indexed token, address indexed to, uint256 amount);

    error ZeroAddress();
    error InvalidFee(uint24 fee);
    error PairNotEnabled(address tokenIn, address tokenOut);
    error ZeroAmount();

    constructor(IV3SwapRouter router_, address admin) Ownable(admin) {
        if (address(router_) == address(0)) revert ZeroAddress();
        router = router_;
    }

    function pairKey(address a, address b) public pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b)) : keccak256(abi.encode(b, a));
    }

    function poolFee(address a, address b) external view returns (uint24) {
        return _poolFee[pairKey(a, b)];
    }

    /// @notice Enable a pair at a Uniswap V3 fee tier (100, 500, 3000, 10000) or disable it with 0.
    function setPoolFee(address tokenA, address tokenB, uint24 fee) external onlyOwner {
        if (tokenA == address(0) || tokenB == address(0) || tokenA == tokenB) revert ZeroAddress();
        if (fee != 0 && fee != 100 && fee != 500 && fee != 3000 && fee != 10000) revert InvalidFee(fee);
        _poolFee[pairKey(tokenA, tokenB)] = fee;
        emit PoolFeeSet(tokenA, tokenB, fee);
    }

    function swap(address tokenIn, address tokenOut, uint256 amountIn, uint256 minAmountOut, address recipient)
        external
        nonReentrant
        returns (uint256 amountOut)
    {
        uint24 fee = _poolFee[pairKey(tokenIn, tokenOut)];
        if (fee == 0) revert PairNotEnabled(tokenIn, tokenOut);
        if (amountIn == 0 || minAmountOut == 0) revert ZeroAmount();
        if (recipient == address(0)) revert ZeroAddress();

        IERC20 tIn = IERC20(tokenIn);
        uint256 before = tIn.balanceOf(address(this));
        tIn.safeTransferFrom(msg.sender, address(this), amountIn);
        uint256 received = tIn.balanceOf(address(this)) - before; // measured, not assumed

        tIn.forceApprove(address(router), received);
        amountOut = router.exactInputSingle(
            IV3SwapRouter.ExactInputSingleParams({
                tokenIn: tokenIn,
                tokenOut: tokenOut,
                fee: fee,
                recipient: recipient,
                amountIn: received,
                amountOutMinimum: minAmountOut,
                sqrtPriceLimitX96: 0
            })
        );
        tIn.forceApprove(address(router), 0);
        emit Swapped(msg.sender, tokenIn, tokenOut, received, amountOut, recipient);
    }

    /// @notice Recover tokens sent to the adapter by mistake. The adapter holds no user funds between swaps.
    function rescue(address token, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        IERC20(token).safeTransfer(to, amount);
        emit Rescued(token, to, amount);
    }
}
