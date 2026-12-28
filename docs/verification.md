# What the evidence means

## The decision a public book gives away

A community allocates 3,000 test units at a fixed price. The third bidder needs 1,100 units for a planned use and requests 1,800. Revealing the first two bids gives this bidder the option to pass on the second round. With sealed orders they must commit without seeing that distribution.

| Public teaching example | First two bids | Last bid | Demand | Last fill | Last refund | Final credits |
| --- | --- | --- | --- | --- | --- | --- |
| A | 600 and 2,400 | 1,800 | 4,800 | 1,200 | 600 | 1,800 |
| B | 1,400 and 1,600 | 1,800 | 4,800 | 1,000 | 800 | 2,000 |

The examples are synthetic and published in the source. Total demand appears only as a teaching aid. Shared amounts are not taken from a wallet. Standard rounds expose no plaintext demand total. The guided contract deliberately includes two known seats. The admission order remains public and a user who controls multiple wallets could take multiple seats.

## Reproduce the evidence

Install with Node 24 and `npm ci`. Run commands from the source root.

1. **Test the contract locally.** Run `npm test`. In `test/sale.js`, the paired test deploys two instances to a local FHEVM mock, uses the same three accounts, checks the four decrypted receipt fields for each participant, and checks denial for another account. The two lists of seven sale event topics and data are identical. The comparison excludes emitting contract addresses, host protocol logs, timing, gas and ciphertexts. It proves no general indistinguishability claim.
2. **Check execution on chain 97.** Run `npm run compare` for the two execution checks. The bundled fixtures use one disposable caller label, the same derived sale and seat addresses, and six distinct handles. Two isolated calls run at a shared block number. The verifier rechecks the block hash before reporting success. It requires the local harness runtime from both calls. In each simulation three participants join and claim. The constructor checks four handles per participant for holder and contract grants, absent peer grants and disabled public decryption. All simulated changes are discarded. These checks cannot establish the plaintext values behind the fixtures.
3. **Regenerate inputs.** Run `npm run probe` to produce a new standard example or `npm run probe -- --paired` to generate the second example against the bundled caller label. New ciphertexts give new hashes. Use `npm run replay -- output/your-log.json` for an individual v2 run log. The paired report is a summary. Reproduce it with `npm run compare`, using the two files under `fixtures/`. A testnet protocol upgrade may require fresh proofs. Only public sample data belongs in the fixtures.
4. **Inspect an actual deployment.** Open **Testnet → Inspect a round**, paste the deployed address, or use `npm run inspect:round -- 0x...`. The reader checks chain ID, runtime identity and public ticket state at one block. It reports example seats separately and excludes those seats from the claims denominator. The public report contains address and status data. It omits ticket handles, personal amounts, authorization signatures and proofs. No wallet connects for inspection. A claim flag does not establish successful wallet decryption.

The included comparison record was generated at BSC Testnet block 148986181. A later replay selects a new block. The record is an editable diagnostic, not a transaction receipt. Public RPCs see request metadata. The site and CLI assume their responses are honest.

## One round at a time

In the footer, **Verification tools → Verify FHE** opens sample A at `/#verify` or sample B at `/#verify-b`. The three numbers on each button describe the published example. A successful call checks the harness runtime and access conditions. It cannot establish which plaintexts produced the encrypted inputs.

**Open log locally** reads a single v2 run log up to 96 KiB, validates its structure, chain, contract versions and input hash, and keeps just the caller address, handles, proofs and hash. This check does not authenticate the file's author or outcome. **Replay imported log** sends the inputs and locally built code to a public BSC Testnet node. The verifier checks the block hash again after the simulation. A change invalidates that attempt. After a retry fails, the earlier report remains available under **Last successful check**. The two-round summary and access traces have different formats.

## Access and gas

