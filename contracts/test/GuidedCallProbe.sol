// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {GuidedLaunch} from "../GuidedLaunch.sol";
import {externalEuint32, euint32} from "encrypted-types/EncryptedTypes.sol";
import {IACL} from "@fhevm/solidity/lib/Impl.sol";
import {ZamaConfig as BscConfig} from "@fhevm/bsc/config/ZamaConfig.sol";
import {ZamaConfig as LocalConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @dev For eth_call only. The constructor acts as the single test bidder.
contract GuidedCallProbe {
    constructor(externalEuint32 encryptedBid, bytes memory proof) {
        GuidedLaunch sale = new GuidedLaunch();
        require(sale.count() == 2 && sale.GUIDED());
        sale.join(encryptedBid, proof);
        sale.settle();
        sale.claim();
        require(sale.count() == 3 && sale.seats(2) == address(this) && sale.settled());
        _checkReceipt(sale);
    }

    function _checkReceipt(GuidedLaunch sale) private view {
        (bool joined, bool claimed, euint32 bid, euint32 fill, euint32 refund, euint32 balance) =
            sale.tickets(address(this));
        require(joined && claimed);
        IACL acl = IACL(block.chainid == 97
            ? BscConfig.getBscCoprocessorConfig().ACLAddress
            : LocalConfig.getEthereumCoprocessorConfig().ACLAddress);
        euint32[4] memory fields = [bid, fill, refund, balance];
        for (uint256 i; i < fields.length; ++i) {
            bytes32 h = euint32.unwrap(fields[i]);
            require(h != bytes32(0) && acl.persistAllowed(h, address(this))
                && acl.persistAllowed(h, address(sale)) && !acl.isAllowedForDecryption(h)
                && !acl.persistAllowed(h, sale.seats(0)) && !acl.persistAllowed(h, sale.seats(1)));
        }
    }
}
