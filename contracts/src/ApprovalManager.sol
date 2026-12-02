// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IAgentRegistry, IAgentTreasury, Action, AgentStatus} from "./interfaces/IAfterBell.sol";

/// @title ApprovalManager
/// @notice Records agent proposals and the owner's decision on them, and is the ONLY path through which a
///         treasury executes trades.
/// @dev Flow: propose (owner or the agent's designated proposer) -> approve/reject (owner only) ->
///      execute (owner only, before expiry). Replay is prevented by (a) a per-agent unique nonce that binds an
///      onchain proposal to its offchain report and (b) the one-way status machine.
///      A designated proposer (e.g. the AfterBell research service key) can only *propose*. It can never
///      approve, execute, withdraw or change limits.
contract ApprovalManager is ReentrancyGuard {
    enum Status {
        None,
        Pending,
        Approved,
        Rejected,
        Executed,
        Expired
    }

    struct Proposal {
        uint256 agentId;
        address treasury;
        address proposer;
        bytes32 actionsHash;
        bytes32 reportHash;
        bytes32 nonce;
        uint64 createdAt;
        uint64 expiresAt;
        Status status;
    }

    uint256 public constant MAX_ACTIONS = 16;
    uint64 public constant MAX_TTL = 7 days;

    IAgentRegistry public immutable registry;
    uint256 public proposalCount;
    mapping(uint256 proposalId => Proposal) internal _proposals;
    mapping(uint256 agentId => mapping(bytes32 nonce => bool)) public nonceUsed;
    mapping(uint256 agentId => address) public proposerOf;

    event ProposerSet(uint256 indexed agentId, address indexed proposer);
    event ProposalCreated(
        uint256 indexed proposalId,
        uint256 indexed agentId,
        address indexed proposer,
        bytes32 actionsHash,
        bytes32 reportHash,
        bytes32 nonce,
        uint64 expiresAt,
        Action[] actions
    );
    event ProposalApproved(uint256 indexed proposalId, uint256 indexed agentId, address indexed approver);
    event ProposalRejected(uint256 indexed proposalId, uint256 indexed agentId, address indexed rejecter, bytes32 reasonHash);
    event ProposalExecuted(uint256 indexed proposalId, uint256 indexed agentId, address indexed executor);

    error NotAgentOwner();
    error NotAuthorizedProposer();
    error AgentNotActive();
    error InvalidActions();
    error InvalidExpiry();
    error NonceAlreadyUsed();
    error InvalidStatus(Status status);
    error ProposalExpired();
    error ActionsMismatch();
    error UnknownProposal();

    constructor(IAgentRegistry registry_) {
        registry = registry_;
    }

    modifier onlyAgentOwner(uint256 agentId) {
        if (registry.agentOwner(agentId) != msg.sender) revert NotAgentOwner();
        _;
    }

    function setProposer(uint256 agentId, address proposer) external onlyAgentOwner(agentId) {
        proposerOf[agentId] = proposer;
        emit ProposerSet(agentId, proposer);
    }

    function propose(uint256 agentId, Action[] calldata actions, bytes32 reportHash, bytes32 nonce, uint64 expiresAt)
        external
        returns (uint256 proposalId)
    {
        address agentOwner_ = registry.agentOwner(agentId);
        if (msg.sender != agentOwner_ && (msg.sender != proposerOf[agentId] || msg.sender == address(0))) {
            revert NotAuthorizedProposer();
        }
        proposalId = _create(agentId, actions, reportHash, nonce, expiresAt);
    }

    /// @notice Convenience for the owner: register an offchain-reviewed proposal and approve it in one tx.
    function proposeAndApprove(
        uint256 agentId,
        Action[] calldata actions,
        bytes32 reportHash,
        bytes32 nonce,
        uint64 expiresAt
    ) external onlyAgentOwner(agentId) returns (uint256 proposalId) {
        proposalId = _create(agentId, actions, reportHash, nonce, expiresAt);
        _proposals[proposalId].status = Status.Approved;
        emit ProposalApproved(proposalId, agentId, msg.sender);
    }

    function approve(uint256 proposalId) external {
        Proposal storage p = _load(proposalId);
        if (registry.agentOwner(p.agentId) != msg.sender) revert NotAgentOwner();
        if (p.status != Status.Pending) revert InvalidStatus(p.status);
        if (block.timestamp > p.expiresAt) revert ProposalExpired();
        p.status = Status.Approved;
        emit ProposalApproved(proposalId, p.agentId, msg.sender);
    }

    /// @notice Reject a pending proposal or revoke an approval that has not been executed yet.
    function reject(uint256 proposalId, bytes32 reasonHash) external {
        Proposal storage p = _load(proposalId);
        if (registry.agentOwner(p.agentId) != msg.sender) revert NotAgentOwner();
        if (p.status != Status.Pending && p.status != Status.Approved) revert InvalidStatus(p.status);
        p.status = Status.Rejected;
        emit ProposalRejected(proposalId, p.agentId, msg.sender, reasonHash);
    }

    /// @notice Execute an approved proposal. The submitted actions must hash to the approved actions.
    function execute(uint256 proposalId, Action[] calldata actions) external nonReentrant {
        Proposal storage p = _load(proposalId);
        if (registry.agentOwner(p.agentId) != msg.sender) revert NotAgentOwner();
        if (p.status != Status.Approved) revert InvalidStatus(p.status);
        if (block.timestamp > p.expiresAt) revert ProposalExpired();
        if (registry.agentStatus(p.agentId) != AgentStatus.Active) revert AgentNotActive();
        if (keccak256(abi.encode(actions)) != p.actionsHash) revert ActionsMismatch();
        // Effects before interaction: a proposal can never be executed twice.
        p.status = Status.Executed;
        emit ProposalExecuted(proposalId, p.agentId, msg.sender);
        IAgentTreasury(p.treasury).executeActions(proposalId, actions);
    }

    function _create(uint256 agentId, Action[] calldata actions, bytes32 reportHash, bytes32 nonce, uint64 expiresAt)
        internal
        returns (uint256 proposalId)
    {
        if (registry.agentStatus(agentId) != AgentStatus.Active) revert AgentNotActive();
        if (actions.length == 0 || actions.length > MAX_ACTIONS) revert InvalidActions();
        if (expiresAt <= block.timestamp || expiresAt > block.timestamp + MAX_TTL) revert InvalidExpiry();
        if (nonceUsed[agentId][nonce]) revert NonceAlreadyUsed();
        nonceUsed[agentId][nonce] = true;

        bytes32 actionsHash = keccak256(abi.encode(actions));
        proposalId = ++proposalCount;
        _proposals[proposalId] = Proposal({
            agentId: agentId,
            treasury: registry.agentTreasury(agentId),
            proposer: msg.sender,
            actionsHash: actionsHash,
            reportHash: reportHash,
            nonce: nonce,
            createdAt: uint64(block.timestamp),
            expiresAt: expiresAt,
            status: Status.Pending
        });
        emit ProposalCreated(proposalId, agentId, msg.sender, actionsHash, reportHash, nonce, expiresAt, actions);
    }

    function _load(uint256 proposalId) internal view returns (Proposal storage p) {
        p = _proposals[proposalId];
        if (p.status == Status.None) revert UnknownProposal();
    }

    // ------------------------------------------------------------------ views

    function getProposal(uint256 proposalId) external view returns (Proposal memory p) {
        p = _proposals[proposalId];
        p.status = statusOf(proposalId);
    }

    /// @notice Effective status, reporting Pending/Approved proposals past their expiry as Expired.
    function statusOf(uint256 proposalId) public view returns (Status) {
        Proposal storage p = _proposals[proposalId];
        if ((p.status == Status.Pending || p.status == Status.Approved) && block.timestamp > p.expiresAt) {
            return Status.Expired;
        }
        return p.status;
    }

    function hashActions(Action[] calldata actions) external pure returns (bytes32) {
        return keccak256(abi.encode(actions));
    }
}
