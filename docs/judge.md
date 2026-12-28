# BlindLaunch in 90 seconds

**[Check the three-wallet round](https://blindlaunch-zama-9b67.vercel.app/?view=three)**. The page reads eight transactions from BSC Testnet automatically. No wallet or signature is needed.

1. Under **By wallet**, open a **Bid** and **Claim** from the same row. Compare the **From** address on BscScan. The verifier matches senders to contract seats even when claims arrive out of order. **Timeline** shows deployment, bids, settlement and claims in block order.
2. Look for **0 / 12** fields with public decryption and **0 / 24** grants to other seats. Each of the three receipts has four encrypted fields. The verifier checks both other wallets against every field.
3. [Watch the three wallets open their receipts at 1:46](https://youtu.be/BvC96zdfZ6E?t=106). One operator ran all three wallets. The recording shows the test amounts with wallet authorization. A public claim event alone cannot establish decryption.

**Would you take the last seat if you needed at least 1,100 units?**

For a quick walkthrough, choose **See my allocation** on the home page. With the default bid of 1,800, you get 1,200 NOVA and 600 credits back. **Why this fill?** shows how the local example divides the supply. **Public view** hides the amounts again. The **Step by step** path uses the same local calculation.

1. Open [**Why privacy?**](https://blindlaunch-zama-9b67.vercel.app/#compare) and leave **Minimum fill** at 1,100. Choose **Pick A** or **Pick B** while the earlier bids are sealed. **Just reveal both** skips the choice. No wallet or network call is needed to compare the examples.
2. **Compare the fills.** The white tick marks the minimum. A fills your 1,800 request up to 1,200, clearing the target by 100. B fills 1,000, leaving you 100 short. With an open order book, the last bidder can work this out before entering. Change the target to 1,000 and both qualify. **Choose again** hides both sets of amounts.
3. **Check access and gas** opens the results and runs four read-only calls against a single BSC Testnet block. The calls use the two fixed public examples regardless of your pick, target or chart edits. If this tab already has a check or saved report, the shortcut opens it instead.
4. **Check the results on another device.** Inspect the six claims and access permissions on 24 encrypted fields. These checks leave amounts encrypted. Select **Copy review link** or [open a recorded check](https://blindlaunch-zama-9b67.vercel.app/#trace/v1/3ca896ec7c78768ce4ca9e1c73e3cd586b53edd15645c506cd492b8799037cc8/149737027/98292af2e864c5ef1d0a52e2c9e3e60e16c828337b4f8c439accf84a7dd43dcc/961168.478001.403082.401082.230462.248544.248544.248544.961168.478001.403082.401082.230462.248544.248544.248544). Select **Check report** to compare 16 gas readings across the two rounds. If both nodes have dropped the recorded state, the app shows both block numbers and labels the result as a latest block comparison. **Original block only** keeps the replay pinned.
5. **Try the local chart.** Return to the order books and scroll below the check. Chart edits stay in your browser. With a 1,100 target, select **Hit target** to set the first bid to 800, then press **+** once. Your fill drops from 1,100 to 1,099. Try that split in the demo and check the refund of 701. The chart counts 2,999 ordered, positive integer splits of 3,000 credits. These counts do not estimate bidder behavior.
6. **Technical checks → Verify FHE.** Select A or B, replay it and expand the access table. Save the log. **Open log locally** checks its inputs without contacting a node. Select **Replay imported log** to repeat the execution. Generating new proofs with **Encrypt A again** or **Encrypt B again** can take several minutes.
7. **Try a bid → How it works.** Drag the three bids or try **Rounding**. Start the local simulation to check the third receipt.

### Try a new input

On [Testnet](https://blindlaunch-zama-9b67.vercel.app/#testnet), scroll below wallet setup and select **Test this browser**. The page encrypts a fixed public example of 1,800 credits and requests a new proof from the Zama test relayer. Watch the connection, proof and claim steps. After a successful simulation, expand **Input hash**. Run it again to see a different input. This optional check can take a few minutes. It uses no wallet and sends no transaction.

## Evidence and limits

| Question | What to inspect |
| --- | --- |
| Why confidentiality? | The two-round decision above and the paired contract test in `test/sale.js` |
| Who has access? | Run `npm run verify:published` to check persistent permissions on the deployed sale. Each field grants access to the holder and sale contract. Neither of the other two seats has a grant. |
| What can I reproduce without a wallet? | Run `npm run trace` with Node 24 after installation. The [method and limits](verification.md#access-and-gas) explain what each stage measures. |
| Does settlement work? | The published sale has one settlement and three confirmed claims. The automated test also checked three wallet-authorized receipts locally. Public chain events do not reveal the amounts. |
| Can I follow all participants locally? | With Chrome installed, run `npm ci` and `npm run test:browser` under Node 24. The browser tests include a reviewer checking all eight public steps without a wallet. The SDK and wallet are simulated. |
| How will I verify the public transactions? | Open the shared transaction link or load the participant exports in the [transaction reviewer](https://blindlaunch-zama-9b67.vercel.app/?view=transactions). Select **Verify on BSC Testnet**. Check which seats have matching bid and claim events. Missing logs and unfinished steps are shown separately. This requires a deployed round. |
| How much test gas does a round need? | On **Testnet**, choose **One wallet** and **Estimate round · No wallet**. Expand **Cost by step** for deployment, bid, settlement and claim using the public 1,800-credit sample. After connecting, select **Check setup** and **Estimate all 4 steps** to compare with your test balance. The three-wallet option estimates deployment only. |
| Can I inspect an actual round? | [Verify the three-wallet round](https://blindlaunch-zama-9b67.vercel.app/?view=three) without a wallet. One automated test used three distinct addresses. Check the eight transactions, 12 encrypted fields and 24 cross-wallet permission checks. The public check cannot prove that a holder decrypted a receipt. |
| Can I try the single-wallet flow before connecting? | Open the [testnet rehearsal](https://blindlaunch-zama-9b67.vercel.app/?view=rehearsal). Pick 1,800 credits and select **Check who can see my bid**. Inspect the four rows of receipt permissions and copy the replay link. Open the link in a new tab and select **Replay original block**. If historical state is unavailable, **Run at latest block** produces a separate result. The fill and refund are local estimates. |
| Can I repeat a fresh proof on another device? | In the rehearsal, select 900 and **Encrypt 900 in this browser**. After it passes, choose **Save replay file**. Use **Open report** on the other device. Compare the input hash, then choose **Replay original block**. The file omits the amount. Only a successful simulation populates the permissions table. |
| What is left for production? | [Verification and limitations](verification.md) |

The three-minute draft shows the sample calculator, a labeled local rehearsal and read-only BSC execution. Local samples, simulated permissions and wallet-authorized decryption are separate evidence. See the [Zama track requirements](https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain).
