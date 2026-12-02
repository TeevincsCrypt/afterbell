// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IAgentRegistry} from "./interfaces/IAfterBell.sol";

/// @title StrategyRegistry
/// @notice Append-only, owner-approved history of each agent's portfolio strategy versions.
/// @dev The full strategy (target weights, mandate, risk config) lives offchain; its keccak256 hash is recorded
///      here so anyone can verify that the strategy shown in the app is the one the owner approved.
contract StrategyRegistry {
    struct StrategyVersion {
        bytes32 strategyId;
        bytes32 configHash;
        string uri;
        uint64 recordedAt;
        address approvedBy;
    }

    IAgentRegistry public immutable registry;
    mapping(uint256 agentId => StrategyVersion[]) internal _versions;
    mapping(uint256 agentId => uint256) public activeVersion; // 1-based, 0 = none

    event StrategyRecorded(
        uint256 indexed agentId, uint256 indexed version, bytes32 indexed strategyId, bytes32 configHash, string uri
    );
    event StrategyActivated(uint256 indexed agentId, uint256 indexed version);

    error NotAgentOwner();
    error EmptyConfig();
    error UnknownVersion();

    constructor(IAgentRegistry registry_) {
        registry = registry_;
    }

    modifier onlyAgentOwner(uint256 agentId) {
        if (registry.agentOwner(agentId) != msg.sender) revert NotAgentOwner();
        _;
    }

    /// @notice Record (and activate) a new owner-approved strategy version.
    function recordStrategy(uint256 agentId, bytes32 strategyId, bytes32 configHash, string calldata uri)
        external
        onlyAgentOwner(agentId)
        returns (uint256 version)
    {
        if (configHash == bytes32(0)) revert EmptyConfig();
        _versions[agentId].push(
            StrategyVersion({
                strategyId: strategyId,
                configHash: configHash,
                uri: uri,
                recordedAt: uint64(block.timestamp),
                approvedBy: msg.sender
            })
        );
        version = _versions[agentId].length;
        activeVersion[agentId] = version;
        emit StrategyRecorded(agentId, version, strategyId, configHash, uri);
        emit StrategyActivated(agentId, version);
    }

    /// @notice Roll back / forward to a previously recorded version.
    function activateVersion(uint256 agentId, uint256 version) external onlyAgentOwner(agentId) {
        if (version == 0 || version > _versions[agentId].length) revert UnknownVersion();
        activeVersion[agentId] = version;
        emit StrategyActivated(agentId, version);
    }

    function versionCount(uint256 agentId) external view returns (uint256) {
        return _versions[agentId].length;
    }

    function getVersion(uint256 agentId, uint256 version) external view returns (StrategyVersion memory) {
        if (version == 0 || version > _versions[agentId].length) revert UnknownVersion();
        return _versions[agentId][version - 1];
    }

    function activeStrategy(uint256 agentId) external view returns (StrategyVersion memory) {
        uint256 v = activeVersion[agentId];
        if (v == 0) revert UnknownVersion();
        return _versions[agentId][v - 1];
    }
}
