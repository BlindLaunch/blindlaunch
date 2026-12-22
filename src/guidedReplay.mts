import { keccak256 } from "ethers";
import {
  encodeGuided,
  simulateGuided,
  probeRuntimeHash,
  type GuidedInput,
} from "./guidedCall.mts";
import samples from "../fixtures/guided.json" with { type: "json" };
import type { BlockPin } from "./replay.mts";
import guided from "./guidedBuild.mts";

export type GuidedReport = ReturnType<typeof describeRun>;
export type GuidedReference = BlockPin & {
  sampleBid: number;
  inputHash: string;
};

function validBlock(ref: BlockPin) {
  return (
    Number.isSafeInteger(ref.block) &&
    ref.block > 0 &&
    typeof ref.blockHash === "string" &&
    /^0x[0-9a-fA-F]{64}$/.test(ref.blockHash) &&
    !/^0x0+$/.test(ref.blockHash)
  );
}

function checkedReference(ref: GuidedReference) {
  const sample = samples.find((s) => s.bid === ref.sampleBid);
  if (!sample || sample.inputHash !== ref.inputHash || !validBlock(ref))
    throw Error("REFERENCE");
  return {
    sampleBid: sample.bid,
    inputHash: sample.inputHash,
    block: ref.block,
    blockHash: ref.blockHash,
  };
}

function describeRun(ref: GuidedReference) {
  const { sampleBid, inputHash, block, blockHash } = checkedReference(ref);
  return {
    schema: "blindlaunch-guided-v1",
    chainId: 97,
    block,
    blockHash,
    sampleBid,
    inputHash,
    probeRuntimeHash,
    saleRuntimeHash: keccak256(guided.deployedBytecode),
    checkedAccess: {
      fields: ["bid", "allocation", "refund", "credits"],
      granted: ["holder", "sale"],
      noGrant: ["exampleSeat1", "exampleSeat2"],
      publicDecryption: false,
    },
    scope:
      "One read-only simulation with a bundled input. The probe checked the last seat, settlement, claim and permissions on four fields. No deployment, transaction or decryption. The sample label and local amounts are not verified by the replay.",
  };
}

// Object order in a JSON export does not matter. Never display file-supplied
// roles or outcomes, even when the shape and local fixture both match.
function equalData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const expected = Object.entries(b);
  return (
    Object.keys(a).length === expected.length &&
    expected.every(
      ([key, value]) =>
        Object.hasOwn(a, key) &&
        equalData((a as Record<string, unknown>)[key], value),
    )
  );
}

export function readGuidedReport(text: string): GuidedReference {
  if (text.length > 8192) throw Error("REFERENCE");
  try {
    const data = JSON.parse(text);
    const ref = checkedReference(data);
    if (equalData(data, describeRun(ref))) return ref;
  } catch {
    /* Treat all malformed and unsupported versions alike. */
  }
  throw Error("REFERENCE");
}

// Browser runs cannot be referenced by a bundled sample ID. Store only
// replay inputs, code identity and the pin. A replay cannot prove an amount.
export const rehearsalLimit = 24 * 1024;
export type BrowserReport = ReturnType<typeof browserReport>;
export type RehearsalSource = GuidedReference | BrowserReport;

function browserReport(input: GuidedInput, pin: BlockPin) {
  if (!validBlock(pin)) throw Error("REFERENCE");
  const { from, inputHash } = encodeGuided(input);
  return {
    schema: "blindlaunch-browser-v1" as const,
    chainId: 97,
    block: pin.block,
    blockHash: pin.blockHash,
    from,
    handle: input.handle,
    proof: input.proof,
    inputHash,
    probeRuntimeHash,
    saleRuntimeHash: keccak256(guided.deployedBytecode),
  };
}

export function readRehearsal(text: string): RehearsalSource {
  if (text.length > rehearsalLimit) throw Error("REFERENCE");
  try {
    const data = JSON.parse(text);
    if (data?.schema === "blindlaunch-browser-v1") {
      const ref = browserReport(data, data);
      if (equalData(data, ref)) return ref;
    } else return readGuidedReport(text);
  } catch {
    // Reject malformed fields before contacting any node.
  }
  throw Error("REFERENCE");
}

export async function runBrowserSample(
  input: GuidedInput,
  signal: AbortSignal,
  pin?: BlockPin,
) {
  const run = await simulateGuided(input, signal, pin);
  return browserReport(input, run);
}

export function readGuidedFragment(hash: string): GuidedReference {
  const match =
    hash.length <= 180 &&
    /^#sample1\/97\/(900|1800|3000)\/([1-9]\d{0,15})\/([0-9a-fA-F]{64})\/([0-9a-f]{64})$/.exec(
      hash,
    );
  if (!match) throw Error("REFERENCE");
  return checkedReference({
    sampleBid: Number(match[1]),
    block: Number(match[2]),
    blockHash: "0x" + match[3],
    inputHash: "0x" + match[4],
  });
}

// Each input is a public fixture. Neither the wallet nor a bid typed by the
// visitor contributes to calldata. The amount is a label, not a decrypted value.
export async function rehearseGuided(
  bid: number,
  signal: AbortSignal,
  reference?: GuidedReference,
) {
  signal.throwIfAborted();
  if (reference && checkedReference(reference).sampleBid !== bid)
    throw Error("REFERENCE");
  const sample = samples.find((s) => s.bid === bid);
  if (!sample) throw Error("SAMPLE");
  const run = await simulateGuided(sample, signal, reference);
  return describeRun({ sampleBid: bid, ...run });
}
