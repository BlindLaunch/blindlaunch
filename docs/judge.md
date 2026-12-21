# BlindLaunch in 90 seconds

**Would you take the last seat if you needed at least 1,100 units?**

For a quick walkthrough, choose **Instant receipt** on the home page. With the default bid of 1,800, you get 1,200 NOVA and 600 credits back. **Why this fill?** shows how the local example divides the supply. **Public view** hides the amounts again. The **Step by step** path uses the same local calculation.

1. Open [**Why privacy?**](https://blindlaunch-zama-9b67.vercel.app/#compare) and leave **Minimum fill** at 1,100. Choose **Pick A** or **Pick B** while the earlier bids are sealed. **Just reveal both** skips the choice. No wallet or network call is needed to compare the examples.
2. **Compare the fills.** The white tick marks the minimum. A fills your 1,800 request up to 1,200, clearing the target by 100. B fills 1,000, leaving you 100 short. With an open order book, the last bidder can work this out before entering. Change the target to 1,000 and both qualify. **Choose again** hides both sets of amounts.
3. **Check access and gas** opens the results and runs four read-only calls against a single BSC Testnet block. The calls use the two fixed public examples regardless of your pick, target or chart edits. If this tab already has a check or saved report, the shortcut opens it instead.
4. **Read the results.** On success the summary shows six claims, permissions on 24 encrypted fields after claims and the number of matching gas readings. These checks do not decrypt amounts. Inspect the permissions after bidding, settlement and claims, then compare the eight gas readings. Select **Save full report** and then **Open report** to check it on another device. **Replay original block** compares all 16 readings. If the node has dropped the old state, **Compare at latest block** shows both heights.
5. **Try the local chart.** Return to the order books and scroll below the check. Chart edits stay in your browser. With a 1,100 target, select **Hit target** to set the first bid to 800, then press **+** once. Your fill drops from 1,100 to 1,099. Try that split in the demo and check the refund of 701. The chart counts 2,999 ordered, positive integer splits of 3,000 credits. These counts do not estimate bidder behavior.
6. **Verify FHE.** Select A or B, replay it and expand the access table. Save the log. **Open log locally** checks its inputs without contacting a node. Select **Replay imported log** to repeat the execution. Generating new proofs with **Encrypt A again** or **Encrypt B again** can take several minutes.
7. **Simulation → How it works.** Drag the three bids or try **Rounding**. Start the local simulation to check the third receipt.

## Evidence and limits

| Question | What to inspect |
| --- | --- |
| Why confidentiality? | The two-round decision above and the paired contract test in `test/sale.js` |
| Who can decrypt? | The grant logic in `contracts/BlindLaunch.sol` and the simulated permission assertions in `contracts/test/CallProbe.sol` |
| What can I reproduce without a wallet? | Run `npm run trace` with Node 24 after installation. The [method and limits](verification.md#access-and-gas) explain what each stage measures. |
| Does settlement work? | Local decrypted mock receipts, two BSC read-only executions and the integer model |
| Can I follow all participants locally? | With Chrome installed, run `npm ci` and `npm run test:browser` under Node 24. The browser tests include a reviewer checking all eight public steps without a wallet. The SDK and wallet are simulated. |
| How will I verify the public transactions? | Inspect the deployed address, then select **Verify transaction logs** and open the participant exports together. The checker retrieves the receipts and flags missing steps. |
| How much test gas does deployment need? | In **Testnet**, choose a round type and select **Estimate fee · No wallet**. The app checks the simulated contract code and pins both calls to the displayed block. The node suggests a current gas price. The estimate covers deployment only. Connecting a wallet starts a separate balance check when you select **Check setup**. |
| Can I inspect an actual round? | **Testnet** accepts an address without wallet access. A persistent deployment and wallet decryption still need to be demonstrated. |
| What is left for production? | [Verification and limitations](verification.md) |

The three-minute draft shows the sample calculator, a labeled local rehearsal and read-only BSC execution. Local samples, simulated permissions and wallet-authorized decryption are separate evidence. See the [Zama track requirements](https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain).
