// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {AgentTreasury} from "./AgentTreasury.sol";
import {RiskLimits, AgentStatus} from "./interfaces/IAfterBell.sol";

/// @title AgentRegistry
/// @notice Registers AfterBell agents, binds each one to its owner and deploys its dedicated treasury.
/// @dev The protocol admin curates the global asset allowlist (only verified token contracts) and the swap
///      adapter allowlist. The admin can NOT move user funds, approve proposals or change agent mandates.
contract AgentRegistry is Ownable2Step {
    struct Agent {
        address owner;
        address treasury;
        bytes32 mandateHash;
        AgentStatus status;
        uint64 createdAt;
        string metadataURI;
    }

    address public immutable treasuryImplementation;
    address public approvalManager;
    address public guardian;

    uint256 public agentCount;
    mapping(uint256 agentId => Agent) internal _agents;
    mapping(address owner => uint256[]) internal _ownerAgents;

    mapping(address token => bool) public isSupportedAsset;
    mapping(address adapter => bool) public isApprovedAdapter;

    event AgentCreated(
        uint256 indexed agentId,
        address indexed owner,
        address indexed treasury,
        bytes32 mandateHash,
        address denominationAsset,
        string metadataURI
    );
    event AgentStatusChanged(uint256 indexed agentId, AgentStatus status);
    event MandateUpdated(uint256 indexed agentId, bytes32 mandateHash, string metadataURI);
    event SupportedAssetUpdated(address indexed token, bool supported);
    event AdapterUpdated(address indexed adapter, bool approved);
    event ApprovalManagerSet(address indexed approvalManager);
    event GuardianSet(address indexed guardian);

    error NotAgentOwner();
    error UnknownAgent();
    error AgentRetired();
    error ApprovalManagerAlreadySet();
    error ApprovalManagerNotSet();
    error ZeroAddress();
    error InvalidStatus();
    error EmptyMandate();

    constructor(address admin, address guardian_) Ownable(admin) {
        treasuryImplementation = address(new AgentTreasury());
        guardian = guardian_;
        emit GuardianSet(guardian_);
    }

    modifier onlyAgentOwner(uint256 agentId) {
        if (_agents[agentId].owner == address(0)) revert UnknownAgent();
        if (_agents[agentId].owner != msg.sender) revert NotAgentOwner();
        _;
    }

    // ------------------------------------------------------------------ admin

    function setApprovalManager(address manager) external onlyOwner {
        if (manager == address(0)) revert ZeroAddress();
        if (approvalManager != address(0)) revert ApprovalManagerAlreadySet();
        approvalManager = manager;
        emit ApprovalManagerSet(manager);
    }

    function setGuardian(address guardian_) external onlyOwner {
        guardian = guardian_;
        emit GuardianSet(guardian_);
    }

    /// @notice Only add token contracts whose address and ERC-20 behaviour have been verified.
    function setSupportedAsset(address token, bool supported) external onlyOwner {
        if (token == address(0)) revert ZeroAddress();
        isSupportedAsset[token] = supported;
        emit SupportedAssetUpdated(token, supported);
    }

    function setAdapter(address adapter, bool approved) external onlyOwner {
        if (adapter == address(0)) revert ZeroAddress();
        isApprovedAdapter[adapter] = approved;
        emit AdapterUpdated(adapter, approved);
    }

    // ------------------------------------------------------------------ agents

    /// @notice Create an agent and its dedicated treasury. The caller becomes the agent owner.
    function createAgent(
        bytes32 mandateHash,
        string calldata metadataURI,
        address denominationAsset,
        address[] calldata assets,
        RiskLimits calldata limits
    ) external returns (uint256 agentId, address treasury) {
        if (approvalManager == address(0)) revert ApprovalManagerNotSet();
        if (mandateHash == bytes32(0)) revert EmptyMandate();
        agentId = ++agentCount;
        treasury = Clones.clone(treasuryImplementation);
        _agents[agentId] = Agent({
            owner: msg.sender,
            treasury: treasury,
            mandateHash: mandateHash,
            status: AgentStatus.Active,
            createdAt: uint64(block.timestamp),
            metadataURI: metadataURI
        });
        _ownerAgents[msg.sender].push(agentId);
        AgentTreasury(treasury).initialize(
            address(this), agentId, msg.sender, approvalManager, denominationAsset, assets, limits
        );
        emit AgentCreated(agentId, msg.sender, treasury, mandateHash, denominationAsset, metadataURI);
    }

    function setAgentStatus(uint256 agentId, AgentStatus status) external onlyAgentOwner(agentId) {
        if (status == AgentStatus.None) revert InvalidStatus();
        if (_agents[agentId].status == AgentStatus.Retired) revert AgentRetired();
        _agents[agentId].status = status;
        emit AgentStatusChanged(agentId, status);
    }

    function updateMandate(uint256 agentId, bytes32 mandateHash, string calldata metadataURI)
        external
        onlyAgentOwner(agentId)
    {
        if (mandateHash == bytes32(0)) revert EmptyMandate();
        if (_agents[agentId].status == AgentStatus.Retired) revert AgentRetired();
        _agents[agentId].mandateHash = mandateHash;
        _agents[agentId].metadataURI = metadataURI;
        emit MandateUpdated(agentId, mandateHash, metadataURI);
    }

    // ------------------------------------------------------------------ views

    function getAgent(uint256 agentId) external view returns (Agent memory) {
        return _agents[agentId];
    }

    function agentsOf(address owner_) external view returns (uint256[] memory) {
        return _ownerAgents[owner_];
    }

    function agentOwner(uint256 agentId) external view returns (address) {
        return _agents[agentId].owner;
    }

    function agentTreasury(uint256 agentId) external view returns (address) {
        return _agents[agentId].treasury;
    }

    function agentStatus(uint256 agentId) external view returns (AgentStatus) {
        return _agents[agentId].status;
    }
}
