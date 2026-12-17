// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {GuidedLaunch} from "../GuidedLaunch.sol";
import {externalEuint32} from "encrypted-types/EncryptedTypes.sol";

/// @dev For eth_call only. The constructor acts as the single test bidder.
contract GuidedCallProbe {
    constructor(externalEuint32 encryptedBid, bytes memory proof) {
        GuidedLaunch sale = new GuidedLaunch();
        require(sale.count() == 2 && sale.GUIDED());
        sale.join(encryptedBid, proof);
        sale.settle();
        sale.claim();
        (bool joined, bool claimed,,,,) = sale.tickets(address(this));
        require(joined && claimed && sale.count() == 3 && sale.settled());
    }
}
