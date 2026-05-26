const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();

  console.log("═══════════════════════════════════════════════════════════");
  console.log("  Authorization-Governed Vault System — Deployment");
  console.log("═══════════════════════════════════════════════════════════");
  console.log("");
  console.log("  Deployer address :", deployer.address);
  console.log("  Network          :", hre.network.name);

  const network = await hre.ethers.provider.getNetwork();
  console.log("  Chain ID         :", network.chainId.toString());
  console.log("");

  // ── Step 1: Deploy AuthorizationManager ──────────────────────────
  console.log("[1/4] Deploying AuthorizationManager...");
  const AuthorizationManager = await hre.ethers.getContractFactory("AuthorizationManager");
  const authManager = await AuthorizationManager.deploy();
  await authManager.waitForDeployment();
  const authManagerAddress = await authManager.getAddress();
  console.log("  ✓ AuthorizationManager deployed at:", authManagerAddress);

  // ── Step 2: Initialize AuthorizationManager ──────────────────────
  console.log("[2/4] Initializing AuthorizationManager with signer...");
  const initAuthTx = await authManager.initialize(deployer.address);
  await initAuthTx.wait();
  console.log("  ✓ AuthorizationManager initialized with signer:", deployer.address);

  // ── Step 3: Deploy SecureVault ───────────────────────────────────
  console.log("[3/4] Deploying SecureVault...");
  const SecureVault = await hre.ethers.getContractFactory("SecureVault");
  const vault = await SecureVault.deploy();
  await vault.waitForDeployment();
  const vaultAddress = await vault.getAddress();
  console.log("  ✓ SecureVault deployed at:", vaultAddress);

  // ── Step 4: Initialize SecureVault ───────────────────────────────
  console.log("[4/4] Initializing SecureVault with AuthorizationManager...");
  const initVaultTx = await vault.initialize(authManagerAddress);
  await initVaultTx.wait();
  console.log("  ✓ SecureVault initialized with AuthorizationManager:", authManagerAddress);

  // ── Summary ──────────────────────────────────────────────────────
  console.log("");
  console.log("═══════════════════════════════════════════════════════════");
  console.log("  DEPLOYMENT SUMMARY");
  console.log("═══════════════════════════════════════════════════════════");
  console.log("");
  console.log("  AuthorizationManager :", authManagerAddress);
  console.log("  SecureVault          :", vaultAddress);
  console.log("  Authorized Signer    :", deployer.address);
  console.log("  Chain ID             :", network.chainId.toString());
  console.log("  Network              :", hre.network.name);
  console.log("");
  console.log("═══════════════════════════════════════════════════════════");
  console.log("  Deployment complete. System is ready.");
  console.log("═══════════════════════════════════════════════════════════");

  return {
    authManager: authManagerAddress,
    vault: vaultAddress,
    signer: deployer.address,
    chainId: network.chainId.toString(),
  };
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Deployment failed:", error);
    process.exit(1);
  });
