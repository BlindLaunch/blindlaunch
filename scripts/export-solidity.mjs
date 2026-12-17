// Export the exact compiler inputs for a later manual explorer verification.
// No API key, network, address, deployment or transaction required.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { keccak256 } from "ethers";
import solc from "solc";
import assert from "node:assert/strict";

const dir = "output/compiler";
await mkdir(dir, { recursive: true });
const contracts = [];
const load = async (file) => JSON.parse(await readFile(file, "utf8"));
for (const name of ["BlindLaunch", "GuidedLaunch"]) {
  const source = "contracts/" + name + ".sol";
  const base = resolve("artifacts", source);
  const { buildInfo } = await load(resolve(base, name + ".dbg.json"));
  const info = await load(resolve(base, buildInfo));
  assert.equal(solc.version(), info.solcLongVersion);
  const original = await load(resolve(base, name + ".json"));
  const input = info.input;
  // Solc metadata lists precisely the transitive source closure for each contract.
  const metadata = JSON.parse(info.output.contracts[source][name].metadata);
  input.sources = Object.fromEntries(
    Object.keys(metadata.sources).map((key) => {
      assert.ok(
        !key.includes("..") && !key.startsWith("/") && !key.includes(":"),
      );
      assert.equal(typeof input.sources[key].content, "string");
      return [key, input.sources[key]];
    }),
  );
  const compiled = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = compiled.errors?.filter((e) => e.severity === "error") || [];
  assert.deepEqual(errors, []);
  const built = compiled.contracts[source][name].evm;
  assert.equal("0x" + built.bytecode.object, original.bytecode);
  assert.equal("0x" + built.deployedBytecode.object, original.deployedBytecode);
  const file = name + ".standard-input.json";
  await writeFile(dir + "/" + file, JSON.stringify(input, null, 2) + "\n");
  contracts.push({
    file,
    contract: source + ":" + name,
    compiler: metadata.compiler.version,
    optimizer: input.settings.optimizer,
    evmVersion: input.settings.evmVersion,
    constructorArguments: [],
    creationHash: keccak256(original.bytecode),
    runtimeHash: keccak256(original.deployedBytecode),
  });
  console.log(
    name,
    "creation and runtime matched",
    contracts.at(-1).runtimeHash,
  );
}
await writeFile(
  dir + "/manifest.json",
  JSON.stringify({ chainId: 97, contracts }, null, 2) + "\n",
);
