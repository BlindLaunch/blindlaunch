// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BlindLaunch} from "../BlindLaunch.sol";
import {ProbeSeat} from "./CallProbe.sol";
import {externalEuint32, euint32} from "encrypted-types/EncryptedTypes.sol";
import {IACL} from "@fhevm/solidity/lib/Impl.sol";
import {ZamaConfig as BscConfig} from "@fhevm/bsc/config/ZamaConfig.sol";
import {ZamaConfig as LocalConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @dev Read-only creation call for the two synthetic rounds. Its result is ABI data.
/// Never submit the creation code as a transaction. CREATE order matches CallProbe.
contract RoundTrace {
    error Stage(uint256 stage);
    error Ticket(uint256 stage, uint256 seat);
    error Grant(uint256 stage, uint256 seat, uint256 field);

    constructor(externalEuint32[3] memory bids, bytes[3] memory proofs) {
        uint256[8] memory gasUsed;
        uint256[3] memory observed;
        ProbeSeat[3] memory peers;
        uint256 start = gasleft();
        BlindLaunch sale = new BlindLaunch();
        gasUsed[0] = start - gasleft();
        for (uint256 i; i < 3; ++i) {
            peers[i] = new ProbeSeat();
            start = gasleft();
            peers[i].bid(sale, bids[i], proofs[i]);
            gasUsed[1 + i] = start - gasleft();
        }
        observed[0] = _inspect(sale, peers, 0);
        start = gasleft();
        sale.settle();
        gasUsed[4] = start - gasleft();
        observed[1] = _inspect(sale, peers, 1);
        for (uint256 i; i < 3; ++i) {
            start = gasleft();
            peers[i].collect(sale);
            gasUsed[5 + i] = start - gasleft();
        }
        observed[2] = _inspect(sale, peers, 2);

        // The leading ABI word starts with STOP. This is a static report only.
        bytes memory report = abi.encode(
            uint32(0x424c0001), address(sale).codehash,
            keccak256(abi.encode(bids, proofs)), observed, gasUsed
        );
        assembly ("memory-safe") { return(add(report, 32), mload(report)) }
    }

    function _inspect(BlindLaunch sale, ProbeSeat[3] memory peers, uint256 stage)
        private view returns (uint256 count)
    {
        if (sale.count() != 3 || sale.settled() != (stage != 0)) revert Stage(stage);
        IACL acl = IACL(block.chainid == 97
            ? BscConfig.getBscCoprocessorConfig().ACLAddress
            : LocalConfig.getEthereumCoprocessorConfig().ACLAddress);
        for (uint256 i; i < 3; ++i) {
            address holder = address(peers[i]);
            if (sale.seats(i) != holder) revert Ticket(stage, i);
            euint32[4] memory fields = _fields(sale, holder, stage, i);
            for (uint256 j; j < (stage == 2 ? 4 : 2); ++j) {
                bytes32 h = euint32.unwrap(fields[j]);
                if (h == bytes32(0) || !acl.persistAllowed(h, holder)
                    || !acl.persistAllowed(h, address(sale)) || acl.isAllowedForDecryption(h)
                    || acl.persistAllowed(h, address(peers[(i+1)%3]))
                    || acl.persistAllowed(h, address(peers[(i+2)%3]))) revert Grant(stage, i, j);
                ++count;
            }
        }
    }

    function _fields(BlindLaunch sale, address holder, uint256 stage, uint256 i)
        private view returns (euint32[4] memory)
    {
        (bool joined, bool claimed, euint32 bid, euint32 fill, euint32 refund, euint32 balance) =
            sale.tickets(holder);
        if (!joined || claimed != (stage == 2)) revert Ticket(stage, i);
        if (!claimed && (euint32.unwrap(fill) != bytes32(0) || euint32.unwrap(refund) != bytes32(0)))
            revert Ticket(stage, i);
        return [bid, balance, fill, refund];
    }
}
