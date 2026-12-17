// Read-only BSC Testnet deployment check. No wallet, credentials or broadcast.
import { readFile } from "node:fs/promises";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import { keccak256 } from "ethers";
const executor = "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08";
const endpoint = process.env.BLINDLAUNCH_TEST_RPC || bscTestnet.network;
async function read(method, params = []) {
  const r = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw Error("HTTP " + r.status);
  const { error, result } = await r.json();
  if (error || result == null)
    throw Error(method + " " + (error?.message || "no result"));
  return result;
}
if (Number(await read("eth_chainId")) !== 97)
  throw Error("Expected BSC testnet, chain 97");
const at = await read("eth_blockNumber");
console.log("BSC testnet block", Number(at));
for (const [component, a] of Object.entries({
  ACL: bscTestnet.aclContractAddress,
  executor,
  KMS: bscTestnet.kmsContractAddress,
  inputVerifier: bscTestnet.inputVerifierContractAddress,
})) {
  const code = await read("eth_getCode", [a, at]);
  if (code === "0x") throw Error("No code for " + component);
  console.log(component, a, (code.length - 2) / 2, "bytes");
}
for (const name of ["BlindLaunch", "GuidedLaunch"]) {
  const file = new URL(
    `../artifacts/contracts/${name}.sol/${name}.json`,
    import.meta.url,
  );
  const { bytecode, deployedBytecode } = JSON.parse(
    await readFile(file, "utf8"),
  );
  const tx = { data: bytecode, value: "0x0" };
  const runtime = await read("eth_call", [tx, at]);
  if (keccak256(runtime) !== keccak256(deployedBytecode))
    throw Error(name + " runtime mismatch");
  console.log(
    name,
    "constructor matched at the pinned block",
    keccak256(runtime),
  );
  const gas = await read("eth_estimateGas", [tx]);
  console.log(name, "latest gas estimate", Number(gas));
}
console.log(
  "No transaction sent. This check does not exercise the relayer, bids or decryption.",
);
