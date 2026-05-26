// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * @title SecureVault
 * @notice Holds native currency and permits withdrawals only after
 *         explicit authorization from an AuthorizationManager contract.
 * @dev Follows Checks-Effects-Interactions pattern. The vault never performs
 *      cryptographic verification itself — it delegates entirely to the
 *      AuthorizationManager.
 */

interface IAuthorizationManager {
    function verifyAuthorization(
        address vault,
        address recipient,
        uint256 amount,
        uint256 nonce,
        bytes calldata signature
    ) external returns (bool);
}

contract SecureVault {
    // ──────────────────────────────────────────────
    //  State
    // ──────────────────────────────────────────────

    /// @notice Reference to the AuthorizationManager contract
    IAuthorizationManager public authManager;

    /// @notice Whether the contract has been initialized
    bool public initialized;

    /// @notice Total amount of native currency deposited into the vault
    uint256 public totalDeposited;

    /// @notice Total amount of native currency withdrawn from the vault
    uint256 public totalWithdrawn;

    /// @notice Reentrancy guard state
    bool private _locked;

    // ──────────────────────────────────────────────
    //  Events
    // ──────────────────────────────────────────────

    /// @notice Emitted when the contract is initialized
    event Initialized(address indexed authorizationManager);

    /// @notice Emitted when native currency is deposited
    event Deposited(address indexed sender, uint256 amount);

    /// @notice Emitted when a successful withdrawal occurs
    event Withdrawn(
        address indexed recipient,
        uint256 amount,
        uint256 indexed nonce
    );

    // ──────────────────────────────────────────────
    //  Errors
    // ──────────────────────────────────────────────

    error AlreadyInitialized();
    error InvalidAuthManagerAddress();
    error InsufficientVaultBalance();
    error AuthorizationFailed();
    error TransferFailed();
    error ZeroDeposit();
    error ReentrancyGuard();

    // ──────────────────────────────────────────────
    //  Modifiers
    // ──────────────────────────────────────────────

    /// @dev Prevents reentrancy attacks
    modifier nonReentrant() {
        if (_locked) revert ReentrancyGuard();
        _locked = true;
        _;
        _locked = false;
    }

    // ──────────────────────────────────────────────
    //  Initialization
    // ──────────────────────────────────────────────

    /**
     * @notice Initializes the vault with the AuthorizationManager address.
     * @dev Can only be called once. Reverts on subsequent calls.
     * @param _authManager The address of the deployed AuthorizationManager.
     */
    function initialize(address _authManager) external {
        if (initialized) revert AlreadyInitialized();
        if (_authManager == address(0)) revert InvalidAuthManagerAddress();

        authManager = IAuthorizationManager(_authManager);
        initialized = true;

        emit Initialized(_authManager);
    }

    // ──────────────────────────────────────────────
    //  Deposits
    // ──────────────────────────────────────────────

    /**
     * @notice Accepts native currency deposits from any address.
     * @dev Emits a Deposited event. Reverts on zero-value deposits.
     */
    receive() external payable {
        if (msg.value == 0) revert ZeroDeposit();

        totalDeposited += msg.value;

        emit Deposited(msg.sender, msg.value);
    }

    /**
     * @notice Explicit deposit function for clarity.
     * @dev Equivalent to sending ETH directly to the contract.
     */
    function deposit() external payable {
        if (msg.value == 0) revert ZeroDeposit();

        totalDeposited += msg.value;

        emit Deposited(msg.sender, msg.value);
    }

    // ──────────────────────────────────────────────
    //  Withdrawals
    // ──────────────────────────────────────────────

    /**
     * @notice Withdraws funds after verifying authorization through the AuthorizationManager.
     * @dev Follows Checks-Effects-Interactions:
     *      1. Checks: balance sufficiency
     *      2. Effects: calls AuthorizationManager (state update in AM), updates local accounting
     *      3. Interactions: transfers ETH
     * @param _recipient The address to receive the funds.
     * @param _amount    The amount to withdraw (in wei).
     * @param _nonce     The unique authorization nonce.
     * @param _signature The EIP-712 signature from the authorized signer.
     */
    function withdraw(
        address _recipient,
        uint256 _amount,
        uint256 _nonce,
        bytes calldata _signature
    ) external nonReentrant {
        // --- Checks ---
        if (address(this).balance < _amount) revert InsufficientVaultBalance();

        // --- Authorization (delegates to AuthorizationManager) ---
        // The AuthorizationManager will:
        //   - Validate the signature
        //   - Check and consume the nonce
        //   - Revert if anything is invalid
        bool authorized = authManager.verifyAuthorization(
            address(this),
            _recipient,
            _amount,
            _nonce,
            _signature
        );

        if (!authorized) revert AuthorizationFailed();

        // --- Effects ---
        totalWithdrawn += _amount;

        // --- Interactions ---
        (bool success, ) = _recipient.call{value: _amount}("");
        if (!success) revert TransferFailed();

        emit Withdrawn(_recipient, _amount, _nonce);
    }

    // ──────────────────────────────────────────────
    //  View Functions
    // ──────────────────────────────────────────────

    /**
     * @notice Returns the current ETH balance held by the vault.
     * @return The vault balance in wei.
     */
    function getVaultBalance() external view returns (uint256) {
        return address(this).balance;
    }

    /**
     * @notice Returns net deposits (totalDeposited - totalWithdrawn).
     * @return The net deposit amount tracked by accounting.
     */
    function getNetDeposits() external view returns (uint256) {
        return totalDeposited - totalWithdrawn;
    }
}
