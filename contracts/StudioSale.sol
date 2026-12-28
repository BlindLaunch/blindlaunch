// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {FHE, euint32, externalEuint32, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaConfig as LocalConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {CoprocessorConfig} from "@fhevm/solidity/lib/Impl.sol";
import {ZamaConfig as BscConfig} from "@fhevm/bsc/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

abstract contract StudioNetwork {
    error WrongChain();

    constructor() {
        if (block.chainid == 97) {
            FHE.setCoprocessor(CoprocessorConfig(
                BscConfig.getBscCoprocessorConfig().ACLAddress,
                BscConfig.getBscCoprocessorConfig().CoprocessorAddress,
                BscConfig.getBscCoprocessorConfig().KMSVerifierAddress
            ));
        } else if (block.chainid == 31337) {
            FHE.setCoprocessor(LocalConfig.getEthereumCoprocessorConfig());
        } else revert WrongChain();
    }
}

/// @notice A new pair per sale. Neither test token is redeemable or backed.
/// @dev No third-party asset addresses or operator approvals are accepted by StudioSale.
contract RoundAsset is ERC7984, StudioNetwork {
    address public sale;
    bool public payment;
    error OnlySale();

    constructor(string memory ticker, bool isPayment)
        ERC7984(isPayment ? "BlindLaunch Test USD" : "BlindLaunch Test Allocation", ticker, "")
    {
        sale = msg.sender;
        payment = isPayment;
    }

    function decimals() public pure override returns (uint8) { return 0; }

    // The only debit is from a fresh grant created in this same call. The sale
    // caps the charge at that grant and calls this once per participating address.
    function fundAndDeposit(address buyer, uint32 budget, euint64 amount) external {
        if (msg.sender != sale || !payment) revert OnlySale();
        _mint(buyer, FHE.asEuint64(uint64(budget)));
        _transfer(buyer, sale, amount);
    }

    function issue(address buyer, euint64 amount) external {
        if (msg.sender != sale || payment) revert OnlySale();
        _mint(buyer, amount);
    }

    // Unsolicited transfers must not change escrow or the issuer's payout.
    function _update(address from, address to, euint64 amount) internal override returns (euint64) {
        if (to == sale && msg.sender != sale) revert OnlySale();
        return super._update(from, to, amount);
    }
}

