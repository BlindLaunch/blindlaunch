// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {FHE, euint32, externalEuint32} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaConfig as LocalConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {CoprocessorConfig} from "@fhevm/solidity/lib/Impl.sol";
import {ZamaConfig as BscConfig} from "@fhevm/bsc/config/ZamaConfig.sol";

/// @notice A single three-seat BSC testnet sale. Credits and NOVA are internal demo units.
/// @dev No payment input, owner, withdrawal, upgrades, administrative reveal or real assets.
contract BlindLaunch {
    uint32 public constant SUPPLY = 3000;
    uint64 public constant WINDOW = 10 minutes;
    bytes32 public constant VERSION = keccak256("blindlaunch-v1");
    uint64 public deadline;
    uint8 public count;
    bool public settled;
    address[3] public seats;
    euint32 private waterline;

    struct Ticket {
        bool joined;
        bool claimed;
        euint32 bid;
        euint32 allocation;
        euint32 refund;
        euint32 credits;
    }
    mapping(address => Ticket) public tickets;

    error WrongNetwork();
    error MissingProof();
    error Closed();
    error AlreadyJoined();
    error NotReady();
    error CannotClaim();
    event Joined(address indexed who, uint8 indexed seat);
    event Settled();
    event Claimed(address indexed who);

    constructor() {
        if (block.chainid == 97) {
            // The BSC preset is newer than the Hardhat plugin's peer dependency.
            FHE.setCoprocessor(CoprocessorConfig(
                BscConfig.getBscCoprocessorConfig().ACLAddress,
                BscConfig.getBscCoprocessorConfig().CoprocessorAddress,
                BscConfig.getBscCoprocessorConfig().KMSVerifierAddress
            ));
        } else if (block.chainid == 31337) {
            FHE.setCoprocessor(LocalConfig.getEthereumCoprocessorConfig());
        } else revert WrongNetwork();
    }

    function join(externalEuint32 handle, bytes calldata proof) external {
        if (settled || count == 3 || (deadline != 0 && block.timestamp >= deadline)) revert Closed();
        Ticket storage t = tickets[msg.sender];
        if (t.joined) revert AlreadyJoined();
        if (proof.length == 0) revert MissingProof();
        // Saturate encrypted requests rather than reverting based on a private comparison.
        euint32 bid = FHE.min(FHE.fromExternal(handle, proof), SUPPLY);
        t.joined = true;
        t.bid = _share(bid);
        t.credits = _share(FHE.sub(SUPPLY, bid));
        if (count == 0) deadline = uint64(block.timestamp) + WINDOW;
        seats[count] = msg.sender;
        emit Joined(msg.sender, count++);
    }

    /// @notice Anyone can settle after the third seat fills or the window expires.
    function settle() external {
        if (settled || count == 0 || (count < 3 && block.timestamp < deadline)) revert NotReady();
        euint32 a = tickets[seats[0]].bid;
        euint32 b = count > 1 ? tickets[seats[1]].bid : FHE.asEuint32(0);
        euint32 c = count > 2 ? tickets[seats[2]].bid : FHE.asEuint32(0);
        // Let x <= y <= z be sorted bids. No wallet learns the ordering.
        euint32 lo = FHE.min(a, b);
        euint32 x = FHE.min(lo, c);
        euint32 y = FHE.min(FHE.max(a, b), FHE.max(lo, c));
        // Give small orders their full request before splitting the rest.
        // Floor division leaves at most one indivisible unit idle when oversubscribed.
        euint32 left = FHE.sub(SUPPLY, FHE.min(x, SUPPLY / 3));
        // Clamp before subtraction. Ciphertext arithmetic wraps on underflow.
        waterline = FHE.max(FHE.shr(left, uint8(1)), FHE.sub(left, FHE.min(y, left)));
        FHE.allowThis(waterline);
        settled = true;
        emit Settled();
    }

    function claim() external {
        Ticket storage t = tickets[msg.sender];
        if (!settled || !t.joined || t.claimed) revert CannotClaim();
        t.claimed = true;
        t.allocation = _share(FHE.min(t.bid, waterline));
        t.refund = _share(FHE.sub(t.bid, t.allocation));
        t.credits = _share(FHE.add(t.credits, t.refund));
        emit Claimed(msg.sender);
    }

    function _share(euint32 value) private returns (euint32) {
        FHE.allowThis(value);
        FHE.allow(value, msg.sender);
        return value;
    }
}
