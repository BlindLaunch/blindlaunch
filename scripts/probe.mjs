// Read-only BSC Testnet simulation using synthetic bids and the public Zama test relayer.
// A random 20-byte label is used for eth_call. No account keys, signing or broadcast.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { checkRound, fixtures, parseRun } from "../src/replay.mts";
import { comparison } from "../src/allocation.mts";
const started = performance.now();
import {
  getAddress,
  getCreateAddress,
  hexlify,
  concat,
  keccak256,
  randomBytes,
  JsonRpcProvider,
  VoidSigner,
  ContractFactory,
} from "ethers";
import { ZamaSDK, MemoryStorage } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { bscTestnet, node } from "@zama-fhe/sdk/node";
const guided = process.argv.includes("--guided");
const samples = guided && process.argv.includes("--samples");
const paired = process.argv.includes("--paired");
if (guided && paired) throw Error("Select one experiment");
const name = guided ? "GuidedCallProbe" : "CallProbe";
const file = new URL(
  `../artifacts/contracts/test/${name}.sol/${name}.json`,
  import.meta.url,
);
const { abi, bytecode, deployedBytecode } = JSON.parse(
  await readFile(file, "utf8"),
);
const provider = new JsonRpcProvider(bscTestnet.network, 97, {
  batchMaxCount: 1,
});
// Use the bundled public experiment's disposable label for the second
// simulation so the sale and all three seat addresses are identical.
const from = paired
  ? parseRun(
      await readFile(
        new URL("../fixtures/sample.json", import.meta.url),
        "utf8",
      ),
    ).from
  : getAddress(hexlify(randomBytes(20)));
const root = getCreateAddress({ from, nonce: 0 });
const child = (nonce) => getCreateAddress({ from: root, nonce });
const config = createConfig({
  chains: [bscTestnet],
  storage: new MemoryStorage(),
  relayers: { 97: node({ timeout: 90000 }) },
  signer: new VoidSigner(from, provider),
});
const sdk = new ZamaSDK(config);
try {
  if ((await provider.getNetwork()).chainId !== 97n)
    throw Error("Wrong network");
  const handles = [],
    proofs = [];
  const records = [];
  for (const amount of guided
    ? samples
      ? [900n, 1800n, 3000n]
      : [1800n]
    : (paired ? comparison : fixtures).map(BigInt)) {
    const { encryptedValues, inputProof } = await sdk.encrypt({
      values: [{ value: amount, type: "euint32" }],
      contractAddress: child(1),
      userAddress: guided ? root : child(handles.length + 2),
    });
    if (!encryptedValues[0] || !inputProof || inputProof === "0x")
      throw Error("Missing input proof");
    handles.push(encryptedValues[0]);
    proofs.push(inputProof);
    console.log("Testnet encrypted input proof", handles.length, "prepared");
    if (guided) {
      const handle = encryptedValues[0];
      const { data } = await new ContractFactory(
        abi,
        bytecode,
      ).getDeployTransaction(handle, inputProof);
      if ((await provider.call({ from, data })) !== deployedBytecode)
        throw Error("Unexpected call result");
      records.push({
        bid: Number(amount),
        from,
        handle,
        proof: inputProof,
        inputHash: keccak256(concat([from, data])),
      });
      console.log(
        "Guided claim and four field permissions passed in eth_call.",
      );
    }
  }
  if (guided) {
    if (samples) {
      await mkdir("output", { recursive: true });
      const file = "output/guided-" + Date.now() + ".json";
      await writeFile(file, JSON.stringify(records, null, 2) + "\n", {
        flag: "wx",
      });
      console.log("Checked public examples saved to", file);
    }
    console.log("No persistent state or decryption.");
  } else {
    const log = await checkRound(
      { from, handles, proofs },
      "fresh",
      started,
      new AbortController().signal,
    );
    await mkdir("output", { recursive: true });
    const path =
      (paired ? "output/comparison-" : "output/sample-") + log.block + ".json";
    await writeFile(path, JSON.stringify(log, null, 2) + "\n", { flag: "wx" });
    console.log(
      "3 claims and receipt permissions verified on BSC testnet. Reproducible sample saved to",
      path,
    );
  }
} catch (e) {
  console.error(e.shortMessage || e.message?.slice(0, 260));
  for (let why = e.cause; why; why = why.cause)
    console.error(why.message?.slice(0, 250));
  process.exitCode = 1;
} finally {
  sdk.dispose();
  provider.destroy();
}
// The Node WASM pool can retain worker threads after SDK teardown.
process.exit(process.exitCode ?? 0);
