// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BlindLaunch} from "./BlindLaunch.sol";
import {FHE} from "@fhevm/solidity/lib/FHE.sol";

/// @dev An inert seat is distinct from a user. It cannot sign, claim or receive funds.
contract ExampleSeat {}

/// @notice Optional workshop round. Two bids are public fixtures, one is a real encrypted input.
/// @dev Deploy this only for a demo. The third seat is open to the first bidder for ten minutes.
contract GuidedLaunch is BlindLaunch {
    bool public constant GUIDED = true;

    constructor() {
        _example(600);
        _example(2400);
        deadline = uint64(block.timestamp) + WINDOW;
    }

    function _example(uint32 amount) private {
        address participant = address(new ExampleSeat());
        Ticket storage ticket = tickets[participant];
        ticket.joined = true;
        ticket.bid = FHE.asEuint32(amount);
        ticket.credits = FHE.asEuint32(SUPPLY - amount);
        FHE.allowThis(ticket.bid);
        FHE.allowThis(ticket.credits);
        seats[count] = participant;
        emit Joined(participant, count++);
    }
}
