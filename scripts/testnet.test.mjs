import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureTestnet } from "../src/testnet.mts";

function simulate({
  chain = "0x1",
  error,
  activate = true,
  ignoreSwitch = false,
} = {}) {
  const calls = [];
  let missing = error;
  const wallet = {
    async request({ method, params }) {
      calls.push(method);
      if (method === "eth_chainId") return chain;
      if (method === "wallet_switchEthereumChain") {
        assert.deepEqual(params, [{ chainId: "0x61" }]);
        if (missing) throw missing;
        if (!ignoreSwitch) chain = "0x61";
      } else if (method === "wallet_addEthereumChain") {
        assert.equal(params[0].chainId, "0x61");
        assert.equal(params[0].nativeCurrency.symbol, "tBNB");
        assert.deepEqual(params[0].rpcUrls, [
          "https://bsc-testnet.bnbchain.org",
        ]);
        assert.deepEqual(params[0].blockExplorerUrls, [
          "https://testnet.bscscan.com/",
        ]);
        missing = null;
        if (activate) chain = "0x61";
      } else assert.fail("unexpected wallet method " + method);
    },
  };
  return { calls, run: () => ensureTestnet(wallet) };
}

test("selected testnet needs no network prompt", async () => {
  const w = simulate({ chain: "0x61" });
  await w.run();
  assert.deepEqual(w.calls, ["eth_chainId"]);
});
test("only add an unknown testnet, without a duplicate switch prompt", async () => {
  const w = simulate({ error: { code: 4902 } });
  await w.run();
  assert.deepEqual(
    w.calls.filter((m) => m.startsWith("wallet_")),
    ["wallet_switchEthereumChain", "wallet_addEthereumChain"],
  );
});
test("switch again if a wallet adds the network without selecting it", async () => {
  const w = simulate({
    error: { code: -32603, data: { originalError: { code: 4902 } } },
    activate: false,
  });
  await w.run();
  assert.deepEqual(
    w.calls.filter((m) => m.startsWith("wallet_")),
    [
      "wallet_switchEthereumChain",
      "wallet_addEthereumChain",
      "wallet_switchEthereumChain",
    ],
  );
});
test("a cancelled request never falls through to add chain", async () => {
  const error = { code: 4001, data: { originalError: { code: 4902 } } };
  const w = simulate({ error });
  await assert.rejects(w.run(), (e) => e === error);
  assert.deepEqual(w.calls, ["eth_chainId", "wallet_switchEthereumChain"]);
});
test("a successful wallet response on the wrong network cannot proceed", async () => {
  const w = simulate({ ignoreSwitch: true });
  await assert.rejects(w.run(), /CHAIN/);
});
