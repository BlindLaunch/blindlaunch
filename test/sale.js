const assert = require("node:assert/strict");
const revertedWith = require("./reverts");
const { ethers, fhevm, network } = require("hardhat");
const { FhevmType } = require("@fhevm/hardhat-plugin");

describe("BlindLaunch on the local FHEVM mock", function () {
  let sale, address, users;
  beforeEach(async function () {
    users = await ethers.getSigners();
    sale = await ethers.deployContract("BlindLaunch");
    await sale.waitForDeployment();
    address = await sale.getAddress();
    await fhevm.assertCoprocessorInitialized(sale, "BlindLaunch");
  });
  async function join(user, amount) {
    const cipher = await fhevm
      .createEncryptedInput(address, user.address)
      .add32(amount)
      .encrypt();
    return sale.connect(user).join(cipher.handles[0], cipher.inputProof);
  }
  function read(user, handle) {
    return fhevm.userDecryptEuint(FhevmType.euint32, handle, address, user);
  }
  async function expire() {
    await network.provider.send("evm_setNextBlockTimestamp", [
      Number(await sale.deadline()),
    ]);
  }
  for (const [bids, expected] of [
    [
      [600, 2400, 1800],
      [600, 1200, 1200],
    ],
    [
      [1800, 2400, 600],
      [1200, 1200, 600],
    ],
    [
      [500, 200, 400],
      [500, 200, 400],
    ],
    [
      [999, 3000, 3000],
      [999, 1000, 1000],
    ],
    [
      [3000, 3000, 3000],
      [1000, 1000, 1000],
    ],
    [
      [1100, 1, 2000],
      [1100, 1, 1899],
    ],
    [
      [0, 4294967295, 100],
      [0, 2900, 100],
    ],
    [
      [2500, 1900],
      [1500, 1500],
    ],
    [[3100], [3000]],
  ]) {
    it(
      "allocates " + bids + " with private refunds and balance conservation",
      async function () {
        for (let i = 0; i < bids.length; i++) await join(users[i], bids[i]);
        if (bids.length < 3) await expire();
        await sale.connect(users[5]).settle();
        // Compare the browser calculator to the decrypted mock contract,
        // keeping the independent expected numbers for both implementations.
        const { allocate } = await import("../src/allocation.mts");
        const local =
          bids.length === 3 && bids.every((n) => n >= 1 && n <= 3000)
            ? allocate(bids).orders
            : null;
        for (let i = 0; i < bids.length; i++) {
          const u = users[i];
          await sale.connect(u).claim();
          const t = await sale.tickets(u.address);
          if (local) assert.equal(local[i].allocation, expected[i]);
          assert.equal(await read(u, t.allocation), BigInt(expected[i]));
          assert.equal(
            await read(u, t.refund),
            BigInt(Math.min(bids[i], 3000) - expected[i]),
          );
          assert.equal(await read(u, t.credits), BigInt(3000 - expected[i]));
        }
      },
    );
  }
  it("checks persistent permissions only after all three wallets have claimed", async function () {
    const factory = await ethers.getContractFactory("ReceiptAccessProbe");
    const { data } = await factory.getDeployTransaction(address);
    const inspect = () => ethers.provider.call({ data });
    const {
      deployedBytecode,
    } = require("../artifacts/contracts/test/ReceiptAccessProbe.sol/ReceiptAccessProbe.json");
    await assert.rejects(inspect());
    for (let i = 0; i < 3; i++) await join(users[i], [600, 2400, 1800][i]);
    await sale.settle();
    for (let i = 0; i < 3; i++) {
      await assert.rejects(inspect());
      await sale.connect(users[i]).claim();
    }
    const block = await ethers.provider.getBlockNumber();
    assert.equal(await inspect(), deployedBytecode);
    assert.equal(await ethers.provider.getBlockNumber(), block);
  });
  it("never grants a different seat access to a private receipt", async function () {
    await join(users[0], 1600);
    await join(users[1], 2000);
    await expire();
    await sale.settle();
    await sale.claim();
    const t = await sale.tickets(users[0].address);
    for (const field of [t.bid, t.credits, t.allocation, t.refund]) {
      await read(users[0], field);
      await assert.rejects(
        read(users[1], field),
        /allow|authori|permission|access/i,
      );
    }
  });
  it("keeps the sale event payloads identical across paired books while changing the third receipt", async function () {
    const { examples, comparison, allocate } =
      await import("../src/allocation.mts");
    async function play(bids) {
      const logs = [];
      async function mine(tx) {
        const receipt = await (await tx).wait();
        for (const row of receipt.logs.filter(
          (log) => log.address === address,
        )) {
          logs.push({ topics: Array.from(row.topics), data: row.data });
        }
      }
      for (let i = 0; i < 3; i++) await mine(join(users[i], bids[i]));
      await mine(sale.connect(users[4]).settle());
      for (const user of users.slice(0, 3))
        await mine(sale.connect(user).claim());
      assert.deepEqual(
        logs.map((l) => sale.interface.parseLog(l).name),
        [
          "Joined",
          "Joined",
          "Joined",
          "Settled",
          "Claimed",
          "Claimed",
          "Claimed",
        ],
      );
      const model = allocate(bids);
      for (let i = 0; i < 3; i++) {
        const ticket = await sale.tickets(users[i].address);
        for (const field of ["bid", "allocation", "refund", "credits"]) {
          assert.equal(
            Number(await read(users[i], ticket[field])),
            model.orders[i][field],
          );
        }
      }
      const mineOnly = await sale.tickets(users[2].address);
      await assert.rejects(
        read(users[0], mineOnly.allocation),
        /allow|authori|permission|access/i,
      );
      return {
        logs,
        allocation: Number(await read(users[2], mineOnly.allocation)),
      };
    }
    const first = await play(examples[0]);
    sale = await ethers.deployContract("BlindLaunch");
    await sale.waitForDeployment();
    address = await sale.getAddress();
    const second = await play(comparison);
    assert.deepEqual(first.logs, second.logs);
    assert.deepEqual([first.allocation, second.allocation], [1200, 1000]);
  });
  it("rejects empty/early settlement, duplicate seats, late bids and double claims", async function () {
    await assert.rejects(sale.settle(), revertedWith(sale, "NotReady"));
    await join(users[0], 1);
    await assert.rejects(sale.settle(), revertedWith(sale, "NotReady"));
    await assert.rejects(
      join(users[0], 2),
      revertedWith(sale, "AlreadyJoined"),
    );
    await assert.rejects(sale.claim(), revertedWith(sale, "CannotClaim"));
    await expire();
    await assert.rejects(join(users[1], 1), revertedWith(sale, "Closed"));
    await sale.settle();
    await assert.rejects(sale.settle(), revertedWith(sale, "NotReady"));
    await assert.rejects(
      sale.connect(users[2]).claim(),
      revertedWith(sale, "CannotClaim"),
    );
    await sale.claim();
    await assert.rejects(sale.claim(), revertedWith(sale, "CannotClaim"));
  });
  it("closes instantly on seat three and refuses native funds", async function () {
    for (const u of users.slice(0, 3)) await join(u, 500);
    await assert.rejects(join(users[3], 400), revertedWith(sale, "Closed"));
    await assert.rejects(users[0].sendTransaction({ to: address, value: 1n }));
  });
  it("requires a proof even for zero and leaves the seat unoccupied", async function () {
    await assert.rejects(
      sale.join(ethers.ZeroHash, "0x"),
      revertedWith(sale, "MissingProof"),
    );
    assert.equal(await sale.count(), 0n);
    assert.equal(await sale.deadline(), 0n);
  });
});
