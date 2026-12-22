import { useState, useEffect, useRef } from "react";
import {
  readRound,
  rememberRound,
  publicLinks,
  type TabRound,
} from "./tabRound";
import {
  beginReceiptRead,
  type ReadNotice,
  type ReadStep,
} from "./receiptRead";
import type { BidPhase } from "./bidPreparation.mts";
import type { BrowserWallet } from "./wallets";
import type { RecordLink } from "./journal.mts";
import type { DeploymentQuote, Session, PendingTx } from "./chain";
import type { Receipt, OnChain } from "./model";
import { allocate, examples, type Bids } from "./allocation.mts";

import { reviewPrefix } from "./reviewFile.mts";

// A report link opens locally, even if someone appends an invitation query.
const initialAddress = location.hash.startsWith(reviewPrefix)
  ? ""
  : new URLSearchParams(location.search).get("sale") || "";
// Only wrap read operations. A timed-out read must never trigger a new write.
async function boundedRead<T>(read: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error("READ_TIMEOUT")), 18000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function useSale(t: (en: string, zh: string) => string) {
  const [live, setLive] = useState(
    Boolean(initialAddress) || location.hash === "#testnet",
  );
  const [addr, setAddr] = useState(initialAddress);
  const [guided, setGuided] = useState(true);
  const [walletName, setWalletName] = useState("");
  const [quote, setQuote] = useState<DeploymentQuote>();
  const [wallet, setWallet] = useState<Session>();
  const [chain, setChain] = useState<OnChain>();
  const [stage, setStage] = useState(0);
  const [input, setInput] = useState(String(examples[0][2]));
  const [sample, setSample] = useState<Bids>(examples[0]);
  const [receipt, setReceipt] = useState<Receipt>();
  const [readStep, setReadStep] = useState<ReadStep>();
  const [readNotice, setReadNotice] = useState<ReadNotice>();
  const [visibleUntil, setVisibleUntil] = useState(0);
  // Only a local example can be resumed. No wallet state or receipt is
  // copied into the demo, persisted to browser storage or put in a URL.
  const demo = useRef<{
    sample: Bids;
    input: string;
    stage: number;
    opened: boolean;
  } | null>(null);
  const [busy, setBusy] = useState("");
  const [bidPhase, setBidPhase] = useState<BidPhase>();
  const [cancelledBid, setCancelledBid] = useState(false);
  // This capability exists only until the synchronous wallet handoff.
  const cancellable = useRef<AbortController | null>(null);
  const [error, setError] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const [pending, setPending] = useState<PendingTx>();
  const [saved, setSaved] = useState(() => readRound(initialAddress));
  const [stored, setStored] = useState(true);
  const [confirmed, record] = useState<RecordLink[]>([]);
  // A provider event can arrive between the hash callback and the next render.
  const interrupted = useRef<TabRound | undefined>(undefined);
  const confirmedBlock = useRef(0);
  const active = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const rev = useRef(0);
  const amount = Number(input);
  const valid =
    /^[0-9]+$/.test(input) &&
    Number.isInteger(amount) &&
    amount > 0 &&
    amount <= 3000;
  const players = live
    ? chain?.participants || []
    : ["Seat 01", "Seat 02", ...(stage ? ["You"] : [])];
  const joined = live ? !!chain?.joined : stage > 0;
  const settled = live ? !!chain?.settled : stage >= 2;
  const claimed = live ? !!chain?.claimed : stage >= 3;
  const full = players.length === 3;
  const expired = !!chain?.deadline && chain.timestamp >= chain.deadline;
  const closed = full || expired;
  function reset() {
    active.current?.abort();
    active.current = null;
    cancellable.current = null;
    setBidPhase(undefined);
    setCancelledBid(false);
    setReadStep(undefined);
    setReadNotice(undefined);
    // Public transaction links belong to the wallet and round, not to a tab.
    setQuote(undefined);
    sequence.current++;
    rev.current++;
    setChain(undefined);
    setBusy("");
    setError("");
    setRefreshError("");
    setReceipt(undefined);
    setSample(examples[0]);
    setInput(String(examples[0][2]));
    setStage(0);
  }
  function cancelBid() {
    const job = cancellable.current;
    if (!job || active.current !== job) return;
    sequence.current++;
    rev.current++;
    active.current = null;
    cancellable.current = null;
    job.abort();
    setBusy("");
    setBidPhase(undefined);
    setCancelledBid(true);
  }
  function toggle(goLive: boolean) {
    if (live !== goLive) {
      if (!live) demo.current = { sample, input, stage, opened: !!receipt };
      reset();
      if (!goLive && demo.current) {
        const savedDemo = demo.current;
        setSample(savedDemo.sample);
        setInput(savedDemo.input);
        setStage(savedDemo.stage);
        if (savedDemo.opened)
          setReceipt(
            allocate([
              savedDemo.sample[0],
              savedDemo.sample[1],
              Number(savedDemo.input),
            ]).orders[2],
          );
        demo.current = null;
      }
      setLive(goLive);

      history.replaceState(
        null,
        "",
        location.pathname +
          (goLive && addr ? "?sale=" + encodeURIComponent(addr) : ""),
      );
    }
  }
  function forget() {
    interrupted.current = undefined;
    confirmedBlock.current = 0;
    rememberRound("", []);
    setSaved(undefined);
    setStored(true);
    setError("");
  }
  function disconnect(providerChanged = false) {
    if (providerChanged && interrupted.current) {
      // Preserve only public hints for an unresolved send. Never attach an old
      // transaction to the newly selected account or silently request access.
      setSaved(interrupted.current);
      interrupted.current = undefined;
      confirmedBlock.current = 0;
    } else forget();
    if (live) reset();
    record([]);
    setPending(undefined);
    setWalletName("");
    setWallet(undefined);
  }
  useEffect(() => {
    if (!wallet) return;
    const w = wallet.wallet;
    let detached = false;
    function changed() {
      // A single network change can also emit accountsChanged and disconnect.
      if (detached) return;
      detached = true;
      disconnect(true);
    }
    w?.on?.("accountsChanged", changed);
    w?.on?.("chainChanged", changed);
    w?.on?.("disconnect", changed);
    return () => {
      w?.removeListener?.("accountsChanged", changed);
      w?.removeListener?.("chainChanged", changed);
      w?.removeListener?.("disconnect", changed);
    };
  }, [wallet, live]);
  useEffect(() => {
    function hide() {
      if (document.visibilityState === "hidden" && live) setReceipt(undefined);
    }
    const onLeave = () => {
      if (live) setReceipt(undefined);
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", onLeave);
    };
  }, [live]);
  useEffect(() => {
    if (!live || !receipt) return;
    const hide = window.setTimeout(
      () => setReceipt(undefined),
      Math.max(0, visibleUntil - Date.now()),
    );
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]"))
        setReceipt(undefined);
    };
    document.addEventListener("keydown", escape);
    return () => {
      clearTimeout(hide);
      document.removeEventListener("keydown", escape);
    };
  }, [live, receipt, visibleUntil]);

  function message(err: unknown, preparing = false, privateRead = false) {
    const errObj = (err ?? {}) as {
      message?: string;
      code?: string | number;
      shortMessage?: string;
    };
    const reason = errObj.shortMessage || errObj.message || "";
    if (errObj.code === 4001 || errObj.code === "ACTION_REJECTED")
      return t("Wallet request cancelled.", "已取消钱包请求。");
    if (errObj.code === 4902 || reason === "CHAIN")
      return t(
        "Select BNB Smart Chain Testnet (97) in your wallet, then reconnect.",
        "请在钱包中手动切换到 BNB 智能链测试网（97），再重新连接。",
      );
    if (errObj.code === -32002)
      return t(
        "Open your wallet to finish the pending request.",
        "已有请求等待处理，请打开钱包扩展确认或取消。",
      );
    if (errObj.code === 4100)
      return t(
        "Allow this site to connect in your wallet, then try again.",
        "请先在钱包中允许本站连接，再重试。",
      );
    if (["RECEIPT", "WRONG_SALE", "EVENT"].includes(reason))
      return t(
        "The transaction does not match this round. Check its explorer record before continuing.",
        "交易与本轮不匹配，请在区块浏览器中核对交易后再继续。",
      );
    if (reason === "UNKNOWN" || reason.includes("invalid address"))
      return t(
        "Contract does not match this build. Check the sale link.",
        "合约与当前版本不匹配，请确认链接。",
      );
    if (reason === "OTHER_WALLET")
      return t(
        "These transactions belong to another account. Select the original account and reconnect.",
        "这些交易来自其他账号。请在钱包切回原账号，再重新连接。",
      );
    if (reason === "READ_TIMEOUT")
      return t(
        "Testnet read timed out. Check the network and try again.",
        "读取测试网超时，请检查网络后重试。",
      );
    if (reason === "PREFLIGHT_TIMEOUT")
      return t(
        "The testnet check timed out. Retry the check in your wallet network.",
        "测试网预检超时，请检查钱包网络后重试。",
      );
    if (reason === "REVERTED")
      return t(
        "The transaction reverted. Refresh before trying again.",
        "交易执行失败。请刷新链上状态后再操作。",
      );
    if (reason === "BEHIND")
      return t(
        "The node has not caught up with your transaction. Refresh to check again.",
        "节点还未同步到交易所在区块，请稍后刷新核对。",
      );
    if (reason === "PENDING")
      return t(
        "The transaction is still pending. Check again shortly.",
        "还没有收到链上回执，请稍后再查。",
      );
    if (reason === "RUNTIME")
      return t(
        "Simulated code did not match this build. Deployment stopped.",
        "模拟生成的合约与当前版本不一致，已停止部署。",
      );
    if (reason === "FUNDS" || errObj.code === "INSUFFICIENT_FUNDS")
      return t("You need test BNB for gas.", "请准备测试网 tBNB 支付 Gas。");
    if (reason === "ROUND_CHANGED")
      return t(
        "Round state changed. No transaction was sent. Review the updated round.",
        "轮次状态已变化，本次未发送交易。请查看更新后的轮次。",
      );
    if (reason === "NOT_CLAIMED")
      return t(
        "Round state changed. Refresh before requesting a wallet action.",
        "轮次状态已变化，请刷新后再操作。",
      );
    if (reason === "ACCOUNT")
      return t(
        "Account changed. Reconnect your wallet.",
        "账号已切换，请重新连接。",
      );
    if (reason === "PROOF")
      return t(
        "No valid input proof was returned. Retry encryption.",
        "未获得有效输入证明，请重试加密。",
      );
    if (reason === "Receipt verification failed")
      return t(
        "Receipt values did not reconcile. They have been hidden.",
        "回执金额核对失败，已隐藏结果。",
      );
    if (errObj.code === "TRANSACTION_REPLACED")
      return t(
        "Transaction replaced. Review the wallet confirmation and refresh.",
        "交易已被替换，请核对钱包记录后刷新。",
      );
    if (privateRead)
      return t(
        "Could not read this receipt. Check your connection and try again. Your claim is unchanged.",
        "回执读取失败。请检查网络后重试，已领取的份额不受影响。",
      );
    if (preparing)
      return t(
        "Bid preparation stopped. No transaction was sent. Check your connection before retrying.",
        "认购准备中断，未发送交易。请检查网络连接后再试。",
      );
    return t(
      "Request failed. Check the wallet and refresh the round before retrying.",
      "请求失败。请先核对钱包记录并刷新轮次，再决定是否重试。",
    );
  }
  async function refresh(s = wallet, a = addr) {
    if (!s || !a) return;
    const id = ++rev.current;
    const { snapshot } = await import("./chain");
    let result: OnChain;
    try {
      result = await boundedRead(snapshot(s, a));
    } catch (e) {
      if (id === rev.current) throw e;
      return;
    }
    if (id === rev.current) {
      if (result.block < Math.max(confirmedBlock.current, chain?.block ?? 0))
        throw Error("BEHIND");
      setChain(result);
      setRefreshError("");
    }
  }
  useEffect(() => {
    if (!live || !wallet || !addr || busy || claimed) return;
    let dead = false;
    let loading = false;
    const reload = async () => {
      if (loading || dead || document.hidden) return;
      loading = true;
      try {
        await refresh();
      } catch (e) {
        if (!dead) setRefreshError(message(e));
      } finally {
        loading = false;
      }
    };
    // Load a newly selected round once. Ending a manual refresh or a
    // transaction must not immediately issue a second snapshot request.
    if (!chain && !refreshError) reload();
    const timer = setInterval(reload, 12000);
    const onVisible = () => {
      if (!document.hidden) reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      dead = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [live, wallet, addr, busy, claimed, !!chain, !!refreshError]);
  const action:
    | "connect"
    | "deploy"
    | "refresh"
    | "done"
    | "reveal"
    | "claim"
    | "finished"
    | "settle"
    | "waiting"
    | "join" =
    live && !wallet
      ? "connect"
      : live && !addr
        ? "deploy"
        : live && !chain
          ? "refresh"
          : receipt
            ? "done"
            : claimed
              ? "reveal"
              : settled
                ? joined
                  ? "claim"
                  : "finished"
                : closed
                  ? "settle"
                  : joined
                    ? "waiting"
                    : "join";
  function showLocalReceipt() {
    if (
      live ||
      !valid ||
      busy ||
      active.current ||
      (stage !== 0 && stage !== 3)
    )
      return;
    setStage(3);
    setReceipt(allocate([sample[0], sample[1], amount]).orders[2]);
  }
  async function run(
    op: typeof action | "check" | "recheck" = action,
    selected?: BrowserWallet,
    name = "",
  ) {
    if (busy || active.current || (op === "join" && !valid)) return;
    if (live && pending && op !== "recheck") return;
    if (live && saved && op !== "connect") return;
    if (
      live &&
      refreshError &&
      ["join", "settle", "claim", "reveal"].includes(op)
    )
      return;
    const id = ++sequence.current;
    setReadNotice(undefined);
    setCancelledBid(false);
    rev.current++;
    const current = () => sequence.current === id;
    setError("");
    if (!live) {
      if (op === "reveal") showLocalReceipt();
      else if (op === "done") {
        // Replay the chosen public scenario with the same bids.
        setStage(0);
        setReceipt(undefined);
      } else if (["join", "settle", "claim"].includes(op))
        setStage((x) => x + 1);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    const read =
      op === "reveal"
        ? beginReceiptRead(controller.signal, setReadStep, (reason) => {
            if (!current() || active.current !== controller) return;
            sequence.current++;
            active.current = null;
            controller.abort();
            setBusy("");
            setReadStep(undefined);
            setReadNotice(reason);
          })
        : undefined;
    let submitted = live ? pending : undefined;
    let reading = op === "refresh" || op === "waiting";
    const confirmedTx = (link: RecordLink) => {
      if (current()) {
        interrupted.current = undefined;
        confirmedBlock.current = Math.max(confirmedBlock.current, link.block);
        record((rows) =>
          rows.some((row) => row.hash === link.hash) ? rows : [...rows, link],
        );
        submitted = undefined;
        setPending(undefined);
      }
    };
    const report = (tx: PendingTx) => {
      if (current()) {
        submitted = tx;
        interrupted.current = publicLinks(tx.address, [...confirmed, tx]);
        setStored(rememberRound(tx.address, [...confirmed, tx]));
        setPending(tx);
        setBidPhase(undefined);
        setBusy(t("Confirming…", "等待区块确认…"));
      }
    };
    const ready = () => {
      if (!current()) return;
      if (op === "join") {
        cancellable.current = null;
        setBidPhase("wallet");
      }
      setBusy(t("Check wallet…", "请在钱包确认…"));
    };
    const checking = op === "check" || op === "deploy";
    if (op === "recheck") setBusy(t("Checking receipt…", "正在核对交易回执…"));
    else if (read) setBusy(t("Reading receipt…", "正在读取回执…"));
    else if (op === "join") {
      cancellable.current = controller;
      setBidPhase("preflight");
      setBusy(t("Checking round…", "正在核对轮次…"));
    } else if (checking)
      setBusy(t("Checking deployment…", "正在预检部署条件…"));
    else if (reading) setBusy(t("Refreshing…", "刷新中…"));
    else ready();
    try {
      const api = await import("./chain");
      if (!current()) return;
      if (op === "connect") {
        if (!selected) return;
        const w = await api.connect(selected);
        if (!current()) return;
        if (saved) {
          setBusy(t("Checking previous transactions…", "正在核对上次交易…"));
          const recovered = await boundedRead(
            api.restoreRound(w, saved, controller.signal),
          );
          if (!current()) return;
          interrupted.current = undefined;
          confirmedBlock.current = Math.max(
            0,
            ...recovered.links.map((link) => link.block),
          );
          setSaved(undefined);
          record(recovered.links);
          setAddr(recovered.address);
          setChain(recovered.state);
          setStored(rememberRound(recovered.address, recovered.links));
          if (recovered.reverted) setError(message(Error("REVERTED")));
          history.replaceState(
            null,
            "",
            location.pathname +
              (recovered.address ? "?sale=" + recovered.address : "#testnet"),
          );
        }
        if (current()) {
          setWalletName(name);
          setWallet(w);
        }
      } else if (wallet) {
        if (op === "recheck" && pending) {
          const link = await boundedRead(
            api.confirmPending(wallet, pending, controller.signal),
          );
          if (!current()) return;
          confirmedTx(link);
          if (pending.action === "deploy") {
            setAddr(pending.address);
            history.replaceState(
              null,
              "",
              location.pathname + "?sale=" + pending.address,
            );
          } else {
            setInput("");
            setChain(undefined);
          }
        } else if (op === "check") {
          setQuote(undefined);
          const result = await api.previewDeployment(
            wallet,
            guided,
            controller.signal,
          );
          if (current()) setQuote(result);
        } else if (op === "deploy" && quote?.funded && !addr) {
          const a = await api.deploy(
            wallet,
            report,
            guided,
            confirmedTx,
            controller.signal,
            ready,
            quote,
          );
          if (current()) {
            if (typeof a !== "string") {
              setQuote(a);
              return;
            }
            setAddr(a);
            history.replaceState(null, "", location.pathname + "?sale=" + a);
          }
        } else if (read && chain?.claimed) {
          const result = await api.openReceipt(
            wallet,
            addr,
            controller.signal,
            chain,
            read,
          );
          if (current() && !document.hidden) {
            setVisibleUntil(Date.now() + 60000);
            setReceipt(result);
          }
        } else if (op === "refresh" || op === "waiting") {
          await refresh();
        } else if (op === "join" || op === "settle" || op === "claim") {
          await api.write(
            wallet,
            addr,
            op,
            amount,
            report,
            ready,
            confirmedTx,
            controller.signal,
            Math.max(confirmedBlock.current, chain?.block ?? 0),
            (phase, state) => {
              if (!current()) return;
              setChain(state);
              setBidPhase(phase);
              setBusy(
                phase === "encrypt"
                  ? t("Encrypting with Zama…", "Zama 加密中…")
                  : t("Rechecking round…", "正在复核轮次…"),
              );
            },
          );
          if (current()) {
            setInput("");
            setChain(undefined);
            setBusy(t("Refreshing…", "刷新中…"));
            reading = true;
            await refresh();
          }
        }
      }
    } catch (e) {
      if (current()) {
        const preparing = cancellable.current === controller;
        if (op === "join") {
          cancellable.current = null;
          setBidPhase(undefined);
        }
        if (
          reading ||
          (!submitted && (e as Error)?.message === "BEHIND") ||
          (read && (e as Error)?.message === "NOT_CLAIMED")
        ) {
          setRefreshError(message(e));
          return;
        }
        if (checking) setQuote(undefined);
        const failed = e as {
          receipt?: { status?: number };
          cancelled?: boolean;
          code?: string;
        } | null;
        const replaced = failed?.code === "TRANSACTION_REPLACED";
        if (
          submitted &&
          (failed?.receipt?.status === 0 ||
            (replaced && failed?.cancelled) ||
            (e as Error)?.message === "REVERTED")
        ) {
          interrupted.current = undefined;
          setPending(undefined);
          setStored(rememberRound(addr, confirmed));
          setError(replaced ? message(e) : message(Error("REVERTED")));
        } else if (
          submitted &&
          !replaced &&
          (e as Error)?.message !== "PENDING"
        ) {
          setError(
            t(
              "Confirmation unavailable. Check the transaction below without resending.",
              "暂时无法确认交易，请核对下方交易记录，无需重新发送。",
            ),
          );
        } else if ((e as Error)?.message === "ROUND_CHANGED" && !submitted) {
          setBusy(t("Updating round…", "正在更新轮次…"));
          try {
            await refresh();
            if (current()) setError(message(e));
          } catch (readError) {
            if (current()) {
              setError("");
              setRefreshError(message(readError));
            }
          }
        } else setError(message(e, preparing, !!read));
      }
    } finally {
      read?.cleanup();
      if (current()) {
        setReadStep(undefined);
        active.current = null;
        cancellable.current = null;
        setBidPhase(undefined);
        setBusy("");
      }
    }
  }
  function clearAddress() {
    if (pending || busy) return;
    reset();
    forget();
    record([]);
    setAddr("");
    history.replaceState(null, "", location.pathname + "#testnet");
  }
  return {
    saved,
    stored,
    forget,
    inspect(address: string) {
      if (!live || (addr && wallet) || busy || pending || active.current)
        return;
      setSaved(readRound(address));
      reset();
      record([]);
      setAddr(address);
      history.replaceState(
        null,
        "",
        location.pathname + "?sale=" + encodeURIComponent(address),
      );
    },
    sample:
      !live && valid ? ([sample[0], sample[1], amount] as Bids) : examples[0],
    showLocalReceipt,
    applySample(bids: Bids) {
      if (live || busy) return;
      reset();
      setSample(bids);
      setInput(String(bids[2]));
    },
    guided: addr ? !!chain?.guided : guided,
    quote,
    setGuided(next: boolean) {
      if (busy || pending || next === guided) return;
      setGuided(next);
      setQuote(undefined);
      setError("");
    },
    wallet,
    walletName,
    live,
    addr,
    toggle,
    tx: live ? pending?.hash || "" : "",
    confirmed,
    clearAddress,
    chain,
    refresh,
    disconnect: () => disconnect(),
    players,
    joined,
    settled,
    claimed,
    closed,
    input,
    setInput(value: string) {
      setCancelledBid(false);
      setInput(value);
    },
    bidPhase,
    readStep,
    readNotice,
    visibleUntil,
    cancelledBid,
    cancelBid,
    valid,
    amount,
    stage,
    action,
    run,
    stale: !!refreshError,
    error: error || refreshError,
    busy,
    receipt,
    reset,
    hide: () => setReceipt(undefined),
  };
}
