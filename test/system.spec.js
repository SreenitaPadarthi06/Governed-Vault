const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("Authorization-Governed Vault System", function () {
  let authManager, vault;
  let deployer, signer, recipient, attacker;
  let domain, types;

  // ── Helpers ──────────────────────────────────────────────────────

  /**
   * Generates an EIP-712 signed withdrawal authorization.
   */
  async function signAuthorization(signerWallet, vaultAddr, recipientAddr, amount, nonce) {
    const signature = await signerWallet.signTypedData(domain, types, {
      vault: vaultAddr,
      recipient: recipientAddr,
      amount: amount,
      nonce: nonce,
    });
    return signature;
  }

  // ── Setup ────────────────────────────────────────────────────────

  beforeEach(async function () {
    [deployer, signer, recipient, attacker] = await ethers.getSigners();

    // Deploy AuthorizationManager
    const AuthorizationManager = await ethers.getContractFactory("AuthorizationManager");
    authManager = await AuthorizationManager.deploy();
    await authManager.waitForDeployment();

    // Initialize AuthorizationManager with the designated signer
    await authManager.initialize(signer.address);

    // Deploy SecureVault
    const SecureVault = await ethers.getContractFactory("SecureVault");
    vault = await SecureVault.deploy();
    await vault.waitForDeployment();

    // Initialize SecureVault with AuthorizationManager address
    const authManagerAddress = await authManager.getAddress();
    await vault.initialize(authManagerAddress);

    // Set up EIP-712 domain and types for signing
    domain = {
      name: "AuthorizationManager",
      version: "1",
      chainId: (await ethers.provider.getNetwork()).chainId,
      verifyingContract: authManagerAddress,
    };

    types = {
      WithdrawalAuthorization: [
        { name: "vault", type: "address" },
        { name: "recipient", type: "address" },
        { name: "amount", type: "uint256" },
        { name: "nonce", type: "uint256" },
      ],
    };
  });

  // ── Initialization Tests ─────────────────────────────────────────

  describe("Initialization", function () {
    it("should initialize AuthorizationManager correctly", async function () {
      expect(await authManager.initialized()).to.be.true;
      expect(await authManager.authorizedSigner()).to.equal(signer.address);
    });

    it("should initialize SecureVault correctly", async function () {
      expect(await vault.initialized()).to.be.true;
      const authManagerAddress = await authManager.getAddress();
      expect(await vault.authManager()).to.equal(authManagerAddress);
    });

    it("should prevent re-initialization of AuthorizationManager", async function () {
      await expect(
        authManager.initialize(attacker.address)
      ).to.be.revertedWithCustomError(authManager, "AlreadyInitialized");
    });

    it("should prevent re-initialization of SecureVault", async function () {
      await expect(
        vault.initialize(attacker.address)
      ).to.be.revertedWithCustomError(vault, "AlreadyInitialized");
    });
  });

  // ── Deposit Tests ────────────────────────────────────────────────

  describe("Deposits", function () {
    it("should accept ETH deposits via receive()", async function () {
      const depositAmount = ethers.parseEther("1.0");
      const vaultAddress = await vault.getAddress();

      await expect(
        deployer.sendTransaction({ to: vaultAddress, value: depositAmount })
      )
        .to.emit(vault, "Deposited")
        .withArgs(deployer.address, depositAmount);

      expect(await vault.getVaultBalance()).to.equal(depositAmount);
      expect(await vault.totalDeposited()).to.equal(depositAmount);
    });

    it("should accept ETH deposits via deposit()", async function () {
      const depositAmount = ethers.parseEther("2.5");

      await expect(vault.deposit({ value: depositAmount }))
        .to.emit(vault, "Deposited")
        .withArgs(deployer.address, depositAmount);

      expect(await vault.getVaultBalance()).to.equal(depositAmount);
    });

    it("should reject zero-value deposits", async function () {
      const vaultAddress = await vault.getAddress();

      await expect(
        deployer.sendTransaction({ to: vaultAddress, value: 0 })
      ).to.be.revertedWithCustomError(vault, "ZeroDeposit");
    });

    it("should track multiple deposits correctly", async function () {
      const deposit1 = ethers.parseEther("1.0");
      const deposit2 = ethers.parseEther("2.0");
      const vaultAddress = await vault.getAddress();

      await deployer.sendTransaction({ to: vaultAddress, value: deposit1 });
      await recipient.sendTransaction({ to: vaultAddress, value: deposit2 });

      expect(await vault.totalDeposited()).to.equal(deposit1 + deposit2);
      expect(await vault.getVaultBalance()).to.equal(deposit1 + deposit2);
    });
  });

  // ── Withdrawal Tests ─────────────────────────────────────────────

  describe("Withdrawals", function () {
    const depositAmount = ethers.parseEther("10.0");
    const withdrawAmount = ethers.parseEther("3.0");
    const nonce = 1;

    beforeEach(async function () {
      // Fund the vault
      const vaultAddress = await vault.getAddress();
      await deployer.sendTransaction({ to: vaultAddress, value: depositAmount });
    });

    it("should allow withdrawal with valid authorization", async function () {
      const vaultAddress = await vault.getAddress();
      const signature = await signAuthorization(
        signer,
        vaultAddress,
        recipient.address,
        withdrawAmount,
        nonce
      );

      const recipientBalanceBefore = await ethers.provider.getBalance(recipient.address);

      await expect(
        vault.withdraw(recipient.address, withdrawAmount, nonce, signature)
      )
        .to.emit(vault, "Withdrawn")
        .withArgs(recipient.address, withdrawAmount, nonce)
        .to.emit(authManager, "AuthorizationConsumed")
        .withArgs(vaultAddress, recipient.address, withdrawAmount, nonce);

      const recipientBalanceAfter = await ethers.provider.getBalance(recipient.address);
      expect(recipientBalanceAfter - recipientBalanceBefore).to.equal(withdrawAmount);

      expect(await vault.totalWithdrawn()).to.equal(withdrawAmount);
      expect(await vault.getVaultBalance()).to.equal(depositAmount - withdrawAmount);
    });

    it("should prevent replay — same nonce cannot be used twice", async function () {
      const vaultAddress = await vault.getAddress();
      const signature = await signAuthorization(
        signer,
        vaultAddress,
        recipient.address,
        withdrawAmount,
        nonce
      );

      // First withdrawal succeeds
      await vault.withdraw(recipient.address, withdrawAmount, nonce, signature);

      // Second withdrawal with same nonce should fail
      await expect(
        vault.withdraw(recipient.address, withdrawAmount, nonce, signature)
      ).to.be.revertedWithCustomError(authManager, "NonceAlreadyUsed");
    });

    it("should reject withdrawal signed by unauthorized signer", async function () {
      const vaultAddress = await vault.getAddress();
      const signature = await signAuthorization(
        attacker, // wrong signer
        vaultAddress,
        recipient.address,
        withdrawAmount,
        nonce
      );

      await expect(
        vault.withdraw(recipient.address, withdrawAmount, nonce, signature)
      ).to.be.revertedWithCustomError(authManager, "InvalidSignature");
    });

    it("should reject withdrawal when vault has insufficient funds", async function () {
      const vaultAddress = await vault.getAddress();
      const excessiveAmount = ethers.parseEther("999.0");
      const signature = await signAuthorization(
        signer,
        vaultAddress,
        recipient.address,
        excessiveAmount,
        nonce
      );

      await expect(
        vault.withdraw(recipient.address, excessiveAmount, nonce, signature)
      ).to.be.revertedWithCustomError(vault, "InsufficientVaultBalance");
    });

    it("should reject withdrawal with zero amount", async function () {
      const vaultAddress = await vault.getAddress();
      const zeroAmount = 0n;
      const signature = await signAuthorization(
        signer,
        vaultAddress,
        recipient.address,
        zeroAmount,
        nonce
      );

      await expect(
        vault.withdraw(recipient.address, zeroAmount, nonce, signature)
      ).to.be.revertedWithCustomError(authManager, "InvalidAmount");
    });

    it("should reject withdrawal with zero recipient address", async function () {
      const vaultAddress = await vault.getAddress();
      const signature = await signAuthorization(
        signer,
        vaultAddress,
        ethers.ZeroAddress,
        withdrawAmount,
        nonce
      );

      await expect(
        vault.withdraw(ethers.ZeroAddress, withdrawAmount, nonce, signature)
      ).to.be.revertedWithCustomError(authManager, "InvalidRecipient");
    });

    it("should reject authorization signed for a different vault", async function () {
      const fakeVaultAddress = attacker.address; // not the real vault
      const signature = await signAuthorization(
        signer,
        fakeVaultAddress,
        recipient.address,
        withdrawAmount,
        nonce
      );

      // The vault passes address(this) as the vault param, so the signature won't match
      await expect(
        vault.withdraw(recipient.address, withdrawAmount, nonce, signature)
      ).to.be.revertedWithCustomError(authManager, "InvalidSignature");
    });

    it("should reject authorization signed for a different amount", async function () {
      const vaultAddress = await vault.getAddress();
      const differentAmount = ethers.parseEther("5.0");
      const signature = await signAuthorization(
        signer,
        vaultAddress,
        recipient.address,
        differentAmount, // sign for 5 ETH
        nonce
      );

      // But try to withdraw 3 ETH
      await expect(
        vault.withdraw(recipient.address, withdrawAmount, nonce, signature)
      ).to.be.revertedWithCustomError(authManager, "InvalidSignature");
    });

    it("should reject authorization signed for a different recipient", async function () {
      const vaultAddress = await vault.getAddress();
      const signature = await signAuthorization(
        signer,
        vaultAddress,
        attacker.address, // signed for attacker
        withdrawAmount,
        nonce
      );

      // But try to withdraw to recipient
      await expect(
        vault.withdraw(recipient.address, withdrawAmount, nonce, signature)
      ).to.be.revertedWithCustomError(authManager, "InvalidSignature");
    });

    it("should allow multiple withdrawals with different nonces", async function () {
      const vaultAddress = await vault.getAddress();
      const amount1 = ethers.parseEther("1.0");
      const amount2 = ethers.parseEther("2.0");
      const amount3 = ethers.parseEther("3.0");

      const sig1 = await signAuthorization(signer, vaultAddress, recipient.address, amount1, 100);
      const sig2 = await signAuthorization(signer, vaultAddress, recipient.address, amount2, 200);
      const sig3 = await signAuthorization(signer, vaultAddress, recipient.address, amount3, 300);

      await vault.withdraw(recipient.address, amount1, 100, sig1);
      await vault.withdraw(recipient.address, amount2, 200, sig2);
      await vault.withdraw(recipient.address, amount3, 300, sig3);

      expect(await vault.totalWithdrawn()).to.equal(amount1 + amount2 + amount3);
      expect(await vault.getVaultBalance()).to.equal(
        depositAmount - amount1 - amount2 - amount3
      );
    });
  });

  // ── Nonce Tracking Tests ──────────────────────────────────────────

  describe("Nonce Tracking", function () {
    it("should correctly report nonce usage", async function () {
      const vaultAddress = await vault.getAddress();
      const depositAmount = ethers.parseEther("10.0");
      const withdrawAmount = ethers.parseEther("1.0");
      const nonce = 42;

      await deployer.sendTransaction({ to: vaultAddress, value: depositAmount });

      expect(await authManager.isNonceUsed(nonce)).to.be.false;

      const signature = await signAuthorization(
        signer,
        vaultAddress,
        recipient.address,
        withdrawAmount,
        nonce
      );
      await vault.withdraw(recipient.address, withdrawAmount, nonce, signature);

      expect(await authManager.isNonceUsed(nonce)).to.be.true;
    });
  });

  // ── Accounting Invariants ─────────────────────────────────────────

  describe("Accounting Invariants", function () {
    it("should maintain balance = totalDeposited - totalWithdrawn", async function () {
      const vaultAddress = await vault.getAddress();
      const deposit = ethers.parseEther("5.0");
      const withdraw1 = ethers.parseEther("1.0");
      const withdraw2 = ethers.parseEther("2.0");

      await deployer.sendTransaction({ to: vaultAddress, value: deposit });

      const sig1 = await signAuthorization(signer, vaultAddress, recipient.address, withdraw1, 1);
      await vault.withdraw(recipient.address, withdraw1, 1, sig1);

      const sig2 = await signAuthorization(signer, vaultAddress, recipient.address, withdraw2, 2);
      await vault.withdraw(recipient.address, withdraw2, 2, sig2);

      const totalDep = await vault.totalDeposited();
      const totalWith = await vault.totalWithdrawn();
      const balance = await vault.getVaultBalance();

      expect(balance).to.equal(totalDep - totalWith);
      expect(await vault.getNetDeposits()).to.equal(balance);
    });
  });

  // ── Event Emission Tests ──────────────────────────────────────────

  describe("Event Emission", function () {
    it("should emit Deposited event on deposit", async function () {
      const amount = ethers.parseEther("1.0");
      const vaultAddress = await vault.getAddress();

      await expect(
        deployer.sendTransaction({ to: vaultAddress, value: amount })
      )
        .to.emit(vault, "Deposited")
        .withArgs(deployer.address, amount);
    });

    it("should emit Withdrawn and AuthorizationConsumed events on withdrawal", async function () {
      const vaultAddress = await vault.getAddress();
      const depositAmount = ethers.parseEther("5.0");
      const withdrawAmount = ethers.parseEther("1.0");
      const nonce = 99;

      await deployer.sendTransaction({ to: vaultAddress, value: depositAmount });

      const signature = await signAuthorization(
        signer,
        vaultAddress,
        recipient.address,
        withdrawAmount,
        nonce
      );

      const tx = vault.withdraw(recipient.address, withdrawAmount, nonce, signature);

      await expect(tx)
        .to.emit(vault, "Withdrawn")
        .withArgs(recipient.address, withdrawAmount, nonce);

      await expect(tx)
        .to.emit(authManager, "AuthorizationConsumed")
        .withArgs(vaultAddress, recipient.address, withdrawAmount, nonce);
    });

    it("should emit Initialized events during setup", async function () {
      // Deploy fresh contracts to test initialization events
      const AM = await ethers.getContractFactory("AuthorizationManager");
      const newAM = await AM.deploy();
      await newAM.waitForDeployment();

      await expect(newAM.initialize(signer.address))
        .to.emit(newAM, "Initialized")
        .withArgs(signer.address);

      const SV = await ethers.getContractFactory("SecureVault");
      const newVault = await SV.deploy();
      await newVault.waitForDeployment();

      const newAMAddr = await newAM.getAddress();
      await expect(newVault.initialize(newAMAddr))
        .to.emit(newVault, "Initialized")
        .withArgs(newAMAddr);
    });
  });
});
