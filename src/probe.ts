import {
  JsonRpcProvider,
  VoidSigner,
  getCreateAddress,
  hexlify,
  randomBytes,
} from "ethers";
import {
  availableRPC,
  checkRound,
  fixtures,
  parseRun,
  type Run,
} from "./replay.mts";

export type Progress = { stage: number; handles: string[] };
export type ProbeLog = Run;
export type Source = "sample" | File;

export async function runProbe(
  emit: (progress: Progress) => void,
  signal: AbortSignal,
  source?: Source,
) {
  const start = performance.now();
  const handles: string[] = [],
    proofs: string[] = [];
  function update(stage: number) {
    signal.throwIfAborted();
    emit({ stage, handles: [...handles] });
  }
  update(0);
  if (source) {
    if (source !== "sample" && source.size > 96 * 1024) throw Error("BAD_FILE");
    const inputs = parseRun(
      source === "sample"
        ? JSON.stringify((await import("./standardSample.mts")).default)
        : await source.text(),
    );
    handles.push(...inputs.handles);
    update(1);
    const result = await checkRound(inputs, "replay", start, signal, () =>
      update(2),
    );
    update(3);
    return result;
  }
  const host = await availableRPC(signal);
  update(1);
  const { session } = await import("./sdk");
  signal.throwIfAborted();
  // An unfunded address label only. No wallet or account key is used.
  const from = hexlify(randomBytes(20));
  const root = getCreateAddress({ from, nonce: 0 });
  const child = (nonce: number) => getCreateAddress({ from: root, nonce });
  const provider = new JsonRpcProvider(host, 97, {
    batchMaxCount: 1,
    staticNetwork: true,
  });
  const sdk = session(new VoidSigner(from, provider));
  try {
    for (const value of fixtures) {
      update(1);
      const { encryptedValues, inputProof } = await sdk.encrypt(
        {
          contractAddress: child(1) as `0x${string}`,
          userAddress: child(handles.length + 2) as `0x${string}`,
          values: [{ value: BigInt(value), type: "euint32" }],
        },
        { signal },
      );
      if (
        !/^0x[0-9a-f]{64}$/i.test(encryptedValues[0]) ||
        !inputProof ||
        inputProof === "0x"
      )
        throw Error("PROOF");
      handles.push(encryptedValues[0]);
      proofs.push(inputProof);
    }
    update(2);
    const result = await checkRound(
      { from, handles, proofs },
      "fresh",
      start,
      signal,
    );
    update(3);
    return result;
  } finally {
    sdk.dispose();
    provider.destroy();
  }
}
