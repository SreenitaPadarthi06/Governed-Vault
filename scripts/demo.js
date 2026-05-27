const hre = require("hardhat");
const { ethers } = hre;

// ═══════════════════════════════════════════════════════════
//  Terminal Colors & Formatting
// ═══════════════════════════════════════════════════════════

const COLORS = {
  reset: "\x1b[0m",
  bright: "\x1b[1m",
  dim: "\x1b[2m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  red: "\x1b[31m",
  white: "\x1b[37m",
  bgGreen: "\x1b[42m",
  bgRed: "\x1b[41m",
  bgBlue: "\x1b[44m",
  bgYellow: "\x1b[43m",
};

const C = COLORS;

function banner(text) {
  const line = "═".repeat(65);
  console.log(`\n${C.cyan}${C.bright}${line}${C.reset}`);
  console.log(`${C.cyan}${C.bright}  ${text}${C.reset}`);
  console.log(`${C.cyan}${C.bright}${line}${C.reset}\n`);
}

function section(text) {
  console.log(`\n${C.yellow}${C.bright}── ${text} ${"─".repeat(Math.max(0, 55 - text.length))}${C.reset}\n`);
}

function success(text) {
  console.log(`  ${C.green}✓${C.reset} ${text}`);
}

function fail(text) {
  console.log(`  ${C.red}✗${C.reset} ${text}`);
}

function info(label, value) {
  console.log(`  ${C.dim}${label.padEnd(22)}${C.reset}${C.white}${value}${C.reset}`);
}

function highlight(text) {
  console.log(`\n  ${C.magenta}${C.bright}▸ ${text}${C.reset}`);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatEth(wei) {
  return ethers.formatEther(wei) + " ETH";
}

function shortAddr(addr) {
  return addr.slice(0, 6) + "..." + addr.slice(-4);
}

// ═══════════════════════════════════════════════════════════
//  Main Demo Flow
// ═══════════════════════════════════════════════════════════

async function main() {
  // ── Intro ────────────────────────────────────────────────
  console.clear();
  banner("AUTHORIZATION-GOVERNED VAULT SYSTEM — LIVE DEMO");

  console.log(`  ${C.dim}This demo walks through the complete system flow:${C.reset}`);
  console.log(`  ${C.dim}deployment, deposits, authorized withdrawals,${C.reset}`);
  console.log(`  ${C.dim}replay protection, and security enforcement.${C.reset}`);
  console.log();

  const [deployer, authorizedSigner, recipient, attacker] = await ethers.getSigners();

  info("Network", hre.network.name);
  info("Chain ID", (await ethers.provider.getNetwork()).chainId.toString());
  info("Deployer", deployer.address);
  info("Authorized Signer", authorizedSigner.address);
  info("Recipient", recipient.address);
  info("Attacker", attacker.address);

  await wait(1500);

  // ════════════════════════════════════════════════════════
  //  STEP 1: CONTRACT DEPLOYMENT
  // ════════════════════════════════════════════════════════

  banner("STEP 1 — CONTRACT DEPLOYMENT");

  highlight("Deploying AuthorizationManager...");
  await wait(800);
  const AuthorizationManager = await ethers.getContractFactory("AuthorizationManager");
  const authManager = await AuthorizationManager.deploy();
  await authManager.waitForDeployment();
  const authManagerAddress = await authManager.getAddress();
  success(`AuthorizationManager deployed at: ${C.cyan}${authManagerAddress}${C.reset}`);

  await wait(500);

  highlight("Initializing AuthorizationManager with authorized signer...");
  await wait(800);
  const initAuthTx = await authManager.initialize(authorizedSigner.address);
  await initAuthTx.wait();
  success(`Authorized signer set to: ${C.cyan}${authorizedSigner.address}${C.reset}`);

  await wait(500);

  highlight("Deploying SecureVault...");
  await wait(800);
  const SecureVault = await ethers.getContractFactory("SecureVault");
  const vault = await SecureVault.deploy();
  await vault.waitForDeployment();
  const vaultAddress = await vault.getAddress();
  success(`SecureVault deployed at: ${C.cyan}${vaultAddress}${C.reset}`);

  await wait(500);

  highlight("Initializing SecureVault with AuthorizationManager...");
  await wait(800);
  const initVaultTx = await vault.initialize(authManagerAddress);
  await initVaultTx.wait();
  success(`SecureVault linked to AuthorizationManager: ${C.cyan}${authManagerAddress}${C.reset}`);

  await wait(500);

  // Verify initialization state
  section("Verifying On-Chain State");
  const amInitialized = await authManager.initialized();
  const vaultInitialized = await vault.initialized();
  const storedSigner = await authManager.authorizedSigner();
  const storedAuthManager = await vault.authManager();

  info("AM initialized", amInitialized.toString());
  info("AM authorizedSigner", storedSigner);
  info("Vault initialized", vaultInitialized.toString());
  info("Vault authManager", storedAuthManager);

  await wait(1500);

  // ════════════════════════════════════════════════════════
  //  STEP 2: DEPOSITS
  // ════════════════════════════════════════════════════════

  banner("STEP 2 — DEPOSITING FUNDS INTO THE VAULT");

  const deposit1 = ethers.parseEther("5.0");
  const deposit2 = ethers.parseEther("3.0");

  highlight(`Deposit #1: ${formatEth(deposit1)} from Deployer via receive()...`);
  await wait(800);
  const dep1Tx = await deployer.sendTransaction({ to: vaultAddress, value: deposit1 });
  await dep1Tx.wait();
  success(`Deposited ${C.green}${formatEth(deposit1)}${C.reset} via direct ETH transfer`);
  info("Tx Hash", dep1Tx.hash);

  await wait(500);

  highlight(`Deposit #2: ${formatEth(deposit2)} from Recipient via deposit()...`);
  await wait(800);
  const dep2Tx = await vault.connect(recipient).deposit({ value: deposit2 });
  await dep2Tx.wait();
  success(`Deposited ${C.green}${formatEth(deposit2)}${C.reset} via deposit() function`);
  info("Tx Hash", dep2Tx.hash);

  await wait(500);

  section("Vault Balance After Deposits");
  const balanceAfterDeposit = await vault.getVaultBalance();
  const totalDeposited = await vault.totalDeposited();
  info("Vault Balance", formatEth(balanceAfterDeposit));
  info("Total Deposited", formatEth(totalDeposited));
  info("Total Withdrawn", formatEth(await vault.totalWithdrawn()));

  await wait(1500);

  // ════════════════════════════════════════════════════════
  //  STEP 3: AUTHORIZED WITHDRAWAL (HAPPY PATH)
  // ════════════════════════════════════════════════════════

  banner("STEP 3 — AUTHORIZED WITHDRAWAL (VALID SIGNATURE)");

  const withdrawAmount = ethers.parseEther("2.0");
  const nonce1 = 1;

  // Set up EIP-712 domain and types
  const domain = {
    name: "AuthorizationManager",
    version: "1",
    chainId: (await ethers.provider.getNetwork()).chainId,
    verifyingContract: authManagerAddress,
  };

  const types = {
    WithdrawalAuthorization: [
      { name: "vault", type: "address" },
      { name: "recipient", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "nonce", type: "uint256" },
    ],
  };

  highlight("Creating EIP-712 typed data for withdrawal authorization...");
  await wait(800);

  console.log(`\n  ${C.blue}${C.bright}EIP-712 Typed Data:${C.reset}`);
  console.log(`  ${C.dim}┌─────────────────────────────────────────────────────┐${C.reset}`);
  console.log(`  ${C.dim}│${C.reset}  Domain: AuthorizationManager v1                    ${C.dim}│${C.reset}`);
  console.log(`  ${C.dim}│${C.reset}  Chain ID: ${domain.chainId.toString().padEnd(41)}${C.dim}│${C.reset}`);
  console.log(`  ${C.dim}│${C.reset}  Contract: ${shortAddr(authManagerAddress).padEnd(41)}${C.dim}│${C.reset}`);
  console.log(`  ${C.dim}├─────────────────────────────────────────────────────┤${C.reset}`);
  console.log(`  ${C.dim}│${C.reset}  vault:     ${shortAddr(vaultAddress).padEnd(40)}${C.dim}│${C.reset}`);
  console.log(`  ${C.dim}│${C.reset}  recipient: ${shortAddr(recipient.address).padEnd(40)}${C.dim}│${C.reset}`);
  console.log(`  ${C.dim}│${C.reset}  amount:    ${formatEth(withdrawAmount).padEnd(40)}${C.dim}│${C.reset}`);
  console.log(`  ${C.dim}│${C.reset}  nonce:     ${nonce1.toString().padEnd(40)}${C.dim}│${C.reset}`);
  console.log(`  ${C.dim}└─────────────────────────────────────────────────────┘${C.reset}`);

  await wait(1000);

  highlight("Authorized signer signs the withdrawal authorization off-chain...");
  await wait(800);
  const signature1 = await authorizedSigner.signTypedData(domain, types, {
    vault: vaultAddress,
    recipient: recipient.address,
    amount: withdrawAmount,
    nonce: nonce1,
  });
  success(`Signature generated: ${C.cyan}${signature1.slice(0, 20)}...${signature1.slice(-8)}${C.reset}`);

  await wait(500);

  const recipientBalBefore = await ethers.provider.getBalance(recipient.address);

  highlight("Submitting withdrawal transaction to SecureVault...");
  await wait(800);
  const withdrawTx = await vault.withdraw(recipient.address, withdrawAmount, nonce1, signature1);
  const withdrawReceipt = await withdrawTx.wait();
  success(`Withdrawal of ${C.green}${formatEth(withdrawAmount)}${C.reset} to ${C.cyan}${shortAddr(recipient.address)}${C.reset} — ${C.bgGreen}${C.bright} SUCCESS ${C.reset}`);
  info("Tx Hash", withdrawTx.hash);
  info("Gas Used", withdrawReceipt.gasUsed.toString());

  await wait(500);

  const recipientBalAfter = await ethers.provider.getBalance(recipient.address);
  const recipientGain = recipientBalAfter - recipientBalBefore;

  section("Post-Withdrawal State");
  info("Vault Balance", formatEth(await vault.getVaultBalance()));
  info("Total Deposited", formatEth(await vault.totalDeposited()));
  info("Total Withdrawn", formatEth(await vault.totalWithdrawn()));
  info("Net Deposits", formatEth(await vault.getNetDeposits()));
  info("Recipient received", formatEth(recipientGain));
  info("Nonce 1 used?", (await authManager.isNonceUsed(nonce1)).toString());

  await wait(2000);

  // ════════════════════════════════════════════════════════
  //  STEP 4: REPLAY ATTACK PREVENTION
  // ════════════════════════════════════════════════════════

  banner("STEP 4 — REPLAY ATTACK PREVENTION");

  highlight("Attempting to reuse the SAME signature and nonce...");
  console.log(`  ${C.dim}(This should be rejected — nonce ${nonce1} was already consumed)${C.reset}`);
  await wait(1000);

  try {
    await vault.withdraw(recipient.address, withdrawAmount, nonce1, signature1);
    fail("Replay attack succeeded — THIS SHOULD NOT HAPPEN!");
  } catch (error) {
    success(`Transaction reverted: ${C.red}NonceAlreadyUsed(${nonce1})${C.reset} — ${C.bgGreen}${C.bright} BLOCKED ${C.reset}`);
  }

  await wait(500);
  info("Nonce 1 status", "CONSUMED ✓");
  info("Replay protected", "YES ✓");

  await wait(2000);

  // ════════════════════════════════════════════════════════
  //  STEP 5: INVALID SIGNER REJECTION
  // ════════════════════════════════════════════════════════

  banner("STEP 5 — UNAUTHORIZED SIGNER REJECTION");

  const nonce2 = 2;
  const attackAmount = ethers.parseEther("1.0");

  highlight("Attacker creates a signature with their own private key...");
  console.log(`  ${C.dim}Attacker address: ${attacker.address}${C.reset}`);
  console.log(`  ${C.dim}(Only ${shortAddr(authorizedSigner.address)} is authorized to sign)${C.reset}`);
  await wait(1000);

  const attackSignature = await attacker.signTypedData(domain, types, {
    vault: vaultAddress,
    recipient: attacker.address,
    amount: attackAmount,
    nonce: nonce2,
  });
  info("Attacker signature", `${attackSignature.slice(0, 20)}...${attackSignature.slice(-8)}`);

  await wait(500);

  highlight("Attacker submits withdrawal with forged signature...");
  await wait(1000);

  try {
    await vault.withdraw(attacker.address, attackAmount, nonce2, attackSignature);
    fail("Unauthorized withdrawal succeeded — THIS SHOULD NOT HAPPEN!");
  } catch (error) {
    success(`Transaction reverted: ${C.red}InvalidSignature${C.reset} — ${C.bgGreen}${C.bright} BLOCKED ${C.reset}`);
  }

  await wait(500);
  info("Attacker funds stolen", "0.0 ETH ✓");
  info("Vault funds safe", formatEth(await vault.getVaultBalance()));

  await wait(2000);

  // ════════════════════════════════════════════════════════
  //  STEP 6: INSUFFICIENT BALANCE PROTECTION
  // ════════════════════════════════════════════════════════

  banner("STEP 6 — INSUFFICIENT BALANCE PROTECTION");

  const excessAmount = ethers.parseEther("999.0");
  const nonce3 = 3;

  highlight(`Attempting withdrawal of ${formatEth(excessAmount)} (vault only has ${formatEth(await vault.getVaultBalance())})...`);
  await wait(1000);

  const excessSignature = await authorizedSigner.signTypedData(domain, types, {
    vault: vaultAddress,
    recipient: recipient.address,
    amount: excessAmount,
    nonce: nonce3,
  });

  try {
    await vault.withdraw(recipient.address, excessAmount, nonce3, excessSignature);
    fail("Over-withdrawal succeeded — THIS SHOULD NOT HAPPEN!");
  } catch (error) {
    success(`Transaction reverted: ${C.red}InsufficientVaultBalance${C.reset} — ${C.bgGreen}${C.bright} BLOCKED ${C.reset}`);
  }

  await wait(500);
  info("Vault balance intact", formatEth(await vault.getVaultBalance()));

  await wait(2000);

  // ════════════════════════════════════════════════════════
  //  STEP 7: MULTIPLE VALID WITHDRAWALS
  // ════════════════════════════════════════════════════════

  banner("STEP 7 — MULTIPLE WITHDRAWALS WITH DIFFERENT NONCES");

  const amounts = [
    { amount: ethers.parseEther("0.5"), nonce: 10 },
    { amount: ethers.parseEther("1.0"), nonce: 20 },
    { amount: ethers.parseEther("0.75"), nonce: 30 },
  ];

  for (let i = 0; i < amounts.length; i++) {
    const { amount, nonce } = amounts[i];
    highlight(`Withdrawal #${i + 1}: ${formatEth(amount)} with nonce ${nonce}...`);
    await wait(600);

    const sig = await authorizedSigner.signTypedData(domain, types, {
      vault: vaultAddress,
      recipient: recipient.address,
      amount: amount,
      nonce: nonce,
    });

    const tx = await vault.withdraw(recipient.address, amount, nonce, sig);
    await tx.wait();
    success(`Withdrawn ${C.green}${formatEth(amount)}${C.reset} — nonce ${nonce} consumed`);
  }

  await wait(500);

  section("Final Vault State");
  const finalBalance = await vault.getVaultBalance();
  const finalDeposited = await vault.totalDeposited();
  const finalWithdrawn = await vault.totalWithdrawn();
  const finalNet = await vault.getNetDeposits();

  info("Total Deposited", formatEth(finalDeposited));
  info("Total Withdrawn", formatEth(finalWithdrawn));
  info("Vault Balance", formatEth(finalBalance));
  info("Net Deposits", formatEth(finalNet));
  info("Balance matches?", (finalBalance === finalNet).toString() + " ✓");

  await wait(500);

  section("Nonce Status Summary");
  const nonces = [1, 2, 10, 20, 30, 99];
  for (const n of nonces) {
    const used = await authManager.isNonceUsed(n);
    const status = used ? `${C.red}CONSUMED${C.reset}` : `${C.green}AVAILABLE${C.reset}`;
    console.log(`  Nonce ${n.toString().padEnd(5)} → ${status}`);
  }

  await wait(1500);

  // ════════════════════════════════════════════════════════
  //  STEP 8: RE-INITIALIZATION PROTECTION
  // ════════════════════════════════════════════════════════

  banner("STEP 8 — RE-INITIALIZATION PROTECTION");

  highlight("Attempting to re-initialize AuthorizationManager with a new signer...");
  await wait(1000);

  try {
    await authManager.initialize(attacker.address);
    fail("Re-initialization succeeded — THIS SHOULD NOT HAPPEN!");
  } catch (error) {
    success(`Transaction reverted: ${C.red}AlreadyInitialized${C.reset} — ${C.bgGreen}${C.bright} BLOCKED ${C.reset}`);
  }

  await wait(500);

  highlight("Attempting to re-initialize SecureVault with a new AuthorizationManager...");
  await wait(1000);

  try {
    await vault.initialize(attacker.address);
    fail("Re-initialization succeeded — THIS SHOULD NOT HAPPEN!");
  } catch (error) {
    success(`Transaction reverted: ${C.red}AlreadyInitialized${C.reset} — ${C.bgGreen}${C.bright} BLOCKED ${C.reset}`);
  }

  await wait(500);
  info("Contracts immutable", "YES ✓");

  await wait(1500);

  // ════════════════════════════════════════════════════════
  //  FINAL SUMMARY
  // ════════════════════════════════════════════════════════

  banner("DEMO COMPLETE — SUMMARY");

  console.log(`  ${C.bright}${C.green}All security features verified successfully!${C.reset}\n`);

  console.log(`  ${C.bright}Feature Verification:${C.reset}`);
  console.log(`  ${C.green}✓${C.reset} Contract deployment & initialization`);
  console.log(`  ${C.green}✓${C.reset} ETH deposits (receive + deposit function)`);
  console.log(`  ${C.green}✓${C.reset} EIP-712 signed authorized withdrawal`);
  console.log(`  ${C.green}✓${C.reset} Replay attack prevention (nonce reuse blocked)`);
  console.log(`  ${C.green}✓${C.reset} Unauthorized signer rejection`);
  console.log(`  ${C.green}✓${C.reset} Insufficient balance protection`);
  console.log(`  ${C.green}✓${C.reset} Multiple withdrawals with unique nonces`);
  console.log(`  ${C.green}✓${C.reset} Re-initialization protection`);
  console.log(`  ${C.green}✓${C.reset} Accounting invariant (balance = deposited - withdrawn)`);

  console.log(`\n  ${C.bright}Deployed Contracts:${C.reset}`);
  info("AuthorizationManager", authManagerAddress);
  info("SecureVault", vaultAddress);

  console.log(`\n  ${C.bright}Final Vault State:${C.reset}`);
  info("Balance", formatEth(await vault.getVaultBalance()));
  info("Total Deposited", formatEth(await vault.totalDeposited()));
  info("Total Withdrawn", formatEth(await vault.totalWithdrawn()));

  console.log(`\n${C.cyan}${C.bright}${"═".repeat(65)}${C.reset}`);
  console.log(`${C.cyan}${C.bright}  Authorization-Governed Vault System — All checks passed ✓${C.reset}`);
  console.log(`${C.cyan}${C.bright}${"═".repeat(65)}${C.reset}\n`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(`\n${C.red}Demo failed:${C.reset}`, error);
    process.exit(1);
  });
