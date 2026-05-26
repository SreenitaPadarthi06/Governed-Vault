// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * @title AuthorizationManager
 * @notice Validates off-chain signed withdrawal permissions using EIP-712 typed data.
 * @dev Each authorization is bound to a specific vault, chain, recipient, amount, and nonce.
 *      Nonces are consumed exactly once to prevent replay attacks.
 */
contract AuthorizationManager {
    // ──────────────────────────────────────────────
    //  Constants
    // ──────────────────────────────────────────────

    /// @dev EIP-712 domain separator typehash
    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256(
            "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
        );

    /// @dev Withdrawal authorization struct typehash
    bytes32 private constant WITHDRAWAL_TYPEHASH =
        keccak256(
            "WithdrawalAuthorization(address vault,address recipient,uint256 amount,uint256 nonce)"
        );

    /// @dev Domain name for EIP-712
    string private constant DOMAIN_NAME = "AuthorizationManager";

    /// @dev Domain version for EIP-712
    string private constant DOMAIN_VERSION = "1";

    // ──────────────────────────────────────────────
    //  State
    // ──────────────────────────────────────────────

    /// @notice The address authorized to sign withdrawal permissions
    address public authorizedSigner;

    /// @notice Whether the contract has been initialized
    bool public initialized;

    /// @notice Tracks consumed nonces to enforce single-use authorizations
    mapping(uint256 => bool) public usedNonces;

    // ──────────────────────────────────────────────
    //  Events
    // ──────────────────────────────────────────────

    /// @notice Emitted when the contract is initialized
    event Initialized(address indexed signer);

    /// @notice Emitted when an authorization is successfully consumed
    event AuthorizationConsumed(
        address indexed vault,
        address indexed recipient,
        uint256 amount,
        uint256 indexed nonce
    );

    // ──────────────────────────────────────────────
    //  Errors
    // ──────────────────────────────────────────────

    error AlreadyInitialized();
    error InvalidSignerAddress();
    error NonceAlreadyUsed(uint256 nonce);
    error InvalidSignature();
    error InvalidRecipient();
    error InvalidAmount();

    // ──────────────────────────────────────────────
    //  Initialization
    // ──────────────────────────────────────────────

    /**
     * @notice Initializes the contract with the authorized signer address.
     * @dev Can only be called once. Reverts on subsequent calls.
     * @param _signer The address whose signatures will be accepted.
     */
    function initialize(address _signer) external {
        if (initialized) revert AlreadyInitialized();
        if (_signer == address(0)) revert InvalidSignerAddress();

        authorizedSigner = _signer;
        initialized = true;

        emit Initialized(_signer);
    }

    // ──────────────────────────────────────────────
    //  Authorization Verification
    // ──────────────────────────────────────────────

    /**
     * @notice Validates a withdrawal authorization and marks it as consumed.
     * @dev Called by the vault contract during withdrawal. Reverts on any invalid condition.
     * @param _vault     The vault contract address (must match msg context).
     * @param _recipient The address that will receive the withdrawn funds.
     * @param _amount    The exact amount authorized for withdrawal.
     * @param _nonce     Unique identifier for this authorization (single-use).
     * @param _signature The EIP-712 signature from the authorized signer.
     * @return True if the authorization is valid and was successfully consumed.
     */
    function verifyAuthorization(
        address _vault,
        address _recipient,
        uint256 _amount,
        uint256 _nonce,
        bytes calldata _signature
    ) external returns (bool) {
        // --- Checks ---
        if (_recipient == address(0)) revert InvalidRecipient();
        if (_amount == 0) revert InvalidAmount();
        if (usedNonces[_nonce]) revert NonceAlreadyUsed(_nonce);

        // Construct the EIP-712 digest
        bytes32 domainSeparator = _buildDomainSeparator();
        bytes32 structHash = keccak256(
            abi.encode(WITHDRAWAL_TYPEHASH, _vault, _recipient, _amount, _nonce)
        );
        bytes32 digest = keccak256(
            abi.encodePacked("\x19\x01", domainSeparator, structHash)
        );

        // Recover signer from signature
        address recoveredSigner = _recoverSigner(digest, _signature);
        if (recoveredSigner != authorizedSigner) revert InvalidSignature();

        // --- Effects ---
        usedNonces[_nonce] = true;

        emit AuthorizationConsumed(_vault, _recipient, _amount, _nonce);

        return true;
    }

    // ──────────────────────────────────────────────
    //  View Functions
    // ──────────────────────────────────────────────

    /**
     * @notice Checks whether a given nonce has already been consumed.
     * @param _nonce The nonce to check.
     * @return True if the nonce has been used.
     */
    function isNonceUsed(uint256 _nonce) external view returns (bool) {
        return usedNonces[_nonce];
    }

    /**
     * @notice Returns the EIP-712 domain separator for this contract.
     * @return The domain separator hash.
     */
    function getDomainSeparator() external view returns (bytes32) {
        return _buildDomainSeparator();
    }

    // ──────────────────────────────────────────────
    //  Internal Helpers
    // ──────────────────────────────────────────────

    /**
     * @dev Builds the EIP-712 domain separator using the current chain ID.
     *      Computed dynamically to remain correct after potential hard forks.
     */
    function _buildDomainSeparator() internal view returns (bytes32) {
        return
            keccak256(
                abi.encode(
                    DOMAIN_TYPEHASH,
                    keccak256(bytes(DOMAIN_NAME)),
                    keccak256(bytes(DOMAIN_VERSION)),
                    block.chainid,
                    address(this)
                )
            );
    }

    /**
     * @dev Recovers the signer address from a 65-byte ECDSA signature.
     * @param _digest    The signed message digest.
     * @param _signature The 65-byte signature (r || s || v).
     * @return The recovered signer address.
     */
    function _recoverSigner(
        bytes32 _digest,
        bytes calldata _signature
    ) internal pure returns (address) {
        if (_signature.length != 65) revert InvalidSignature();

        bytes32 r;
        bytes32 s;
        uint8 v;

        assembly {
            r := calldataload(_signature.offset)
            s := calldataload(add(_signature.offset, 32))
            v := byte(0, calldataload(add(_signature.offset, 64)))
        }

        // EIP-2: restrict s to lower half order to prevent signature malleability
        if (
            uint256(s) >
            0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0
        ) {
            revert InvalidSignature();
        }

        if (v != 27 && v != 28) revert InvalidSignature();

        address recovered = ecrecover(_digest, v, r, s);
        if (recovered == address(0)) revert InvalidSignature();

        return recovered;
    }
}
