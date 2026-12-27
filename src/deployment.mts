import { formatEther, formatUnits, parseEther } from "ethers";
import { atBlock } from "./replay.mts";
import guidedBuild from "./guidedBuild.mts";
import standardBuild from "./saleBuild.mts";

function quantity(raw: unknown) {
  if (typeof raw !== "string" || !/^0x[0-9a-f]{1,64}$/i.test(raw))
    throw Error("RPC");
  return BigInt(raw);
}

// Both paths validate the same build and calculate the fee in integer wei.
// Only a wallet read can produce a funding decision.
function cost(guided: boolean, runtime: unknown, gas: unknown, price: unknown) {
  const expected = guided ? guidedBuild : standardBuild;
  if (
    typeof runtime !== "string" ||
    runtime.toLowerCase() !== expected.deployedBytecode.toLowerCase()
  )
    throw Error("RUNTIME");
  const units = quantity(gas),
    weiPerGas = quantity(price);
  if (units === 0n || weiPerGas === 0n) throw Error("RPC");
  return { units, weiPerGas, total: units * weiPerGas };
}

export function walletQuote(
  guided: boolean,
  runtime: unknown,
  gas: unknown,
  price: unknown,
  balance: unknown,
) {
  const { total, weiPerGas } = cost(guided, runtime, gas, price);
  const funds = quantity(balance);
  return {
    balance: formatEther(funds),
    fee: formatEther(total),
    weiPerGas,
    funded: funds >= total,
    shortfall: funds < total ? formatEther(total - funds) : undefined,
  };
}

// Compare the integer cost shown to the user, even when the difference is one wei.
export function needsFeeReview(previous: string, current: string) {
  return parseEther(current) > parseEther(previous);
}
export type PublicEstimate = Awaited<ReturnType<typeof estimateWithoutWallet>>;

export async function estimateWithoutWallet(
  guided: boolean,
  signal: AbortSignal,
) {
  const build = guided ? guidedBuild : standardBuild;
  const tx = { data: build.bytecode, value: "0x0" };
  return atBlock(
    signal,
    async (reader) => {
      // The node suggests a current gas price. Pin the two simulations to one block.
      const [runtime, gas, price] = await Promise.all([
        reader.call(tx),
        reader.estimateGas(tx),
        reader.gasPrice(),
      ]);
      const { units, weiPerGas, total } = cost(guided, runtime, gas, price);
      return {
        block: reader.block,
        fee: formatEther(total),
        units: units.toLocaleString("en-US"),
        gwei: formatUnits(weiPerGas, 9),
      };
    },
    undefined,
    true,
  );
}
