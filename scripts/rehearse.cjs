// End-to-end UI exercise. Hardhat's ephemeral EVM and local FHEVM mock only.
// The browser has no extensions, cannot reach the network and never gets keys.
const { strict: assert } = require("node:assert");
const { resolve } = require("node:path");
const { readFileSync } = require("node:fs");
const { chromium } = require("playwright");
const { ethers, fhevm, network } = require("hardhat");
const { FhevmType } = require("@fhevm/hardhat-plugin");

describe("Isolated browser rehearsal · local EVM · mock FHE and permits", function () {
  this.timeout(180000);
  let browser, users, files, parseJournals, verifyJournal;
  const origin = "http://blindlaunch.test";
  const external = new Set();
  const errors = [];
  const clients = [];
  const allowed = new Set([
    "eth_blockNumber",
    "eth_getBlockByNumber",
    "eth_getBlockByHash",
    "eth_getCode",
    "eth_getTransactionByHash",
    "eth_getTransactionReceipt",
    "eth_getTransactionCount",
    "eth_call",
    "eth_estimateGas",
    "eth_sendTransaction",
    "eth_gasPrice",
    "eth_getBalance",
    "eth_maxPriorityFeePerGas",
  ]);
  before(async function () {
    assert.equal(network.name, "hardhat");
    assert.equal((await ethers.provider.getNetwork()).chainId, 31337n);
    users = await ethers.getSigners();
    ({ parseJournals, verifyJournal } = await import("../src/journal.mts"));
    const { build } = await import("vite");
    const result = await build({
      logLevel: "error",
      build: { write: false },
      plugins: [
        {
          name: "offline-application-test",
          enforce: "pre",
          resolveId(id, source) {
            if (
              id === "./sdk" &&
              /\/src\/(zama|probe|studioChain)\.ts$/.test(source || "")
            )
              return resolve("scripts/browser-sdk-mock.mjs");
          },
        },
      ],
    });
    files = new Map(
      result.output.map((f) => [
        "/" + f.fileName,
        f.type === "chunk" ? f.code : Buffer.from(f.source),
      ]),
    );
    files.set("/mark.svg", readFileSync("public/mark.svg"));
    assert.ok(
      ![...files.keys()].some((k) => k.includes("tfhe_bg")),
      "Unexpected real SDK in test",
    );
    browser = await chromium.launch({
      headless: true,
      channel: process.env.BLINDLAUNCH_BROWSER || "chrome",
    });
  });
  afterEach(async () => {
    for (const { page } of clients.splice(0)) await page.context().close();
    assert.deepEqual([...external], []);
    assert.deepEqual(errors, []);
  });
  after(async () => {
    await browser?.close();
  });

  async function client(
    index,
    url = origin,
    spectator = false,
    injection = "default",
  ) {
    const context = await browser.newContext({
      serviceWorkers: "block",
      viewport: { width: 1366, height: 960 },
    });
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      // Satisfy the public observer's read-only queries in-process as well.
      if (
        [
          "https://bsc-testnet.bnbchain.org",
          "https://bsc-testnet-dataseed.bnbchain.org",
        ].includes(url.origin)
      ) {
        const { id, method, params } = route.request().postDataJSON();
        assert.ok(
          [
            "eth_chainId",
            "eth_getBlockByNumber",
            "eth_getCode",
            "eth_call",
            "eth_getTransactionReceipt",
          ].includes(method),
        );
        const result =
          method === "eth_chainId"
            ? "0x61"
            : await network.provider.send(method, params);
        return route.fulfill({ json: { id, jsonrpc: "2.0", result } });
      }
      if (url.origin !== origin) {
        external.add(url.hostname);
        return route.abort();
      }
      const name = url.pathname === "/" ? "/index.html" : url.pathname;
      const body = files.get(name);
      if (!body) return route.fulfill({ status: 404, body: "" });
      const contentType = name.endsWith(".js")
        ? "application/javascript"
        : name.endsWith(".css")
          ? "text/css"
          : name.endsWith(".html")
            ? "text/html;charset=utf-8"
            : name.endsWith(".svg")
              ? "image/svg+xml"
              : "font/woff2";
      await route.fulfill({ body, contentType });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(14000);
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 150)));
    const state = {
      page,
      index,
      writes: 0,
      decryptions: 0,
      requests: 0,
      seals: 0,
    };
    clients.push(state);
    const user = () => users[state.index];
    await page.exposeFunction(
      "localRequest",
      async ({ method, params = [] }) => {
        state.requests++;
        // The app expects chain 97. Only this test adapter exposes that ID to the UI.
        if (method === "eth_chainId") return "0x61";
        if (method === "eth_accounts" || method === "eth_requestAccounts")
          return [user().address];
        if (!allowed.has(method)) {
          errors.push("Unexpected RPC: " + method);
          throw Error(method);
        }
        if (method === "eth_getTransactionReceipt" && state.receiptOffline)
          throw Error("Temporary read failure");
        if (method === "eth_getBlockByNumber") {
          state.blockReads = (state.blockReads ?? 0) + 1;
          if (state.blockOffline) throw Error("Snapshot offline");
          if (state.earlierBlock && params[0] === "latest")
            return network.provider.send(method, [state.earlierBlock, false]);
        }
        if (method === "eth_getBalance" && state.lowBalance) return "0x1";
        if (method === "eth_getBalance" && state.testBalance)
          return state.testBalance;
        if (method === "eth_gasPrice" && state.price) return state.price;
        if (method === "eth_call" && !params[0]?.to && state.wrongCode)
          return "0x01";
        if (method === "eth_sendTransaction") {
          assert.equal(network.name, "hardhat");
          assert.equal(ethers.getAddress(params[0].from), user().address);
          assert.equal(BigInt(params[0].value || 0), 0n);
          if (params[0].chainId) {
            assert.equal(Number(params[0].chainId), 97);
            delete params[0].chainId;
          }
          state.writes++;
        }
        try {
          return await network.provider.send(method, params);
        } catch (e) {
          console.error("Local RPC", method, e.message.slice(0, 95));
          throw e;
        }
      },
    );
    await page.exposeFunction("localSeal", async (address, amount) => {
      state.seals++;
      const encrypted = await fhevm
        .createEncryptedInput(address, user().address)
        .add32(amount)
        .encrypt();
      return {
        encryptedValues: [ethers.hexlify(encrypted.handles[0])],
        inputProof: ethers.hexlify(encrypted.inputProof),
      };
    });
    await page.exposeFunction("localRead", async (address, handles) => {
      state.decryptions++;
      const data = {};
      for (const handle of handles)
        data[handle] = Number(
          await fhevm.userDecryptEuint(
            FhevmType.euint32,
            handle,
            address,
            user(),
          ),
        );
      return data;
    });
    await page.addInitScript((injection) => {
      localStorage.setItem("language", "en");
      const listeners = {};
      const provider = {
        on: (name, fn) => (listeners[name] ??= new Set()).add(fn),
        removeListener: (name, fn) => listeners[name]?.delete(fn),
        request: async (params) => {
          if (params.method === "eth_sendTransaction")
            await window.testPause("wallet");
          if (params.method === "eth_getBlockByNumber" && window.returnedProofs)
            await window.testPause("recheck");
          if (window.cancelOnce && params.method === "eth_sendTransaction") {
            window.cancelOnce = false;
            throw Object.assign(Error("user rejected"), { code: 4001 });
          }
          return window.localRequest(params);
        },
      };
      window.unselectedCalls = 0;
      const other = {
        isMetaMask: true,
        request: async () => {
          window.unselectedCalls++;
          throw Error("Wrong provider");
        },
      };
      function announce() {
        window.dispatchEvent(
          new CustomEvent("eip6963:announceProvider", {
            detail: Object.freeze({
              info: {
                name: "OKX Wallet",
                rdns: "com.okex.wallet",
                uuid: "884b58f6-bf23-4406-9000-493bc86cb239",
              },
              provider:
                injection === "aliases"
                  ? { ...other, isOkxWallet: true }
                  : provider,
            }),
          }),
        );
      }
      if (injection === "aliases") {
        window.okxwallet = provider;
        window.ethereum = { isOkxWallet: true, request: other.request };
        window.addEventListener("eip6963:requestProvider", announce);
      }
      if (injection === "default") window.ethereum = provider;
      if (injection === "okx" || injection === "mixed")
        window.okxwallet = provider;
      if (injection === "mixed") window.ethereum = other;
      if (injection === "legacy")
        window.ethereum = {
          providers: [other, provider],
          request: other.request,
        };
      if (injection === "eip6963" || injection === "mixed")
        window.addEventListener("eip6963:requestProvider", announce);
      if (injection === "eip6963")
        window.addEventListener("eip6963:requestProvider", () => {
          window.dispatchEvent(
            new CustomEvent("eip6963:announceProvider", {
              detail: {
                info: {
                  name: "OKX Wallet",
                  rdns: "com.okx.wallet",
                  uuid: "884b58f6-bf23-4406-9000-493bc86cb240",
                },
                provider: other,
              },
            }),
          );
        });
      if (injection === "late")
        window.injectLate = () => {
          window.okxwallet = { ethereum: provider };
        };
      window.changeNetwork = () =>
        listeners.chainChanged.forEach((fn) => fn("0x1"));
      window.changeAccount = () =>
        listeners.accountsChanged.forEach((fn) => fn([]));
      window.testPause = async (stage) => {
        if (window.pauseAt !== stage) return;
        await new Promise((done) => {
          window.resumeStep = done;
        });
      };
    }, injection);
    await page.goto(url);
    if (url === origin)
      await page.getByRole("button", { name: "Testnet", exact: true }).click();
    if (new URL(url).searchParams.has("sale"))
      await page.locator(".watch-result").waitFor();
    if (!spectator) await click(state, "Connect wallet");
    return state;
  }
  async function click({ page }, name) {
    const button = page.locator(".bid .primary").filter({ hasText: name });
    try {
      await button.click();
    } catch (e) {
      console.error(
        name,
        (await page.locator(".bid").innerText()).slice(0, 330),
      );
      throw e;
    }
  }
  async function deploy(c, guided) {
    await c.page
      .getByRole("button", { name: guided ? /One wallet/ : /Three wallets/ })
      .click();
    await click(c, "Check setup");
    await c.page.getByText("Simulated code matches").waitFor();
    assert.equal(c.writes, 0);
    await click(c, guided ? "Deploy guided round" : "Deploy test round");
    await c.page.locator(".bid #amount").waitFor();
    return c.page.url();
  }
  async function bid(c, n) {
    await c.page.locator("#amount").fill(String(n));
    await click(c, "Encrypt & submit");
    await c.page.locator(".tx-row").filter({ hasText: "Bid" }).waitFor();
  }
  async function receipt(c, fill, refund) {
    await click(c, "Decrypt my receipt");
    const panel = c.page.locator(".results");
    await panel.waitFor();
    const text = await panel.innerText();
    assert.ok(text.includes(fill + " NOVA") && text.includes(refund), text);
  }
  async function capture({ page }, name) {
    if (process.env.BLINDLAUNCH_CAPTURE !== "1") return;
    const old = page.viewportSize();
    await page.setViewportSize({ width: 1196, height: 972 });
    const css = await page.addStyleTag({
      content: `
     body::before{content:"LOCAL HARDHAT ONLY    /    MOCK WALLET + FHE    /    NO PUBLIC TRANSACTIONS";
       display:block;background:#ffd886;color:#38240b;font-weight:800;font-size:15px;letter-spacing:2px;text-align:center;padding:16px}
     .hero,.subbar,footer{display:none}
     .frame .grid{margin-top:14px}
     .panel{padding:20px 24px}
     .watch p,.watch form{margin:8px 0}
     .watch-result .between,.review-result .tx-row{padding-block:6px}
     .watch small{margin:6px 0;line-height:1.4}
     .tx-list .tx-row{padding:8px 0}
     .chainline{margin-top:14px}
   `,
    });
    await page.evaluate(async () => {
      await document.fonts.ready;
      window.scrollTo(0, 0);
    });
    await page.screenshot({
      path: "output/rehearsal/local-" + name + ".png",
      animations: "disabled",
    });
    await css.evaluate((el) => el.remove());
    await page.setViewportSize(old);
  }
  async function journal({ page }) {
    const href = await page.locator(".tx-list [download]").getAttribute("href");
    const text = decodeURIComponent(href.split(",")[1]);
    const data = JSON.parse(text);
    assert.deepEqual(Object.keys(data).sort(), [
      "address",
      "chainId",
      "schema",
      "transactions",
    ]);
    for (const item of data.transactions)
      assert.deepEqual(Object.keys(item).sort(), ["action", "block", "hash"]);
    return text;
  }
  async function review(files) {
    const block = await ethers.provider.getBlock("latest");
    return verifyJournal(parseJournals(files), {
      block: block.number,
      blockHash: block.hash,
      code: (addr) => ethers.provider.getCode(addr, block.number),
      call: (tx) => ethers.provider.call({ ...tx, blockTag: block.number }),
      receipt: (hash) =>
        network.provider.send("eth_getTransactionReceipt", [hash]),
    });
  }
  it("Studio previews eight orders, updates refunds and never requests a wallet for sample edits", async function () {
    const c = await client(0, origin + "/?view=studio", true, "okx");
    const p = c.page;
    await p.getByText("LOCAL PREVIEW", { exact: true }).waitFor();
    const totals = () => p.locator(".st-totals b").allTextContents();
    assert.deepEqual(await totals(), ["8,000", "16,000", "17,100"]);
    await p.getByLabel("Unit price").fill("3");
    assert.deepEqual(await totals(), ["8,000", "24,000", "25,650"]);
    await p.getByLabel("Sample order 1", { exact: true }).fill("100");
    assert.deepEqual(await totals(), ["8,000", "24,000", "25,050"]);
    await p.getByLabel("Token symbol").fill("tusd");
    await p.getByRole("alert").waitFor();
    assert.ok(await p.locator(".st-action").isDisabled());
    await p.getByLabel("Token symbol").fill("TEST");
    await p.getByRole("button", { name: "中文" }).click();
    await p.getByText("创建加密认购活动").waitFor();
    assert.equal(await p.locator(".st-tr input").count(), 8);
    assert.equal(c.requests, 0);
  });
  it("Studio checks two public simulations at one pinned block and clears a stale success on failure", async function () {
    const c = await client(1, origin + "/?view=studio", true, "okx");
    const p = c.page;
    const build = require("../artifacts/contracts/StudioSale.sol/StudioSale.json");
    const probe = require("../artifacts/contracts/test/StudioProbe.sol/StudioProbe.json");
    const sample = require("../fixtures/studio.json");
    let fail = false;
    const calls = [];
    await p.route("https://*.bnbchain.org/**", async (route) => {
      const { method, id, params } = route.request().postDataJSON();
      if (method === "eth_simulateV1") {
        assert.equal(params[0].blockStateCalls[0].calls.length, 13);
        return route.fulfill({ json: { id, jsonrpc: "2.0", result: [] } });
      }
      assert.ok(
        ["eth_chainId", "eth_call", "eth_getBlockByNumber"].includes(method),
      );
      let result = "0x61";
      if (method === "eth_getBlockByNumber")
        result = { number: "0x64", hash: "0x" + "a3".repeat(32) };
      if (method === "eth_call") {
        assert.equal(params[0].from, sample.from);
        assert.equal(params[1], "0x64");
        const deploy = params[0].data.startsWith(build.bytecode);
        assert.ok(deploy || params[0].data.startsWith(probe.bytecode));
        calls.push(deploy ? "deploy" : "payout");
        result = deploy
          ? build.deployedBytecode
          : fail
            ? "0x00"
            : probe.deployedBytecode;
      }
      await route.fulfill({ json: { id, jsonrpc: "2.0", result } });
    });
    const button = p.getByRole("button", {
      name: "Check contracts without a wallet",
    });
    await button.click();
    await p.getByText(/Simulation passed/).waitFor();
    assert.deepEqual(calls, ["deploy", "payout"]);
    await p.getByText(/Eight-wallet simulation unavailable/).waitFor();
    fail = true;
    await button.click();
    await p.getByText(/could not be confirmed/).waitFor();
    assert.equal(await p.getByText(/Simulation passed/).count(), 0);
    assert.equal(c.requests, 0);
  });
  it("Studio refuses unknown contracts, insufficient gas and stale wallet approvals", async function () {
    const bad = await client(
      0,
      origin + "/?view=studio&round=" + users[1].address,
      true,
      "okx",
    );
    await bad.page.getByText(/does not match the Studio contracts/).waitFor();
    assert.equal(bad.requests, 0);
    const issuer = await client(1, origin + "/?view=studio", true, "okx");
    const p = issuer.page,
      action = p.locator(".st-action");
    await action.click();
    await p.getByText("Review deployment").waitFor();
    issuer.lowBalance = true;
    await action.click();
    await p.getByText(/Insufficient test gas/).waitFor();
    issuer.lowBalance = false;
    await action.click();
    await p.getByRole("button", { name: "Deploy sale", exact: true }).waitFor();
    await p.evaluate(() => window.changeNetwork());
    await p.getByText("Connect test wallet").waitFor();
    assert.equal(await p.locator(".st-review").count(), 0);
    assert.equal(issuer.writes, 0);
  });
  it("Studio deploys a four-wallet sale, accepts encrypted deposits, delivers two batches and opens one receipt", async function () {
    const issuer = await client(0, origin + "/?view=studio", true, "okx");
    const p = issuer.page;
    async function action(c, name) {
      try {
        await c.page.locator(".st-action").filter({ hasText: name }).click();
      } catch (e) {
        console.error(
          name,
          (await c.page.locator(".st-config").innerText()).slice(-340),
        );
        throw e;
      }
    }
    await p.locator(".st-seats button").filter({ hasText: "4" }).click();
    await p.getByLabel("Token symbol").fill("TEST");
    await action(issuer, "Connect");
    await action(issuer, "Review deployment");
    await action(issuer, "Deploy sale");
    await p.getByText("Copy sale link").waitFor();
    assert.equal(issuer.writes, 1);
    const link = p.url();
    assert.match(link, /\?view=studio&round=0x[a-fA-F0-9]{40}$/);
    const buyers = [];
    for (const [i, amount] of [500, 750, 7500, 6800].entries()) {
      const c = await client(i + 1, link, true, "okx");
      buyers.push(c);
      await action(c, "Connect");
      const input = c.page.locator(".st-live input");
      await input.fill(String(amount));
      await action(c, "Encrypt & review");
      assert.equal(c.writes, 0);
      await action(c, "Confirm encrypted order");
      await c.page
        .getByText(i === 3 ? "Ready to settle" : /Order sealed\./)
        .waitFor();
      assert.equal(c.writes, 1);
      assert.equal(c.seals, 1);
      assert.equal(c.page.url(), link);
    }
    await p.getByRole("button", { name: "Refresh", exact: true }).click();
    for (let i = 0; i < 2; ++i) {
      await action(issuer, "Review settlement");
      await action(issuer, "Confirm settlement");
      await p
        .locator(".st-party b")
        .filter({ hasText: "Delivered" })
        .nth(i * 2 + 1)
        .waitFor();
    }
    assert.equal(issuer.writes, 3);
    assert.equal(await p.locator(".st-review").count(), 0);
    const buyer = buyers[2];
    await buyer.page
      .getByRole("button", { name: "Refresh", exact: true })
      .click();
    await buyer.page.getByText("Sign to view my receipt").click();
    await buyer.page.getByText("Received · 3,375 TEST").waitFor();
    await buyer.page.getByText("Refunded · 8,250 tUSD").waitFor();
    assert.equal(buyer.decryptions, 1);
    await buyer.page.evaluate(() => window.changeAccount());
    await buyer.page.getByText("Connect test wallet").waitFor();
    assert.equal(await buyer.page.locator(".st-review").count(), 0);
  });
  it("keeps recorded results clearly labeled when a trace is cancelled or offline", async () => {
    const observer = await client(0, origin, true);
    const { page } = observer;
    const button = (name) => page.getByRole("button", { name, exact: true });
    await page.locator(".check-menu summary").click();
    await button("Access & gas").click();
    const source = page.locator(".trace-source");
    const saved = await source.innerText();
    assert.match(saved, /Saved example/);
    assert.equal(await page.locator(".gas-panel tbody tr").count(), 8);
    let requested = 0;
    let hold = true;
    await page.route("https://*.bnbchain.org/**", async (route) => {
      requested++;
      const { method } = route.request().postDataJSON();
      assert.equal(method, "eth_chainId");
      if (hold) await new Promise((resolve) => setTimeout(resolve, 350));
      await route.abort();
    });
    await button("Run on BSC Testnet").click();
    await button("Cancel check").click();
    assert.equal(await source.innerText(), saved);
    hold = false;
    await button("Run on BSC Testnet").click();
    await page.locator(".trace-failure").waitFor();
    assert.equal(await source.innerText(), saved);
    assert.equal(await page.locator(".trace-source .fresh").count(), 0);
    assert.ok(requested >= 2);
    assert.equal(observer.requests, 0);
    await button("Compare the two order books").click();
    assert.match(page.url(), /#compare$/);
  });

  async function revealExample(c) {
    for (const step of [
      "Step by step",
      "Settle round",
      "Claim allocation",
      "Reveal my receipt",
    ])
      await click(c, step);
    return c.page.locator(".reconciled").innerText();
  }

  it("makes a local last-seat choice, preserves it across language changes and resets the sealed view", async () => {
    const c = await client(0, origin + "/", true);
    const { page } = c;
    const requests = [];
    await page.route("https://*.bnbchain.org/**", (r) => {
      requests.push(r.request().url());
      return r.abort();
    });
    await page.setViewportSize({ width: 375, height: 700 });
    await page.locator(".open-experiment").click();
    const heading = page.locator(".decision h1");
    const selected = page.locator(".picked-round");
    assert.match(await heading.innerText(), /1,100/);
    assert.equal(await selected.count(), 0);
    assert.equal(await page.locator(".fill-meter").count(), 0);
    await page.locator(".take-b").press("Enter");
    await page.locator(".decision h1:focus").waitFor();
    assert.match(await heading.innerText(), /Round B fills 1,000 NOVA/);
    assert.match(await heading.innerText(), /100 short/);
    assert.equal(await selected.count(), 1);
    assert.equal(await selected.locator("h2 em").innerText(), "B");
    assert.equal(
      await page
        .locator(".split-jump button")
        .last()
        .getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(await page.locator(".fill-meter").count(), 2);
    assert.equal(await page.locator(".compare-row .concealed").count(), 0);
    await page.locator(".target-pick button").first().click();
    assert.match(await heading.innerText(), /Exact target/);
    await page.locator(".lang").click();
    assert.match(await heading.innerText(), /刚好达标/);
    assert.match(await selected.innerText(), /你的选择/);
    await page.locator(".target-pick button").last().click();
    assert.match(await heading.innerText(), /还差 300/);
    assert.match(
      await page.locator(".explanation b").innerText(),
      /两轮都未达标/,
    );
    await page.locator(".start-over").click();
    assert.equal(await selected.count(), 0);
    assert.equal(await page.locator(".compare-row .concealed").count(), 4);
    assert.equal(
      await page.locator(".fill-plot,.fill-meter,.check-now").count(),
      0,
    );
    assert.match(await heading.innerText(), /1,300/);
    await page.locator(".target-pick button").nth(1).click();
    await page.locator(".take-a").click();
    assert.match(await heading.innerText(), /A 轮分得 1,200/);
    assert.match(await heading.innerText(), /超过目标 100/);
    assert.equal(
      await page
        .locator(".split-jump button")
        .last()
        .getAttribute("aria-pressed"),
      "false",
    );
    await page.locator(".start-over").click();
    await page.locator(".reveal-only").click();
    assert.equal(await selected.count(), 0);
    assert.match(await heading.innerText(), /只有 A 轮达标/);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(requests, []);
    assert.equal(c.requests, 0);
    assert.equal(c.writes, 0);
  });

  it("syncs language across tabs without changing the selected round or local quantity", async () => {
    const c = await client(0, origin + "/#compare", true, "none");
    const { page } = c;
    await page.locator(".take-b").click();
    const demo = await page.context().newPage();
    await demo.goto(origin + "/");
    await demo.locator("#amount").fill("900");
    await demo.locator(".lang").click();
    await page.locator('html[lang="zh-CN"] .picked-round').waitFor();
    assert.equal(await page.locator(".picked-round h2 em").innerText(), "B");
    await page.locator(".lang").click();
    await demo.locator('html[lang="en"] #amount').waitFor();
    assert.equal(await demo.locator("#amount").inputValue(), "900");
    assert.equal(await page.locator(".picked-round h2 em").innerText(), "B");
    assert.equal(c.requests + c.writes + c.decryptions, 0);
    await demo.close();
  });

  it("keeps failures and imported reports distinct from a successful last-seat check", async () => {
    const c = await client(0, origin + "/#compare", true);
    const { page } = c;
    let attempts = 0;
    await page.route("https://*.bnbchain.org/**", (r) => {
      attempts++;
      return r.abort();
    });
    await page.locator(".take-a").click();
    const direct = page.locator(".compare-sale");
    assert.equal(await direct.getAttribute("href"), "?view=three");
    assert.equal(await direct.getAttribute("rel"), "noreferrer");
    assert.equal(await direct.getAttribute("target"), "_blank");
    assert.equal(attempts, 0);
    await page.locator(".check-now").click();
    await page.locator(".trace-failure").waitFor();
    assert.equal(await page.locator(".checked-summary").count(), 0);
    assert.match(
      await page.locator(".trace-source").innerText(),
      /Saved example/,
    );
    assert.ok(attempts > 0);
    const current = attempts;
    const file = require("../fixtures/trace.json");
    await page.locator(".report-actions input").setInputFiles({
      name: "trace.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(file)),
    });
    await page.locator(".report-details").waitFor();
    await page.locator(".trace-link").click();
    assert.match(
      await page.locator(".check-now").innerText(),
      /Review saved report/,
    );
    assert.equal(await page.locator(".picked-round h2 em").innerText(), "A");
    await page.locator(".check-now").click();
    await page.locator(".report-details").waitFor();
    assert.equal(attempts, current);
    assert.equal(await page.locator(".checked-summary").count(), 0);
    assert.match(
      await page.locator(".trace-source").innerText(),
      /Unverified report/,
    );
    assert.equal(c.requests, 0);
    assert.equal(c.writes, 0);
  });

  it("reveals only on demand, changes the target and carries B through replay", async () => {
    const c = await client(0, origin + "/#simulation", true);
    const { page } = c;
    await page.locator(".open-experiment").click();
    assert.match(page.url(), /#compare$/);
    assert.equal(await page.locator(".compare-row .concealed").count(), 4);
    assert.equal(await page.locator(".fill-plot").count(), 0);
    await page.locator(".pair-intro .primary").click();
    assert.match(
      await page.locator(".explanation b").innerText(),
      /Only A meets your target/i,
    );
    const count = page.locator(".split-context b");
    assert.equal(await count.innerText(), "1,600 / 2,999");
    for (const [index, met, qualify] of [
      [0, "2,999", 2],
      [2, "1,200", 1],
      [3, "800", 0],
    ]) {
      await page.locator(".target-pick button").nth(index).click();
      assert.equal(await count.innerText(), met + " / 2,999");
      assert.equal(await page.locator(".book-decision .met").count(), qualify);
      await page.locator(".match-target").click();
      assert.match(
        await page.locator(".axis-name .met").innerText(),
        /Exact target/i,
      );
    }
    await page.locator(".split-jump button").last().click();
    await page.locator(".plot-readout .pair-action").click();
    assert.match(
      await page.locator(".description .kicker").innerText(),
      /DEMO · B/,
    );
    assert.equal(await page.locator("#amount").inputValue(), "1800");
    assert.match(await revealExample(c), /1,000 \+ 800 = 1,800/);
    await click(c, "Run again");
    assert.match(await revealExample(c), /1,000 \+ 800 = 1,800/);
    await page.locator(".verify-next").click();
    assert.match(page.url(), /#verify-b$/);
    assert.match(
      await page.locator(".verification .primary").innerText(),
      /Replay sample B/,
    );
    await page.locator(".probe-links button").first().click();
    assert.match(
      await page.locator(".reconciled").innerText(),
      /1,000 \+ 800 = 1,800/,
    );
    await page.locator(".verify-next").click();
    await page.locator(".probe-links button").nth(1).click();
    assert.match(page.url(), /#compare$/);
    assert.equal(await count.innerText(), "800 / 2,999");
    await page.locator(".book-decision button").first().click();
    assert.match(await revealExample(c), /1,200 \+ 600 = 1,800/);
    await page.locator(".verify-next").click();
    assert.match(page.url(), /#verify$/);
    assert.equal(c.requests, 0);
    assert.equal(c.writes, 0);
  });

  it("supports narrow charts, exact boundary steps and a matching custom receipt", async () => {
    const c = await client(0, origin + "/#compare", true);
    const { page } = c;
    await page.setViewportSize({ width: 320, height: 780 });
    await page.locator(".pair-intro .primary").click();
    const plot = page.locator(".fill-plot");
    const slider = plot.locator("input");
    const nudge = page.locator(".plot-nudge button");
    await slider.press("End");
    assert.equal(await slider.inputValue(), "2999");
    assert.ok(await nudge.last().isDisabled());
    await slider.press("Home");
    assert.ok(await nudge.first().isDisabled());
    assert.match(await page.locator(".split-output").innerText(), /1,499/);
    await plot.click();
    assert.match(await page.locator(".split-output").innerText(), /1,000/);
    await page.locator(".match-target").click();
    assert.equal(await slider.inputValue(), "800");
    assert.match(
      await page.locator(".axis-name .met").innerText(),
      /Exact target/i,
    );
    assert.match(await page.locator(".split-output").innerText(), /1,100/);
    await nudge.last().click();
    assert.equal(await slider.inputValue(), "801");
    assert.match(
      await page.locator(".axis-name .miss").innerText(),
      /1 short/i,
    );
    assert.match(await page.locator(".split-output").innerText(), /1,099/);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.locator(".plot-readout .pair-action").click();
    assert.match(
      await page.locator(".description .kicker").innerText(),
      /CUSTOM SAMPLE/i,
    );
    assert.match(await revealExample(c), /1,099 \+ 701 = 1,800/);
    assert.match(
      await page.locator(".verify-next").innerText(),
      /standard examples/i,
    );
    await page.locator(".verify-next").click();
    assert.equal(await slider.inputValue(), "801");
    await nudge.first().click();
    assert.equal(await slider.inputValue(), "800");
    assert.equal(c.requests, 0);
    assert.equal(c.writes, 0);
  });

  async function verifyNetwork(page) {
    const probe = require("../artifacts/contracts/test/CallProbe.sol/CallProbe.json");
    const network = { mode: "normal", methods: [], calls: [] };
    await page.route("https://*.bnbchain.org/**", async (route) => {
      const { method, params, id } = route.request().postDataJSON();
      network.methods.push(method);
      if (network.mode === "offline") return route.abort();
      if (network.mode === "slow") {
        await new Promise((resolve) => setTimeout(resolve, 350));
        return route.abort();
      }
      assert.ok(
        ["eth_chainId", "eth_getBlockByNumber", "eth_call"].includes(method),
      );
      if (method === "eth_call") {
        assert.equal(params[1], "0x64");
        network.calls.push(params[0]);
      }
      const replaced = network.mode === "reorg" && params[0] === "0x64";
      const result =
        method === "eth_chainId"
          ? "0x61"
          : method === "eth_getBlockByNumber"
            ? { number: "0x64", hash: "0x" + (replaced ? "b" : "a").repeat(64) }
            : probe.deployedBytecode;
      return route.fulfill({ json: { jsonrpc: "2.0", id, result } });
    });
    return network;
  }

  it("replays the selected sample, confirms the block and keeps a failed rerun distinct", async () => {
    const c = await client(0, origin + "/#verify-b", true);
    const { page } = c;
    await page.setViewportSize({ width: 320, height: 760 });
    const net = await verifyNetwork(page);
    const run = page.locator(".verification .primary");
    assert.match(await run.innerText(), /Replay sample B/i);
    assert.ok(
      (await page.locator(".probe-rows").innerText()).includes("1,400"),
    );
    assert.deepEqual(net.methods, []);
    await run.click();
    const ok = page.locator(".log-result");
    await ok.waitFor();
    assert.equal(
      await ok.locator("code").getAttribute("title"),
      require("../fixtures/comparison.json").inputHash,
    );
    assert.deepEqual(net.methods, [
      "eth_chainId",
      "eth_getBlockByNumber",
      "eth_call",
      "eth_getBlockByNumber",
    ]);
    await ok.locator("summary").click();
    assert.equal(await ok.locator("tbody tr").count(), 4);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.locator(".probe-samples button").first().click();
    assert.match(page.url(), /#verify$/);
    assert.equal(await ok.count(), 0);
    assert.match(await page.locator(".prior-check").innerText(), /Sample B/);
    await run.click();
    await ok.waitFor();
    assert.notEqual(net.calls[1].data, net.calls[0].data);
    assert.equal(
      await ok.locator("code").getAttribute("title"),
      require("../fixtures/sample.json").inputHash,
    );
    net.mode = "reorg";
    await run.click();
    await page.locator(".run-error").waitFor();
    assert.match(
      await page.locator(".run-error").innerText(),
      /block changed/i,
    );
    assert.equal(await ok.count(), 0);
    assert.match(await page.locator(".prior-check").innerText(), /Sample A/);
    const link = page.locator(".prior-check a[download]");
    const json = JSON.parse(
      decodeURIComponent((await link.getAttribute("href")).split(",")[1]),
    );
    assert.match(await link.getAttribute("download"), /BSC-A-100-/);
    assert.equal(json.inputHash, require("../fixtures/sample.json").inputHash);
    assert.equal(json.block, 100);
    net.mode = "offline";
    await run.click();
    await page
      .locator(".run-error")
      .filter({ hasText: "unavailable" })
      .waitFor();
    await page.locator(".saved-trace").click();
    assert.match(
      await page.locator(".trace-source").innerText(),
      /Saved example/,
    );
    assert.equal(c.requests, 0);
  });

  it("uses the selected public bids in fresh encryption and never requests a wallet", async () => {
    const c = await client(0, origin + "/#verify", true);
    const { page } = c;
    const net = await verifyNetwork(page);
    const values = [];
    // Synthetic handles only. The RPC adapter checks the flow, not proof validity.
    await page.exposeFunction("probeSeal", (value) => {
      values.push(value);
      return {
        encryptedValues: ["0x" + values.length.toString(16).padStart(64, "0")],
        inputProof: "0x1234",
      };
    });
    for (const button of await page.locator(".probe-samples button").all()) {
      await button.click();
      await page.locator(".replay-actions button").first().click();
      await page.locator(".log-result").waitFor();
      assert.match(
        await page.locator(".log-result").innerText(),
        /Simulation passed/i,
      );
    }
    assert.deepEqual(values, [600, 2400, 1800, 1400, 1600, 1800]);
    assert.equal(net.calls.length, 2);
    assert.equal(c.requests, 0);
    assert.equal(c.writes, 0);
  });

  it("inspects uploaded logs locally and sends only validated inputs on explicit replay", async () => {
    const c = await client(0, origin + "/#verify", true);
    const { page } = c;
    const net = await verifyNetwork(page);
    const fixture = require("../fixtures/comparison.json");
    const upload = async (record) =>
      page.locator(".verification input[type=file]").setInputFiles({
        name: "example.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(record)),
      });
    await upload({ ...fixture, inputHash: "bad" });
    await page.locator(".run-error").waitFor();
    assert.equal(await page.locator(".file-summary").count(), 0);
    await upload({
      ...fixture,
      block: 9876,
      rpc: "https://invalid.example",
      sale: "not a contract",
    });
    await page.locator(".file-summary").waitFor();
    assert.equal(
      await page.locator(".file-summary code").innerText(),
      fixture.inputHash,
    );
    assert.equal(await page.locator(".probe-rows b,.log-result").count(), 0);
    assert.equal(net.methods.length, 0);
    await page.locator(".verification .primary").click();
    await page.locator(".log-result").waitFor();
    assert.equal(
      await page.locator(".log-result code").getAttribute("title"),
      fixture.inputHash,
    );
    assert.match(await page.locator(".log-result").innerText(), /#100/);
    assert.equal(net.calls.length, 1);
    assert.equal(net.calls[0].from.toLowerCase(), fixture.from.toLowerCase());
    await page.locator(".file-summary button").click();
    assert.equal(await page.locator(".log-result,.file-summary").count(), 0);
    assert.match(
      await page.locator(".prior-check").innerText(),
      /Imported log/,
    );
    assert.equal(c.requests, 0);
  });

  it("cancels verification on leaving and does not accept a delayed response", async () => {
    const c = await client(0, origin + "/#verify", true);
    const { page } = c;
    const net = await verifyNetwork(page);
    net.mode = "slow";
    const first = page.waitForRequest("https://*.bnbchain.org/**");
    await page.locator(".verification .primary").click();
    await first;
    await page.locator(".probe-links button").first().click();
    await page.locator(".instant").waitFor();
    await page.locator(".check-menu summary").click();
    await page.getByRole("button", { name: "Verify FHE" }).click();
    await page.waitForTimeout(450);
    assert.deepEqual(net.methods, ["eth_chainId"]);
    assert.equal(
      await page.locator(".run-error,.log-result,.cancel").count(),
      0,
    );
    assert.equal(c.requests, 0);
  });

  it("keeps local edits out of paired RPC calls and labels earlier results after a failure", async () => {
    const c = await client(0, origin + "/#compare", true);
    const { page } = c;
    const probe = require("../artifacts/contracts/test/CallProbe.sol/CallProbe.json");
    const trace = require("../artifacts/contracts/test/RoundTrace.sol/RoundTrace.json");
    const { saleRuntimeHash } = require("../fixtures/trace.json");
    const calls = [];
    let block = "0x64";
    let release;
    const barrier = new Promise((resolve) => {
      release = resolve;
    });
    let offline = false;
    await page.route("https://*.bnbchain.org/**", async (route) => {
      const { id, method, params } = route.request().postDataJSON();
      if (method === "eth_call") {
        calls.push(params);
        if (params[0].data.startsWith(trace.bytecode)) {
          if (offline) return route.abort();
          const digest = ethers.keccak256(
            "0x" + params[0].data.slice(trace.bytecode.length),
          );
          const gas = Array(8).fill(10);
          if (calls.length % 2 === 0) gas[5]++;
          const result = ethers.AbiCoder.defaultAbiCoder().encode(
            ["uint32", "bytes32", "bytes32", "uint256[3]", "uint256[8]"],
            [0x424c0001, saleRuntimeHash, digest, [6, 6, 12], gas],
          );
          return route.fulfill({ json: { jsonrpc: "2.0", id, result } });
        }
      }
      if (
        method === "eth_getBlockByNumber" &&
        params[0] !== "latest" &&
        block === "0x64"
      )
        await barrier;
      const result =
        method === "eth_chainId"
          ? "0x61"
          : method === "eth_getBlockByNumber"
            ? { number: block, hash: "0x" + "b".repeat(64) }
            : probe.deployedBytecode;
      return route.fulfill({ json: { jsonrpc: "2.0", id, result } });
    });
    const run = page.locator(".pair-run button.pair-action");
    const status = page.locator(".pair-line[role=status]");
    await page.locator(".take-b").click();
    await page.locator(".check-now").click();
    assert.match(page.url(), /#trace$/);
    await page
      .locator(".review-progress")
      .filter({ hasText: "Confirming" })
      .waitFor();
    assert.equal(await page.locator(".checked-summary").count(), 0);
    await page
      .getByRole("button", { name: "Why privacy?", exact: true })
      .click();
    assert.match(
      await page.locator(".check-now").innerText(),
      /Follow the check/,
    );
    assert.equal(await status.count(), 0);
    await page.locator(".inspect-trace").click();
    await page
      .locator(".trace .review-progress")
      .filter({ hasText: "#100" })
      .waitFor();
    assert.match(
      await page.locator(".trace-source").innerText(),
      /Saved example/,
    );
    release();
    await page.locator(".trace-source .fresh").waitFor();
    const source = page.locator(".trace-source");
    assert.match(await source.innerText(), /#100/);
    const summary = await page.locator(".checked-summary").innerText();
    assert.match(summary, /6 claims/);
    assert.match(summary, /24 encrypted fields/);
    assert.match(summary, /7 \/ 8/);
    assert.match(await page.locator(".gas-panel .pill").innerText(), /7 \/ 8/);
    const read = async (link) =>
      JSON.parse(
        decodeURIComponent((await link.getAttribute("href")).split(",")[1]),
      );
    const full = await read(source.locator("a[download]"));
    const meter = full.trace;
    assert.equal(full.schema, "blindlaunch-review-v1");
    assert.deepEqual(await read(page.locator(".trace-only")), meter);
    await page.locator(".trace-link").click();
    await status.waitFor();
    const result = await read(status.locator("a[download]"));
    assert.deepEqual(result, full.pair);
    assert.equal(result.blockHash, meter.blockHash);
    assert.equal(result.block, meter.block);
    assert.deepEqual(
      result.inputs,
      meter.rounds.map((r) => r.inputHash),
    );
    assert.match(await page.locator(".inspect-trace").innerText(), /7 \/ 8/);
    assert.equal(calls.length, 4);
    assert.ok(
      calls.every(
        ([tx, tag], i) =>
          tx.data.startsWith(i < 2 ? probe.bytecode : trace.bytecode) &&
          tag === "0x64",
      ),
    );
    assert.notEqual(calls[0][0].data, calls[1][0].data);
    assert.equal(await page.locator(".picked-round h2 em").innerText(), "B");
    assert.match(
      await page.locator(".check-now").innerText(),
      /View testnet report/,
    );
    await page.locator(".check-now").click();
    await source.locator(".fresh").waitFor();
    assert.equal(calls.length, 4);
    await page.locator(".trace-link").click();
    await page.locator(".fill-plot input").press("End");
    block = "0x65";
    await run.click();
    await status.filter({ hasText: "#101" }).waitFor();
    assert.equal(calls.length, 8);
    assert.ok(calls.slice(4).every(([, tag]) => tag === "0x65"));
    assert.deepEqual(
      calls
        .slice(4)
        .map(([tx]) => tx.data)
        .sort(),
      calls
        .slice(0, 4)
        .map(([tx]) => tx.data)
        .sort(),
    );
    const download = status.locator("a[download]");
    const previous = await download.getAttribute("href");
    block = "0x66";
    offline = true;
    await run.click();
    await page.locator(".pair-run [role=alert]").waitFor();
    assert.match(
      await status.locator(".older-report").innerText(),
      /Last successful check/i,
    );
    assert.equal(await download.getAttribute("href"), previous);
    await page.locator(".inspect-trace").click();
    assert.match(page.url(), /#trace$/);
    assert.match(await page.locator(".trace-source").innerText(), /#101/);
    await page.locator(".trace-failure").waitFor();
    assert.equal(await page.locator(".checked-summary").count(), 0);
    assert.equal((await read(source.locator("a[download]"))).trace.block, 101);
    assert.equal(await source.locator(".fresh").count(), 0);
    offline = false;
    await page.locator(".trace .pair-intro .primary").click();
    await source.locator(".fresh").waitFor();
    assert.match(await source.innerText(), /#102/);
    await page.locator(".trace-link").click();
    assert.equal((await read(download)).block, 102);
    assert.equal(await page.locator(".pair-run [role=alert]").count(), 0);
    assert.equal(c.requests, 0);
    assert.equal(c.writes, 0);
  });

  it("previews local readings, rejects invalid files and separates pinned replay from a latest comparison", async () => {
    const c = await client(0, origin + "/#trace", true);
    const { page } = c;
    const probe = require("../artifacts/contracts/test/CallProbe.sol/CallProbe.json");
    const trace = require("../artifacts/contracts/test/RoundTrace.sol/RoundTrace.json");
    const saved = require("../fixtures/trace.json");
    const tags = [];
    const tag = "0x" + saved.block.toString(16);
    let pruned = false;
    let count = 0;
    await page.route("https://*.bnbchain.org/**", async (route) => {
      const { id, method, params } = route.request().postDataJSON();
      count++;
      const ok = (result) =>
        route.fulfill({ json: { jsonrpc: "2.0", id, result } });
      if (method === "eth_chainId") return ok("0x61");
      if (method === "eth_getBlockByNumber") {
        tags.push(params[0]);
        return ok(
          params[0] === tag
            ? { number: tag, hash: saved.blockHash }
            : { number: "0xabc", hash: "0x" + "9".repeat(64) },
        );
      }
      assert.equal(method, "eth_call");
      tags.push(params[1]);
      assert.equal(params[0].from, saved.from);
      if (pruned && params[1] === tag)
        return route.fulfill({
          json: {
            jsonrpc: "2.0",
            id,
            error: { code: -32000, message: "missing trie node" },
          },
        });
      if (params[0].data.startsWith(probe.bytecode))
        return ok(probe.deployedBytecode);
      assert.ok(params[0].data.startsWith(trace.bytecode));
      const digest = ethers.keccak256(
        "0x" + params[0].data.slice(trace.bytecode.length),
      );
      return ok(
        ethers.AbiCoder.defaultAbiCoder().encode(
          ["uint32", "bytes32", "bytes32", "uint256[3]", "uint256[8]"],
          [
            0x424c0001,
            saved.saleRuntimeHash,
            digest,
            [6, 6, 12],
            Object.values(saved.rounds[0].gas),
          ],
        ),
      );
    });
    const target = page.locator(".report-target");
    const source = page.locator(".trace-source");
    const replay = page.locator(".replay-target");
    const result = page.locator(".report-match");
    const open = async (data) =>
      page.locator(".report-actions input").setInputFiles({
        name: "review.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(data)),
      });
    await page.setViewportSize({ width: 320, height: 700 });
    await open({ ...saved, chainId: 56 });
    await page.locator(".trace-failure").waitFor();
    assert.equal(await target.count(), 0);
    await open({
      ...saved,
      rpc: "https://example.invalid",
      recordedAt: "unexpected text",
    });
    await page.locator(".report-details").waitFor();
    assert.equal(count, 0);
    assert.match(await source.innerText(), /Unverified report/);
    assert.equal(await page.locator(".trace-stages").count(), 0);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await replay.click();
    await result.waitFor();
    assert.match(await result.innerText(), /Original block replayed/);
    assert.match(await result.innerText(), /16 \/ 16/);
    assert.ok(tags.length === 6 && tags.every((t) => t === tag));
    const download = source.locator("a[download]");
    const full = JSON.parse(
      decodeURIComponent((await download.getAttribute("href")).split(",")[1]),
    );
    assert.equal(full.schema, "blindlaunch-review-v1");
    assert.equal(JSON.stringify(full).includes("unexpected text"), false);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (value) => {
            window.sharedReport = value;
          },
        },
      });
      history.replaceState(null, "", "/?invite=private#trace");
    });
    await page.locator(".copy-review").click();
    const copied = await page.evaluate(() => window.sharedReport);
    const { reviewFragment } = await import("../src/reviewFile.mts");
    assert.equal(copied, origin + "/" + reviewFragment(full.trace));
    await page.evaluate(() => history.replaceState(null, "", "/#trace"));
    const attempts = count;
    await open(full);
    await target.waitFor();
    assert.equal(await source.locator(".fresh").count(), 0);
    assert.equal(await page.locator(".trace-only").count(), 0);
    assert.equal(await page.locator(".trace-stages").count(), 0);
    await page.locator(".dismiss-target").click();
    await source.locator(".fresh").waitFor();
    await page.reload();
    await target.waitFor();
    assert.match(await target.innerText(), /From this tab/);
    assert.equal(await source.locator(".fresh").count(), 0);
    assert.equal(count, attempts);
    await page.locator(".dismiss-target").click();
    assert.equal(
      await page.evaluate(() =>
        sessionStorage.getItem("blindlaunch.97.review.v1"),
      ),
      null,
    );
    full.trace.rounds[1].gas.claim3++;
    full.trace.rounds[1].sum++;
    await open(full);
    await target.waitFor();
    assert.equal(count, attempts);
    await replay.click();
    await page
      .locator(".trace-failure")
      .filter({ hasText: "different gas" })
      .waitFor();
    assert.equal(await result.count(), 0);
    pruned = true;
    await replay.click();
    await page
      .locator(".trace-failure")
      .filter({ hasText: "Historical state" })
      .waitFor();
    assert.ok(tags.every((t) => t === tag));
    assert.equal(await source.locator(".fresh").count(), 0);
    await page.locator(".trace .pair-intro .primary").click();
    await result.waitFor();
    assert.match(await result.innerText(), /Latest block comparison/);
    assert.match(await result.innerText(), /15 \/ 16/);
    assert.match(await result.innerText(), /#148993252 → #2748/);
    assert.equal(await page.locator(".gas-before").count(), 1);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.locator(".lang").click();
    assert.match(await result.innerText(), /最新区块对照/);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.equal(c.requests, 0);
    assert.equal(c.writes, 0);
  });

  it("opens shared reports locally and labels automatic comparisons when both nodes drop the old state", async () => {
    const saved = require("../fixtures/trace.json");
    const probe = require("../artifacts/contracts/test/CallProbe.sol/CallProbe.json");
    const trace = require("../artifacts/contracts/test/RoundTrace.sol/RoundTrace.json");
    const { reviewFragment } = await import("../src/reviewFile.mts");
    const fragment = reviewFragment(saved);
    const url = origin + "/" + fragment;
    const c = await client(0, url, true);
    const { page } = c;
    await page.setViewportSize({ width: 320, height: 690 });
    const target = page.locator(".report-target");
    const result = page.locator(".report-match");
    const primary = page.locator(".trace .pair-intro .primary");
    const source = page.locator(".trace-source");
    const old = "0x" + saved.block.toString(16);
    const next = "0x" + (saved.block + 300).toString(16);
    const requests = [];
    let pause;
    const held = new Promise((resolve) => {
      pause = resolve;
    });
    let hold = true;
    await page.route("https://*.bnbchain.org/**", async (route) => {
      const { id, method, params } = route.request().postDataJSON();
      const ok = (result) =>
        route.fulfill({ json: { id, jsonrpc: "2.0", result } });
      requests.push(method);
      if (method === "eth_chainId") return ok("0x61");
      if (method === "eth_getBlockByNumber")
        return ok(
          params[0] === old
            ? { number: old, hash: saved.blockHash }
            : { number: next, hash: "0x" + "2".repeat(64) },
        );
      assert.equal(method, "eth_call");
      if (params[1] === old)
        return route.fulfill({
          json: {
            id,
            jsonrpc: "2.0",
            error: { code: -32000, message: "missing trie node" },
          },
        });
      assert.equal(params[1], next);
      if (hold) await held;
      if (params[0].data.startsWith(probe.bytecode))
        return ok(probe.deployedBytecode);
      assert.ok(params[0].data.startsWith(trace.bytecode));
      return ok(
        ethers.AbiCoder.defaultAbiCoder().encode(
          ["uint32", "bytes32", "bytes32", "uint256[3]", "uint256[8]"],
          [
            0x424c0001,
            saved.saleRuntimeHash,
            ethers.keccak256(
              "0x" + params[0].data.slice(trace.bytecode.length),
            ),
            [6, 6, 12],
            Object.values(saved.rounds[0].gas),
          ],
        ),
      );
    });
    await target.waitFor();
    assert.match(await target.innerText(), /Shared link/);
    assert.match(await source.innerText(), /Unverified/);
    assert.equal(
      await page.locator(".copy-review,.checked-summary").count(),
      0,
    );
    assert.equal(requests.length, 0);
    assert.match(await primary.innerText(), /Check report/);
    await primary.click();
    await page
      .locator(".review-progress")
      .filter({ hasText: "Original state unavailable" })
      .waitFor();
    assert.equal(await page.locator(".replay-target").isDisabled(), true);
    await primary.click();
    hold = false;
    pause();
    await page.locator(".review-progress").waitFor({ state: "hidden" });
    assert.equal(await result.count(), 0);
    assert.equal(page.url(), url);
    await primary.click();
    await result.waitFor();
    assert.match(await result.innerText(), /Original state unavailable/);
    assert.match(await result.innerText(), /16 \/ 16/);
    assert.match(await result.innerText(), /#148993252 → #148993552/);
    assert.equal(page.url(), origin + "/#trace");
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", { value: undefined }),
    );
    await page.locator(".copy-review").click();
    const field = page.locator(".review-share input");
    const updated = await field.inputValue();
    assert.ok(updated.startsWith(origin + "/#trace/v1/"));
    assert.ok(updated.includes("/148993552/"));
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.locator(".lang").click();
    assert.match(await result.innerText(), /最新区块对照/);
    const count = requests.length;
    await page.goto(url + "?bad");
    await page
      .locator(".trace-failure")
      .filter({ hasText: "复核链接" })
      .waitFor();
    assert.equal(
      await page
        .locator(".report-target,.checked-summary,.report-match")
        .count(),
      0,
    );
    await page.goto(updated);
    await target.filter({ hasText: "148993552" }).waitFor();
    assert.match(await target.innerText(), /分享链接/);
    await page.reload();
    await target.filter({ hasText: "Shared link" }).waitFor();
    await page.goto(origin + "/?sale=0x" + "1".repeat(40) + fragment);
    await target.filter({ hasText: "Shared link" }).waitFor();
    assert.equal(page.url(), url);
    assert.equal(await page.locator(".watch-result").count(), 0);
    await page.locator(".dismiss-target").click();
    assert.equal(page.url(), origin + "/#trace");
    assert.equal(count, requests.length);
    assert.equal(c.requests, 0);
    assert.equal(c.writes, 0);
  });

  it("compares a live local draft with the public view on small screens without a wallet", async () => {
    const c = await client(0, origin + "/", true, "okx");
    const { page } = c;
    await page.setViewportSize({ width: 320, height: 650 });
    const amount = page.locator("#amount");
    const view = page.locator(".public-card b");
    const switcher = page.locator(".switch-preview");
    await amount.fill("1973");
    assert.equal(await page.locator(".own-card b").innerText(), "1,973");
    assert.equal(await view.locator("span").first().innerText(), "•••••");
    assert.ok(!(await view.innerText()).includes("1,973"));
    await switcher.click();
    assert.equal(await view.innerText(), "1,973");
    assert.equal(
      await page.locator(".order-range output").innerText(),
      "1,200 NOVA",
    );
    await page.locator(".lang").click();
    assert.match(await switcher.innerText(), /返回私密认购/);
    await switcher.click();
    await amount.fill("");
    assert.equal(await view.innerText(), "—");
    assert.ok(await page.locator("#order-cost [role=alert]").isVisible());
    await amount.fill("1800");
    await page.locator(".instant").click();
    await page.locator(".reconciled").waitFor();
    assert.equal(
      await page.locator(".order-visibility,.switch-preview").count(),
      0,
    );
    assert.equal(c.requests + c.writes + c.decryptions, 0);
  });

  it("illustrates public demand only before a local order, using the current inputs", async () => {
    const c = await client(0, origin + "/", true, "okx");
    const { page } = c;
    const requests = [];
    await page.route("https://*.bnbchain.org/**", (r) => {
      requests.push(r.request().url());
      return r.abort();
    });
    const example = page.locator(".visibility-example");
    const amounts = page.locator("#demo-book .sample-amount");
    const note = page.locator("#demo-visibility");
    const input = page.locator("#amount");
    await example.waitFor();
    assert.equal(await amounts.count(), 0);
    await example.press("Enter");
    assert.deepEqual(await amounts.allTextContents(), [
      "600 NOVA",
      "2,400 NOVA",
    ]);
    assert.match(await note.innerText(), /1,200 NOVA/);
    await page.locator(".quick button").filter({ hasText: "900" }).click();
    assert.match(await note.innerText(), /900 NOVA/);
    await page.locator(".lang").click();
    assert.match(await note.innerText(), /900 份 NOVA/);
    await input.fill("");
    assert.equal(await example.isDisabled(), true);
    assert.equal(await amounts.count(), 0);
    await input.fill("1500");
    assert.equal(await example.getAttribute("aria-pressed"), "false");
    await example.click();
    await page.locator(".instant").click();
    await page.locator(".reconciled").waitFor();
    assert.equal(await amounts.count(), 0);
    assert.equal(await example.count(), 0);
    assert.match(
      await page.locator(".reconciled").innerText(),
      /1,200 \+ 300 = 1,500/,
    );
    await page.locator(".to-testnet").click();
    await page.locator(".setup-panel").waitFor();
    assert.equal(
      await page.locator(".visibility-example,.preview-public").count(),
      0,
    );
    assert.deepEqual(requests, []);
    assert.equal(c.requests + c.seals + c.writes + c.decryptions, 0);
  });

  it("keeps the sealed range independent of sample orders and supports pasted quantities", async () => {
    const c = await client(0, origin + "/", true, "okx");
    const { page } = c;
    const field = page.locator("#amount");
    const rail = page.locator(".quantity-rail");
    const estimate = page.locator(".order-range output");
    const reveal = page.locator(".visibility-example");
    await field.fill("1,800");
    assert.equal(await field.inputValue(), "1800");
    assert.equal(await estimate.innerText(), "1,000 – 1,800 NOVA");
    await rail.press("End");
    assert.equal(await field.inputValue(), "3000");
    assert.equal(await estimate.innerText(), "1,000 – 2,998 NOVA");
    await rail.press("Home");
    assert.equal(await estimate.innerText(), "1 NOVA");
    await field.fill("1，000");
    assert.equal(await estimate.innerText(), "1,000 NOVA");
    await field.press("Shift+ArrowUp");
    await field.press("ArrowDown");
    assert.equal(await rail.inputValue(), "1099");
    await field.fill("1,800");
    await page.locator(".order-range summary").click();
    await reveal.click();
    assert.equal(await estimate.innerText(), "1,200 NOVA");
    await reveal.click();
    assert.equal(await estimate.innerText(), "1,000 – 1,800 NOVA");
    for (const input of [
      "1,80",
      "1,,800",
      "1.800",
      "3,001",
      "-1,000",
      "1e3",
      "2,000.00",
    ]) {
      await field.fill(input);
      await field.press("Enter");
      assert.equal(await estimate.count(), 0);
      assert.equal(await page.locator(".instant").isDisabled(), true);
    }
    await page.locator(".quick button").nth(2).click();
    assert.equal(await estimate.innerText(), "1,000 – 1,800 NOVA");
    assert.equal(c.requests + c.writes + c.decryptions + c.seals, 0);
  });

  it("compares new requests after settlement without changing a receipt or contacting a wallet", async () => {
    const c = await client(0, origin + "/", true, "okx");
    const { page } = c;
    await page.setViewportSize({ width: 375, height: 667 });
    const replay = page.locator(".bid-replay");
    const rail = replay.locator("input");
    const values = replay.locator(".replay-values b");
    assert.equal(await replay.count(), 0);
    await page.locator("#amount").press("Enter");
    await page.locator(".receipt-hero:focus").waitFor();
    assert.deepEqual(await values.allTextContents(), ["1,800", "1,200", "600"]);
    await rail.press("End");
    assert.deepEqual(await values.allTextContents(), [
      "3,000",
      "1,200",
      "1,800",
    ]);
    await replay.locator(".replay-foot button").click();
    assert.deepEqual(await values.allTextContents(), ["1,200", "1,200", "0"]);
    await rail.press("ArrowLeft");
    assert.deepEqual(await values.allTextContents(), ["1,199", "1,199", "0"]);
    await page.locator(".lang").click();
    assert.match(await replay.locator("p").innerText(), /少分得 1 份/);
    assert.match(
      await page.locator(".reconciled").innerText(),
      /1,200 \+ 600 = 1,800/,
    );
    await rail.press("Home");
    assert.deepEqual(await values.allTextContents(), ["1", "1", "0"]);
    await replay.locator(".replay-heading button").click();
    assert.equal(await rail.inputValue(), "1800");
    assert.equal(
      await page.locator(".sale-record").getAttribute("href"),
      "?view=three",
    );
    assert.equal(
      await page.locator(".project-links a").last().getAttribute("href"),
      "https://x.com/BlindLaunchApp/status/2137527797493215525",
    );
    await page.locator(".to-testnet").click();
    assert.equal(
      await page
        .locator(".quantity-rail,.order-range,.bid-replay,.sale-record")
        .count(),
      0,
    );
    assert.equal(c.requests + c.writes + c.decryptions + c.seals, 0);
  });

  it("explains each demo fill and moves to wallet setup only on request", async () => {
    const c = await client(0, origin + "/", true, "okx");
    const { page } = c;
    await page.setViewportSize({ width: 375, height: 667 });
    await page.locator(".lang").click();
    await page
      .locator(".bid-headline")
      .filter({ hasText: "代币认购，数量保密" })
      .waitFor();
    assert.equal(await page.locator(".check-menu button:visible").count(), 0);
    await page.locator(".check-menu summary").click();
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".check-menu[open]").count(), 0);
    for (const [request, fill] of [
      ["900", "900"],
      ["1,800", "1,200"],
    ]) {
      await page.locator(".quick button").filter({ hasText: request }).click();
      await page.locator(".instant").click();
      assert.ok(
        (await page.locator(".bid-headline").innerText()).includes(fill),
      );
      assert.match(await page.locator(".description p").innerText(), /退回/);
      assert.match(
        await page.locator(".results .split-reason").innerText(),
        /份/,
      );
      if (request === "900") await click(c, "再试一次");
    }
    await page.locator(".to-testnet").click();
    await page
      .locator(".setup-next")
      .filter({ hasText: "连接测试钱包" })
      .waitFor();
    assert.equal(await page.locator(".results,.demo-math").count(), 0);
    await page.locator(".round-kind button").last().click();
    assert.match(await page.locator(".setup-purpose").innerText(), /邀请/);
    await page.locator(".modes button").first().click();
    assert.match(await page.locator(".bid-headline").innerText(), /1,200 NOVA/);
    assert.equal(c.requests + c.seals + c.writes + c.decryptions, 0);
  });

  it("matches an instant receipt to a full local round and hides the sample math again", async () => {
    const c = await client(0, origin + "/#simulation", true);
    const { page } = c;
    await page.setViewportSize({ width: 375, height: 667 });
    const instant = page.locator(".instant");
    const input = page.locator("#amount");
    for (const value of ["", "0", "-4", "3001", "1.5", "1e3"]) {
      await input.fill(value);
      assert.ok(await instant.isDisabled());
      assert.ok(await page.locator(".bid .primary").isDisabled());
    }
    await input.fill("1973");
    const button = await instant.boundingBox();
    assert.ok(button.y + button.height <= 667);
    await instant.click();
    const result = await page.locator(".reconciled").innerText();
    assert.match(result, /1,200 \+ 773 = 1,973/);
    assert.equal(await page.locator(".bid .timeline .past").count(), 4);
    assert.equal(await page.locator(".book .seat .end svg").count(), 3);
    assert.equal(await page.locator(".demo-math").count(), 0);
    await page.locator(".why-fill").click();
    await page.locator("#demo-book:focus").waitFor();
    const cells = page.locator(".demo-math tbody td");
    assert.deepEqual(await cells.allTextContents(), [
      "600",
      "600",
      "0",
      "2,400",
      "1,200",
      "1,200",
      "1,973",
      "1,200",
      "773",
    ]);
    await page.locator(".math-toggle").click();
    assert.equal(await cells.count(), 0);
    assert.doesNotMatch(
      await page.locator(".book").innerText(),
      /1,973|2,400|1,200/,
    );
    await click(c, "Run again");
    assert.equal(await input.inputValue(), "1973");
    assert.equal(await revealExample(c), result);
    assert.equal(c.requests, 0);
    assert.equal(c.writes, 0);
    assert.equal(c.decryptions, 0);
  });

  it("explains the unissued unit and underfilled supply with the same math as the calculator", async () => {
    const c = await client(0, origin + "/#simulation", true);
    const { page } = c;
    await page.setViewportSize({ width: 320, height: 760 });
    for (const [index, issued, left, fill, refund] of [
      [3, "2,999", "1", "1,000", "2,000"],
      [1, "1,100", "1,900", "400", "0"],
      [2, "3,000", "0", "1,000", "2,000"],
    ]) {
      await page.locator(".book .explain").click();
      await page.locator(".lab-presets button").nth(index).click();
      const explanation = await page.locator(".lab-output p").innerText();
      await page.locator("dialog.lab .primary").click();
      await page.locator(".instant").click();
      await page.locator(".math-toggle").click();
      assert.deepEqual(await page.locator(".demo-sum b").allTextContents(), [
        issued,
        left,
      ]);
      assert.deepEqual(
        (
          await page.locator(".demo-math tr:last-child td").allTextContents()
        ).slice(-2),
        [fill, refund],
      );
      assert.equal(await page.locator(".demo-math p").innerText(), explanation);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    assert.equal(c.requests, 0);
  });

  it("resumes the local demo across testnet visits without copying any wallet input or receipt", async () => {
    const c = await client(0, origin + "/#simulation", true);
    const { page } = c;
    const mode = page.locator(".modes button");
    await page.locator("#amount").fill("1793");
    await click(c, "Step by step");
    await mode.last().click();
    await mode.first().click();
    assert.equal(c.requests, 0);
    for (const step of [
      "Settle round",
      "Claim allocation",
      "Reveal my receipt",
    ])
      await click(c, step);
    const receipt = await page.locator(".reconciled").innerText();
    assert.match(receipt, /1,200 \+ 593 = 1,793/);
    await page.locator(".why-fill").click();
    await mode.last().click();
    assert.equal(
      await page.locator(".instant,.demo-math,.reconciled").count(),
      0,
    );
    await click(c, "Connect wallet");
    await deploy(c, false);
    assert.notEqual(await page.locator("#amount").inputValue(), "1793");
    await page.locator("#amount").fill("2178");
    const writes = c.writes;
    await mode.first().click();
    assert.equal(await page.locator(".reconciled").innerText(), receipt);
    assert.equal(await page.locator(".demo-math").count(), 0);
    assert.ok(!page.url().includes("sale="));
    assert.doesNotMatch(await page.locator("body").innerText(), /2,178|2178/);
    assert.equal(c.writes, writes);
    await page.reload();
    assert.equal(await page.locator(".reconciled").count(), 0);
    assert.equal(await page.locator("#amount").inputValue(), "1800");
  });

  it("shows an offline receipt for a custom bid without touching the wallet or tab journal", async () => {
    const c = await client(0, origin + "/#simulation", true);
    const { page } = c;
    await page.setViewportSize({ width: 320, height: 800 });
    await page.locator("#amount").fill("1973");
    for (const step of [
      "Step by step",
      "Settle round",
      "Claim allocation",
      "Reveal my receipt",
    ])
      await click(c, step);
    assert.match(
      await page.locator(".reconciled").innerText(),
      /1,200 \+ 773 = 1,973/,
    );
    assert.equal(await page.locator(".tx-row,.round-hint").count(), 0);
    assert.equal(
      await page.evaluate(() =>
        sessionStorage.getItem("blindlaunch.97.links.v1"),
      ),
      null,
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await click(c, "Run again");
    assert.equal(await page.locator(".results").count(), 0);
    assert.equal(c.requests, 0);
    assert.equal(c.writes, 0);
  });

  it("checks the published round automatically and never claims success offline", async () => {
    const c = await client(0, origin + "/#simulation", true, "okx");
    const { page } = c;
    const proof = page.locator(".proof-link");
    await proof.waitFor();
    assert.equal(await proof.getAttribute("href"), "?view=three");
    assert.equal(
      await page.locator(".demo-video").getAttribute("href"),
      "https://youtu.be/BvC96zdfZ6E",
    );
    await page.getByRole("button", { name: "Testnet", exact: true }).click();
    assert.equal(await proof.getAttribute("href"), "?view=three");
    const published = require("../fixtures/bsc97-150929935.json");
    const calls = [];
    let online = false;
    await page.route("https://*.bnbchain.org/**", async (route) => {
      const { method } = route.request().postDataJSON();
      calls.push(method);
      if (!online) return route.abort();
      // Our isolated EVM has no matching contract at the published address.
      return route.fallback();
    });
    const three = require("../fixtures/bsc97-150948513.json");
    await page.goto(origin + "/?view=three#untrusted");
    await page.locator(".tx-problem").waitFor();
    assert.equal(await page.locator(".wallet-pairs,.tx-switch").count(), 0);
    assert.deepEqual(calls.splice(0), ["eth_chainId", "eth_chainId"]);
    assert.equal(
      await page.locator(".tx-contract code").innerText(),
      three.address,
    );
    assert.deepEqual(
      await page
        .locator(".tx-ledger li a")
        .evaluateAll((links) => links.map((a) => a.title)),
      three.transactions.map((tx) => tx.hash),
    );
    assert.equal(
      await page
        .locator(".tx-good,.proof-facts,[download],.wallet,input")
        .count(),
      0,
    );
    assert.equal(
      await page.locator(".proof-rounds a:last-child").getAttribute("href"),
      "?view=proof",
    );
    await page.goto(origin + "/?view=proof#untrusted");
    await page.locator(".tx-problem").waitFor();
    assert.deepEqual(calls, ["eth_chainId", "eth_chainId"]);
    assert.equal(
      await page.locator(".tx-contract code").innerText(),
      published.address,
    );
    assert.deepEqual(
      await page
        .locator(".tx-ledger li a")
        .evaluateAll((links) => links.map((a) => a.title)),
      published.transactions.map((tx) => tx.hash),
    );
    await page.locator(".lang").click();
    await page.getByText("核验未完成", { exact: true }).waitFor();
    assert.equal(calls.length, 2);
    online = true;
    await page.locator(".tx-actions .primary").click();
    await page.getByText(/尚未查到合约/).waitFor();
    assert.ok(calls.includes("eth_getCode"));
    assert.equal(
      await page
        .locator(".tx-good,.tx-block,.proof-facts,[download],.wallet,input")
        .count(),
      0,
    );
    assert.equal(c.requests + c.writes + c.decryptions, 0);
  });

  it("keeps the source and all public links reachable on a narrow screen without claiming a live match offline", async () => {
    const c = await client(0, origin + "/", true, "none");
    const { page } = c;
    let calls = 0;
    await page.setViewportSize({ width: 320, height: 760 });
    await page.route("https://*.bnbchain.org/**", (route) => {
      calls++;
      return route.abort();
    });
    await page.goto(origin + "/?view=three");
    await page.locator(".tx-problem").waitFor();
    const first = calls;
    const info = page.locator(".sale-source");
    assert.equal(await info.locator("ol").isVisible(), false);
    await info.locator("summary").press("Enter");
    const hrefs = await info
      .locator("li a")
      .evaluateAll((links) => links.map((a) => a.href));
    const sha = "6c787718f398b996ce3da8ae813717e60934b41c";
    assert.deepEqual(
      hrefs,
      ["54-L67", "69-L87", "89-L103"].map(
        (range) =>
          "https://github.com/BlindLaunch/blindlaunch/blob/" +
          sha +
          "/contracts/BlindLaunch.sol#L" +
          range,
      ),
    );
    assert.match(
      await page.locator(".tx-alternative").innerText(),
      /permissions are still unverified/,
    );
    assert.equal(
      await page
        .locator(".sale-runtime,.tx-good,.grant-view,[download]")
        .count(),
      0,
    );
    await page.locator(".lang").click();
    assert.match(await info.locator("ol").innerText(), /无需公开个人认购量/);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    const jump = page.locator(".tx-jump");
    await jump.click();
    await page.waitForFunction(() => location.hash === "#round-transactions");
    assert.equal(await page.locator(".tx-ledger li a").count(), 8);
    assert.equal(calls, first);
    await page.goto(origin + "/?view=proof");
    await page.locator(".tx-problem").waitFor();
    assert.equal(await info.count(), 0);
    assert.equal(await page.locator(".tx-ledger li a").count(), 4);
    assert.equal(c.requests + c.writes + c.decryptions, 0);
  });
  it("recalculates disclosed video examples offline only on the three-wallet showcase", async () => {
    const c = await client(0, origin + "/", true, "none");
    const { page } = c;
    let calls = 0;
    await page.route("https://*.bnbchain.org/**", (route) => {
      calls++;
      return route.abort();
    });
    await page.goto(origin + "/?view=three");
    await page.locator(".tx-problem").waitFor();
    const initial = calls;
    const sample = page.locator(".film-math");
    assert.equal(await sample.locator("table").isVisible(), false);
    await sample.locator("summary").press("Enter");
    assert.match(
      await sample.locator("caption").innerText(),
      /Local calculation/,
    );
    assert.deepEqual(
      await sample
        .locator("tbody tr,tfoot tr")
        .evaluateAll((rows) =>
          rows.map((row) =>
            Array.from(row.querySelectorAll("td"), (cell) => cell.textContent),
          ),
        ),
      [
        ["600", "600", "0"],
        ["2,400", "1,200", "1,200"],
        ["1,800", "1,200", "600"],
        ["4,800", "3,000", "1,800"],
      ],
    );
    assert.deepEqual(
      await sample
        .locator("tbody a")
        .evaluateAll((links) => links.map((link) => link.href)),
      [106, 118, 131].map((time) => "https://youtu.be/BvC96zdfZ6E?t=" + time),
    );
    await page.locator(".lang").click();
    assert.match(await sample.locator("caption").innerText(), /本地计算/);
    assert.equal(
      await page.locator(".tx-good,.proof-facts,[download]").count(),
      0,
    );
    assert.equal(calls, initial);
    await sample.locator('a[href="/#compare"]').click();
    await page.waitForURL(origin + "/#compare");
    for (const view of ["proof", "transactions"]) {
      await page.goto(origin + "/?view=" + view);
      await page.locator(".tx-review").waitFor();
      assert.equal(await sample.count(), 0);
    }
    assert.equal(c.requests + c.writes + c.decryptions, 0);
  });

  it("pairs claims by verified sender, clears the pairs on retry and rejects failed permissions", async () => {
    const c = await client(0, origin + "/", true, "none");
    const { page } = c;
    const {
      address,
      transactions,
    } = require("../fixtures/bsc97-150948513.json");
    const sale = require("../artifacts/contracts/BlindLaunch.sol/BlindLaunch.json");
    const probe = require("../artifacts/contracts/test/ReceiptAccessProbe.sol/ReceiptAccessProbe.json");
    const abi = new ethers.Interface(sale.abi);
    const accounts = users.slice(0, 3).map((u) => u.address);
    // A synthetic chain view. Wallets claim in the order 3, 1, 2.
    const senders = [0, 0, 1, 2, 0, 2, 0, 1];
    function receipt(hash) {
      const i = transactions.findIndex((tx) => tx.hash === hash);
      const { action, block } = transactions[i];
      const from = accounts[senders[i]];
      const event = { join: "Joined", settle: "Settled", claim: "Claimed" }[
        action
      ];
      const args =
        action === "join"
          ? [from, senders[i]]
          : action === "claim"
            ? [from]
            : [];
      return {
        from,
        status: "0x1",
        transactionHash: hash,
        blockNumber: ethers.toQuantity(block),
        to: event ? address : null,
        contractAddress: event ? null : address,
        logs: event
          ? [{ address, ...abi.encodeEventLog(abi.getEvent(event), args) }]
          : [],
      };
    }
    let access = true;
    let reads = 0;
    await page.route("https://*.bnbchain.org/**", async (route) => {
      const { id, method, params } = route.request().postDataJSON();
      let result;
      if (method === "eth_chainId") result = "0x61";
      else if (method === "eth_getBlockByNumber")
        result = {
          number: ethers.toQuantity(151000000),
          hash: ethers.id("test"),
        };
      else if (method === "eth_getCode") result = sale.deployedBytecode;
      else if (method === "eth_getTransactionReceipt") {
        reads++;
        result = receipt(params[0]);
      } else if (method === "eth_call" && !params[0].to) {
        result = access ? probe.deployedBytecode : "0x";
      } else if (method === "eth_call") {
        const { name, args } = abi.parseTransaction(params[0]);
        const values = {
          count: [3],
          deadline: [1],
          settled: [true],
          seats: name === "seats" ? [accounts[Number(args[0])]] : [],
          tickets: [true, true, ...Array(4).fill(ethers.id("encrypted"))],
        };
        result = abi.encodeFunctionResult(name, values[name]);
      } else throw Error(method);
      await route.fulfill({ json: { id, jsonrpc: "2.0", result } });
    });
    await page.goto(origin + "/?view=three");
    const pairs = page.locator(".wallet-pair");
    await page.locator(".wallet-pair,.tx-problem").first().waitFor();
    assert.equal(
      await page.locator(".tx-problem").count(),
      0,
      "Unexpected check failure after " +
        reads +
        " receipts: " +
        (await page.locator(".tx-summary").innerText()),
    );
    assert.equal(reads, 8);
    assert.equal(await pairs.count(), 3);
    assert.deepEqual(
      await page.locator(".sale-steps strong").allTextContents(),
      ["1", "3", "1", "3"],
    );
    await page.locator(".sale-source summary").click();
    assert.equal(
      await page.locator(".sale-runtime code").innerText(),
      ethers.keccak256(sale.deployedBytecode),
    );
    assert.equal(await page.locator(".tx-alternative").count(), 0);
    for (const [seat, claimIndex] of [6, 7, 5].entries()) {
      const hrefs = await pairs
        .nth(seat)
        .locator("a")
        .evaluateAll((items) =>
          items.map((link) => link.href.split("/").pop()),
        );
      assert.equal(
        await pairs.nth(seat).locator("strong").innerText(),
        "Wallet " + "ABC"[seat],
      );
      assert.deepEqual(hrefs, [
        "BvC96zdfZ6E?t=" + [106, 118, 131][seat],
        accounts[seat],
        transactions[seat + 1].hash,
        transactions[claimIndex].hash,
      ]);
    }
    assert.equal(
      await page.locator(".demo-video").getAttribute("href"),
      "https://youtu.be/BvC96zdfZ6E?t=106",
    );
    await page.getByRole("button", { name: "Access", exact: true }).click();
    const grants = page.locator(".grant-view");
    await grants.waitFor();
    assert.equal(await page.locator(".wallet-pairs").count(), 0);
    for (let i = 0; i < 3; i++) {
      const view = grants.locator(".grant-accounts button").nth(i);
      await view.click();
      assert.equal(await view.getAttribute("aria-pressed"), "true");
      assert.equal(
        await grants.locator(".grant-viewer a").getAttribute("href"),
        "https://testnet.bscscan.com/address/" + accounts[i],
      );
      assert.equal(await grants.locator('[data-granted="false"]').count(), 2);
      assert.equal(
        await grants.locator('[data-granted="true"] span').innerText(),
        "Receipt " + "ABC"[i],
      );
      assert.equal(await page.locator(".tx-good").count(), 1);
    }
    assert.equal(reads, 8);
    await page.getByRole("button", { name: "Timeline" }).click();
    assert.equal(await page.locator(".tx-ledger li").count(), 8);
    await page.getByRole("button", { name: "By wallet" }).click();
    await page.locator(".lang").click();
    assert.equal(await pairs.count(), 3);
    assert.equal(reads, 8);
    await page.getByRole("button", { name: "查看权限", exact: true }).click();
    await grants.waitFor();
    assert.match(await grants.innerText(), /无权查看/);
    access = false;
    await page.locator(".tx-actions .primary").click();
    await page.locator(".tx-problem").waitFor();
    assert.equal(
      await page
        .locator(
          ".tx-switch,.wallet-pairs,.grant-view,.tx-good,.sale-runtime,.sale-steps,[download]",
        )
        .count(),
      0,
    );
    assert.equal(c.requests + c.writes + c.decryptions, 0);
  });
  it("guided round reconciles four confirmed references and a private receipt", async () => {
    const c = await client(0);
    await deploy(c, true);
    await bid(c, 1800);
    await click(c, "Settle round");
    await click(c, "Claim allocation");
    await receipt(c, "1,200", "600");
    const result = await review([await journal(c)]);
    assert.ok(result.complete && result.guided);
    assert.equal(result.transactions.length, 4);
    assert.equal(c.writes, 4);
    assert.equal(c.decryptions, 1);
    await c.page.setViewportSize({ width: 320, height: 744 });
    assert.ok(
      await c.page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await click(c, "Hide receipt");
    assert.equal(await c.page.locator(".results").count(), 0);
  });
  it("shares a guided claim without amounts, wallet requests or an automatic network check", async () => {
    const c = await client(0);
    await deploy(c, true);
    assert.equal(await c.page.locator(".tx-share").count(), 0);
    await bid(c, 1800);
    await click(c, "Settle round");
    await click(c, "Claim allocation");
    const share = c.page.locator(".tx-share");
    await share.waitFor();
    const link = await share.locator("a").getAttribute("href");
    const log = JSON.parse(await journal(c));
    const { readTransactionFragment } = await import("../src/journalUrl.mts");
    assert.deepEqual(readTransactionFragment(new URL(link).hash), {
      address: log.address.toLowerCase(),
      transactions: log.transactions,
    });
    await c.page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (u) => {
            window.reviewURL = u;
          },
        },
      }),
    );
    await share.locator("button").click();
    assert.equal(await c.page.evaluate(() => window.reviewURL), link);
    assert.equal(c.decryptions, 0);
    const v = await client(1, origin + "/?view=transactions", true, "okx");
    const page = v.page;
    await page.locator(".tx-empty").waitFor();
    const requests = [];
    await page.route("https://*.bnbchain.org/**", async (r) => {
      requests.push(r.request().postDataJSON().method);
      await r.fallback();
    });
    await page.goto(
      link.replace(
        "?view=transactions",
        "?view=transactions&sale=" + log.address,
      ),
    );
    await page.getByText("Unverified", { exact: true }).waitFor();
    assert.deepEqual(requests, []);
    assert.equal(await page.locator(".wallet,.tx-good,.tx-block").count(), 0);
    assert.equal(await page.locator(".tx-ledger li").count(), 4);
    await page.locator(".tx-summary .primary").click();
    await page.getByText("All steps verified", { exact: true }).waitFor();
    assert.equal(
      requests.filter((x) => x === "eth_getTransactionReceipt").length,
      4,
    );
    assert.equal(requests.at(-1), "eth_getBlockByNumber");
    assert.equal(await page.locator(".tx-counts strong").count(), 4);
    assert.match(await page.locator(".tx-summary").innerText(), /cannot prove/);
    await page.locator(".lang").click();
    await page.getByText("全流程交易已核验").waitFor();
    await page.setViewportSize({ width: 360, height: 840 });
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: undefined,
        configurable: true,
      }),
    );
    await page.locator(".tx-share button").click();
    assert.equal(await page.locator(".tx-share input").inputValue(), link);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      360,
    );
    await capture(v, "guided-review");
    const n = requests.length;
    await page.evaluate(() => (location.hash = "#v1/97/invalid"));
    await page.locator(".tx-empty [role=alert]").waitFor();
    assert.equal(
      await page.locator(".tx-good,.tx-ledger,.tx-summary").count(),
      0,
    );
    assert.equal(requests.length, n);
    assert.equal(v.requests + v.writes + v.decryptions, 0);
  });
  it("keeps an interrupted or mismatched transaction review unverified", async () => {
    const c = await client(0);
    await deploy(c, true);
    const log = JSON.parse(await journal(c));
    const { transactionFragment } = await import("../src/journalUrl.mts");
    const base = origin + "/?view=transactions";
    const url = base + transactionFragment(log.address, log.transactions);
    const v = await client(1, url, true, "none");
    const { page } = v;
    const verify = page.locator(".tx-summary .primary");
    const gate = Promise.withResolvers(),
      seen = Promise.withResolvers();
    await page.route("https://*.bnbchain.org/**", async (route) => {
      if (
        route.request().postDataJSON().method === "eth_getTransactionReceipt"
      ) {
        seen.resolve();
        await gate.promise;
      }
      await route.fallback();
    });
    await verify.click();
    await seen.promise;
    await verify.click();
    gate.resolve();
    await page.getByText("Unverified", { exact: true }).waitFor();
    log.transactions[0].block++;
    await page.goto(base + transactionFragment(log.address, log.transactions));
    await page
      .locator(".tx-ledger li small")
      .filter({ hasText: "#" + log.transactions[0].block })
      .waitFor();
    await verify.click();
    await page.locator("[role=alert]").waitFor();
    assert.equal(
      await page.locator(".tx-good,.tx-block,[download]").count(),
      0,
    );
    await page.goto(url);
    await page.locator("[role=alert]").waitFor({ state: "detached" });
    await verify.click();
    await page.getByText("Partial record", { exact: true }).waitFor();
    assert.deepEqual(
      await page.locator(".tx-counts strong").allTextContents(),
      ["1 / 1", "0 / 0", "0 / 1", "0 / 0"],
    );
    assert.match(
      await page.locator(".tx-gaps").innerText(),
      /Not yet on chain/,
    );
    assert.equal(v.requests + v.writes + v.decryptions, 0);
  });
  it("merges all three participants’ exports, detects missing steps and rejects mismatches", async () => {
    const a = await client(0);
    const url = await deploy(a, false);
    await bid(a, 600);
    const b = await client(1, url);
    await bid(b, 2400);
    const c = await client(2, url);
    await bid(c, 1800);
    await click(c, "Settle round");
    await c.page
      .locator(".bid .primary")
      .filter({ hasText: "Claim allocation" })
      .waitFor();
    await capture(c, "claim");
    await click(c, "Claim allocation");
    await c.page
      .locator(".bid .primary")
      .filter({ hasText: "Decrypt my receipt" })
      .waitFor();
    await capture(c, "permit");
    await receipt(c, "1,200", "600");
    await capture(c, "receipt");
    await c.page.locator(".receipt-checks summary").click();
    await c.page
      .locator(".receipt-checks div")
      .filter({ hasText: "Minimum fill" })
      .filter({ hasText: "1,000 NOVA" })
      .waitFor();
    for (const peer of [a, b]) {
      if (
        await peer.page
          .locator(".bid .primary")
          .filter({ hasText: "Refresh round" })
          .count()
      )
        await click(peer, "Refresh round");
      await click(peer, "Claim allocation");
    }
    await receipt(a, "600", "0");
    await receipt(b, "1,200", "1,200");
    const docs = await Promise.all([a, b, c].map(journal));
    const viewer = await client(3, url, true);
    const picker = viewer.page.locator(".proof-review input");
    const files = docs.map((text, i) => ({
      name: "record-" + i + ".json",
      mimeType: "application/json",
      buffer: Buffer.from(text),
    }));
    await picker.setInputFiles(files.slice(1));
    await viewer.page.getByText("Partial record", { exact: false }).waitFor();
    await picker.setInputFiles(files);
    await viewer.page
      .getByText("All steps verified", { exact: false })
      .waitFor();
    assert.equal(
      await viewer.page.locator(".review-result .tx-row").count(),
      8,
    );
    await capture(viewer, "eight-events");
    const combinedURL = await viewer.page
      .locator(".review-result .tx-share a")
      .getAttribute("href");
    const judge = await client(4, origin + "/?view=transactions", true, "none");
    const panel = judge.page.locator(".tx-review");
    await panel.locator('input[type="file"]').setInputFiles(files.slice(1));
    await panel.getByText("Unverified", { exact: true }).waitFor();
    await panel.locator(".tx-summary .primary").click();
    await panel.locator("h1").filter({ hasText: "Partial record" }).waitFor();
    assert.deepEqual(
      await panel.locator(".tx-counts strong").allTextContents(),
      ["0 / 1", "2 / 3", "1 / 1", "2 / 3"],
    );
    assert.deepEqual(await panel.locator(".tx-gaps span").allTextContents(), [
      "Deployment",
      "Bid · Seat 1",
      "Claim · Seat 1",
    ]);
    assert.deepEqual(await panel.locator(".tx-gaps b").allTextContents(), [
      "Add log",
      "Add log",
      "Add log",
    ]);
    await capture(judge, "partial-tx");
    await panel.locator('input[type="file"]').setInputFiles(files);
    await panel.getByText("Unverified", { exact: true }).waitFor();
    assert.equal(await panel.locator(".tx-ledger li").count(), 8);
    assert.equal(await panel.locator("[download]").count(), 0);
    await panel.locator(".tx-summary .primary").click();
    await panel.getByText("All steps verified", { exact: true }).waitFor();
    assert.equal(await panel.locator(".tx-gaps").count(), 0);
    assert.equal(
      await panel
        .locator(".tx-ledger li")
        .filter({ hasText: "Seat 2" })
        .count(),
      2,
    );
    const combined = await panel.locator("[download]").getAttribute("href");
    const exported = JSON.parse(decodeURIComponent(combined.split(",")[1]));
    assert.equal(exported.transactions.length, 8);
    assert.deepEqual(Object.keys(exported).sort(), [
      "address",
      "chainId",
      "schema",
      "transactions",
    ]);
    assert.ok((await review([JSON.stringify(exported)])).complete);
    await capture(judge, "three-wallet-review");
    await judge.page.goto(combinedURL);
    await panel.getByText("Unverified", { exact: true }).waitFor();
    await panel.locator(".tx-summary .primary").click();
    await panel.getByText("All steps verified", { exact: true }).waitFor();
    assert.equal(judge.requests + judge.writes + judge.decryptions, 0);
    await viewer.page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await viewer.page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.equal(viewer.requests, 0);
    const result = await review([...docs, docs[0]]);
    assert.ok(result.complete && !result.guided);
    assert.equal(result.transactions.length, 8);
    assert.equal((await review(docs.slice(1))).complete, false);
    const edited = JSON.parse(docs[0]);
    edited.transactions[0].block++;
    await assert.rejects(review([JSON.stringify(edited)]), /BLOCK/);
    const wrong = JSON.parse(docs[0]);
    wrong.transactions[1].action = "claim";
    await assert.rejects(review([JSON.stringify(wrong)]), /EVENT/);
  });
  it("cancels a bid locally, ignores a delayed proof, and hands off only the replacement bid", async () => {
    const c = await client(0);
    const { page } = c;
    await deploy(c, true);
    await page.locator("#amount").fill("1327");
    const saved = await journal(c);
    await pause(c, "encrypt", "Encrypt & submit");
    const progress = page.locator(".bid-progress");
    await progress
      .locator('li[aria-current="step"]')
      .filter({ hasText: "Encrypt bid" })
      .waitFor();
    assert.equal(await page.locator("#amount").count(), 0);
    assert.doesNotMatch(await page.locator(".bid").innerText(), /1,?327/);
    for (const width of [320, 390, 1024]) {
      await page.setViewportSize({ width, height: 768 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    await page.locator(".lang").click();
    await page.locator(".cancel-bid").filter({ hasText: "取消准备" }).waitFor();
    await page.locator(".lang").click();
    await page.evaluate(() => {
      window.lateProof = window.resumeStep;
    });
    await page.locator(".cancel-bid").click();
    await page.locator(".bid-stopped").waitFor();
    assert.equal(await page.locator("#amount").inputValue(), "1327");
    assert.equal(await journal(c), saved);
    assert.equal(c.writes, 1);
    await page.locator("#amount").fill("900");
    assert.equal(await page.locator(".bid-stopped").count(), 0);
    await pause(c, "wallet", "Encrypt & submit");
    await page.locator(".wallet-handoff").waitFor();
    assert.equal(await page.locator(".cancel-bid,.bid .primary").count(), 0);
    await page.evaluate(() => window.lateProof());
    await page.waitForFunction(() => window.returnedProofs === 2);
    assert.equal(c.writes, 1);
    assert.equal(await progress.getAttribute("data-phase"), "wallet");
    await page.evaluate(() => {
      window.pauseAt = "";
      window.resumeStep();
    });
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Settle round" })
      .waitFor();
    assert.equal(c.writes, 2);
    await click(c, "Settle round");
    await click(c, "Claim allocation");
    await receipt(c, "900", "0");
    assert.equal(c.writes, 4);
  });

  it("stops preparing when another account fills the last seat", async () => {
    const a = await client(0);
    const url = await deploy(a, true);
    const b = await client(1, url);
    await a.page.clock.install();
    await pause(a, "encrypt", "Encrypt & submit");
    await bid(b, 910);
    await a.page.clock.fastForward(13000);
    await a.page.getByText(/Round state changed/).waitFor();
    await a.page.getByText(/You did not bid/).waitFor();
    await a.page.evaluate(() => window.resumeStep());
    await a.page.waitForFunction(() => window.returnedProofs === 1);
    assert.equal(a.writes, 1);
    assert.equal(b.writes, 1);
    assert.equal(JSON.parse(await journal(a)).transactions.length, 1);
  });

  it("warns about a short window and keeps the bid editable after an offline check", async () => {
    const c = await client(0);
    const { page } = c;
    await deploy(c, true);
    await network.provider.send("evm_increaseTime", [540]);
    await network.provider.send("evm_mine");
    await page.locator(".block-status button").click();
    await page.locator(".bid-urgent").waitFor();
    await page.locator("#amount").fill("1053");
    c.blockOffline = true;
    await click(c, "Encrypt & submit");
    await page.getByText(/Bid preparation stopped/).waitFor();
    assert.equal(await page.locator("#amount").inputValue(), "1053");
    assert.equal(c.seals, 0);
    assert.equal(c.writes, 1);
    c.blockOffline = false;
    await click(c, "Encrypt & submit");
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Settle round" })
      .waitFor();
    assert.equal(c.writes, 2);
  });

  it("rejects a closed round before asking for any encrypted input", async () => {
    const c = await client(0);
    await deploy(c, true);
    await network.provider.send("evm_increaseTime", [601]);
    await network.provider.send("evm_mine");
    await click(c, "Encrypt & submit");
    await c.page.getByText(/Round state changed/).waitFor();
    await c.page.getByText(/You did not bid/).waitFor();
    assert.equal(c.seals, 0);
    assert.equal(c.writes, 1);
  });

  it("observes expiry from the chain while encryption is still running", async () => {
    const c = await client(0);
    const { page } = c;
    await deploy(c, true);
    await page.clock.install();
    await pause(c, "encrypt", "Encrypt & submit");
    await network.provider.send("evm_increaseTime", [601]);
    await network.provider.send("evm_mine");
    await page.clock.fastForward(13000);
    await page.getByText(/Round state changed/).waitFor();
    await page.getByText(/You did not bid/).waitFor();
    assert.equal(await page.locator(".cancel-bid").count(), 0);
    await page.evaluate(() => window.resumeStep());
    await page.waitForFunction(() => window.returnedProofs === 1);
    assert.equal(c.writes, 1);
    assert.equal(await page.locator(".wallet-handoff").count(), 0);
  });

  it("lets the user stop the final check and never treats the local countdown as a chain decision", async () => {
    const c = await client(0);
    const { page } = c;
    await deploy(c, true);
    await page.clock.install();
    await pause(c, "encrypt", "Encrypt & submit");
    const reads = c.blockReads;
    await page.clock.fastForward(601000);
    await page
      .locator(".round-clock")
      .filter({ hasText: "Checking deadline" })
      .waitFor();
    await page
      .locator(".bid-progress time")
      .filter({ hasText: "10:" })
      .waitFor();
    await page.waitForTimeout(250);
    assert.ok(c.blockReads > reads);
    assert.equal(
      await page.locator(".bid-progress").getAttribute("data-phase"),
      "encrypt",
    );
    await page.evaluate(() => {
      window.pauseAt = "recheck";
      window.resumeStep();
      window.resumeStep = undefined;
    });
    await page.waitForFunction(() => !!window.resumeStep);
    await page.locator('.bid-progress[data-phase="recheck"]').waitFor();
    await page.locator(".cancel-bid").click();
    await page.evaluate(() => {
      window.pauseAt = "";
      window.resumeStep();
    });
    await page.locator(".bid-stopped").waitFor();
    await page.waitForTimeout(200);
    assert.equal(await page.locator("#amount").inputValue(), "1800");
    assert.equal(c.writes, 1);
  });
  it("never sends a bid if the ten minute window expired while encrypting", async () => {
    const c = await client(0);
    await deploy(c, true);
    await pause(c, "encrypt", "Encrypt & submit");
    await network.provider.send("evm_increaseTime", [601]);
    await network.provider.send("evm_mine");
    await c.page.evaluate(() => window.resumeStep());
    await c.page.getByText("Round state changed.", { exact: false }).waitFor();
    await c.page.getByText(/You did not bid/).waitFor();
    assert.equal(await c.page.locator(".timeline").count(), 0);
    await c.page.getByText("Closed seat", { exact: true }).waitFor();
    assert.equal(c.writes, 1);
  });
  async function pause(c, stage, action) {
    await c.page.evaluate((stage) => {
      window.pauseAt = stage;
      window.resumeStep = undefined;
    }, stage);
    await click(c, action);
    await c.page.waitForFunction(() => !!window.resumeStep);
  }
  async function change(c) {
    c.index = 1;
    await c.page.evaluate(() => {
      window.changeAccount();
      window.resumeStep();
    });
    await c.page
      .locator(".bid .primary")
      .filter({ hasText: "Connect wallet" })
      .waitFor();
    await c.page.waitForTimeout(250);
    assert.equal(await c.page.locator(".tx-list,.results").count(), 0);
    assert.equal(
      await c.page.evaluate(() =>
        sessionStorage.getItem("blindlaunch.97.links.v1"),
      ),
      null,
    );
  }
  it("discards pending encryption after changing accounts", async () => {
    const c = await client(0);
    await deploy(c, true);
    await pause(c, "encrypt", "Encrypt & submit");
    await change(c);
    assert.equal(c.writes, 1);
  });
  async function claimedRound() {
    const c = await client(0);
    await deploy(c, true);
    await bid(c, 1800);
    await click(c, "Settle round");
    await click(c, "Claim allocation");
    await c.page
      .locator(".bid .primary")
      .filter({ hasText: "Decrypt my receipt" })
      .waitFor();
    return c;
  }

  async function visibility({ page }, hidden) {
    await page.evaluate((hidden) => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: hidden,
      });
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: hidden ? "hidden" : "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  }

  it("receipt privacy: waits for an explicit return after switching to sign, then hides on Escape", async () => {
    const c = await claimedRound();
    const { page } = c;
    const before = await journal(c);
    await pause(c, "permit", "Decrypt my receipt");
    const panel = page.locator(".private-read");
    assert.equal(
      await panel.locator("dd").last().textContent(),
      new URL(page.url()).searchParams.get("sale"),
    );
    await visibility(c, true);
    await page.evaluate(() => window.resumeStep());
    await visibility(c, false);
    await page.locator('[data-phase="resume"]').waitFor();
    assert.equal(c.decryptions, 0);
    for (const width of [320, 390, 820, 1366]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    await click(c, "Continue decryption");
    await page.locator(".results").filter({ hasText: "1,200 NOVA" }).waitFor();
    await page.locator(".receipt-clock time").waitFor();
    await page.locator(".receipt-checks summary").click();
    await page
      .locator(".receipt-checks div")
      .filter({ hasText: "Expected fill" })
      .filter({ hasText: "1,200 NOVA" })
      .waitFor();
    await page
      .locator(".receipt-checks div")
      .filter({ hasText: "3,000 − 1,200 = 1,800" })
      .waitFor();
    assert.equal(await page.evaluate(() => window.permitCount), 1);
    await page.keyboard.press("Escape");
    await page.locator(".results").waitFor({ state: "hidden" });
    assert.equal(await journal(c), before);
    assert.equal(c.decryptions, 1);
    assert.equal(c.writes, 4);
  });
  it("receipt privacy: expires a paused permit without decrypting or opening another prompt", async () => {
    const c = await claimedRound();
    const { page } = c;
    await page.clock.install();
    await pause(c, "permit", "Decrypt my receipt");
    await visibility(c, true);
    await visibility(c, false);
    await page.evaluate(() => window.resumeStep());
    await page.locator('[data-phase="resume"]').waitFor();
    await page.clock.fastForward(35000);
    assert.ok(
      parseInt(await page.locator(".read-actions time").innerText()) <= 25,
    );
    await page.clock.fastForward(26000);
    await page.getByText(/60-second window closed/).waitFor();
    assert.equal(await page.evaluate(() => window.permitCount), 1);
    assert.equal(c.decryptions, 0);
    assert.equal(c.writes, 4);
  });
  it("receipt privacy: a stopped signature cannot trigger decryption even after a retry", async () => {
    const c = await claimedRound();
    const { page } = c;
    await pause(c, "permit", "Decrypt my receipt");
    await page.locator(".stop-read").click();
    await page.getByText(/Reject any open signature/).waitFor();
    await page.evaluate(() => {
      window.pauseAt = "";
      window.rejectPermit = true;
    });
    await click(c, "Decrypt my receipt");
    await page.getByText("Wallet request cancelled.").waitFor();
    await page.evaluate(() => {
      window.rejectPermit = false;
      window.resumeStep();
    });
    await receipt(c, "1,200", "600");
    await visibility(c, true);
    await visibility(c, false);
    await page.locator(".results").waitFor({ state: "hidden" });
    assert.equal(c.decryptions, 1);
    assert.equal(c.writes, 4);
  });
  it("receipt privacy: drops a late plaintext result after leaving, cancelling or navigating back", async () => {
    const c = await claimedRound();
    const { page } = c;
    const before = await journal(c);
    for (const [index, how] of ["leave", "stop", "pagehide"].entries()) {
      await pause(c, "decrypt", "Decrypt my receipt");
      if (how === "stop") await page.locator(".stop-read").click();
      else if (how === "pagehide")
        await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      else {
        await visibility(c, true);
        await visibility(c, false);
      }
      await page.locator(".read-notice").waitFor();
      await page.evaluate(() => window.resumeStep());
      await page.waitForFunction((n) => window.readsReturned === n, index + 1);
      assert.equal(await page.locator(".results").count(), 0);
      assert.equal(await journal(c), before);
    }
    await page.evaluate(() => {
      window.pauseAt = "";
    });
    await receipt(c, "1,200", "600");
    assert.equal(c.writes, 4);
  });
  it("receipt privacy: rejects a balanced but incorrect guided fill and a stale claim", async () => {
    const c = await claimedRound();
    const { page } = c;
    c.earlierBlock =
      "0x" + ((await ethers.provider.getBlockNumber()) - 1).toString(16);
    await click(c, "Decrypt my receipt");
    await page.getByText(/node has not caught up/).waitFor();
    assert.equal(await page.evaluate(() => window.permitCount), undefined);
    c.earlierBlock = undefined;
    await click(c, "Refresh round");
    await page.evaluate(() => {
      window.wrongFill = true;
    });
    await click(c, "Decrypt my receipt");
    await page.getByText(/Receipt values did not reconcile/).waitFor();
    assert.equal(await page.locator(".results").count(), 0);
    await page.evaluate(() => {
      window.wrongFill = false;
    });
    await receipt(c, "1,200", "600");
    assert.equal(c.writes, 4);
  });
  it("rejects an inconsistent receipt and stops decryption when the permit account changes", async () => {
    const c = await client(0);
    await deploy(c, true);
    await bid(c, 1800);
    await click(c, "Settle round");
    await click(c, "Claim allocation");
    await c.page.evaluate(() => {
      window.badReceipt = true;
    });
    await click(c, "Decrypt my receipt");
    await c.page
      .getByText("Receipt values did not reconcile.", { exact: false })
      .waitFor();
    assert.equal(await c.page.locator(".results").count(), 0);
    await c.page.evaluate(() => {
      window.badReceipt = false;
    });
    await pause(c, "permit", "Decrypt my receipt");
    await change(c);
    assert.equal(c.decryptions, 1);
    assert.equal(c.writes, 4);
  });
  for (const injection of ["okx", "eip6963"]) {
    it(
      "connects and previews a guided round without window.ethereum via " +
        injection,
      async () => {
        const c = await client(0, origin + "/#testnet", true, injection);
        const { page } = c;
        await page
          .locator(".wallet-name")
          .filter({ hasText: "OKX Wallet" })
          .waitFor();
        assert.equal(c.requests, 0);
        assert.equal(
          await page.evaluate(() => typeof window.ethereum),
          "undefined",
        );
        if (injection === "okx") await click(c, "Connect wallet");
        else await page.locator("header .wallet").click();
        await page.getByRole("button", { name: /One wallet/ }).click();
        await click(c, "Check setup");
        await page.getByText("Simulated code matches").waitFor();
        assert.equal(c.writes, 0);
        await page.evaluate(() => window.changeAccount());
        await page
          .locator(".bid .primary")
          .filter({ hasText: "Connect wallet" })
          .waitFor();
      },
    );
  }
  for (const injection of ["mixed", "legacy"]) {
    it(
      "only requests access from the selected wallet with " +
        injection +
        " injection",
      async () => {
        const c = await client(0, origin + "/#testnet", true, injection);
        const { page } = c;
        await page.locator("header .wallet").click();
        const options = page.locator(".wallet-option");
        await options.first().waitFor();
        assert.equal(await options.count(), 2);
        assert.equal(c.requests, 0);
        await options
          .filter({
            hasText: injection === "mixed" ? "OKX Wallet" : "Browser wallet",
          })
          .click();
        await page.locator(".round-kind").waitFor();
        await click(c, "Check setup");
        await page.getByText("Simulated code matches").waitFor();
        assert.equal(await page.evaluate(() => window.unselectedCalls), 0);
        assert.equal(c.writes, 0);
      },
    );
  }
  it("recovers when site access becomes available with the picker open", async () => {
    const c = await client(0, origin + "/#testnet", true, "late");
    const { page } = c;
    await page.setViewportSize({ width: 320, height: 680 });
    await click(c, "Connect wallet");
    const dialog = page.locator(".wallet-picker");
    await dialog.getByText(/cannot see a wallet/).waitFor();
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await dialog.getByRole("button", { name: "Check again" }).click();
    await page.evaluate(() => window.injectLate());
    const button = dialog.getByRole("button", { name: "OKX Wallet" });
    await button.waitFor();
    assert.equal(c.requests, 0);
    await button.click();
    await page.locator(".round-kind").waitFor();
    assert.equal(c.writes, 0);
  });
  it("uses a single OKX connector for three proxy objects and keeps checks unsigned", async () => {
    const c = await client(0, origin + "/#testnet", true, "aliases");
    const { page } = c;
    await page
      .locator(".setup-panel .wallet-name")
      .filter({ hasText: "OKX Wallet" })
      .waitFor();
    assert.equal(c.requests, 0);
    assert.equal(
      await page
        .getByRole("button", { name: /One wallet/ })
        .getAttribute("aria-pressed"),
      "true",
    );
    await click(c, "Connect wallet");
    await page.locator(".copy-account").waitFor();
    assert.equal(await page.locator(".wallet-option").count(), 0);
    await click(c, "Check setup");
    await page.getByText("Simulated code matches").waitFor();
    assert.equal(await page.evaluate(() => window.unselectedCalls), 0);
    assert.equal(c.writes, 0);
    await page.locator("header .wallet").click();
    await page.locator(".account-dialog code").waitFor();
    assert.equal(
      await page.locator(".account-dialog code").textContent(),
      users[0].address,
    );
    await page.keyboard.press("Escape");
    await page.locator(".account-dialog").waitFor({ state: "hidden" });
    await page.getByText("Refresh estimate").waitFor();
    await page.locator("header .wallet").click();
    await page.getByRole("button", { name: "Disconnect", exact: true }).click();
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Connect wallet" })
      .waitFor();
    assert.equal(await page.locator(".deploy-quote").count(), 0);
  });
  it("preserves public records across tabs and hides private results when returning", async () => {
    const c = await client(0);
    const url = await deploy(c, true);
    await c.page.locator(".round-clock").waitFor();
    await bid(c, 1800);
    await click(c, "Settle round");
    await click(c, "Claim allocation");
    await receipt(c, "1,200", "600");
    await c.page
      .getByRole("button", { name: "Why privacy?", exact: true })
      .click();
    await c.page.getByRole("button", { name: "Testnet", exact: true }).click();
    await c.page
      .locator(".bid .primary")
      .filter({ hasText: "Decrypt my receipt" })
      .waitFor();
    assert.equal(c.page.url(), url);
    assert.equal(await c.page.locator(".results").count(), 0);
    assert.equal(await c.page.locator(".tx-list .tx-row").count(), 4);
    assert.equal(c.decryptions, 1);
    assert.equal(c.writes, 4);
  });
  it("keeps an interrupted deployment in memory when storage is blocked and checks the bidding deadline", async () => {
    const c = await client(0);
    const { page } = c;
    await page.evaluate(() =>
      Object.defineProperty(window, "sessionStorage", {
        get() {
          throw Error("Unavailable");
        },
      }),
    );
    await click(c, "Check setup");
    await page.getByText("Simulated code matches").waitFor();
    c.receiptOffline = true;
    await click(c, "Deploy guided round");
    await page.getByText(/Confirmation unavailable/).waitFor();
    await page.locator(".storage-warning").waitFor();
    const link = await page.locator(".bid .hash").getAttribute("href");
    await page.evaluate(() => window.changeNetwork());
    await page.locator(".resume-state .review-issue").waitFor();
    assert.equal(
      await page.locator(".saved-list a").getAttribute("href"),
      link,
    );
    const before = c.requests;
    await network.provider.send("evm_increaseTime", [601]);
    await network.provider.send("evm_mine");
    await page.locator(".check-saved").click();
    await page
      .locator(".resume-guide")
      .filter({ hasText: "Bidding has ended" })
      .waitFor();
    assert.equal(c.requests, before);
    c.receiptOffline = false;
    await click(c, "Connect & check");
    await page.getByText(/You did not bid/).waitFor();
    assert.equal(c.writes, 1);
  });
  it("rejects saved references that combine two wallets from the same round", async () => {
    const a = await client(0);
    const url = await deploy(a, true);
    const b = await client(1, url);
    await bid(b, 1800);
    const { hash, action } = JSON.parse(await journal(b)).transactions[0];
    const { page } = a;
    await page.evaluate(
      (row) => {
        const key = "blindlaunch.97.links.v1";
        const stash = JSON.parse(sessionStorage.getItem(key));
        stash.links.push(row);
        sessionStorage.setItem(key, JSON.stringify(stash));
      },
      { hash, action },
    );
    await page.reload();
    const before = a.requests;
    await page.locator(".check-saved").click();
    await page
      .locator(".review-issue")
      .filter({ hasText: "one account" })
      .waitFor();
    assert.equal(await page.locator(".tx-list,.resume-guide").count(), 0);
    assert.equal(a.requests, before);
    assert.equal(a.writes, 1);
  });
  it("keeps a pending bid after wallet events and checks it publicly before reconnecting", async () => {
    const c = await client(0);
    const { page } = c;
    await deploy(c, true);
    c.receiptOffline = true;
    await page.locator("#amount").fill("1659");
    await click(c, "Encrypt & submit");
    await page.getByText(/Confirmation unavailable/).waitFor();
    const requests = c.requests;
    const stash = () =>
      page.evaluate(() =>
        JSON.parse(sessionStorage.getItem("blindlaunch.97.links.v1")),
      );
    const expected = await stash();
    assert.deepEqual(
      expected.links.map((row) => row.action),
      ["deploy", "join"],
    );
    c.index = 1;
    await page.evaluate(() => {
      window.changeAccount();
      window.changeNetwork();
    });
    await page.locator(".resume-state").waitFor();
    assert.deepEqual(await stash(), expected);
    assert.equal(await page.locator(".tx-row,#amount,.results").count(), 0);
    await page.reload();
    await page.locator(".saved-list").waitFor();
    assert.equal(await page.locator(".saved-list li").count(), 2);
    await page.locator(".check-saved").click();
    await page
      .locator(".resume-guide")
      .filter({ hasText: "All seats are filled" })
      .waitFor();
    assert.equal(await page.locator(".tx-row").count(), 2);
    assert.equal(
      await page.locator(".resume-meta a").last().getAttribute("title"),
      users[0].address,
    );
    assert.equal(
      await page
        .locator(".recovery")
        .innerText()
        .then((v) => v.includes("1,659")),
      false,
    );
    assert.deepEqual(
      JSON.parse(await journal(c)).transactions.map(({ action, hash }) => ({
        action,
        hash,
      })),
      expected.links,
    );
    await page.locator(".saved-activity .inspect-saved").click();
    await page.locator(".watch-result").waitFor();
    assert.equal(c.requests, requests);
    assert.equal(c.writes, 2);
    c.receiptOffline = false;
    await click(c, "Connect & check");
    await page.getByText(/another account/).waitFor();
    assert.deepEqual(await stash(), expected);
    c.index = 0;
    await click(c, "Connect & check");
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Settle round" })
      .waitFor();
    assert.equal(c.writes, 2);
    assert.equal(c.decryptions, 0);
  });

  it("keeps a missing receipt unverified, supports cancelling the read, and checks the new snapshot", async () => {
    const c = await client(0);
    const { page } = c;
    await deploy(c, true);
    await page.reload();
    await page.locator(".resume-state").waitFor();
    const before = c.requests;
    let delayed = true;
    let release;
    const delay = new Promise((resolve) => {
      release = resolve;
    });
    let missing = true;
    await page.route("https://*.bnbchain.org/**", async (route) => {
      const { id, method } = route.request().postDataJSON();
      if (method !== "eth_getTransactionReceipt") return route.fallback();
      if (delayed) await delay;
      if (missing)
        return route.fulfill({ json: { jsonrpc: "2.0", id, result: null } });
      return route.fallback();
    });
    const button = page.locator(".check-saved");
    const started = page.waitForRequest(
      (r) =>
        r.method() === "POST" &&
        r.postDataJSON().method === "eth_getTransactionReceipt",
    );
    await button.click();
    await started;
    await button.filter({ hasText: "Cancel" }).click();
    delayed = false;
    release();
    await button.filter({ hasText: "Check without wallet" }).click();
    await page.locator(".review-issue").waitFor();
    assert.equal(await page.locator(".tx-list,.resume-guide").count(), 0);
    missing = false;
    await button.click();
    await page.locator(".resume-guide").waitFor();
    assert.equal(await page.locator(".tx-row").count(), 1);
    missing = true;
    await button.click();
    await page.locator(".review-issue").waitFor();
    assert.equal(await page.locator(".tx-list,.resume-guide").count(), 0);
    assert.equal(c.requests, before);
    assert.equal(c.writes, 1);
  });

  it("does not return to bidding when the node falls behind a confirmed transaction", async () => {
    const c = await client(0);
    const { page } = c;
    await deploy(c, true);
    await bid(c, 1800);
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Settle round" })
      .waitFor();
    const log = JSON.parse(await journal(c));
    c.earlierBlock = ethers.toQuantity(log.transactions[0].block);
    await page.locator(".block-status button").click();
    await page.getByText(/node has not caught up/).waitFor();
    assert.equal(await page.locator("#amount").count(), 0);
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Refresh round" })
      .waitFor();
    c.earlierBlock = undefined;
    await click(c, "Refresh round");
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Settle round" })
      .waitFor();
    assert.equal(c.writes, 2);
  });
  it("recovers a deployment receipt without submitting a second transaction", async () => {
    const c = await client(0);
    await click(c, "Check setup");
    await c.page.getByText("Simulated code matches").waitFor();
    c.receiptOffline = true;
    await click(c, "Deploy guided round");
    await c.page.getByText(/Confirmation unavailable/).waitFor();
    assert.equal(c.writes, 1);
    assert.ok(await c.page.locator(".round-kind button").first().isDisabled());
    c.receiptOffline = false;
    await click(c, "Check transaction");
    await c.page.locator("#amount").waitFor();
    assert.equal(await c.page.locator(".tx-list .tx-row").count(), 1);
    assert.equal(c.writes, 1);
  });
  it("preserves an unconfirmed bid while checking its receipt across views", async () => {
    const c = await client(0);
    await deploy(c, true);
    await c.page.locator("#amount").fill("1659");
    c.receiptOffline = true;
    await click(c, "Encrypt & submit");
    await c.page.getByText(/Confirmation unavailable/).waitFor();
    assert.equal(await c.page.locator("#amount").count(), 0);
    assert.equal(c.writes, 2);
    await c.page
      .getByRole("button", { name: "Why privacy?", exact: true })
      .click();
    await c.page.getByRole("button", { name: "Testnet", exact: true }).click();
    await c.page.getByText("Awaiting confirmation", { exact: true }).waitFor();
    c.receiptOffline = false;
    await click(c, "Check transaction");
    await c.page
      .locator(".bid .primary")
      .filter({ hasText: "Settle round" })
      .waitFor();
    assert.equal(await c.page.locator(".tx-list .tx-row").count(), 2);
    assert.equal(c.writes, 2);
  });
  it("opens an existing invitation after connecting without deploying or signing", async () => {
    const a = await client(0);
    const link = await deploy(a, true);
    const c = await client(1);
    await c.page.locator(".watch form input").fill(link);
    await c.page.locator(".watch form button").click();
    await c.page.locator("#amount").waitFor();
    assert.equal(c.page.url(), link);
    assert.equal(c.writes, 0);
    assert.equal(c.decryptions, 0);
  });
  const exported = require("../docs/guided-report.json");
  const guidedFile = (data) => ({
    name: "sample.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  const savedBlock = "0x" + exported.block.toString(16);
  async function sampleNode(page, handle) {
    const log = [];
    const probe = require("../artifacts/contracts/test/GuidedCallProbe.sol/GuidedCallProbe.json");
    await page.route("https://*.bnbchain.org/**", async (route) => {
      const { method, params, id } = route.request().postDataJSON();
      log.push([method, params[method === "eth_call" ? 1 : 0]]);
      const latest = params[0] === "latest" || params[0] === "0x42";
      const data = {
        eth_chainId: "0x61",
        eth_getBlockByNumber: latest
          ? { number: "0x42", hash: "0x" + "ab".repeat(32) }
          : { number: savedBlock, hash: exported.blockHash },
        eth_call: probe.deployedBytecode,
      };
      assert.ok(Object.hasOwn(data, method));
      if (method === "eth_call") {
        assert.ok(params[0].data.startsWith(probe.bytecode));
        assert.equal(params[0].value, "0x0");
      }
      const reply = await handle?.(method, params);
      await route.fulfill({
        json: { id, jsonrpc: "2.0", ...(reply ?? { result: data[method] }) },
      });
    });
    return log;
  }
  it("keeps diagnostics out of the bid flow until the visitor opens them", async () => {
    const c = await client(0, origin + "/", true, "none");
    const { page } = c;
    await page.setViewportSize({ width: 320, height: 700 });
    await page.locator(".instant").waitFor();
    const visible = () => page.locator("body").innerText();
    assert.doesNotMatch(
      await visible(),
      /Hackathon|Zama track|Verify FHE|Access & gas|0xA7D2|0x03F4/,
    );
    assert.match(await visible(), /Local simulation/);
    assert.match(await visible(), /Bidder 1/);
    assert.equal(await page.locator("header .wallet").count(), 0);
    const tools = page.locator("footer .check-menu");
    await tools.locator("summary").press("Enter");
    assert.equal(await tools.locator("a:visible,button:visible").count(), 4);
    assert.equal(
      await tools.locator(".review-link").getAttribute("href"),
      "?view=transactions",
    );
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: /Why privacy|Compare/ })
      .first()
      .click();
    await page.locator(".take-b").click();
    assert.equal(await page.locator(".pair-run").count(), 0);
    assert.ok(await page.locator(".check-now").isVisible());
    await page.getByRole("button", { name: "Testnet", exact: true }).click();
    await page.locator(".setup-panel").waitFor();
    assert.ok(await page.locator("header .wallet").isVisible());
    assert.doesNotMatch(
      await visible(),
      /Browser encryption check|Open a saved report|Input hash|Access & gas/,
    );
    assert.ok(await page.locator(".watch form").isVisible());
    await page.locator(".guided-tools > summary").click();
    assert.ok(await page.locator(".guided-check button").isVisible());
    await page.locator(".lang").click();
    assert.match(await visible(), /开始测试网演练/);
    assert.equal(c.requests + c.seals + c.writes + c.decryptions, 0);
  });
  it("follows a testnet fragment in the same tab without connecting or losing the local bid", async () => {
    const c = await client(0, origin + "/", true, "okx");
    const { page } = c;
    const link = page.locator(".home-rehearsal");
    assert.equal(await link.getAttribute("href"), "?view=rehearsal");
    assert.equal(await link.getAttribute("target"), "_blank");
    const amount = page.locator(".amount input");
    await amount.fill("1777");
    await page.evaluate(() => (location.hash = "#testnet"));
    await page.locator(".optional-check > summary").waitFor();
    await page.goBack();
    await page.locator(".instant").waitFor();
    await page.locator(".check-menu summary").click();
    await link.waitFor();
    assert.equal(await amount.inputValue(), "1777");
    assert.equal(c.requests + c.seals + c.writes + c.decryptions, 0);
  });
  it("uses a fresh disposable bidder for each browser check, even with an injected wallet", async () => {
    const c = await client(0, origin + "/#testnet", true, "okx");
    const { page } = c;
    const proofs = [],
      txs = [];
    const log = await sampleNode(page, (method, params) => {
      if (method === "eth_call") txs.push(params[0]);
    });
    await page.exposeFunction("probeSeal", (value, scope) => {
      proofs.push({ value, scope });
      return {
        encryptedValues: ["0x" + "12".repeat(32)],
        inputProof: "0x9876",
      };
    });
    await page.locator(".optional-check > summary").click();
    const button = page.locator(".bt-action");
    await button.waitFor();
    await page.locator(".split-choices button").first().click();
    assert.equal(log.length + proofs.length, 0);
    for (const index of [0, 1]) {
      await button.click();
      await page.locator(".bt-result").waitFor();
      assert.equal(proofs.length, index + 1);
      assert.equal(txs.length, index + 1);
      const { from, data } = txs[index];
      const bidder = ethers.getCreateAddress({ from, nonce: 0 });
      const sale = ethers.getCreateAddress({ from: bidder, nonce: 1 });
      assert.deepEqual(proofs[index], {
        value: 1800,
        scope: { contractAddress: sale, userAddress: bidder, signer: bidder },
      });
      assert.ok(data.includes("12".repeat(32)));
      assert.equal(
        await page.locator(".bt-result code").textContent(),
        ethers.keccak256(ethers.concat([from, data])),
      );
      assert.equal(await page.locator(".bt-done").count(), 3);
      assert.equal(
        await page.locator(".bt-result > a[target]").getAttribute("href"),
        "https://testnet.bscscan.com/block/66",
      );
      assert.equal(
        await page.locator(".bt-result small a").getAttribute("href"),
        "?view=rehearsal",
      );
    }
    assert.notEqual(txs[0].from, txs[1].from);
    await page.locator(".bt-continue").click();
    await page.locator(".setup-panel:focus").waitFor();
    assert.equal(c.requests + c.writes + c.seals + c.decryptions, 0);
    assert.equal(
      await page.locator(".deploy-quote,.guided-result,.tx-list").count(),
      0,
    );
    assert.equal(await page.evaluate(() => sessionStorage.length), 0);
  });
  it("clears fresh proof errors on retry and separates file results from built-in share links", async () => {
    const c = await client(0, origin + "/?view=rehearsal", true, "okx");
    const { page } = c;
    await page.setViewportSize({ width: 320, height: 740 });
    let mode = "network";
    const log = await sampleNode(page, (method) => {
      if (method === "eth_chainId" && mode === "network")
        return { result: "0x38" };
      if (method === "eth_call" && mode === "runtime")
        return { result: "0x01" };
    });
    await page.exposeFunction("probeSeal", () => ({
      encryptedValues: ["0x" + "23".repeat(32)],
      inputProof: mode === "proof" ? "0xabc" : "0x1234",
    }));
    const run = page.locator(".gr-encrypt");
    for (mode of ["network", "proof", "runtime", "ok"]) {
      await run.click();
      if (mode === "ok") break;
      const failed = page.locator(".gr-try [role=alert]");
      await failed.waitFor();
      assert.match(
        await failed.innerText(),
        mode === "network"
          ? /confirm BSC/
          : mode === "proof"
            ? /No fresh proof/
            : /simulation did not pass/,
      );
      if (mode !== "runtime")
        assert.equal(log.filter(([m]) => m === "eth_call").length, 0);
      assert.equal(
        await page.locator(".gr-ok,.gr-granted,.bt-download").count(),
        0,
      );
    }
    await page.locator(".gr-file").waitFor();
    await page.locator(".gr-file summary").click();
    assert.equal(
      await page.locator(".gr-share,.bt-error,.gr-try [role=alert]").count(),
      0,
    );
    assert.equal(await page.locator(".gr-granted").count(), 8);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.equal(c.requests + c.writes + c.decryptions, 0);
  });
  it("encrypts each selected preset and replays its file without a wallet, plaintext amount or URL payload", async () => {
    const c = await client(0, origin + "/?view=rehearsal", true, "okx");
    const { page } = c;
    const values = [],
      calls = [];
    const log = await sampleNode(page, (method, params) => {
      if (method === "eth_call") calls.push(params[0]);
    });
    await page.exposeFunction("probeSeal", (value) => {
      values.push(value);
      return {
        encryptedValues: ["0x" + "32".repeat(32)],
        inputProof: "0x1234",
      };
    });
    for (const [idx, value] of [900, 1800, 3000].entries()) {
      await page.locator(".gr-options button").nth(idx).click();
      assert.equal(
        await page.locator(".gr-ok,.gr-granted,.bt-download").count(),
        0,
      );
      await page.locator(".gr-encrypt").click();
      await page.locator(".gr-file").waitFor();
      assert.equal(values.at(-1), value);
      assert.equal(await page.locator(".gr-private").count(), 8);
      assert.equal(await page.locator(".gr-granted").count(), 8);
      assert.equal(await page.locator(".gr-share").count(), 0);
    }
    const saved = JSON.parse(
      decodeURIComponent(
        (await page.locator(".bt-download").getAttribute("href")).split(",")[1],
      ),
    );
    await page.locator(".gr-options button").last().click();
    assert.equal(await page.locator(".gr-granted").count(), 8);
    assert.equal(
      saved.inputHash,
      ethers.keccak256(ethers.concat([calls[2].from, calls[2].data])),
    );
    const picker = page.locator(".gr-try input[type=file]");
    log.length = 0;
    await picker.setInputFiles(guidedFile(saved));
    await page.locator(".gr-import").waitFor();
    assert.equal(
      await page
        .locator(
          ".gr-ok,.gr-calc,.gr-granted,.gr-share,.gr-encrypt,.bt-download",
        )
        .count(),
      0,
    );
    assert.equal(page.url(), origin + "/?view=rehearsal");
    assert.equal(
      await page.locator(".gr-import code").textContent(),
      saved.inputHash,
    );
    assert.equal(log.length, 0);
    await page.locator(".gr-try .primary").click();
    assert.match(
      await page.locator(".gr-ok").innerText(),
      /Original block matched/,
    );
    assert.deepEqual(calls[3], calls[2]);
    assert.deepEqual(
      log.slice(1).map((item) => item[1]),
      ["0x42", "0x42", "0x42"],
    );
    assert.equal(await page.locator(".gr-share,.gr-calc").count(), 0);
    assert.deepEqual(values, [900, 1800, 3000]);
    log.length = 0;
    await picker.setInputFiles(guidedFile({ ...saved, proof: "0xabcd" }));
    await page.locator(".gr-try [role=alert]").waitFor();
    assert.equal(
      await page.locator(".gr-ok,.gr-granted,.gr-pin,.bt-download").count(),
      0,
    );
    assert.equal(log.length, 0);
    assert.equal(c.requests + c.writes + c.seals + c.decryptions, 0);
  });
  it("drops a late browser proof when another preset is selected and preserves the fast run", async () => {
    const c = await client(0, origin + "/?view=rehearsal", true, "okx");
    const { page } = c;
    const gate = Promise.withResolvers(),
      started = Promise.withResolvers();
    const log = await sampleNode(page);
    await page.exposeFunction("probeSeal", async () => {
      started.resolve();
      await gate.promise;
      return {
        encryptedValues: ["0x" + "32".repeat(32)],
        inputProof: "0x1234",
      };
    });
    await page.locator(".gr-encrypt").click();
    await started.promise;
    await page.locator(".gr-options button").first().click();
    await page.locator(".gr-try .primary").click();
    await page.locator(".gr-share").waitFor();
    gate.resolve();
    await page.locator(".gr-share button").click();
    assert.match(
      await page.locator(".gr-share input").inputValue(),
      /#sample1\/97\/900\//,
    );
    assert.equal(log.filter(([m]) => m === "eth_call").length, 1);
    assert.equal(
      await page.locator(".gr-file,.gr-progress,.bt-download").count(),
      0,
    );
    assert.equal(c.requests + c.writes + c.seals + c.decryptions, 0);
  });
  it("drops a delayed encryption result after cancellation or leaving setup", async () => {
    const c = await client(0, origin + "/#testnet", true, "okx");
    const { page } = c;
    let started = Promise.withResolvers();
    const gate = Promise.withResolvers();
    const log = await sampleNode(page);
    await page.exposeFunction("probeSeal", async () => {
      started.resolve();
      await gate.promise;
      return {
        encryptedValues: ["0x" + "32".repeat(32)],
        inputProof: "0x1234",
      };
    });
    await page.locator(".optional-check > summary").click();
    const run = page.locator(".bt-action");
    await run.click();
    await started.promise;
    await run.click();
    await page
      .locator(".browser-test")
      .filter({ hasText: "Check stopped" })
      .waitFor();
    started = Promise.withResolvers();
    await run.click();
    await started.promise;
    await page.evaluate(() => (location.hash = "#simulation"));
    await page.locator(".instant").waitFor();
    gate.resolve();
    await page.evaluate(() => (location.hash = "#testnet"));
    await page.locator(".optional-check > summary").click();
    await run.waitFor();
    assert.equal(await page.locator(".bt-result,.bt-steps").count(), 0);
    assert.deepEqual(
      log.map(([m]) => m),
      ["eth_chainId", "eth_chainId"],
    );
    assert.equal(c.requests + c.writes + c.decryptions, 0);
  });
  it("opens a saved rehearsal on a phone, checks the same block and shares only references", async () => {
    const { guidedLink } = await import("../src/guidedUrl.mts");
    const c = await client(0, origin + "/?view=rehearsal", true, "okx");
    const { page } = c;
    await page.setViewportSize({ width: 320, height: 650 });
    const log = await sampleNode(page);
    await page.locator(".gr-options button").first().click();
    const picker = page.locator(".gr-try input[type=file]");
    await picker.setInputFiles(guidedFile(exported));
    await page.locator(".gr-pin").waitFor();
    assert.equal(
      await page.locator(".gr-ok,.gr-share,.gr-granted,.wallet").count(),
      0,
    );
    assert.equal(log.length, 0);
    await page.locator(".gr-try .primary").click();
    await page.locator(".gr-ok").waitFor();
    assert.match(
      await page.locator(".gr-ok").innerText(),
      /Original block matched/,
    );
    assert.deepEqual(log, [
      ["eth_chainId", undefined],
      ["eth_getBlockByNumber", savedBlock],
      ["eth_call", savedBlock],
      ["eth_getBlockByNumber", savedBlock],
    ]);
    assert.equal(await page.locator(".gr-private").count(), 8);
    assert.equal(await page.locator(".gr-granted").count(), 8);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.ok(
      await page
        .locator(".gr-heading")
        .evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
    );
    const href = await page.locator(".gr-share a").getAttribute("href");
    assert.deepEqual(
      JSON.parse(decodeURIComponent(href.split(",")[1])),
      exported,
    );
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", { value: undefined }),
    );
    await page.locator(".gr-share button").click();
    const share = await page.locator(".gr-share input").inputValue();
    assert.equal(share, new URL(guidedLink(exported), origin).href);
    await picker.setInputFiles(guidedFile({ ...exported, sampleBid: 3000 }));
    await page.locator(".gr-try [role=alert]").waitFor();
    assert.equal(
      await page.locator(".gr-pin,.gr-ok,.gr-granted,.gr-share").count(),
      0,
    );
    assert.equal(log.length, 4);
    assert.equal(c.requests + c.writes + c.decryptions, 0);
  });
  it("offers the right offline viewer for a guided file in the transaction reviewer", async () => {
    const { guidedLink } = await import("../src/guidedUrl.mts");
    const c = await client(0, origin + "/?view=transactions", true, "okx");
    const { page } = c;
    const log = await sampleNode(page);
    const picker = page.locator(".tx-empty input[type=file]");
    await picker.setInputFiles(guidedFile(exported));
    assert.equal(
      await page.locator(".tx-problem a").getAttribute("href"),
      guidedLink(exported),
    );
    assert.equal(await page.locator(".tx-summary,.tx-good").count(), 0);
    await picker.setInputFiles(guidedFile({ ...exported, block: 0 }));
    await page.locator(".tx-problem a").waitFor({ state: "detached" });
    await page.locator(".tx-problem").waitFor();
    assert.equal(log.length + c.requests + c.writes + c.decryptions, 0);
  });
  it("keeps a pruned original unverified until a separate latest run is requested", async () => {
    const { guidedLink } = await import("../src/guidedUrl.mts");
    const c = await client(0, origin + guidedLink(exported), true, "okx");
    const { page } = c;
    const log = await sampleNode(page, (method, params) => {
      if (method === "eth_call" && params[1] === savedBlock)
        return { error: { code: -32000, message: "missing trie node" } };
    });
    await page.locator(".gr-pin").waitFor();
    assert.equal(await page.locator(".gr-ok,.gr-share").count(), 0);
    assert.equal(log.length, 0);
    await page.locator(".gr-try .primary").click();
    assert.match(
      await page.locator(".gr-try [role=alert]").innerText(),
      /original state/,
    );
    assert.ok(log.every(([, tag]) => !tag || tag === savedBlock));
    assert.equal(await page.locator(".gr-ok,.gr-granted,.gr-share").count(), 0);
    const fresh = page.locator(".gr-try .primary");
    assert.match(await fresh.innerText(), /Run at latest block/);
    await fresh.click();
    assert.match(await page.locator(".gr-ok").innerText(), /New run/);
    assert.match(
      await page.locator(".gr-confirmed").innerText(),
      /does not verify/,
    );
    assert.equal(
      await page.locator(".gr-confirmed .gr-block").innerText(),
      "#66",
    );
    assert.equal(
      await page.locator(".gr-pin .gr-block").innerText(),
      "#" + exported.block,
    );
    await page.locator(".gr-alternatives button").last().click();
    assert.equal(await page.locator(".gr-ok,.gr-share,.gr-pin").count(), 0);
    assert.equal(page.url(), origin + "/?view=rehearsal");
    assert.equal(c.requests + c.writes + c.decryptions, 0);
  });
  it("discards a delayed guided result when cancelled or navigated to a malformed link", async () => {
    const { guidedLink } = await import("../src/guidedUrl.mts");
    const c = await client(0, origin + guidedLink(exported), true, "okx");
    const { page } = c;
    let seen = Promise.withResolvers();
    const gate = Promise.withResolvers();
    await sampleNode(page, async (method) => {
      if (method === "eth_call") {
        seen.resolve();
        await gate.promise;
      }
    });
    const run = page.locator(".gr-try .primary");
    await run.click();
    await seen.promise;
    await run.click();
    assert.equal(await page.locator(".gr-ok,.gr-share").count(), 0);
    seen = Promise.withResolvers();
    await run.click();
    await seen.promise;
    await page.evaluate(() => (location.hash = "#sample1/97/bad"));
    await page.locator(".gr-try [role=alert]").waitFor();
    gate.resolve();
    await page.locator(".lang").click();
    assert.equal(
      await page.locator(".gr-ok,.gr-share,.gr-pin,.gr-granted").count(),
      0,
    );
    assert.equal(c.requests + c.writes + c.decryptions, 0);
  });
  it("rehearses the selected guided example without the wallet and clears stale results", async () => {
    const c = await client(0, origin + "/#testnet", true, "okx");
    const { page } = c;
    await page.setViewportSize({ width: 320, height: 720 });
    const probe = require("../artifacts/contracts/test/GuidedCallProbe.sol/GuidedCallProbe.json");
    const samples = require("../fixtures/guided.json");
    const panel = page.locator(".guided-check");
    const run = panel.locator("button");
    const result = panel.locator(".guided-result");
    const choices = page.locator(".split-choices button");
    const calls = [];
    let wrongRuntime = false;
    let pause = false;
    let waiting = Promise.withResolvers();
    const gate = Promise.withResolvers();
    await page.route("https://*.bnbchain.org/**", async (route) => {
      const { id, method, params } = route.request().postDataJSON();
      const data = {
        eth_chainId: "0x61",
        eth_getBlockByNumber: { number: "0x42", hash: "0x" + "ab".repeat(32) },
        eth_call: wrongRuntime ? "0x00" : probe.deployedBytecode,
      };
      assert.ok(Object.hasOwn(data, method));
      if (method === "eth_call") {
        assert.equal(params[1], "0x42");
        assert.equal(params[0].value, "0x0");
        calls.push(
          ethers.keccak256(ethers.concat([params[0].from, params[0].data])),
        );
        if (pause) {
          waiting.resolve();
          await gate.promise;
        }
      }
      await route.fulfill({
        json: { id, jsonrpc: "2.0", result: data[method] },
      });
    });
    await page.locator(".jump-to-trial").click();
    assert.ok(
      await choices.nth(1).evaluate((el) => el === document.activeElement),
    );
    await choices.first().click();
    assert.equal(calls.length, 0);
    await run.click();
    await result.waitFor();
    assert.deepEqual(calls, [samples[0].inputHash]);
    await result.locator("summary").click();
    assert.match(await result.innerText(), /Public decryption/);
    const href = await result.locator("[download]").getAttribute("href");
    const report = JSON.parse(decodeURIComponent(href.split(",")[1]));
    assert.equal(report.sampleBid, 900);
    const { guidedLink } = await import("../src/guidedUrl.mts");
    assert.equal(
      await panel.locator(".guided-open").getAttribute("href"),
      guidedLink(report),
    );
    assert.equal(report.inputHash, calls[0]);
    assert.equal(report.checkedAccess.fields.length, 4);
    assert.equal(report.checkedAccess.publicDecryption, false);
    assert.equal(report.block, 66);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await choices.last().click();
    assert.equal(await result.count(), 0);
    wrongRuntime = true;
    await run.click();
    await panel.locator(".guided-error").waitFor();
    assert.equal(await result.count(), 0);
    wrongRuntime = false;
    pause = true;
    await run.click();
    await waiting.promise;
    await run.click();
    assert.match(await run.innerText(), /Rehearse on testnet/);
    assert.equal(await panel.locator("[download]").count(), 0);
    waiting = Promise.withResolvers();
    await run.click();
    await waiting.promise;
    await choices.nth(1).click();
    pause = false;
    await run.click();
    await result.waitFor();
    gate.resolve();
    assert.deepEqual(
      calls,
      [0, 2, 2, 2, 1].map((i) => samples[i].inputHash),
    );
    assert.match(
      await result.locator("[download]").getAttribute("download"),
      /1800-66/,
    );
    await page.getByRole("button", { name: /Three wallets/ }).click();
    assert.equal(await panel.count(), 0);
    assert.equal(c.requests, 0);
    assert.equal(c.writes, 0);
    assert.equal(c.decryptions, 0);
  });
  it("keeps sample changes offline, accepts same-site invitations and rejects unrelated links", async () => {
    const c = await client(0, origin + "/#testnet", true);
    const page = c.page;
    await page.locator(".split-choices button").first().click();
    assert.match(await page.locator(".split-values").innerText(), /900 NOVA/);
    await page.locator(".split-choices button").last().click();
    assert.match(
      await page.locator(".split-values").innerText(),
      /1,800 credits/,
    );
    assert.equal(c.requests, 0);
    await page
      .locator(".watch form input")
      .fill("https://other.invalid/?sale=" + users[2].address);
    await page.locator(".watch form button").click();
    await page.locator(".watch [role=alert]").waitFor();
    assert.ok(page.url().endsWith("#testnet"));
    const a = await client(1);
    const link = await deploy(a, true);
    await page.locator(".watch form input").fill(link);
    await page.locator(".watch form button").click();
    await page.locator(".watch-result").waitFor();
    assert.equal(page.url(), link);
    assert.equal(c.requests, 0);
  });
  it("rechecks an interrupted deployment on reload without reconnecting silently or resending", async () => {
    const c = await client(0);
    const { page } = c;
    await click(c, "Check setup");
    await page.getByText("Simulated code matches").waitFor();
    c.receiptOffline = true;
    await click(c, "Deploy guided round");
    await page.getByText(/Confirmation unavailable/).waitFor();
    const key = "blindlaunch.97.links.v1";
    const stash = await page.evaluate(
      (k) => JSON.parse(sessionStorage.getItem(k)),
      key,
    );
    assert.deepEqual(Object.keys(stash).sort(), ["address", "links"]);
    assert.deepEqual(Object.keys(stash.links[0]).sort(), ["action", "hash"]);
    const before = c.requests;
    await page.reload();
    await page.locator(".resume-state").waitFor();
    assert.equal(c.requests, before);
    assert.equal(await page.locator(".round-kind,.tx-list").count(), 0);
    c.receiptOffline = false;
    c.index = 1;
    await click(c, "Connect & check");
    await page.getByText(/another account/).waitFor();
    assert.equal(await page.locator(".tx-row").count(), 0);
    assert.equal(c.writes, 1);
    c.index = 0;
    await click(c, "Connect & check");
    await page.locator("#amount").waitFor();
    assert.ok(page.url().endsWith("?sale=" + stash.address));
    assert.equal(await page.locator(".tx-row").count(), 1);
    assert.equal(c.writes, 1);
    await page.locator("header .wallet").click();
    await page.getByRole("button", { name: "Disconnect", exact: true }).click();
    await page.locator(".watch-result").waitFor();
    assert.equal(
      await page.evaluate((k) => sessionStorage.getItem(k), key),
      null,
    );
  });
  it("restores only public links, keeps receipts sealed and hides the guided invite before bidding", async () => {
    const c = await client(0);
    const { page } = c;
    await deploy(c, true);
    assert.equal(await page.locator(".copy-round").count(), 0);
    await bid(c, 1657);
    await page.locator(".copy-round").waitFor();
    await click(c, "Settle round");
    await click(c, "Claim allocation");
    await receipt(c, "1,200", "457");
    const log = await journal(c);
    const stash = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("blindlaunch.97.links.v1")),
    );
    assert.deepEqual(stash, {
      address: JSON.parse(log).address,
      links: JSON.parse(log).transactions.map(({ hash, action }) => ({
        hash,
        action,
      })),
    });
    await page.reload();
    await page.locator(".resume-state").waitFor();
    const beforeReview = c.requests;
    await page.locator(".check-saved").click();
    await page
      .locator(".resume-guide")
      .filter({ hasText: "Claim confirmed" })
      .waitFor();
    assert.equal(c.requests, beforeReview);
    assert.equal(await journal(c), log);
    assert.equal(await page.locator(".results").count(), 0);
    assert.equal(c.decryptions, 1);
    for (const width of [320, 390, 820, 1366]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    await click(c, "Connect & check");
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Decrypt my receipt" })
      .waitFor();
    assert.equal(await page.locator(".results").count(), 0);
    assert.equal(await journal(c), log);
    assert.equal(c.decryptions, 1);
    assert.equal(c.writes, 4);
    await page.clock.install();
    await receipt(c, "1,200", "457");
    await page.clock.fastForward(61000);
    await page.locator(".results").waitFor({ state: "hidden" });
    assert.equal(c.decryptions, 2);
  });
  it("rejects a changed transaction reference and handles unavailable tab storage", async () => {
    const c = await client(0);
    const { page } = c;
    await deploy(c, false);
    await page.locator(".copy-round").waitFor();
    await page.evaluate(() => {
      const key = "blindlaunch.97.links.v1";
      const data = JSON.parse(sessionStorage.getItem(key));
      data.links[0].action = "claim";
      sessionStorage.setItem(key, JSON.stringify(data));
    });
    await page.reload();
    await page.locator(".resume-state").waitFor();
    await page.locator(".check-saved").click();
    await page.locator(".review-issue").waitFor();
    assert.equal(await page.locator(".tx-list,.resume-guide").count(), 0);
    await click(c, "Connect & check");
    await page.locator(".recovery [role=alert]").waitFor();
    assert.equal(await page.locator(".tx-row").count(), 0);
    assert.equal(c.writes, 1);
    page.once("dialog", (d) => d.accept());
    await page.locator(".discard").click();
    await page.locator(".recovery").waitFor({ state: "hidden" });
    await page.evaluate(() =>
      Object.defineProperty(window, "sessionStorage", {
        get() {
          throw Error("Storage blocked");
        },
      }),
    );
    await click(c, "Connect wallet");
    await bid(c, 1234);
    await page.getByText(/Storage unavailable/).waitFor();
    assert.equal(JSON.parse(await journal(c)).transactions.length, 1);
    assert.equal(c.writes, 2);
  });
  it("invitation: lets a wallet-free visitor try the demo and return to the same round", async () => {
    const owner = await client(0);
    const url = await deploy(owner, true);
    const c = await client(1, url, true, "late");
    const { page } = c;
    await page
      .locator(".invite-heading")
      .filter({ hasText: "One seat left" })
      .waitFor();
    assert.equal(await page.locator(".invite-seats .taken").count(), 2);
    await page.locator(".invite-time .round-clock").waitFor();
    assert.equal(
      await page
        .locator(".watch-result")
        .getByText(/Claims 0 \/ 0/)
        .count(),
      0,
    );
    for (const width of [320, 375, 390, 820, 1366]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    await click(c, "Connect wallet");
    await page.locator(".wallet-picker .try-demo").click();
    await page.locator(".instant").click();
    await page.locator(".reconciled").waitFor();
    await page
      .locator("header .wallet")
      .filter({ hasText: "Back to round" })
      .click();
    await page.locator(".watch-result").waitFor();
    assert.equal(page.url(), url);
    assert.equal(await page.locator(".results").count(), 0);
    await page.locator(".invite-actions .try-demo").click();
    await page.locator(".reconciled").waitFor();
    assert.equal(c.requests, 0);
    assert.equal(c.writes, 0);
  });
  it("invitation: follows other bidders, settlement and claims without a wallet", async () => {
    const owner = await client(0);
    const url = await deploy(owner, true);
    const c = await client(2, url, true);
    const { page } = c;
    const tick = () =>
      page.evaluate(() =>
        document.dispatchEvent(new Event("visibilitychange")),
      );
    await bid(owner, 1800);
    await tick();
    await page.locator('.invite-panel[data-phase="closed"]').waitFor();
    assert.equal(await page.locator(".invite-seats .taken").count(), 3);
    assert.equal(await page.locator(".round-clock").count(), 0);
    await click(owner, "Settle round");
    await owner.page
      .locator(".bid .primary")
      .filter({ hasText: "Claim allocation" })
      .waitFor();
    await tick();
    await page.locator('.invite-panel[data-phase="settled"]').waitFor();
    await page.locator(".watch-result").getByText("Claims 0 / 1").waitFor();
    await click(owner, "Claim allocation");
    await owner.page
      .locator(".bid .primary")
      .filter({ hasText: "Decrypt my receipt" })
      .waitFor();
    await tick();
    await page.getByText("All claims complete").waitFor();
    await page.locator(".watch-result").getByText("Claims 1 / 1").waitFor();
    assert.equal(c.requests, 0);
    assert.equal(c.decryptions, 0);
    assert.equal(await page.locator(".results").count(), 0);
  });
  it("invitation: only the observed block time can close a round, including a round with zero personal bids", async () => {
    const a = await client(0);
    const url = await deploy(a, true);
    const c = await client(1, url, true);
    const { page } = c;
    // Install before the observer starts. Jumping while a fetch is in flight
    // would advance the network timeout too. A different block proves the
    // scheduled refresh finished, unlike an enabled button from a prior render.
    await page.clock.install();
    await page.reload();
    const block = await ethers.provider.getBlockNumber();
    const observed = (n) =>
      page
        .locator(".invite-time")
        .getByText("Block #" + n, { exact: true })
        .waitFor();
    await observed(block);
    await network.provider.send("evm_mine");
    await page.clock.fastForward(610000);
    await observed(block + 1);
    await page.locator('.invite-panel[data-phase="open"]').waitFor();
    await network.provider.send("evm_increaseTime", [601]);
    await network.provider.send("evm_mine");
    await page.clock.fastForward(21000);
    await page.getByText("Bidding ended").waitFor();
    await a.page.locator(".block-status button").click();
    await click(a, "Settle round");
    await a.page
      .locator(".bid .primary")
      .filter({ hasText: "Round closed" })
      .waitFor();
    await page.locator(".watch form button").click();
    await page
      .locator(".invite-heading")
      .filter({ hasText: "No personal bids" })
      .waitFor();
    assert.match(
      await page.locator(".invite-actions .primary").innerText(),
      /Create a test round/,
    );
    assert.equal(c.requests, 0);
  });
  it("invitation: rejects stale public blocks and clears the previous result on edit or outage", async () => {
    const a = await client(0);
    const url = await deploy(a, false);
    const c = await client(1, url, true);
    const { page } = c;
    const old = await ethers.provider.getBlockNumber();
    await page.getByText("All three seats open").waitFor();
    await bid(a, 600);
    await page.locator(".watch form button").click();
    await page.getByText("Two seats left").waitFor();
    let mode = "stale";
    await page.route(/^https:\/\/bsc-testnet[^/]*\//, async (route) => {
      const { id, method, params } = route.request().postDataJSON();
      if (mode === "offline")
        return route.fulfill({ status: 503, body: "offline" });
      if (
        mode === "stale" &&
        method === "eth_getBlockByNumber" &&
        params[0] === "latest"
      ) {
        const result = await network.provider.send(method, [
          "0x" + old.toString(16),
          false,
        ]);
        return route.fulfill({ json: { id, jsonrpc: "2.0", result } });
      }
      return route.fallback();
    });
    await page.locator(".watch form button").click();
    await page.getByText(/older or conflicting/).waitFor();
    assert.ok(await page.locator("header .wallet").isDisabled());
    assert.equal(await page.locator(".invite-seats,.watch-result").count(), 0);
    mode = "offline";
    await click(c, "Retry check");
    await page.getByText(/Could not confirm this snapshot/).waitFor();
    mode = "ok";
    await click(c, "Retry check");
    await page.getByText("Two seats left").waitFor();
    await page
      .locator(".watch form input")
      .fill("https://other.invalid/?sale=" + users[2].address);
    await page.locator(".watch form button").click();
    await page.locator(".watch [role=alert]").waitFor();
    assert.ok(await page.locator("header .wallet").isDisabled());
    assert.equal(await page.locator(".invite-seats,.watch-result").count(), 0);
    await click(c, "Restore invitation");
    await page.getByText("Two seats left").waitFor();
    assert.equal(page.url(), url);
    assert.equal(c.requests, 0);
  });
  it("invitation: no test balance is needed for a sample and returning requires a fresh check", async () => {
    const c = await client(0);
    const { page } = c;
    c.lowBalance = true;
    await click(c, "Check setup");
    await page.locator(".fee-gap").waitFor();
    const before = c.requests;
    await page.locator(".setup-panel .try-demo").click();
    await page.locator(".instant").click();
    await page.locator(".reconciled").waitFor();
    await page.locator("header .wallet").click();
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Check setup" })
      .waitFor();
    assert.equal(await page.locator(".deploy-quote,.results").count(), 0);
    assert.equal(c.requests, before);
    assert.equal(c.writes, 0);
  });
  it("switches the observer between existing rounds without wallet access", async () => {
    const a = await client(0),
      b = await client(1);
    const urlA = await deploy(a, false);
    const urlB = await deploy(b, true);
    const c = await client(2, urlA, true);
    await c.page.locator(".watch form input").fill(urlB);
    await c.page.locator(".watch form button").click();
    await c.page.locator(".watch-result").waitFor();
    assert.equal(c.page.url(), urlB);
    assert.match(
      await c.page.locator(".watch-result").innerText(),
      /Public example/,
    );
    assert.equal(c.requests, 0);
  });
  it("requires a fresh read when the displayed snapshot goes offline", async () => {
    const c = await client(0);
    const { page } = c;
    await deploy(c, false);
    await page.locator("#amount").fill("1121");
    const before = c.blockReads;
    c.blockOffline = true;
    await page.locator(".block-status button").click();
    await page.getByText(/Last known block/).waitFor();
    assert.equal(await page.locator(".copy-round").count(), 0);
    assert.equal(c.writes, 1);
    c.blockOffline = false;
    await click(c, "Refresh round");
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Encrypt & submit" })
      .waitFor();
    assert.equal(await page.locator("#amount").inputValue(), "1121");
    assert.equal(c.blockReads, before + 2);
    assert.equal(c.writes, 1);

    // The network can recover while the user is still pressing Refresh.
    c.blockOffline = true;
    await page.locator(".block-status button").click();
    const primary = page.locator(".bid .primary");
    await primary.filter({ hasText: "Refresh round" }).waitFor();
    await primary.scrollIntoViewIfNeeded();
    const rect = await primary.boundingBox();
    const original = await primary.elementHandle();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    c.blockOffline = false;
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await primary.filter({ hasText: "Encrypt & submit" }).waitFor();
    assert.equal(
      await original.evaluate((button) => button.isConnected),
      false,
    );
    await page.mouse.up();
    assert.equal(await page.locator("#amount").inputValue(), "1121");
    assert.equal(c.writes, 1);
  });
  it("keeps another invitation independent from the previous round after reload", async () => {
    const a = await client(0),
      b = await client(1);
    const urlA = await deploy(a, false);
    const urlB = await deploy(b, true);
    await a.page.goto(urlB);
    await a.page.locator(".watch-result").waitFor();
    assert.equal(await a.page.locator(".resume-state").count(), 0);
    await a.page.goto(urlA);
    await a.page.locator(".resume-state").waitFor();
    await click(a, "Connect & check");
    await a.page.locator("#amount").waitFor();
    a.page.once("dialog", (dialog) => dialog.accept());
    await a.page.locator(".chainline .new").click();
    await a.page.locator(".round-kind").waitFor();
    assert.equal(
      await a.page.evaluate(() =>
        sessionStorage.getItem("blindlaunch.97.links.v1"),
      ),
      null,
    );
    assert.equal(a.writes, 1);
  });
  it("quotes all four steps without a wallet and catches a deployment-only balance without sharing wallet data", async () => {
    const { simulatedBlock } = await import("./budget-example.mjs");
    const c = await client(0, origin + "/#testnet", true, "okx");
    const { page } = c;
    await page.setViewportSize({ width: 320, height: 710 });
    const hash = "0x" + "66".repeat(32);
    const runs = [];
    let incomplete = false;
    await page.route("https://*.bnbchain.org/**", async (route) => {
      const { id, method, params } = route.request().postDataJSON();
      const block = simulatedBlock(hash);
      if (incomplete) block[0].calls[3].status = "0x0";
      const response = {
        eth_chainId: "0x61",
        eth_getBlockByNumber: { number: "0x42", hash },
        eth_gasPrice: "0x5f5e100",
        eth_simulateV1: block,
      }[method];
      assert.ok(response);
      if (method === "eth_simulateV1") runs.push(params);
      await route.fulfill({ json: { jsonrpc: "2.0", id, result: response } });
    });
    const button = page.locator(".public-fee");
    const budget = page.locator(".round-budget");
    await button.waitFor();
    assert.equal(runs.length, 0);
    await button.click();
    assert.equal(await budget.locator("b").innerText(), "0.0002657637 tBNB");
    await budget.locator("summary").click();
    assert.equal(await budget.locator("li").count(), 4);
    assert.match(await budget.locator("li").last().innerText(), /0.0000333615/);
    assert.equal(c.requests, 0);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    incomplete = true;
    await button.click();
    await page.locator(".fee-error").waitFor();
    assert.equal(await budget.count(), 0);
    incomplete = false;
    await click(c, "Connect wallet");
    c.price = "0x5f5e100";
    await click(c, "Check setup");
    const deploy = await page
      .locator(".deploy-quote > span b")
      .nth(1)
      .innerText();
    c.testBalance = ethers.toQuantity(ethers.parseEther(deploy.split(" ")[0]));
    await page.locator(".deploy-quote button").click();
    await page
      .locator(".deploy-quote")
      .getByText(deploy, { exact: true })
      .nth(1)
      .waitFor();
    const before = c.requests;
    await button.click();
    assert.match(
      await budget.locator(".budget-short").innerText(),
      /0.0001135667 tBNB/,
    );
    assert.deepEqual(runs.at(-1), runs[0]);
    assert.equal(c.requests, before);
    assert.equal(c.writes + c.seals + c.decryptions, 0);
    await page.evaluate(() => window.changeAccount());
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Connect wallet" })
      .waitFor();
    assert.equal(
      await page.locator(".budget-short,.round-budget,.deploy-quote").count(),
      0,
    );
  });
  it("estimates before OKX connects and still requires the selected account check", async () => {
    const c = await client(0, origin + "/#testnet", true, "okx");
    const { page } = c;
    const guided = (await import("../src/guidedBuild.mts")).default;
    const standard = (await import("../src/saleBuild.mts")).default;
    const button = page.locator(".public-fee");
    const fee = page.locator(".fee-result");
    let broken = false;
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    let delayed = false;
    const attempts = [];
    await page.route("https://*.bnbchain.org/**", async (route) => {
      const { method, params, id } = route.request().postDataJSON();
      if (method === "eth_simulateV1") {
        return route.fulfill({
          json: {
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: "Method not supported" },
          },
        });
      }
      if (method === "eth_estimateGas" || method === "eth_call") {
        assert.deepEqual(Object.keys(params[0]).sort(), ["data", "value"]);
        assert.equal(params[0].value, "0x0");
        assert.equal(params[1], "0x42");
        assert.ok(
          [guided.bytecode, standard.bytecode].includes(params[0].data),
        );
      }
      const one = params[0]?.data === guided.bytecode;
      const result = {
        eth_chainId: "0x61",
        eth_getBlockByNumber: { number: "0x42", hash: "0x" + "12".repeat(32) },
        eth_gasPrice: "0x5f5e100",
        eth_estimateGas: one ? "0x100000" : "0x80000",
        eth_call: broken ? "0x01" : (one ? guided : standard).deployedBytecode,
      }[method];
      assert.ok(result);
      if (method === "eth_estimateGas") {
        attempts.push(one);
        if (delayed) await gate;
      }
      await route.fulfill({ json: { jsonrpc: "2.0", id, result } });
    });
    await button.waitFor();
    assert.equal(attempts.length, 0);
    await page.setViewportSize({ width: 320, height: 710 });
    await page.locator(".network-help summary").click();
    assert.match(
      await page.locator(".network-help dl").innerText(),
      /bsc-testnet\.bnbchain\.org/,
    );
    await button.click();
    await fee.waitFor();
    assert.equal(await fee.locator("b").innerText(), "0.0001048576 tBNB");
    assert.match(await fee.innerText(), /Deployment only/);
    assert.equal(
      await fee.locator("a").getAttribute("href"),
      "https://testnet.bscscan.com/block/66",
    );
    assert.equal(await page.locator(".deploy-quote").count(), 0);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    broken = true;
    await button.click();
    await page.getByText(/Simulated code did not match/).waitFor();
    assert.equal(await fee.count(), 0);
    broken = false;
    delayed = true;
    const started = () =>
      page.waitForRequest(
        (r) =>
          r.method() === "POST" &&
          r.postDataJSON().method === "eth_estimateGas",
      );
    const cancelRequest = started();
    await button.click();
    await cancelRequest;
    await button.filter({ hasText: "Cancel" }).click();
    await button.filter({ hasText: "No wallet" }).waitFor();
    const staleRequest = started();
    await button.click();
    await staleRequest;
    await page.getByRole("button", { name: /Three wallets/ }).click();
    await button.filter({ hasText: "No wallet" }).waitFor();
    delayed = false;
    await button.click();
    await fee.waitFor();
    release();
    assert.equal(await fee.locator("b").innerText(), "0.0000524288 tBNB");
    assert.deepEqual(attempts, [true, true, true, true, false]);
    assert.equal(c.requests, 0);
    await click(c, "Connect wallet");
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Check setup" })
      .waitFor();
    assert.equal(await fee.count(), 0);
    assert.equal(await page.locator(".deploy-quote").count(), 0);
    c.lowBalance = true;
    await click(c, "Check setup");
    await page.locator(".fee-gap").waitFor();
    const total = await page
      .locator(".deploy-quote > span")
      .nth(1)
      .locator("b")
      .innerText();
    const gap = await page.locator(".fee-gap b").innerText();
    assert.equal(
      ethers.parseEther(total.split(" ")[0]) -
        ethers.parseEther(gap.split(" ")[0]),
      1n,
    );
    assert.match(
      await page.locator(".bid .primary").innerText(),
      /Check setup/,
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.equal(c.writes, 0);
  });
  it("opens a testnet link without a wallet request and discards outdated estimates", async () => {
    const c = await client(0, origin + "/#testnet", true);
    const { page } = c;
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Connect wallet" })
      .waitFor();
    await page.reload();
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Connect wallet" })
      .waitFor();
    assert.equal(c.requests, 0);
    await click(c, "Connect wallet");
    await click(c, "Check setup");
    const panel = page.locator(".deploy-quote");
    await panel.waitFor();
    assert.match(await panel.innerText(), /Est. deployment fee/);
    await page.getByRole("button", { name: /Three wallets/ }).click();
    assert.equal(await panel.count(), 0);
    c.lowBalance = true;
    await click(c, "Check setup");
    await page.getByText(/Insufficient test BNB/).waitFor();
    assert.match(
      await page.locator(".bid .primary").innerText(),
      /Check setup/,
    );
    c.lowBalance = false;
    await click(c, "Check setup");
    await page.getByText("Refresh estimate").waitFor();
    await page.evaluate(() => window.changeAccount());
    await page
      .locator(".bid .primary")
      .filter({ hasText: "Connect wallet" })
      .waitFor();
    assert.equal(await panel.count(), 0);
    assert.equal(c.writes, 0);
  });
  it("pauses if deployment costs rise and requires a new explicit action before the signer", async () => {
    const c = await client(0);
    const { page } = c;
    c.price = "0x5f5e100";
    await click(c, "Check setup");
    await page.locator(".deploy-quote").waitFor();
    const oldFee = await page
      .locator(".deploy-quote > span b")
      .nth(1)
      .innerText();
    c.price = "0xbebc200";
    await click(c, "Deploy guided round");
    const notice = page.locator(".fee-increase");
    await notice.waitFor();
    assert.ok((await notice.innerText()).includes(oldFee));
    assert.equal(c.writes, 0);
    assert.equal(await page.locator(".tx-list").count(), 0);
    await click(c, "Deploy guided round");
    await page.locator(".tx-list").waitFor();
    assert.equal(c.writes, 1);
  });
  it("checks funding and runtime again just before a deployment request", async () => {
    const c = await client(0);
    await c.page.getByRole("button", { name: /Three wallets/ }).click();
    await click(c, "Check setup");
    await c.page.getByText("Refresh estimate").waitFor();
    c.wrongCode = true;
    await click(c, "Deploy test round");
    await c.page.getByText(/Simulated code did not match/).waitFor();
    assert.equal(c.writes, 0);
    c.wrongCode = false;
    await click(c, "Check setup");
    await c.page.getByText("Refresh estimate").waitFor();
    c.lowBalance = true;
    await click(c, "Deploy test round");
    await c.page.getByText(/You need test BNB/).waitFor();
    assert.equal(c.writes, 0);
  });
  it("recovers from a cancelled deployment without a phantom transaction record", async () => {
    const c = await client(0);
    await c.page.evaluate(() => {
      window.cancelOnce = true;
    });
    await c.page.getByRole("button", { name: /Three wallets/ }).click();
    await click(c, "Check setup");
    await click(c, "Deploy test round");
    await c.page.getByText("Wallet request cancelled.").waitFor();
    assert.equal(c.writes, 0);
    assert.equal(await c.page.locator(".tx-list").count(), 0);
    await deploy(c, false);
    assert.equal(c.writes, 1);
  });
});
