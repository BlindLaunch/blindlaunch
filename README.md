# BlindLaunch

BlindLaunch lets a community sell a fixed supply at a fixed price without giving late buyers a preview of earlier orders. Zama FHE computes the allocation and refund on encrypted bids. Each buyer can open their own receipt. This three-seat prototype runs on BSC Testnet with non-transferable test credits and NOVA.

**[Verify eight testnet transactions](https://blindlaunch-zama-9b67.vercel.app/?view=three)** · [Watch the 3-minute demo](https://youtu.be/BvC96zdfZ6E) · [Judge walkthrough](docs/judge.md) · [Contract on BscScan](https://testnet.bscscan.com/address/0x0DfA834Ba282D44257c3d1975E95539A9e269452)

## Why keep bids sealed?

[Choose a round](https://blindlaunch-zama-9b67.vercel.app/#compare) if you need at least 1,100 NOVA. Your request is 1,800. Each sale has 3,000 units and 4,800 in total requests. Only the earlier bids differ.

| Example | Earlier bids | You receive | Your refund | Target |
| --- | --- | ---: | ---: | --- |
| A | 600 and 2,400 | 1,200 | 600 | 100 above |
| B | 1,400 and 1,600 | 1,000 | 800 | 100 short |

With a public order book, the last buyer can calculate both outcomes before entering. The first buyer never had that choice. Sealed bids remove that preview. Seat order and timing stay public, and a buyer may still infer information from their own fill.

## What you can verify without a wallet

1. **On BSC Testnet** the [public verifier](https://blindlaunch-zama-9b67.vercel.app/?view=three) matches the sale code, eight transactions and permissions on 12 encrypted fields at a common snapshot. Under **By wallet**, each bid is paired with its claim by sender. One operator controlled the three test wallets.
2. **In the recording** [each wallet authorizes decryption](https://youtu.be/BvC96zdfZ6E?t=106). Open **Recalculate the three demo receipts** on the verifier to check the disclosed bids against the [local allocation rule](src/allocation.mts). Public claim events reveal neither the amounts nor whether the operator opened a receipt.
3. **In the code** follow [encrypted input, settlement and claims](contracts/BlindLaunch.sol#L54-L103), [the permission checks](contracts/test/ReceiptAccessProbe.sol) and [the paired contract test](test/sale.js). [Run the checks locally](#reproduce) or inspect the [CI results](https://github.com/BlindLaunch/blindlaunch/actions/workflows/check.yml).

## Additional simulations

**Check access and gas** in the comparison runs two fixed encrypted samples on BSC Testnet at the same block. These calls simulate the two examples. Only A uses the bids disclosed in the three-wallet recording. [Verification notes](docs/verification.md) explain what each test establishes.

[Open a public report from block 149737027](https://blindlaunch-zama-9b67.vercel.app/#trace/v1/3ca896ec7c78768ce4ca9e1c73e3cd586b53edd15645c506cd492b8799037cc8/149737027/98292af2e864c5ef1d0a52e2c9e3e60e16c828337b4f8c439accf84a7dd43dcc/961168.478001.403082.401082.230462.248544.248544.248544.961168.478001.403082.401082.230462.248544.248544.248544) and select **Check report**. The app compares 16 gas readings without a wallet. If neither node retains the original state, the result shows which newer block was used.

**BSC Testnet results**

- The [bilingual application](https://blindlaunch-zama-9b67.vercel.app/) is live and can also run locally. Simulation uses two sample participants and plaintext arithmetic. No wallet required.
- The testnet interface uses the Zama SDK and the participant's browser wallet on BNB Smart Chain Testnet, chain 97. Each deployment creates one sale.
- Run `npm ci` and `npm run verify:published` with Node 24 to repeat the full public check. The verifier reads the deployed sale and [checks the access rules](contracts/test/ReceiptAccessProbe.sol) at one block. It never asks for a key.
- [Verify the three-wallet round](https://blindlaunch-zama-9b67.vercel.app/?view=three) without connecting a wallet. The site checks [the deployed contract](https://testnet.bscscan.com/address/0x0DfA834Ba282D44257c3d1975E95539A9e269452), eight confirmed transactions and permissions on 12 encrypted fields. One automated test used three separate signing keys. Each wallet decrypted and reconciled its own receipt locally. Those private checks cannot be inferred from claim events.
- To reproduce the transaction check alone, run `npm run verify:transactions -- fixtures/bsc97-150948513.json`. The [single-wallet round](https://blindlaunch-zama-9b67.vercel.app/?view=proof) uses two public examples. NOVA and credits are internal non-transferable units. No real funds are used.

### Check browser encryption before deployment

On [Testnet](https://blindlaunch-zama-9b67.vercel.app/#testnet), scroll below wallet setup and select **Test this browser** before starting the ten-minute round. This optional check runs without a wallet. It uses the same browser encryption function as a bid, a fixed public amount of 1,800 and disposable address labels. The Zama test relayer produces a new input proof. A read-only call then simulates bidding, settlement and claim and checks access to four encrypted fields. The block number and input hash identify this check. Neither proves a persistent deployment or wallet decryption.

**Estimate round · No wallet** shows the four gas costs for a one-wallet round. Open **Cost by step** to see deployment, bid, settlement and claim. A fifth wallet prompt authorizes private decryption after claiming. Have test tBNB ready before the ten-minute bidding window starts. For three wallets, the public estimate covers deployment only.

**Check setup** checks the selected account against the deployment estimate. Select **Estimate all 4 steps** to check the full budget. It uses the wallet's deployment quote and gas price, with simulated gas for the next three steps. A separate warning shows any estimated shortfall for the round. Only the deployment estimate determines whether the deployment button is enabled. If that estimate rises before the wallet request, the app pauses for review. Actual fees can change.

The public estimate uses `eth_simulateV1` with the bundled 1,800-credit proof. It models four zero-value calls in a simulated child of the displayed BSC Testnet block. The disposable caller starts at nonce 1 to match the sale address bound to the sample. The app checks the parent, deployed runtime, success statuses and sale events, then rechecks the parent hash. It uses no wallet data in the public requests. If the nodes lack this method, the public view can show a labeled deployment-only estimate. This check creates no contract or transactions on the network.

### Rehearse the last seat without a wallet

Open [Testnet](https://blindlaunch-zama-9b67.vercel.app/#testnet) in a fresh tab and leave **One wallet** selected. On a phone, tap **Rehearse without a wallet** to jump to the preview. Choose 900, 1,800 or 3,000 credits. The preview calculates the fill and refund locally. Select **Rehearse on testnet** to replay the corresponding encrypted example. Expand **Claim and permissions verified** to see which roles have access to all four fields.

In the [wallet-free rehearsal](https://blindlaunch-zama-9b67.vercel.app/?view=rehearsal), choose 900, 1,800 or 3,000 credits. Both paths check receipt access for the same four fields. The fill and refund are local estimates. Neither simulation decrypts a receipt.

- **Check who can see my bid** uses a saved proof. Save the report or copy a replay link. The input hash for the middle example matches `npm run replay:guided -- 1800`.
- **Encrypt … in this browser** creates a new Zama input proof for the selected public example. Select **Save replay file**, then **Open report** on another device. The optional **Test this browser** check on Testnet exports the same format for its fixed 1,800-credit example.

For a built-in example, use **Open report** with [the 1,800-credit report](docs/guided-report.json) or open a replay link. The app selects the matching local sample and block without contacting a node. For either file format, **Replay original block** checks the block number and hash, runs the same input there and rechecks the block. If the nodes have dropped its state, **Run at latest block** starts a separate simulation. The new report has its own block and does not establish what happened at the saved block. These read-only reports contain no public transactions.

Browser replay files contain a disposable caller label, ciphertext handle, input proof, code and input hashes, chain ID and block reference. They omit the amount, wallet information and any verdict. Opening the file checks the format, code identity and input hash locally. Only a replay sends the encrypted input to a public node using the local probe. Files cannot specify an endpoint, target or executable code. The checks do not authenticate the file's author. Share only files from public examples.

Run `npm run replay:guided -- --file path/to/report.json` for the original block of either format. Add `--latest` to explicitly run a separate simulation with the same input at a recent block.

### Walkthrough by feature

1. Start on **Try a bid**. Open **How it works** and drag the bids. Mint shows allocation and stripes show refunds. Select **Rounding** and start a simulation with those bids. The bids 999, 3,000 and 3,000 yield 999, 1,000 and 1,000 units. One indivisible unit stays unissued. Complete the four steps and check your refund of 2,000 credits. The calculator only changes the local example.
2. Open **Technical checks → Verify FHE** at `/#verify` for A or `/#verify-b` for B. Select **Replay sample A** or **Replay sample B** to reuse three public example inputs without a wallet or fresh encryption. The browser checks chain 97, simulates all three bids, settles and claims for each seat. For each bid, allocation, refund and credit balance, the harness checks persistent access for the holder and the sale, rejects access by the two other seats and checks that public decryption is disabled. Open **Who can access each field?** to see the checks grouped by role. These assertions apply inside the simulation. A models bids of 600, 2,400 and 1,800. B models 1,400, 1,600 and 1,800. Replay cannot verify these plaintext amounts. Calculator inputs never enter a network request.
3. Select **Encrypt A again** or **Encrypt B again** to generate fresh inputs with Zama. Save the v2 JSON. On another device use **Open log locally**, compare the input hash, then choose **Replay imported log** to contact a public node. The command-line equivalent is `npm run replay -- path/to/log.json`. The block and duration may differ. Replay checks that the runtime matches the local build and the block hash stays unchanged during the call.
4. On **Testnet**, use **One wallet** with one test wallet or **Three wallets** for a regular sale. The two public examples in a guided round are labeled and excluded from any claim about bidder privacy.

## Reproduce

Use Node.js 24 and npm 11. Start in this directory.

~~~sh
npm ci
npm test
npm run build
npm run preview -- --port 4188
~~~

Visit http://127.0.0.1:4188/ and choose EN if needed. The preview uses the production bundle. For development use `npm run dev`. The local compiler reads the pinned solc-js package. Hardhat does not need a separate compiler download.

### Run the browser rehearsal

With Chrome installed, run `npm run test:browser`. It builds the app in memory and exercises a guided round and a three-account round on an isolated Hardhat network. Playwright uses mock wallet and SDK adapters. No extension, signature, public RPC or test funds are required. The test checks both the participant flow and the independent reviewer's view. See [verification](docs/verification.md) for its limits.

### Try the example

Use an amount of 1,800. Press **Simulate sealed bid**, **Settle round**, **Claim allocation** and **Reveal my receipt**. The sample peers request 600 and 2,400. You receive 1,200 and a 600-credit refund. You had 1,200 credits outside escrow, leaving 1,800 after the refund. Click **Run again** and try a smaller request.

### Reproducing a public example

After `npm ci`, use `npm run replay` to replay `fixtures/sample.json`. The bundled example was generated at block 148977312 and rerun at block 148977405. Its input hash is `0x5a6223631b5bdf0bd407ccae6ccc342a5a9e071449c5fa7e7f12d9ae934d452a`. Fresh examples are randomized.

The v2 log includes three ciphertext handles, the corresponding input proofs, a disposable address label, local code hashes and run metadata. Only use these logs for public examples. Replay sends the checked inputs and local simulation code to a public BSC testnet RPC. It ignores the file's claimed outcome, time, block, code and network endpoints. Input hashes detect inconsistencies but do not authenticate the file's author. The simulation checks execution and the specified permission rules at a newly selected block. It cannot establish the original execution time, plaintext amounts, or successful decryption. A change in the testnet verifier or a contract rebuild may require fresh inputs.

### Read-only checks

- `npm run review` runs all four checks together. After a successful check in **Technical checks → Access & gas**, use **Copy review link** or **Save full report**. A link or file opens as an unverified reference. Choose **Original block only** or run `npm run review -- path/to/report.json` to require the recorded state. **Latest block only** compares the recorded readings with a fresh run.
- `npm run trace` repeats both examples using an instrumented read-only call per round. In the browser open `/#trace` and choose **Run on BSC Testnet**. With no active report the page shows **Saved example**. Imported or restored data stays labeled **Unverified report** until you run a check. The [recorded report](fixtures/trace.json) tracks the grants on each participant's current fields and measures eight steps per round. This is a comparison of two samples, with no fee prediction or general privacy guarantee.
- `npm run compare` repeats two public experiments at one BSC testnet block. Compare the input hashes with [the sample report](docs/paired-report.json). The report records a local observation. The simulations produce no permanent state.
- `npm run inspect:round -- 0x...` checks a deployed standard or guided sale against local runtime code and reports public participation and claims without wallet access. The same reader is available in the Testnet tab.
- After a testnet round, choose **Save links** on each participating browser before switching accounts, changing networks, starting a new round, disconnecting or closing the tab. After a reload, **Connect & check** can recover public links from the same tab by rechecking each receipt against the original wallet. Export before refreshing if the browser blocks tab storage. On **Testnet → Inspect a round**, look up the address and choose **Verify transaction logs**. Select the saved files together, or use `npm run verify:transactions -- first.json second.json third.json`. The review reads public receipts without connecting a wallet. A complete set includes the deployment and settlement, plus each participating wallet's bid and claim. File names here are examples.
- `npm run verify:math` checks the integer allocation rule independently. [Read the scope](docs/verification.md) before interpreting the count of inputs.

- `npm run check:testnet` reads code at the four Zama host addresses and checks both simulated deployments against their compiled runtimes, then estimates gas. Override its public RPC with BLINDLAUNCH_TEST_RPC when needed.
- `npm run probe` uses the test relayer, synthetic numbers and a random address label. It requests three input proofs bound to deterministic simulation contracts. It runs CallProbe's constructor in eth_call. Neither script needs a private key or a signer with funds. The second check needs network access to the Zama test relayer and BSC RPC, and may take several minutes.
- `npm run replay:guided` repeats all three bundled guided examples. Each one uses a separate read-only call and checks the block hash again before accepting the result.
- `npm run probe:guided` generates a fresh input for the guided round with Zama. Add `-- --samples` to generate and test all three examples. The script writes a candidate fixture under `output/` and leaves the bundled examples untouched.
- The browser check tests the WASM encryption path. Read-only checks do not verify persistence, wallet permit signing, asynchronous coprocessor finality or successful user decryption on a deployed network. Use the manual checklist below before submitting.

### Share a deployed round for review

After a confirmed claim, select **Copy transaction link** in the transaction list. The link includes the public contract address and each recorded transaction's action, block and hash. Anyone with the link can look up the associated wallet addresses. Private amounts, permits and decrypted receipts stay out of the link.

Open the link or use the [transaction reviewer](https://blindlaunch-zama-9b67.vercel.app/?view=transactions) to combine exported **Save links** files for one round. Opening a link or reading files does not query BSC. Select **Verify on BSC Testnet** to check the contract, public seats, receipts and events at a common snapshot. The app checks the block hash again before marking the result verified.

For a partial result, **Add log** indicates a public action whose transaction record is missing. **Not yet on chain** indicates an outstanding action at the snapshot. Use **Add logs** to merge the other participants' files and verify again. The merged link opens unverified for the next reviewer. A successful claim does not establish wallet decryption. Read-only rehearsal reports contain no transactions and cannot serve as deployment records.

### With a single test wallet

Open [Testnet](https://blindlaunch-zama-9b67.vercel.app/#testnet), leave **One wallet** selected and connect to chain 97. The sample controls show the allocation and refund locally. They do not set your bid. Select **Check setup** to simulate deployment and compare the estimated fee with your tBNB balance. **Deploy guided round** requests a separate wallet confirmation and deploys the distinct GuidedLaunch contract with two inert seats. Their known demands are 600 and 2,400. The clock starts at deployment and the last seat is open to anyone. Submit one encrypted bid of 1,800 within ten minutes, then settle and claim. The expected allocation is 1,200 and the refund is 600. Both synthetic addresses are empty example contracts with no claim function. Your real wallet is needed only for the third seat. Do not share the round until you have joined if you want to take that seat.

### Live testnet checklist

For explorer source verification use `npm run export:solidity`. It writes two Solidity Standard JSON inputs and a compiler manifest to `output/compiler/`. Select the file matching the contract you deployed. The script recompiles each input and compares creation and runtime bytes with the Hardhat artifacts before writing the manifest. It does not submit anything to an explorer. Keep the deployment address, transaction links and compiler manifest together.

1. Use a fresh browser test wallet with test BNB for gas. Never enter a private key on the site or paste one into the project. Switch to **Testnet**, connect and confirm chain ID 97.
2. Choose **Three wallets**, run **Check setup**, then select **Deploy test round**. Inspect the transaction in the wallet. Native value must be zero. Save the resulting sale URL and deployment transaction. The app recognizes the compiled runtimes of BlindLaunch and GuidedLaunch. It never sends a deployment transaction for either simulation harness.
3. Open the same link in separate browser profiles for three distinct test wallets. Verify the address on BscScan. The app checks runtime bytecode against its own build before reading or writing a sale.
4. Submit the three example bids within ten minutes. The public list shows wallet addresses. Only the testnet path encrypts the amount. Refresh if network state changes. A lone participant can settle after the window expires.
5. When full, any connected account may select **Settle round**. Each bidder then chooses **Claim allocation**, then **Decrypt my receipt**. Review the one-day, contract-scoped permit in the wallet. The SDK uses in-memory storage in this app. A relayer may need time to process the latest transaction before decryption.
6. Verify each receipt against the expected allocation. Confirm a different account cannot read it. Share the contract address and transaction links for review. Keep participant amounts private unless they explicitly agree to disclose them.

## How the rule works

Each bidder starts with 3,000 synthetic credits. A bid reserves up to 3,000. The UI accepts integers from 1 to 3,000. The contract caps larger encrypted inputs without branching on the amount. An encrypted zero can occupy a seat. The first eligible transaction starts a ten-minute window. There is one entry per address and no bid edits.

Let x ≤ y ≤ z be the three encrypted bids sorted by magnitude, with vacant seats padded with zero. The encrypted circuit does not sort wallet identities.

~~~text
left = 3000 - min(x, 1000)
cap  = max(floor(left / 2), left - min(y, left))
fill = min(bid, cap)
refund = bid - fill
final credits = 3000 - fill
~~~

If all orders exceed the equal share, the cap is 1,000. Otherwise the smallest request is filled first. The next two share the remainder, with the second-smallest order also fully satisfied when it fits. If two large orders tie for the last indivisible unit, the unit stays unissued. There is no first-come tie break. Timing affects entry to the three seats.

## Trust and disclosure

| Data | Visible to |
| --- | --- |
| Addresses, seats, transaction timing, claim events, deadline and ciphertext handles | Public |
| Plaintext entered in the browser | The participant and their device |
| Encrypted bid, fill, refund and credit balance | Sale contract can compute on them. Only the participant is granted user decryption by the contract. |
| Intermediate order statistics and allocation cap | Contract only, no public decryption requested |
| Sample numbers in Simulation | Anyone with the application code |

There is no admin allocation or reveal function. This is amount confidentiality. A user's own fill can imply information about competing bids, especially in a three-seat sale. Network providers can observe metadata. Small groups may collude. Multiple accounts can occupy multiple seats. One wallet can take a seat with a zero amount. The design assumes correct Zama infrastructure, wallet and frontend. It has not been independently audited.

For production, add an eligibility policy, a larger bounded allocation design, independent review, recovery rules for service outages and real confidential payment and delivery assets. Do not advertise this prototype as an ERC-7984 sale.

## Source map

- `contracts/BlindLaunch.sol` holds the one-round state machine. `test/sale.js` exercises the actual sale using the FHEVM Hardhat mock.
- `@fhevm/solidity` 0.11.1 is the FHE operation library compatible with the local Hardhat plugin. The npm alias `@fhevm/bsc` pins the official 0.14.9 package for its BSC configuration. The browser uses `@zama-fhe/sdk` 3.9.2. The legacy relayer package is a peer of the mock plugin only.
- `src/chain.ts` handles wallet and contract checks. `src/zama.ts` handles the encrypted input and the user permit. `src/allocation.mts` is the plaintext reference. Tests cover all 3,000 third bids with fixed peers and 12,167 ordered triples near rounding boundaries. `src/useSale.ts` separates their state.
- [Judge walkthrough](docs/judge.md) links to the demo chapters, [HackQuest project](https://www.hackquest.io/zh-cn/projects/BlindLaunch-lHEDcK) and [public thread](https://x.com/BlindLaunchApp/status/2133530130362634551).

See the [competition brief](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon), [Zama Season 6](https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain) and [SDK chain configuration](https://docs.zama.org/protocol/sdk/guides/configuration).
