const assert = require("node:assert/strict");
const { ethers, fhevm, network } = require("hardhat");
const { FhevmType } = require("@fhevm/hardhat-plugin");

describe("Studio sales · confidential ERC-7984 test assets", function () {
  const fails = (promise, name) =>
    assert.rejects(
      promise,
      (e) =>
        e.message.includes(name) ||
        e.message.includes(ethers.id(name + "()").slice(0, 10)),
    );
  let owner, wallets, sale, usd, asset, address;
  async function create(seats = 8, supply = 8000, price = 2) {
    [owner, ...wallets] = await ethers.getSigners();
    sale = await ethers.deployContract("StudioSale", [
      "ORBIT",
      supply,
      price,
      seats,
      60,
    ]);
    await sale.waitForDeployment();
    address = await sale.getAddress();
    usd = await ethers.getContractAt("RoundAsset", await sale.usd());
    asset = await ethers.getContractAt("RoundAsset", await sale.asset());
    assert.equal(await usd.sale(), address);
    assert.equal(await asset.sale(), address);
    assert.equal(await asset.symbol(), "ORBIT");
    assert.equal(await usd.symbol(), "tUSD");
    assert.equal(await usd.decimals(), 0n);
  }
  async function order(i, quantity) {
    const user = wallets[i];
    const input = await fhevm
      .createEncryptedInput(address, user.address)
      .add32(quantity)
      .encrypt();
    return (
      await sale.connect(user).join(input.handles[0], input.inputProof)
    ).wait();
  }
  async function balance(token, user) {
    const h = await token.confidentialBalanceOf(user.address);
    return Number(
      await fhevm.userDecryptEuint(
        FhevmType.euint64,
        h,
        await token.getAddress(),
        user,
      ),
    );
  }
  async function read(user, h) {
    return Number(
      await fhevm.userDecryptEuint(FhevmType.euint32, h, address, user),
    );
  }
  async function checkSale(
    bids,
    allocated,
    supply,
    price,
    slots = bids.length,
  ) {
    await create(slots, supply, price);
    let maxGas = 0;
    for (const [i, bid] of bids.entries()) {
      const tx = await order(i, bid);
      maxGas = Math.max(maxGas, Number(tx.gasUsed));
      assert.equal(
        await balance(usd, wallets[i]),
        price * (supply - Math.min(supply, bid)),
      );
    }
    if (slots > bids.length)
      await network.provider.send("evm_setNextBlockTimestamp", [
        Number(await sale.deadline()),
      ]);
    let delivered = 0;
    const gas = [];
    for (let i = 0; i < bids.length; i += 2) {
      const receipt = await (
        await sale.connect(wallets[10 + i / 2]).settle()
      ).wait();
      delivered += receipt.logs.filter(
        (e) => e.fragment?.name === "Delivered",
      ).length;
      assert.equal(
        await sale.processed(),
        BigInt(Math.min(i + 2, bids.length)),
      );
      gas.push(Number(receipt.gasUsed));
    }
    assert.equal(await sale.settled(), true);
    assert.equal(await sale.count(), BigInt(bids.length));
    assert.equal(delivered, bids.length);
    for (const [i, qty] of allocated.entries()) {
      const wallet = wallets[i];
      assert.equal(await balance(usd, wallet), price * (supply - qty));
      assert.equal(await balance(asset, wallet), qty);
      const row = await sale.orders(wallet.address);
      const ordered = Math.min(bids[i], supply);
      assert.equal(await read(wallet, row.quantity), ordered);
      assert.equal(await read(wallet, row.allocation), qty);
      assert.equal(await read(wallet, row.cost), price * qty);
      assert.equal(await read(wallet, row.refund), price * (ordered - qty));
    }
    assert.equal(
      await balance(usd, owner),
      allocated.reduce((a, b) => a + b, 0) * price,
    );
    await fails(sale.settle(), "NotReady");
    console.log("local gas", { seats: slots, maxJoin: maxGas, settle: gas });
  }
  it("pays eight distinct buyers, refunds and aggregate proceeds without claim calls", async function () {
    await checkSale(
      [300, 600, 1050, 2300, 1800, 7200, 3050, 250],
      [300, 600, 1050, 1450, 1450, 1450, 1450, 250],
      8000,
      2,
    );
  });
  it("agrees with the wallet-free model for every capacity and reversed order sizes", async function () {
    const { preview, defaults } = await import("../src/studio.mts");
    for (let seats = 2; seats <= 8; seats++) {
      const supply = 5001,
        price = 7;
      const bids = [4500, 2800, 880, 600, 460, 305, 111, 80].slice(0, seats);
      const result = preview({ ...defaults, seats, supply, price }, bids);
      await checkSale(
        bids,
        result.rows.map((r) => r.allocation),
        supply,
        price,
      );
    }
  });
  it("isolates receipt fields from peer wallets and the issuer", async function () {
    await create(2);
    await order(0, 1200);
    await order(1, 7700);
    await (await sale.settle()).wait();
    const row = await sale.orders(wallets[0].address);
    for (const h of [row.quantity, row.allocation, row.cost, row.refund]) {
      for (const peer of [owner, wallets[1]])
        await assert.rejects(read(peer, h));
    }
  });
  it("handles partial attendance, oversize bids, zero bids and integer dust", async function () {
    await checkSale([55, 99999, 9], [21, 21, 9], 52, 3, 6);
    await checkSale([0, 8], [0, 8], 10, 100);
    await checkSale([8], [8], 10, 100, 2);
    await checkSale([4000000000, 100000], [50000, 50000], 100000, 100);
  });
  it("blocks invalid terms, proofless orders, repeated entry, early settlement and unauthorized minting", async function () {
    for (const args of [
      ["TUSD", 8, 1, 2, 5],
      ["a?", 8, 1, 2, 5],
      ["ABC", 10, 1, 9, 5],
      ["ABC", 3, 1, 4, 5],
      ["ABC", 8, 101, 2, 5],
      ["ABC", 8, 1, 2, 4],
    ]) {
      await fails(ethers.deployContract("StudioSale", args), "InvalidTerms");
    }
    await create(4);
    await fails(
      usd.fundAndDeposit(owner.address, 100, ethers.ZeroHash),
      "OnlySale",
    );
    await fails(asset.issue(owner.address, ethers.ZeroHash), "OnlySale");
    await fails(sale.join(ethers.ZeroHash, "0x"), "MissingProof");
    await order(0, 700);
    await fails(order(0, 700), "AlreadyJoined");
    await fails(sale.settle(), "NotReady");
    await network.provider.send("evm_setNextBlockTimestamp", [
      Number(await sale.deadline()),
    ]);
    await fails(order(1, 500), "Closed");
    await (await sale.settle()).wait();
    assert.equal(await sale.processed(), 1n);
  });
  it("closes empty rounds and blocks further orders", async function () {
    await create();
    await network.provider.send("evm_setNextBlockTimestamp", [
      Number(await sale.deadline()),
    ]);
    await (await sale.settle()).wait();
    assert.equal(await sale.settled(), true);
    assert.equal(await sale.processed(), 0n);
    await fails(order(0, 1), "Closed");
  });
});
