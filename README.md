# Authorization-Governed Vault System

A secure, two-contract Solidity system for controlled asset withdrawals. Funds are held in a **SecureVault** contract and can only be withdrawn after explicit off-chain authorization is validated on-chain by an **AuthorizationManager** contract.

---

## Table of Contents

- [Architecture](#architecture)
- [Authorization Design](#authorization-design)
- [Replay Protection](#replay-protection)
- [Security Considerations](#security-considerations)
- [Getting Started](#getting-started)
- [Docker Deployment](#docker-deployment)
- [Running Tests](#running-tests)
- [Manual Interaction Walkthrough](#manual-interaction-walkthrough)
- [Assumptions & Limitations](#assumptions--limitations)

---

## Architecture

```
┌──────────────────┐      ┌─────────────────────────┐
│   Off-Chain      │      │      On-Chain            │
│                  │      │                          │
│  ┌────────────┐  │      │  ┌────────────────────┐  │
│  │  Authorized│  │      │  │ AuthorizationManager│  │
│  │   Signer   │──┼──────┼─▶│                    │  │
│  └────────────┘  │ EIP  │  │ • verifyAuthorization│ │
│       │          │ 712  │  │ • Track used nonces │  │
│       ▼          │ sig  │  └────────┬───────────┘  │
│  ┌────────────┐  │      │           │ returns bool │
│  │ Recipient  │  │      │           ▼              │
│  │ / Caller   │──┼──────┼─▶┌──────────────────┐   │
│  └────────────┘  │ call │  │   SecureVault    │   │
│                  │      │  │                  │   │
│                  │      │  │ • Hold funds     │   │
│                  │      │  │ • Execute withdraw│  │
│                  │      │  │ • Track accounting│  │
│                  │      │  └──────────────────┘   │
└──────────────────┘      └─────────────────────────┘
```

### Contract Responsibilities

| Contract | Responsibility |
|---|---|
| **SecureVault** | Holds ETH, accepts deposits from anyone, executes withdrawals only after AuthorizationManager confirms permission. Never performs cryptographic verification. |
| **AuthorizationManager** | Validates EIP-712 typed signatures, ensures each authorization is used exactly once, tracks consumed nonces. |

---

## Authorization Design

### EIP-712 Typed Data Signatures

Withdrawal permissions are encoded as **EIP-712 typed structured data**, ensuring:

- **Human readability** — Wallets display the exact fields being signed
- **Domain binding** — Signatures are bound to a specific contract and chain
- **Deterministic hashing** — Identical inputs always produce identical digests

#### Domain Separator

```
EIP712Domain(
  string name,           // "AuthorizationManager"
  string version,        // "1"
  uint256 chainId,       // e.g., 31337 for local
  address verifyingContract  // AuthorizationManager address
)
```

#### Withdrawal Authorization Struct

```
WithdrawalAuthorization(
  address vault,      // The specific vault contract
  address recipient,  // Who receives the funds
  uint256 amount,     // Exact withdrawal amount (wei)
  uint256 nonce       // Unique identifier for this authorization
)
```

### Authorization Flow

1. **Off-chain**: The authorized signer creates and signs an EIP-712 message specifying the vault, recipient, amount, and a unique nonce
2. **On-chain**: The caller submits the withdrawal to `SecureVault.withdraw()` with the signature
3. **Validation**: SecureVault delegates to `AuthorizationManager.verifyAuthorization()` which:
   - Reconstructs the EIP-712 digest
   - Recovers the signer via `ecrecover`
   - Verifies it matches the `authorizedSigner`
   - Checks the nonce hasn't been consumed
   - Marks the nonce as used
4. **Execution**: SecureVault updates its accounting and transfers the funds

---

## Replay Protection

Replay attacks are prevented at **three levels**:

### 1. Nonce Uniqueness
Each authorization includes a `nonce` that is tracked in `AuthorizationManager.usedNonces`. Once consumed, the same nonce **cannot** be reused — the transaction reverts with `NonceAlreadyUsed`.

### 2. Domain Binding (Cross-Contract)
The EIP-712 domain separator includes the `AuthorizationManager` contract address, so a signature valid on one deployment cannot be replayed against a different deployment.

### 3. Chain Binding (Cross-Network)
The EIP-712 domain separator includes `block.chainid` (computed dynamically), preventing signatures from being replayed on a different chain or after a fork.

---

## Security Considerations

### Checks-Effects-Interactions (CEI)
The vault follows the CEI pattern strictly:
1. **Checks** — Verify sufficient balance
2. **Effects** — Call AuthorizationManager (which updates nonce state), then update `totalWithdrawn`
3. **Interactions** — Transfer ETH last

### Reentrancy Protection
`SecureVault.withdraw()` uses a `nonReentrant` modifier with a boolean lock to prevent reentrancy attacks, even though the CEI pattern already mitigates this.

### Signature Malleability
The `AuthorizationManager._recoverSigner()` function enforces that the `s` value is in the lower half of the secp256k1 order (EIP-2), preventing signature malleability.

### One-Time Initialization
Both contracts use an `initialized` boolean flag. `initialize()` can only be called once — subsequent calls revert with `AlreadyInitialized`.

### Zero-Value Guards
- Zero-value deposits are rejected
- Zero-amount withdrawals are rejected
- Zero-address recipients are rejected
- Zero-address signer initialization is rejected

---

## Getting Started

### Prerequisites

- **Node.js** ≥ 18.x
- **npm** ≥ 9.x
- **Docker** & **Docker Compose** (for containerized deployment)

### Install Dependencies

```bash
npm install
```

### Compile Contracts

```bash
npx hardhat compile
```

---

## Docker Deployment

Running `docker-compose up` will:

1. Start a local Hardhat blockchain node on port **8545**
2. Wait for the node to be healthy
3. Deploy `AuthorizationManager` and `SecureVault`
4. Log all deployed contract addresses to stdout

```bash
docker-compose up --build
```

The deployer logs will display:

```
═══════════════════════════════════════════════════════════
  DEPLOYMENT SUMMARY
═══════════════════════════════════════════════════════════

  AuthorizationManager : 0x5FbDB2315678afecb367f032d93F642f64180aa3
  SecureVault          : 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512
  Authorized Signer    : 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
  Chain ID             : 31337
  Network              : docker

═══════════════════════════════════════════════════════════
```

The RPC endpoint will be accessible at `http://localhost:8545`.

---

## Running Tests

```bash
npx hardhat test
```

### Test Coverage

| Category | Tests |
|---|---|
| Initialization | Correct setup, re-initialization blocked |
| Deposits | ETH via `receive()` and `deposit()`, zero-value rejection, multi-deposit tracking |
| Authorized Withdrawal | Valid signature → successful transfer + events |
| Replay Prevention | Same nonce reused → revert |
| Invalid Signer | Wrong key → revert |
| Insufficient Funds | Over-withdrawal → revert |
| Zero Amount | Zero-value withdrawal → revert |
| Wrong Vault | Signature for different vault → revert |
| Wrong Amount | Signed amount ≠ requested amount → revert |
| Wrong Recipient | Signed recipient ≠ actual recipient → revert |
| Multiple Withdrawals | Different nonces, all succeed |
| Nonce Tracking | `isNonceUsed()` before and after |
| Accounting Invariants | `balance == totalDeposited - totalWithdrawn` |
| Event Emission | All events correctly emitted with parameters |

---

## Manual Interaction Walkthrough

### Using Hardhat Console

```bash
# Start a local node
npx hardhat node

# In another terminal, deploy
npx hardhat run scripts/deploy.js --network localhost
```

### Generate an Authorization (JavaScript)

```javascript
const { ethers } = require("hardhat");

async function generateAuthorization() {
  const [signer] = await ethers.getSigners();

  const domain = {
    name: "AuthorizationManager",
    version: "1",
    chainId: 31337,
    verifyingContract: "<AUTH_MANAGER_ADDRESS>",
  };

  const types = {
    WithdrawalAuthorization: [
      { name: "vault", type: "address" },
      { name: "recipient", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "nonce", type: "uint256" },
    ],
  };

  const value = {
    vault: "<VAULT_ADDRESS>",
    recipient: "<RECIPIENT_ADDRESS>",
    amount: ethers.parseEther("1.0"),
    nonce: 1,
  };

  const signature = await signer.signTypedData(domain, types, value);
  console.log("Signature:", signature);
}
```

### Execute Withdrawal

```javascript
const vault = await ethers.getContractAt("SecureVault", "<VAULT_ADDRESS>");
await vault.withdraw(
  "<RECIPIENT_ADDRESS>",
  ethers.parseEther("1.0"),
  1,        // nonce
  signature // from above
);
```

---

## Assumptions & Limitations

### Assumptions

1. **Single signer** — The system uses one authorized signer. Multi-sig is out of scope.
2. **Off-chain nonce management** — The authorized signer is responsible for choosing unique nonces. The contract enforces uniqueness but does not assign nonces.
3. **Native currency only** — The vault handles ETH (native blockchain currency). ERC-20 tokens are out of scope.
4. **Trusted signer** — The signer is assumed to be a trusted entity. The system does not implement signer rotation or revocation.

### Known Limitations

1. **No nonce ordering** — Nonces can be consumed in any order. There is no sequential requirement.
2. **No expiration** — Authorizations do not expire. Once signed, they remain valid until consumed.
3. **No withdrawal limits** — There are no per-address or time-based withdrawal limits beyond the vault balance.
4. **Single AuthorizationManager** — The vault is bound to one AuthorizationManager at initialization time and cannot be changed.

---

## Project Structure

```
Governed-vault/
├── contracts/
│   ├── AuthorizationManager.sol   # Validates off-chain withdrawal permissions
│   └── SecureVault.sol            # Holds funds, executes authorized withdrawals
├── scripts/
│   └── deploy.js                  # Deployment script for both contracts
├── test/
│   └── system.spec.js             # Comprehensive test suite
├── docker/
│   ├── Dockerfile                 # Deployer container configuration
│   └── entrypoint.sh              # Waits for blockchain, then deploys
├── docker-compose.yml             # Orchestrates blockchain + deployer
├── hardhat.config.js              # Hardhat configuration
├── package.json                   # Node.js dependencies
└── README.md                      # This file
```

---

## License

MIT
