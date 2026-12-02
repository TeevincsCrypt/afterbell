// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ISwapAdapter} from "../interfaces/IAfterBell.sol";

// =====================================================================================================
//  TESTNET-ONLY CONTRACTS. These are NOT tokenized stocks and NOT a market. They exist so the full
//  propose -> approve -> execute flow can be exercised on Base Sepolia without real assets.
//  The deploy script refuses to deploy them on any chain other than Base Sepolia (84532) or a local node.
// =====================================================================================================

/// @notice Mintable test token, e.g. "AfterBell Testnet NVDA (not a real stock)".
contract TestnetToken is ERC20, Ownable {
    uint8 private immutable _decimals;
    mapping(address => bool) public isMinter;
    mapping(address => uint256) public lastFaucet;
    uint256 public immutable faucetAmount;

    error NotMinter();
    error FaucetCooldown();

    constructor(string memory name_, string memory symbol_, uint8 decimals_, uint256 faucetAmount_, address admin)
        ERC20(name_, symbol_)
        Ownable(admin)
    {
        _decimals = decimals_;
        faucetAmount = faucetAmount_;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    function setMinter(address minter, bool allowed) external onlyOwner {
        isMinter[minter] = allowed;
    }

    function mint(address to, uint256 amount) external {
        if (!isMinter[msg.sender] && msg.sender != owner()) revert NotMinter();
        _mint(to, amount);
    }

    function burn(address from, uint256 amount) external {
        if (!isMinter[msg.sender]) revert NotMinter();
        _burn(from, amount);
    }

    /// @notice Free test funds so judges can try the flow without buying anything (one claim per day).
    function faucet() external {
        if (faucetAmount == 0 || block.timestamp < lastFaucet[msg.sender] + 1 days) revert FaucetCooldown();
        lastFaucet[msg.sender] = block.timestamp;
        _mint(msg.sender, faucetAmount);
    }
}

/// @notice Testnet swap adapter that burns the input token and mints the output token at a price the operator
///         publishes (intended to be synced from real reference prices). It is a simulation venue, not a market.
contract TestnetSwapAdapter is ISwapAdapter, Ownable {
    using SafeERC20 for IERC20;

    /// @notice Price of 1 whole stock token in denomination base units (e.g. USDC 6 decimals).
    mapping(address stockToken => uint256) public priceOf;
    mapping(address stockToken => uint64) public priceUpdatedAt;
    address public immutable denomination;
    uint64 public maxPriceAge = 7 days;

    event PriceSet(address indexed token, uint256 price);

    error UnknownPrice(address token);
    error StalePrice(address token);
    error Slippage(uint256 out, uint256 minOut);
    error InvalidPair();

    constructor(address denomination_, address admin) Ownable(admin) {
        denomination = denomination_;
    }

    function setPrice(address token, uint256 price) external onlyOwner {
        priceOf[token] = price;
        priceUpdatedAt[token] = uint64(block.timestamp);
        emit PriceSet(token, price);
    }

    function setMaxPriceAge(uint64 age) external onlyOwner {
        maxPriceAge = age;
    }

    function quote(address tokenIn, address tokenOut, uint256 amountIn) public view returns (uint256) {
        if (tokenIn == denomination) {
            uint256 p = _price(tokenOut);
            return amountIn * (10 ** TestnetToken(tokenOut).decimals()) / p;
        } else if (tokenOut == denomination) {
            uint256 p = _price(tokenIn);
            return amountIn * p / (10 ** TestnetToken(tokenIn).decimals());
        }
        revert InvalidPair();
    }

    function swap(address tokenIn, address tokenOut, uint256 amountIn, uint256 minAmountOut, address recipient)
        external
        returns (uint256 amountOut)
    {
        amountOut = quote(tokenIn, tokenOut, amountIn);
        if (amountOut < minAmountOut) revert Slippage(amountOut, minAmountOut);
        IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), amountIn);
        TestnetToken(tokenIn).burn(address(this), amountIn);
        TestnetToken(tokenOut).mint(recipient, amountOut);
    }

    function _price(address token) internal view returns (uint256 p) {
        p = priceOf[token];
        if (p == 0) revert UnknownPrice(token);
        if (block.timestamp > priceUpdatedAt[token] + maxPriceAge) revert StalePrice(token);
    }
}
