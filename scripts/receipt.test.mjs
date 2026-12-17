import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcileReceipt } from "../src/receipt.mts";
import { parseJournals, confirmLink } from "../src/journal.mts";

test("SDK receipt values can be integers, bigints or unsigned decimal and hex strings", () => {
  assert.deepEqual(reconcileReceipt([1800n, 1200, "600", "0x0708"]), {
    bid: 1800,
    allocation: 1200,
    refund: 600,
    credits: 1800,
  });
  assert.equal(reconcileReceipt([3000, 3000, 0n, "0"]).credits, 0);
});

test("invalid or missing decryption values never turn into a zero amount", () => {
  for (const value of [
    true,
    false,
    null,
    undefined,
    NaN,
    -1,
    0.1,
    "",
    " ",
    "+0",
    "0.0",
    "0e1",
    "0x",
    [],
    {},
  ]) {
    assert.throws(
      () => reconcileReceipt([3000, 3000, value, 0]),
      /verification/,
    );
  }
  assert.throws(() => reconcileReceipt([3000, 3000, 0]), /verification/);
});

test("rejects excess amounts, incorrect change and unbalanced credits", () => {
  for (const values of [
    [3001, 3000, 1, 0],
    [1800, 1200, 601, 1800],
    [1800, 1200, 600, 1799],
  ])
    assert.throws(() => reconcileReceipt(values), /verification/);
});

const address = "0x" + "1".repeat(40);
const from = "0x" + "2".repeat(40);
const hash = "0x" + "a".repeat(64);
const tx = { action: "deploy", hash, block: 10 };
const file = (overrides = {}) =>
  JSON.stringify({
    schema: "blindlaunch-transactions-v1",
    chainId: 97,
    address,
    transactions: [tx],
    ...overrides,
  });
test("merging references deduplicates matching copies and rejects conflicting metadata", () => {
  assert.deepEqual(parseJournals([file(), file()]).transactions, [tx]);
  for (const change of [{ action: "join" }, { block: 11 }]) {
    assert.throws(
      () =>
        parseJournals([file(), file({ transactions: [{ ...tx, ...change }] })]),
      /CONFLICT/,
    );
  }
});
test("rejects invalid chain, address, block, hash and excessive journal files", () => {
  assert.throws(
    () => parseJournals([file(), file({ address: from })]),
    /WRONG_SALE/,
  );
  for (const change of [
    { chainId: 56 },
    { transactions: [{ ...tx, block: 0 }] },
    { transactions: [{ ...tx, hash: from }] },
  ])
    assert.throws(() => parseJournals([file(change)]), /BAD_FILE/);
  assert.throws(() => parseJournals(Array(9).fill(file())), /1 to 8/);
  assert.throws(() => parseJournals([" ".repeat(32769)]), /FILE_SIZE/);
});
test("only a successful mined receipt for the correct sender, sale and hash confirms deployment", () => {
  const receipt = {
    status: "0x1",
    blockNumber: "0xa",
    transactionHash: hash,
    from,
    to: null,
    contractAddress: address,
    logs: [],
  };
  const confirm = (change) =>
    confirmLink("deploy", hash, address, { ...receipt, ...change }, from);
  assert.deepEqual(confirm({}).link, tx);
  for (const change of [
    { from: address },
    { to: address },
    { status: "0x0" },
    { blockNumber: null },
    { transactionHash: address },
    { contractAddress: from },
  ]) {
    assert.throws(() => confirm(change), /RECEIPT|WRONG_SALE/);
  }
});
