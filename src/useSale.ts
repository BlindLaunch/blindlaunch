import { useState, useEffect, useRef } from "react";
import type { BrowserWallet } from "./wallets";
import type { RecordLink } from "./journal.mts";
import type { DeploymentQuote, Session } from "./chain";
import type { Receipt, OnChain } from "./model";
import { allocate, examples, type Bids } from "./allocation.mts";

const initialAddress = new URLSearchParams(location.search).get("sale") || "";
export function useSale(t: (en: string, zh: string) => string) {
  const [live, setLive] = useState(
    Boolean(initialAddress) || location.hash === "#testnet",
  );
  const [addr, setAddr] = useState(initialAddress);
  const [guided, setGuided] = useState(false);
  const [quote, setQuote] = useState<DeploymentQuote>();
  const [wallet, setWallet] = useState<Session>();
  const [chain, setChain] = useState<OnChain>();
  const [stage, setStage] = useState(0);
  const [input, setInput] = useState(String(examples[0][2]));
  const [sample, setSample] = useState<Bids>(examples[0]);
  const [receipt, setReceipt] = useState<Receipt>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [tx, setTx] = useState("");
  const [confirmed, record] = useState<RecordLink[]>([]);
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
    record([]);
    setQuote(undefined);
    sequence.current++;
    rev.current++;
    setChain(undefined);
    setBusy("");
    setError("");
    setReceipt(undefined);
    setSample(examples[0]);
    setInput(String(examples[0][2]));
    setStage(0);
    setTx("");
  }
  function toggle(goLive: boolean) {
    if (live !== goLive) {
      reset();
      setLive(goLive);
      if (!goLive) setWallet(undefined);
      history.replaceState(
        null,
        "",
        location.pathname +
          (goLive && addr ? "?sale=" + encodeURIComponent(addr) : ""),
      );
    }
  }
  function disconnect() {
    reset();
    setWallet(undefined);
  }
  useEffect(() => {
    if (!wallet) return;
    const w = wallet.wallet;
    function changed() {
      disconnect();
    }
    w?.on?.("accountsChanged", changed);
    w?.on?.("chainChanged", changed);
    w?.on?.("disconnect", changed);
    return () => {
      w?.removeListener?.("accountsChanged", changed);
      w?.removeListener?.("chainChanged", changed);
      w?.removeListener?.("disconnect", changed);
    };
  }, [wallet]);
  useEffect(() => {
    function hide() {
      if (document.visibilityState === "hidden" && live) setReceipt(undefined);
    }
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [live]);
  function message(err: unknown) {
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
        "Select BNB Smart Chain Testnet (97) in your wallet.",
        "请在钱包选择 BNB 智能链测试网（97）。",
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
    if (reason === "UNKNOWN" || reason.includes("invalid address"))
      return t(
        "Contract does not match this build. Check the sale link.",
        "合约与当前版本不匹配，请确认链接。",
      );
    if (reason === "RUNTIME")
      return t(
        "Simulated code did not match this build. Deployment stopped.",
        "模拟生成的合约与当前版本不一致，已停止部署。",
      );
    if (reason === "FUNDS" || errObj.code === "INSUFFICIENT_FUNDS")
      return t("You need test BNB for gas.", "请准备测试网 tBNB 支付 Gas。");
    if (reason === "ROUND_CHANGED" || reason === "NOT_CLAIMED")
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
    return t(
      "Request failed. Check the wallet and refresh the round before retrying.",
      "请求失败。请先核对钱包记录并刷新轮次，再决定是否重试。",
    );
  }
  async function refresh(s = wallet, a = addr) {
    if (!s || !a) return;
    const id = ++rev.current;
    const { snapshot } = await import("./chain");
    const result = await snapshot(s, a);
    if (id === rev.current) setChain(result);
  }
  useEffect(() => {
    if (!live || !wallet || !addr || busy || claimed) return;
    let dead = false;
    const reload = () =>
      refresh().catch((e) => {
        if (!dead) setError(message(e));
      });
    reload();
    const timer = setInterval(reload, 12000);
    return () => {
      dead = true;
      clearInterval(timer);
    };
  }, [live, wallet, addr, busy, claimed]);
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
  async function run(
    op: typeof action | "check" = action,
    selected?: BrowserWallet,
  ) {
    if (busy || active.current || (op === "join" && !valid)) return;
    const id = ++sequence.current;
    const current = () => sequence.current === id;
    setError("");
    if (!live) {
      if (op === "reveal")
        setReceipt(allocate([sample[0], sample[1], amount]).orders[2]);
      else if (op === "done") reset();
      else if (["join", "settle", "claim"].includes(op)) setStage((x) => x + 1);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    const confirmedTx = (link: RecordLink) => {
      if (current()) {
        record((rows) =>
          rows.some((row) => row.hash === link.hash) ? rows : [...rows, link],
        );
        setTx("");
      }
    };
    const report = (hash: string) => {
      if (current()) {
        setTx(hash);
        setBusy(t("Confirming…", "等待区块确认…"));
      }
    };
    const ready = () => {
      if (current()) setBusy(t("Check wallet…", "请在钱包确认…"));
    };
    const checking = op === "check" || op === "deploy";
    if (checking) setBusy(t("Checking deployment…", "正在预检部署条件…"));
    else ready();
    try {
      const api = await import("./chain");
      if (!current()) return;
      if (op === "connect") {
        if (!selected) return;
        const w = await api.connect(selected);
        if (current()) setWallet(w);
      } else if (wallet) {
        if (op === "check") {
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
          );
          if (current()) {
            setAddr(a);
            history.replaceState(null, "", location.pathname + "?sale=" + a);
          }
        } else if (op === "reveal" && chain && chain.claimed) {
          const result = await api.openReceipt(wallet, addr, controller.signal);
          if (current() && document.visibilityState !== "hidden")
            setReceipt(result);
        } else if (op === "refresh" || op === "waiting") {
          setBusy(t("Refreshing…", "刷新中…"));
          await refresh();
        } else if (op === "join" || op === "settle" || op === "claim") {
          if (op === "join")
            setBusy(t("Encrypting with Zama…", "Zama 加密中…"));
          await api.write(
            wallet,
            addr,
            op,
            amount,
            report,
            ready,
            confirmedTx,
            controller.signal,
          );
          if (current()) {
            setInput("");
            await refresh();
          }
        }
      }
    } catch (e) {
      if (current()) {
        if (checking) setQuote(undefined);
        setError(message(e));
      }
    } finally {
      if (current()) {
        active.current = null;
        setBusy("");
      }
    }
  }
  function clearAddress() {
    reset();
    setAddr("");
    history.replaceState(null, "", location.pathname + "#testnet");
  }
  return {
    inspect(address: string) {
      if (!live || wallet || busy) return;
      reset();
      setAddr(address);
      history.replaceState(
        null,
        "",
        location.pathname + "?sale=" + encodeURIComponent(address),
      );
    },
    sample:
      !live && valid ? ([sample[0], sample[1], amount] as Bids) : examples[0],
    applySample(bids: Bids) {
      if (live || busy) return;
      reset();
      setSample(bids);
      setInput(String(bids[2]));
    },
    guided: addr ? !!chain?.guided : guided,
    quote,
    setGuided(next: boolean) {
      if (busy || next === guided) return;
      setGuided(next);
      setQuote(undefined);
      setError("");
    },
    wallet,
    live,
    addr,
    toggle,
    tx,
    confirmed,
    clearAddress,
    chain,
    refresh,
    disconnect,
    players,
    joined,
    settled,
    claimed,
    closed,
    input,
    setInput,
    valid,
    amount,
    stage,
    action,
    run,
    error,
    busy,
    receipt,
    reset,
    hide: () => setReceipt(undefined),
  };
}
