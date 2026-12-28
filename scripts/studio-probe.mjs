// Read-only BSC Testnet check. Random address labels have no associated keys.
import { readFile, writeFile } from "node:fs/promises";
import {
  getAddress,
  getCreateAddress,
  hexlify,
  randomBytes,
  JsonRpcProvider,
  VoidSigner,
  ContractFactory,
} from "ethers";
import { ZamaSDK, MemoryStorage } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { bscTestnet, node } from "@zama-fhe/sdk/node";
const provider = new JsonRpcProvider(bscTestnet.network, 97, {
  batchMaxCount: 1,
});
const from = getAddress(hexlify(randomBytes(20)));
const root = getCreateAddress({ from, nonce: 0 });
const child = (nonce) => getCreateAddress({ from: root, nonce });
async function check(contract, params) {
  const { abi, bytecode, deployedBytecode } = JSON.parse(
    await readFile(
      new URL(
        "../artifacts/contracts/" +
          contract +
          ".sol/" +
          contract.split("/").pop() +
          ".json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const { data } = await new ContractFactory(
    abi,
    bytecode,
  ).getDeployTransaction(...params);
  const result = await provider.call({ from, data });
  if (result !== deployedBytecode) throw Error("Unexpected runtime");
}
let sdk;
try {
  if (Number(await provider.send("eth_chainId", [])) !== 97)
    throw Error("Wrong network");
  await check("StudioSale", ["ORBIT", 8000, 2, 8, 60]);
  console.log("Eight-seat constructor and runtime matched on BSC Testnet.");
  sdk = new ZamaSDK(
    createConfig({
      chains: [bscTestnet],
      storage: new MemoryStorage(),
      relayers: { 97: node({ timeout: 90000 }) },
      signer: new VoidSigner(from, provider),
    }),
  );
  const handles = [],
    proofs = [];
  for (const q of [3000n, 7100n]) {
    const { encryptedValues, inputProof } = await sdk.encrypt({
      values: [{ value: q, type: "euint32" }],
      contractAddress: child(1),
      userAddress: child(handles.length + 2),
    });
    handles.push(encryptedValues[0]);
    proofs.push(inputProof);
    console.log("Synthetic encrypted input ready", handles.length);
  }
  await check("test/StudioProbe", [handles, proofs]);
  if (process.argv.includes("--save"))
    await writeFile(
      "output/studio-inputs.json",
      JSON.stringify({ from, handles, proofs }, null, 2) + "\n",
      { flag: "wx" },
    );
  console.log(
    "Two-buyer payment, payout and receipt permissions passed in eth_call. No state persisted or amounts decrypted.",
  );
} catch (e) {
  console.error(
    e.code,
    e.shortMessage || e.message?.slice(0, 150),
    e.info?.error?.message?.slice(0, 150),
  );
  process.exitCode = 1;
} finally {
  sdk?.dispose();
  provider.destroy();
}
// The WASM workers can outlive SDK disposal in Node.
process.exit(process.exitCode ?? 0);
