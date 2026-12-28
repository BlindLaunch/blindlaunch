# BlindLaunch Studio

[Open Studio](https://blindlaunch-zama-9b67.vercel.app/?view=studio) · [Sale and test assets](../contracts/StudioSale.sol) · [Read-only probe](../contracts/test/StudioProbe.sol)

A community can offer a fixed supply at one price and keep order sizes private. Studio gives the issuer control over the sale terms. Buyers commit encrypted orders and receive allocations and refunds in the same settlement step. A small, closed community is the intended use case. Anyone who knows the address can participate, so the link is not an allowlist.

## Try it without a wallet

1. Start with 8,000 ORBIT at 2 tUSD per token, with eight wallets. The editable sample requests 16,550 tokens in total. Small orders fill first. Four larger orders each receive 1,450. The issuer receives 16,000 tUSD and buyers receive 17,100 tUSD in refunds.
2. Change the price to 3. Quantities stay the same. The issuer now receives 24,000 tUSD and refunds total 25,650. Change an order to see how the shared cap responds. The preview runs local arithmetic on public examples.
3. Select **Check contracts without a wallet**. The [eight-wallet check](../src/studioEight.mts) uses [pre-encrypted sample orders](../fixtures/studio-eight.json) and BSC Testnet's read-only `eth_simulateV1` to simulate a deployment, eight orders and four settlement batches. It checks the parent block, deployed code, return status and sale events for all 13 steps. It also verifies the sender and recipient of 33 encrypted transfer events, covering eight grants, eight deposits, eight allocations, eight refunds and one issuer payment. The displayed gas is simulated. The block link opens the state used for simulation. The 13 steps never appear as mined transactions.
4. A separate permissions check uses two read-only calls pinned to one block. It compares the eight-seat deployment runtime to the compiled sale, then runs a two-seat sale with two public encrypted samples, one settlement batch and permission checks. It checks receipt and asset balance handles for holder access, denial to the other buyer and issuer, and disabled public decryption. The check uses [fixed public proofs](../fixtures/studio.json). No form values are sent. The two checks can use different reference blocks. A missing RPC method or failed check leaves its own result unverified.

The [original three-wallet sale](https://blindlaunch-zama-9b67.vercel.app/?view=three) is a separate contract using test credits. Its eight historical transactions and video document that version only. **Studio has no published persistent deployment in this release.** The simulated calls do not decrypt values or create transaction receipts.

## Run a new test round

- Choose a symbol, supply, integer unit price, 2–8 wallets and a window from 5 minutes to 24 hours. Connect a BSC Testnet wallet, review the deployment estimate and confirm deployment. The window starts on inclusion. Keep the sale link.
- Share the link. Each participant connects a different wallet, enters a quantity, encrypts the order, checks the deposit and confirms **one** order. One wallet can submit once. The issuer can participate too.
- Refresh when the last seat fills or the deadline passes. The contract uses block time. **Anyone can advance settlement.** Each transaction processes the next one or two participants. For eight buyers this takes four transactions. Each batch delivers the allocation and returns the unused deposit automatically. No separate claim is needed. The final batch pays the issuer the combined proceeds. If nobody calls settlement the sale does not advance.
- A processed buyer can authorize a receipt read. The app checks the quantity, allocation, cost and refund arithmetic. It hides the decrypted view after 60 seconds or when the page is hidden. Keep the transaction link if confirmations are delayed and check it before retrying.

## Implementation and limits

- Each sale creates two isolated, zero-decimal ERC-7984 assets using OpenZeppelin Confidential Contracts. One is a synthetic payment unit called tUSD. The other represents the issued allocation. Neither has backing or redemption rights. A new test grant equal to supply times price funds each buyer in the order transaction. Escrow receives the encrypted deposit from this grant. The sale accepts no existing token addresses, approvals or native deposits. Network gas is paid in tBNB.
- The contract inserts each encrypted quantity into a sorted list without sorting addresses. It computes one ceiling for the whole sale using the remaining supply after each possible prefix of small orders. Each allocation is the smaller of that ceiling and the order. Dust stays unissued. The contract caps overlarge encrypted inputs at supply. The UI rejects zero and oversize orders. A direct encrypted zero can still consume a seat.
- The fixed two-buyer batch bounds encrypted computation depth. The cursor advances only on success. The public sees seats, wallet addresses, timestamps, transaction order and delivery status. A buyer can infer some demand from their receipt. The issuer receives one aggregate payment. This is a per-wallet rule with no Sybil defense, identity check or guarantee of equal access to seats.
- The browser checks deployed sale and token code, token roles and addresses before preparing orders. A receipt checks personal arithmetic. It cannot independently prove every encrypted order was fairly filled. This experimental implementation needs further review before use with real assets.

## Reproduce

Run `npm ci` with Node 24. Run `npm test` for [contract tests](../test/studio.js), [preview checks](../scripts/studio.test.mjs) and the original suite. The eight-wallet test checks each balance and receipt, refunds and issuer proceeds with the Hardhat FHEVM mock. The local model covers 1,400 input sets across all seven capacities against a brute-force reference. Run `npm run test:browser` to exercise the interface with isolated local wallets and mocked encryption permits.

To replay the eight-order example after compilation, run `node -e "import('./src/studioEight.mts').then(async m=>console.log(await m.runEight(AbortSignal.timeout(45000))))"` from the repository root.

Run `npm run probe:studio` to request fresh encrypted examples through Zama's public test relayer and run both read-only checks. This requires network access and no keys. Results depend on testnet and relayer availability.
