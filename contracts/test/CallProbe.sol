// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BlindLaunch} from "../BlindLaunch.sol";
import {externalEuint32, euint32} from "encrypted-types/EncryptedTypes.sol";
import {IACL} from "@fhevm/solidity/lib/Impl.sol";
import {ZamaConfig as BscConfig} from "@fhevm/bsc/config/ZamaConfig.sol";
import {ZamaConfig as LocalConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

contract ProbeSeat {
    function bid(BlindLaunch sale, externalEuint32 input, bytes calldata proof) external {
        sale.join(input,proof);
    }
    function collect(BlindLaunch sale) external {
        sale.claim();
    }
}

/// @dev Simulation only. The constructor calls the full round inside one read-only eth_call.
/// No contracts, handles or decryption permissions persist after that call.
contract CallProbe {
    error BadReceipt(uint256 seat);
    error BadAccess(uint256 seat, uint256 field);

    constructor(externalEuint32[3] memory bids, bytes[3] memory proofs) {
        BlindLaunch sale = new BlindLaunch();
        ProbeSeat[3] memory p;
        for (uint256 i; i < 3; ++i) {
            p[i] = new ProbeSeat();
            p[i].bid(sale,bids[i],proofs[i]);
        }
        sale.settle();
        require(sale.settled() && sale.count() == 3);
        for (uint256 i; i < 3; ++i) p[i].collect(sale);
        IACL acl = IACL(block.chainid == 97
            ? BscConfig.getBscCoprocessorConfig().ACLAddress
            : LocalConfig.getEthereumCoprocessorConfig().ACLAddress);
        for (uint256 i; i < 3; ++i) _check(sale, acl, p, i);
    }

    function _fields(BlindLaunch sale, address holder, uint256 i) private view returns (euint32[4] memory) {
        (bool joined, bool claimed, euint32 bid, euint32 fill, euint32 refund, euint32 balance) =
            sale.tickets(holder);
        if (!joined || !claimed) revert BadReceipt(i);
        return [bid, fill, refund, balance];
    }

    /// @dev Assert persistent grants in the simulated state, never request decryption.
    function _check(BlindLaunch sale, IACL acl, ProbeSeat[3] memory p, uint256 i) private view {
        address holder = address(p[i]);
        euint32[4] memory fields = _fields(sale, holder, i);
        for (uint256 j; j < fields.length; ++j) {
            bytes32 h = euint32.unwrap(fields[j]);
            if (h == bytes32(0) || !acl.persistAllowed(h, holder)
                || !acl.persistAllowed(h, address(sale)) || acl.isAllowedForDecryption(h)
                || acl.persistAllowed(h, address(p[(i+1)%3]))
                || acl.persistAllowed(h, address(p[(i+2)%3]))) revert BadAccess(i, j);
        }
    }
}
