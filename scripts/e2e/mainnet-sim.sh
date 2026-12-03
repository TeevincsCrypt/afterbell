#!/usr/bin/env bash
# Simulated Base-mainnet environment for testing the real-funds code path locally:
#  - anvil with chain id 8453 on :8546
#  - a 6-decimal stand-in token placed at the canonical USDC address (code copied, owner slot set)
#  - test stock tokens, a mock Uniswap V3 router (contracts/test/UniswapV3Adapter.t.sol), and the real Deploy
#    script run with CONFIRM_MAINNET=true + UniswapV3Adapter.
# Writes the app env lines to scripts/e2e/.mainnet-sim.env. TEST ONLY — never point this at a real network.
set -euo pipefail
cd "$(dirname "$0")/../../contracts"
RPC=http://127.0.0.1:8546
PK=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
ME=0xf39Fd6e51aad88F6F4ce6aB8827279cfFFb92266
USDC=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913

addr() { grep -oE "Deployed to: 0x[0-9a-fA-F]{40}" | awk '{print $3}'; }
token() { forge create src/testnet/TestnetAssets.sol:TestnetToken --rpc-url $RPC --private-key $PK --broadcast --constructor-args "$1" "$2" "$3" "$4" $ME | addr; }

# 1. USDC stand-in at the canonical address (6 decimals, 25k faucet). Ownable._owner lives in slot 5.
SRC=$(token "USD Coin (simulated)" USDC 6 25000000000)
cast rpc anvil_setCode $USDC "$(cast code $SRC --rpc-url $RPC)" --rpc-url $RPC >/dev/null
cast rpc anvil_setStorageAt $USDC 0x5 0x000000000000000000000000${ME:2} --rpc-url $RPC >/dev/null

# 2. Stock tokens + mock router with fair rates (NVDA 180, MSFT 500, GOOG 250, AAPL 230)
ROUTER=$(forge create test/UniswapV3Adapter.t.sol:MockV3Router --rpc-url $RPC --private-key $PK --broadcast | addr)
cast send $USDC "setMinter(address,bool)" $ROUTER true --rpc-url $RPC --private-key $PK >/dev/null
JSON="{"; ASSETS=$USDC
for pair in NVDA:180 MSFT:500 GOOG:250 AAPL:230; do
  SYM=${pair%%:*}; P=${pair##*:}
  T=$(token "Simulated $SYM stock token" "s$SYM" 18 0)
  cast send $T "setMinter(address,bool)" $ROUTER true --rpc-url $RPC --private-key $PK >/dev/null
  cast send $ROUTER "setRate(address,address,uint256)" $USDC $T $(python3 -c "print(10**30//$P)") --rpc-url $RPC --private-key $PK >/dev/null
  cast send $ROUTER "setRate(address,address,uint256)" $T $USDC $((P * 1000000)) --rpc-url $RPC --private-key $PK >/dev/null
  JSON="$JSON\"$SYM\":{\"8453\":\"$T\"},"; ASSETS="$ASSETS,$T"
done
JSON="${JSON%,}}"

# 3. Real deploy script, mainnet mode
CONFIRM_MAINNET=true SUPPORTED_ASSETS=$ASSETS UNISWAP_V3_ROUTER=$ROUTER STOCK_POOL_FEE=3000 \
  forge script script/Deploy.s.sol --rpc-url $RPC --broadcast --private-key $PK >/dev/null
DEP=$(python3 -c "import json;print(json.dumps(json.load(open('deployments/8453.json'))))")
cat > ../scripts/e2e/.mainnet-sim.env <<EOF
NEXT_PUBLIC_AFTERBELL_DEPLOYMENT_8453='$DEP'
TOKENIZED_STOCKS_JSON='$JSON'
BASE_RPC_URL=$RPC
MOCK_ROUTER=$ROUTER
EOF
rm -f deployments/8453.json
echo "simulated mainnet ready: router $ROUTER"
