// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BlindLaunch} from "../BlindLaunch.sol";
import {euint32} from "encrypted-types/EncryptedTypes.sol";
import {IACL} from "@fhevm/solidity/lib/Impl.sol";
import {ZamaConfig as BscConfig} from "@fhevm/bsc/config/ZamaConfig.sol";
import {ZamaConfig as LocalConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @dev Used as a creation eth_call at the same block as the public round checks.
/// Reads the existing sale and persistent ACL. It never decrypts or creates a sale.
contract ReceiptAccessProbe {
    constructor(BlindLaunch sale) {
        require(block.chainid == 97 || block.chainid == 31337);
        require(sale.count() == 3 && sale.settled());
        IACL acl = IACL(block.chainid == 97
            ? BscConfig.getBscCoprocessorConfig().ACLAddress
            : LocalConfig.getEthereumCoprocessorConfig().ACLAddress);
        address[3] memory seats = [sale.seats(0), sale.seats(1), sale.seats(2)];
        for (uint256 i; i < 3; ++i) {
            euint32[4] memory fields = _receipt(sale, seats[i]);
            for (uint256 j; j < 4; ++j) {
                bytes32 h = euint32.unwrap(fields[j]);
                require(h != bytes32(0) && !acl.isAllowedForDecryption(h));
                require(acl.persistAllowed(h, address(sale)) && acl.persistAllowed(h, seats[i]));
                require(!acl.persistAllowed(h, seats[(i + 1) % 3]));
                require(!acl.persistAllowed(h, seats[(i + 2) % 3]));
            }
        }
    }

    function _receipt(BlindLaunch sale, address holder) private view returns (euint32[4] memory) {
        (bool joined, bool claimed, euint32 bid, euint32 fill, euint32 refund, euint32 balance) =
            sale.tickets(holder);
        require(joined && claimed);
        return [bid, fill, refund, balance];
    }
}
