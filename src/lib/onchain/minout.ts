/**
 * Oracle-anchored minimum output for mainnet swaps. The minimum is derived from a FRESH reference price,
 * not from the DEX's own quote, so a thin or manipulated pool makes the swap revert instead of filling badly.
 * All amounts are integer base units; prices are USD per whole token.
 */
export function oracleMinOut(params: {
  side: "buy" | "sell";
  amountIn: bigint; // buy: stablecoin units; sell: stock token units
  priceUsd: number;
  tokenDecimals: number;
  usdDecimals: number;
  slippageBps: number;
}): bigint {
  const { side, amountIn, priceUsd, tokenDecimals, usdDecimals, slippageBps } = params;
  if (!(priceUsd > 0) || !Number.isFinite(priceUsd)) throw new Error("A positive reference price is required");
  if (slippageBps < 0 || slippageBps >= 10_000) throw new Error("Invalid slippage");
  const PRICE_SCALE = 1_000_000n; // 6-decimal fixed point price
  const price = BigInt(Math.round(priceUsd * 1e6));
  const keep = BigInt(10_000 - Math.round(slippageBps));
  const tokenUnit = 10n ** BigInt(tokenDecimals);
  const usdUnit = 10n ** BigInt(usdDecimals);
  const expected =
    side === "buy"
      ? (amountIn * tokenUnit * PRICE_SCALE) / (price * usdUnit) // tokens out
      : (amountIn * price * usdUnit) / (tokenUnit * PRICE_SCALE); // stablecoin out
  return (expected * keep) / 10_000n;
}
