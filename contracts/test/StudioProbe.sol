// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {StudioSale} from "../StudioSale.sol";
import {externalEuint32, euint32, euint64} from "encrypted-types/EncryptedTypes.sol";
import {IACL} from "@fhevm/solidity/lib/Impl.sol";
import {ZamaConfig as BscConfig} from "@fhevm/bsc/config/ZamaConfig.sol";

contract StudioSeat {
    function bid(StudioSale s, externalEuint32 handle, bytes calldata proof) external {
        s.join(handle, proof);
    }
}

/// @dev BSC Testnet eth_call only. Exercise two synthetic buyers and one full
/// payout batch under a single transaction's encrypted computation budget.
contract StudioProbe {
    constructor(externalEuint32[2] memory handles, bytes[2] memory proofs) {
        require(block.chainid == 97);
        StudioSale s = new StudioSale("ORBIT", 8000, 2, 2, 60);
        StudioSeat[2] memory seat;
        for (uint256 i; i < 2; ++i) {
            seat[i] = new StudioSeat();
            seat[i].bid(s, handles[i], proofs[i]);
        }
        s.settle();
        require(s.settled() && s.count() == 2 && s.processed() == 2);
        for (uint256 i; i < 2; ++i) _check(s, address(seat[i]), address(seat[1-i]));
        require(euint64.unwrap(s.usd().confidentialBalanceOf(address(this))) != bytes32(0));
    }

    function _check(StudioSale s, address buyer, address peer) private view {
        (bool joined, euint32 q, euint32 a, euint32 c, euint32 r) = s.orders(buyer);
        require(joined);
        IACL acl = IACL(BscConfig.getBscCoprocessorConfig().ACLAddress);
        bytes32[6] memory fields = [
            euint32.unwrap(q), euint32.unwrap(a), euint32.unwrap(c), euint32.unwrap(r),
            euint64.unwrap(s.usd().confidentialBalanceOf(buyer)),
            euint64.unwrap(s.asset().confidentialBalanceOf(buyer))
        ];
        for (uint256 i; i < fields.length; ++i) {
            bytes32 h = fields[i];
            require(h != bytes32(0) && acl.persistAllowed(h, buyer) &&
                !acl.persistAllowed(h, peer) && !acl.persistAllowed(h, address(this)) &&
                !acl.isAllowedForDecryption(h));
        }
    }
}