Open [Why privacy?](https://blindlaunch-zama-9b67.vercel.app/#compare), reveal the two rounds and select **Compare access & gas** to replay the examples. **Verify the testnet sale** opens the [completed three-wallet sale](#review-a-deployed-round-without-a-wallet) separately. You can also use **Verification tools → Access & gas → Run on BSC Testnet** in the footer. Both routes start the same check in a fresh session. The browser runs two execution checks followed by two instrumented simulations at one BSC Testnet block. It checks the chain ID and confirms the block hash again before showing either new result. Switching between those pages keeps the check running. Leaving both pages cancels it. A provider retry repeats all four calls. A cancelled or failed run preserves the last complete result. Where session storage is available, a refresh restores the last successful public report as an unverified reference. Close the tab or dismiss the restored record to clear it.

**Save full report** downloads the pair summary and gas trace in one JSON file. **Open report** reads a full report or a standalone gas trace up to 16 KiB on the device. It checks chain, contract versions, caller, the ordered samples, stage counts and gas totals. For a full report the block numbers, block hashes and inputs must agree. The browser uses only the block reference and 16 readings from the file. The file cannot choose a URL, transaction or executable code. The local check cannot authenticate the person who made the report or its outcome.

**Copy review link** is available after a successful check. The URL fragment carries a version tag tied to the built-in examples, the block number and hash, and 16 public gas readings. The URL omits query parameters, wallet data, bids and receipts. Anyone can edit the readings. A link opens as an unverified reference, and opening it makes no RPC requests. If clipboard access is unavailable, copy the displayed URL manually.

- **Check report** tries the recorded block first. Only when both testnet nodes explicitly report unavailable historical state does it start a separate comparison at the latest block. Both runs share the cancellation signal and timeout. An inconsistent hash, a failed execution check or a gas mismatch cannot trigger this switch.
- **Original block only** checks the recorded block number and hash, runs the four calls from the installed build, checks the hash again and requires all 16 gas readings to match. Every node retry uses the same block. Older state may be missing even if a node can return the header.
- **Latest block only** starts a separate run using the latest available state. It compares each step in each round to the reference and identifies differences. A match here only establishes agreement on the readings across the two observations. The A versus B counter within a run has eight steps.

To reproduce from the source after `npm ci`, use `npm run review -- path/to/report.json`. Run `npm run review` without a file for a fresh check. For JSON output alone, compile first and run `node scripts/review.mjs`. The CLI commands `npm run compare` and `npm run trace` each run their own two calls and may observe different blocks. The saved example at block 148993252 is a local observation. A reported block identifies the state used for the call. The explorer has no transaction to replay.

`contracts/test/RoundTrace.sol` reproduces the original creation order so the sale and three helper addresses match the public fixture proofs. It calls the same sale code. Each inspection checks seat order, sale and claim flags, nonzero field handles, grants to the holder and sale, absence of grants to either other seat and disabled public decryption. Prior to claims, it additionally checks that allocation and refund handles are unset. The ACL grants permit the sale to compute on ciphertexts. They do not hand plaintext to the application.

| Checkpoint | Fields per seat | One round | Both rounds |
| --- | --- | ---: | ---: |
| After the third bid | Bid, remaining credits | 6 | 12 |
| After settlement | Bid, remaining credits again | 6 | 12 |
| After all claims | Bid, allocation, refund, updated credits | 12 | 24 |

These are repeated observations of current ticket fields. A handle can appear at multiple checkpoints. The check does not enumerate every possible grantee, cover the internal cap or prove revocation for a previous balance. No values are decrypted. The modeled fills come from the local reference and mock tests.

### Eight measured operations

The wrapper uses `gasleft()` immediately around the sale creation, each helper's bid, the sale settlement and each helper's claim. The figures below are from `fixtures/trace.json`.

| Operation | A | B |
| --- | ---: | ---: |
| Create sale | 961,168 | 961,168 |
| Bid 1 | 478,001 | 478,001 |
| Bid 2 | 403,082 | 403,082 |
| Bid 3 | 401,082 | 401,082 |
| Settle | 230,462 | 230,462 |
| Each claim, three times | 248,544 | 248,544 |
| Sum of measured intervals | 3,219,427 | 3,219,427 |

The measured calls include helper overhead and benefit from state already accessed in the same execution. The intervals exclude helper creation, intervening inspections and transaction overhead. Separate transactions will have different execution contexts. This comparison establishes neither constant gas for arbitrary bids nor the absence of information leakage. It cannot estimate fees, prove relayer performance or establish mainnet capacity.

The report binds each call to the current sale runtime and a digest of the exact ABI-encoded handles and proofs. The decoder also checks the version, canonical encoding, stage counts and positive bounded gas readings. The two input hashes refer to the original replay format. The separate call hashes bind the caller label and trace creation data. Tests compare the saved hashes with the current artifacts. No report is signed. Results depend on the RPC and should be reproduced independently.

## Preparing a testnet bid

On **Encrypt & submit**, the app checks the contract and available seats before encrypting. While the proof is being prepared it requests another snapshot after 12 seconds or sooner near the deadline. The progress panel shows elapsed time. Only the contract state and block timestamp decide whether bidding has closed. A final check repeats the round and account checks before requesting wallet confirmation. A seat can still fill while the wallet is open.

**Cancel preparation** stops the submission before wallet handoff. The form keeps the amount for editing in the current page. A delayed proof cannot submit a cancelled bid. After handoff, reject the request in the wallet if needed. If you already approved it, check the transaction status before retrying.

## Reading a private receipt

After a confirmed claim, **Decrypt my receipt** reads the round again and checks the account, participant list and four encrypted handles against the displayed snapshot. The app rejects an older block. Check the contract address before signing the read permit. Stopping the read discards late results. It does not revoke a signed permit or dismiss a wallet prompt.

If signing takes you to another tab, return and select **Continue decryption** within 60 seconds of the permit response. The app waits for this click before requesting plaintext. Leaving during decryption stops the read. Once displayed, the receipt hides after 60 seconds, on Escape or when the tab becomes hidden. These timers control the local display only.

The app checks that the allocation plus refund equals the bid and that remaining credits plus the allocation equal 3,000. In a guided round, the public 600 and 2,400 orders imply a fill of `min(bid, 1200)`. For a regular round, the app can check the lower bound `min(bid, floor(3000 / occupiedSeats))` without knowing the other orders. That check alone cannot confirm the exact split. Expand **How was this checked?** while the receipt is visible to see the applicable checks.

## Rehearse the browser flow

With Chrome installed, run `npm run test:browser`. This launches fresh browser contexts, builds the app in memory and directs the app's requests to the local Hardhat network. The test adapter reports chain 97 to the UI while the EVM runs on 31337. It replaces the SDK adapter for this build only. The sale contract, app screens, journal parser and receipt checks use project code. The wallet, FHE operations and permit approval are simulated. The test rejects unexpected browser network requests. The local hashes and addresses in the rehearsal images have no public testnet meaning.

The browser tests cover an offline or cancelled report refresh, a one-wallet sale with two public examples, a three-account sale including independent review, expiry during encryption, account change during encryption, inconsistent decrypted amounts and an account change during permit approval, and a cancelled deployment. They also exercise setup checks after a round type or account change and verify that a balance or runtime mismatch stops deployment. Wallet discovery tests simulate an OKX-only provider, EIP-6963 announcements, multiple extensions, a legacy provider list and delayed access. They verify that OKX aliases produce one entry and only the selected provider receives account requests. The tests also simulate receipt lookup failures after deployment and bidding. **Check transaction** reads the submitted hash without sending a second transaction. The tests cover recovery after reload, a mismatched wallet, altered local references, unavailable storage, stale reads and switching between invitations. To save labeled screenshots set `BLINDLAUNCH_CAPTURE=1` before running the command.

## Review a deployed round without a wallet

The [published round](https://blindlaunch-zama-9b67.vercel.app/?view=three) and `npm run verify:published` both read the [same eight transactions](../fixtures/bsc97-150948513.json). The verifier checks receipt status, events, wallet pairs, runtime code and access at one block. It checks the block hash again before returning success. The public RPC is a trust assumption. For a second view, compare the transaction links with BscScan.

In **By wallet**, A, B and C follow the seat order in the verified sale. Each row pairs the bid and collection by address, even if collection happens in a different order. **Timeline** includes deployment and settlement.

In **Access**, select A, B or C. For example, B can open receipt B. The [permission check](../contracts/test/ReceiptAccessProbe.sol) must confirm all of the following for the bid, allocation, refund and balance of every participant at the same block.

| Who | Required result for each receipt |
| --- | --- |
| Its holder | A grant on all four fields |
| Each of the other two wallets | No grant on any field |
| Sale contract | Permission to compute on all four encrypted fields |
| Public | Public decryption disabled for all four fields |

The selector summarizes that successful check. Switching viewers does not impersonate a wallet, request a signature or read any amount. Rechecking clears the previous result. If a check fails, the interface keeps the public references and hides the access view. The probe covers these accounts and the public decryption flag, so it cannot rule out a grant to an unrelated address.

The [video example](judge.md#3-compare-the-recording-with-the-local-calculation) uses only the three bids disclosed by the operator. Expanding the table runs no wallet or network operation. The calculation is available even if the public check fails. A displayed total cannot establish a successful chain check. The transaction export contains no amounts.

Opening an invitation checks the public BSC Testnet contract and seats before enabling wallet connection. The invitation and inspector share a snapshot pinned to one block. The preview distinguishes open, full, expired and settled rounds. A visible invitation refreshes about every 20 seconds while there is activity left to complete, sooner near the deadline, and on return to the tab. The countdown is approximate. Only the observed block timestamp closes an unfilled round.

Editing the address clears the preview. A failed read or a block older than the last accepted snapshot also removes the connection action until another check succeeds. A connected wallet independently verifies the contract and state. A public read never reserves a seat or demonstrates successful private decryption.

**Try a local demo without a wallet** opens a separate simulation. Select **Back to round** in the same page to recheck the invitation. The app does not copy a personal bid, account or receipt into the simulation.

Each participant selects **Save links** after confirmation. Export before closing the tab, starting a new round, disconnecting or switching accounts or networks. Include files from the deployer and settler if they used separate browsers. Each file contains a schema label, chain ID, contract address and an array of actions, transaction hashes and block numbers. Sharing the files can link activity across participants. They contain no plaintext receipts or permits.

When storage is available, the app saves one round's public contract address, transaction hashes and action names in sessionStorage. It records a transaction when the wallet returns its hash. If your account or network changes before the receipt is confirmed, the app detaches the wallet and offers to check the unresolved round. With storage blocked, these references survive only while the page stays open. A manual disconnect clears the list. If no hash was returned, check the wallet directly before retrying.

After a reload, inspect the saved links on **Testnet**. They begin as unverified. **Check without wallet** reads the public contract and receipts on chain 97, checks that they match one sender and the expected events, and rechecks the block hash. A successful check lets you export public links. **Inspect public seats** loads a separate snapshot. Neither operation requests a signature, recovers a private receipt or enables a transaction. Missing receipts, mixed senders and mismatches leave the list unverified.

Choose **Connect & check** with the original account to continue. The wallet path independently checks the sender, receipts, contract and current state. A node reporting a block earlier than an already confirmed transaction cannot return the user to the bidding form. **Clear saved links** discards the references and cannot cancel a broadcast transaction.

Live receipt values disappear after 60 seconds or when the tab is hidden. Reading them again requires a new decryption request. The stored references contain no amounts, input proofs or permits.

Choose **Verify transaction logs** in the round inspector or run `npm run verify:transactions -- one.json two.json three.json`. The checker accepts up to eight files of 32 KiB each for one sale. It merges identical entries, rejects conflicting metadata and independently reads the receipts. It checks the creation address, transaction success, sender and event where applicable, seat and claim state, and recorded block numbers against the inspected round. A full three-seat round has eight steps. A guided round has four. A timed-out standard round only counts the occupied seats.

The CLI exits with 0 for a full set, 2 for a partial set or 1 on an error. Missing steps indicate missing evidence or unfinished work. A successful check establishes the public transaction history under the selected RPC's view. It cannot demonstrate a decryption permit, the receipt amounts or who controlled the wallets. Keep wallet-authorized decryption as a separate demonstration using synthetic data.

## Integer settlement check

`npm run verify:math` checks the integer formula separately from Solidity execution. A submitted uint32 is saturated to 3,000. A missing seat contributes zero. Sort the three capped amounts as x ≤ y ≤ z. In the contract, min of all three produces x. The smaller of max(a,b) and max(min(a,b),c) produces the median y. All cap calculations use only x and y.

The script checks every one of 4,504,501 ordered pairs with 0 ≤ x ≤ y ≤ 3,000 against an independent rule. Start with three equal shares. If the smallest bid fits, pay it in full and split the rest. If the next smallest also fits, the last bidder takes up to the remainder. Under both descriptions the last fill is min(z, cap). For fixed x and y the two earlier fills are constant. Total issuance is linear on either side of the last bid's cap. The model checks the endpoints and the cap when reachable. The sequential rule fills all orders whenever total demand fits and otherwise leaves at most one unit unissued.

Counting permutations of each sorted triple covers 3,001³ = 27,027,009,001 possible ordered inputs. This is a reduction of the input space. It is not billions of on-chain calls or a proof of compiler, protocol or bytecode correctness. The runner also tests the browser formula independently at rounding boundaries. Mock contract tests compare receipts to fixed expected numbers.

## Before real use

- Repeat the deployed three-wallet test with three independently operated wallets. The published run tested distinct addresses under one operator. A follow-up should measure how often first-time participants complete the round and open their receipts unaided. Collect feedback with consent and keep personal amounts private.
- Review admission, collusion and denial of service. A public slot can be occupied with an encrypted zero bid. A person may control multiple wallets. The current contract deliberately has no proof of personhood.
- Review privacy leakage from individual results, public timing, relayer metadata, and guided examples. Separately assess browser integrity and the assumptions of the Zama host contracts, coprocessors, ACL and key management.
- No transferable balances, payment custody, token redemption or mainnet deployment are implemented. Real assets require a separate design, independent review and operational controls. Do not send funds.
