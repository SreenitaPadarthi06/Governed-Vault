#!/bin/sh
set -e

echo ""
echo "══════════════════════════════════════════════════════════════"
echo "  Waiting for blockchain node to become available..."
echo "══════════════════════════════════════════════════════════════"
echo ""

# Wait for the blockchain node RPC endpoint to be reachable
MAX_RETRIES=30
RETRY_COUNT=0

until wget -qO- http://blockchain:8545 > /dev/null 2>&1; do
  RETRY_COUNT=$((RETRY_COUNT + 1))
  if [ "$RETRY_COUNT" -ge "$MAX_RETRIES" ]; then
    echo "ERROR: Blockchain node did not become available after $MAX_RETRIES attempts."
    exit 1
  fi
  echo "  Attempt $RETRY_COUNT/$MAX_RETRIES — blockchain not ready, retrying in 2s..."
  sleep 2
done

echo ""
echo "  ✓ Blockchain node is available at http://blockchain:8545"
echo ""

# Run deployment
echo "══════════════════════════════════════════════════════════════"
echo "  Starting contract deployment..."
echo "══════════════════════════════════════════════════════════════"
echo ""

npx hardhat run scripts/deploy.js --network docker

echo ""
echo "══════════════════════════════════════════════════════════════"
echo "  Deployment complete. Deployer will now exit."
echo "══════════════════════════════════════════════════════════════"
