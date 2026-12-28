# Review BlindLaunch in 90 seconds

[中文评审指南](judge-zh.md) · [Live app](https://blindlaunch-zama-9b67.vercel.app/) · [Three-minute demo](https://youtu.be/BvC96zdfZ6E) · [HackQuest entry](https://www.hackquest.io/en/projects/BlindLaunch-lHEDcK) · [X thread](https://x.com/BlindLaunchApp/status/2133530130362634551) · [Testnet update](https://x.com/BlindLaunchApp/status/2137471583262519585)

A community wants to reserve a fixed number of tokens for early contributors. If orders are public, a late buyer can work out whether the remaining allocation is worth taking. Sealed orders remove that preview, even when the rules are public.

**Start with the [completed sale](https://blindlaunch-zama-9b67.vercel.app/?view=three)** to check the contract and all eight transactions on BSC Testnet. The verified breakdown shows one deployment, three sealed orders, one settlement and three claims. Select **Access** and switch between wallets A, B and C. Only the matching receipt has a grant for each wallet. This check needs no wallet or signature.

[Try Studio](https://blindlaunch-zama-9b67.vercel.app/?view=studio) to design a sale for 2–8 wallets. Change the price from 2 to 3 tUSD. The allocations stay fixed while issuer proceeds and buyer refunds update. Select **Check contracts without a wallet** to simulate the full eight-buyer sale on BSC Testnet and check 33 encrypted transfer events across 13 steps. A separate two-buyer example checks access rights. Both use fixed inputs. [See what they verify](studio.md). The completed sale below is the original three-wallet version.

## 1. See what a public order book reveals

In the [local demo](https://blindlaunch-zama-9b67.vercel.app/), three contributors share 3,000 NOVA. Keep the default request of 1,800. Compare **Your order** with **Others see**. Change the quantity and the public view stays masked, then return to 1,800. With three positive requests, the public rules narrow your allocation to 1,000–1,800. Select **Try public orders** or, on mobile, **What if orders were public?** Knowing the two earlier requests lets you predict the exact result of 1,200 before committing.

Select **Back to sealed** (on mobile, **Return to sealed orders**), then **See my allocation**. Drag the chart to 3,000. Your allocation still stops at 1,200 and your refund rises from 600 to 1,800 credits. The chart holds both sample orders fixed and leaves the original receipt unchanged.

[Compare two rounds](https://blindlaunch-zama-9b67.vercel.app/#compare). In both examples, contributors request 4,800 NOVA in total. The same request for 1,800 receives 1,200 in A and 1,000 in B. Only A meets a target of 1,100. The earlier orders explain the difference. **Verify the testnet sale** opens the completed three-wallet run. **Compare access & gas** replays two fixed examples as read-only simulations.

The fixed price and allocation rule are public. Zama FHE keeps the order sizes encrypted while the [contract](../contracts/BlindLaunch.sol#L54-L103) computes a cap, allocates units and credits refunds. Nobody needs to publish their order at settlement. An ordinary commit-and-reveal sale can hide bids during entry, but publishing the openings would expose individual demand afterward.

## 2. Check the completed sale without connecting a wallet

[Open the verifier](https://blindlaunch-zama-9b67.vercel.app/?view=three). One operator controlled three test wallets on BSC Testnet, chain 97.

- **By wallet** pairs each bid and claim by sender. Open both transactions in one row and compare the From addresses on BscScan. Each timestamp opens that wallet's receipt in the demo. **Timeline** includes deployment and settlement.
- **Access** covers the bid, allocation, refund and credit balance of each wallet. The [probe](../contracts/test/ReceiptAccessProbe.sol) checks that each holder and the sale contract have access. Expect public decryption on **0 of 12** fields and **0 of 24** grants to the other two seats. The view summarizes these checks for the three participants at the displayed block. The sale contract can compute on all twelve encrypted fields. No global search for grants to unrelated addresses is performed.
- **How the contract keeps bids private** links each step to Solidity. [Check the contract code](#check-the-contract-code) to reproduce the result or inspect the links if the network is unavailable.

## 3. Compare the recording with the local calculation

Select **Recalculate the three demo receipts**. The operator disclosed these test amounts in the recording. The public verifier checks transactions and permissions. It cannot prove that a wallet decrypted a receipt or authenticate its plaintext.

| Video chapter | Bid in credits | NOVA received | Credits refunded |
| --- | ---: | ---: | ---: |
| [Wallet A · 1:46](https://youtu.be/BvC96zdfZ6E?t=106) | 600 | 600 | 0 |
| [Wallet B · 1:58](https://youtu.be/BvC96zdfZ6E?t=118) | 2,400 | 1,200 | 1,200 |
| [Wallet C · 2:11](https://youtu.be/BvC96zdfZ6E?t=131) | 1,800 | 1,200 | 600 |
| **Total** | **4,800** | **3,000** | **1,800** |

A takes 600. B and C split the 2,400 left equally. At one credit per NOVA, 3,000 spent plus 1,800 refunded accounts for all 4,800 requested credits. The [plaintext model](../src/allocation.mts) and [contract tests](../test/sale.js) let you check this independently.

## Check the contract code

Open **How the contract keeps bids private** below the round address. The three links point to the exact Solidity revision used for this review.

| Check | What the contract does | What stays visible |
| --- | --- | --- |
| [Order entry](../contracts/BlindLaunch.sol#L54-L67) | Checks an encrypted input proof, caps the quantity at 3,000 and reserves credits. | Sender, seat and timing |
| [Settlement](../contracts/BlindLaunch.sol#L69-L87) | Computes a common cap on encrypted orders. Buyers can stay offline through settlement. | Settlement transaction and status |
| [Claim and permissions](../contracts/BlindLaunch.sol#L89-L103) | Computes the allocation, refund and new balance. Each value receives grants for the caller and contract. | Claiming address and timing |

**Rebuild and compare.** In a clean checkout use Node 24, run `npm ci`, then `npm run verify:published`. The [runtime check](../src/publicRound.mts) compares the Keccak-256 hash of the deployed code with the compiled runtime. The [round verifier](../src/publishedRound.mts) also matches bid and claim senders and checks permissions. Each run uses a fresh block and checks its hash again before returning. The website and CLI may use different block numbers.

For the [three-wallet deployment](https://testnet.bscscan.com/address/0x0DfA834Ba282D44257c3d1975E95539A9e269452), compare the `runtimeHash` in the report with the value shown under the three source links. Expect `0x3ca896ec7c78768c7fe6d35aaf1361f404f0b37b9cdd9d252606a2285e9268f6`. This identifies the executable code. The public node supplies the chain data. The hash cannot certify private amounts or replace a security audit.

**If a live check fails**, the [eight transaction links](../fixtures/bsc97-150948513.json) remain available. On mobile, choose **View 8 transaction links**. Open any row on BscScan to check its sender, destination and events. Review the video and recalculate the example locally while the network recovers. Use **Check again** for a fresh permission check.

## Before real use

The three seats and test credits keep the experiment small. Addresses, timing and seat occupancy are public. A participant can infer some demand from their own fill. One person can take several seats. A production sale needs an admission policy, audited confidential payment and delivery contracts and testing with independent participants. See [verification and limitations](verification.md#before-real-use) and [automated checks](https://github.com/BlindLaunch/blindlaunch/actions/workflows/check.yml).