/// @notice Fixed-price sale of test assets only. No owner override, bid edits or public reveal.
contract StudioSale is StudioNetwork {
    struct Order {
        bool joined;
        euint32 quantity;
        euint32 allocation;
        euint32 cost;
        euint32 refund;
    }

    address public creator;
    RoundAsset public usd;
    RoundAsset public asset;
    uint32 public supply;
    uint32 public price;
    uint8 public capacity;
    uint64 public deadline;
    bool public settled;
    uint8 public processed;
    euint32 private clearing;
    euint32 private collected;
    address[] public buyers;
    mapping(address => Order) public orders;
    euint32[] private sorted;

    error InvalidTerms();
    error Closed();
    error AlreadyJoined();
    error MissingProof();
    error NotReady();

    event Opened(address indexed creator, address usd, address asset);
    event Ordered(address indexed buyer, uint256 seat);
    event Delivered(address indexed buyer);
    event Settled(uint256 participants);

    constructor(string memory ticker, uint32 units, uint32 unitPrice, uint8 seats, uint32 minutesOpen) {
        bytes memory text = bytes(ticker);
        if (keccak256(text) == keccak256("TUSD") || text.length < 2 || text.length > 8 || seats < 2 || seats > 8 ||
            units < seats || units > 100_000 || unitPrice == 0 || unitPrice > 100 ||
            minutesOpen < 5 || minutesOpen > 1440) revert InvalidTerms();
        for (uint256 i; i < text.length; ++i) {
            bool letter = text[i] >= 0x41 && text[i] <= 0x5a;
            if (!letter && (i == 0 || text[i] < 0x30 || text[i] > 0x39)) revert InvalidTerms();
        }
        creator = msg.sender;
        supply = units;
        price = unitPrice;
        capacity = seats;
        deadline = uint64(block.timestamp + minutesOpen * 1 minutes);
        usd = new RoundAsset("tUSD", true);
        asset = new RoundAsset(ticker, false);
        emit Opened(creator, address(usd), address(asset));
    }

    function count() external view returns (uint256) { return buyers.length; }

    function join(externalEuint32 handle, bytes calldata proof) external {
        if (settled || block.timestamp >= deadline || buyers.length >= capacity) revert Closed();
        Order storage order = orders[msg.sender];
        if (order.joined) revert AlreadyJoined();
        if (proof.length == 0) revert MissingProof();
        euint32 quantity = FHE.min(FHE.fromExternal(handle, proof), supply);
        order.joined = true;
        order.quantity = _receipt(quantity, msg.sender);
        buyers.push(msg.sender);
        _insert(quantity);
        euint64 deposit = FHE.asEuint64(FHE.mul(quantity, price));
        FHE.allowTransient(deposit, address(usd));
        usd.fundAndDeposit(msg.sender, supply * price, deposit);
        emit Ordered(msg.sender, buyers.length);
    }

    // Insert into a private list of quantities without sorting identities.
    // All loop bounds depend on the public seat count alone.
    function _insert(euint32 carry) private {
        uint256 n = sorted.length;
        for (uint256 i; i < n; ++i) {
            euint32 previous = sorted[i];
            sorted[i] = FHE.min(previous, carry);
            FHE.allowThis(sorted[i]);
            carry = FHE.max(previous, carry);
        }
        sorted.push(carry);
        FHE.allowThis(carry);
    }

    // For each possible prefix of fully satisfied small orders, divide
    // remaining supply by remaining seats. The greatest candidate is the cap.
    function _cap(uint32 n) private returns (euint32 cap) {
        cap = FHE.asEuint32(supply / n);
        euint32 left = FHE.asEuint32(supply);
        for (uint32 i = 1; i < n; ++i) {
            left = FHE.sub(left, FHE.min(left, sorted[i - 1]));
            cap = FHE.max(cap, n - i == 1 ? left : FHE.div(left, n - i));
        }
    }

    function settle() external {
        uint32 n = uint32(buyers.length);
        if (settled || (n < capacity && block.timestamp < deadline)) revert NotReady();
        // Bound the ciphertext dependency depth of each transaction. After
        // closing, any address can advance the cursor. Buyers never claim.
        if (n > 0) {
            uint32 start = processed;
            if (start == 0) {
                clearing = _cap(n);
                FHE.allowThis(clearing);
            }
            euint32 proceeds = start == 0 ? FHE.asEuint32(0) : collected;
            uint32 stop = n < start + 2 ? n : start + 2;
            for (uint32 i = start; i < stop; ++i) {
                proceeds = FHE.add(proceeds, _deliver(buyers[i], clearing));
            }
            processed = uint8(stop);
            if (stop < n) {
                collected = proceeds;
                FHE.allowThis(collected);
                return;
            }
            // A single combined credit avoids giving the creator one cost per buyer.
            _pay(creator, proceeds);
        }
        settled = true;
        emit Settled(n);
    }

    function _deliver(address buyer, euint32 cap) private returns (euint32) {
        Order storage order = orders[buyer];
        euint32 filled = FHE.min(order.quantity, cap);
        order.allocation = _receipt(filled, buyer);
        order.cost = _receipt(FHE.mul(filled, price), buyer);
        order.refund = _receipt(FHE.mul(FHE.sub(order.quantity, filled), price), buyer);
        euint64 amount = FHE.asEuint64(filled);
        FHE.allowTransient(amount, address(asset));
        asset.issue(buyer, amount);
        _pay(buyer, order.refund);
        emit Delivered(buyer);
        return order.cost;
    }

    function _pay(address to, euint32 amount) private {
        euint64 value = FHE.asEuint64(amount);
        FHE.allowTransient(value, address(usd));
        usd.confidentialTransfer(to, value);
    }

    function _receipt(euint32 value, address buyer) private returns (euint32) {
        FHE.allowThis(value);
        FHE.allow(value, buyer);
        return value;
    }
}
