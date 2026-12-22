import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CircleCheck,
  Clock3,
  Download,
  Globe2,
  ListChecks,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import {
  parseJournals,
  verifyJournal,
  type Action,
  type Bundle,
} from "./journal.mts";
import { reviewQuery, readTransactionFragment } from "./journalUrl.mts";
import { normalizeSale } from "./publicRound.mts";
import { atBlock } from "./replay.mts";
import { testnet } from "./testnet.mts";
import { short } from "./model";
import TransactionShare from "./TransactionShare";
import "./transactionReview.css";

type Translate = (en: string, zh: string) => string;
type Result = Awaited<ReturnType<typeof verifyJournal>>;
type Props = { t: Translate; toggleLanguage: () => void };

function readLink(fragment: string): Bundle | undefined {
  if (!fragment) return;
  const bundle = readTransactionFragment(fragment);
  return { ...bundle, address: normalizeSale(bundle.address) };
}

function exportBundle(bundle: Bundle) {
  return JSON.stringify(
    {
      schema: "blindlaunch-transactions-v1",
      chainId: 97,
      address: bundle.address,
      transactions: bundle.transactions.map(({ action, block, hash }) => ({
        action,
        block,
        hash,
      })),
    },
    null,
    2,
  );
}

function problem(code: string, t: Translate) {
  switch (code) {
    case "LINK":
      return t(
        "This review link is incomplete or invalid. Ask for a new link or open the exported files.",
        "核验链接不完整或无效，请重新复制链接或打开导出的文件。",
      );
    case "FILE":
      return t(
        "Choose transaction logs from one round, up to 8 files of 32 KiB each. Rehearsal reports have no transactions.",
        "请选取同一轮次的交易记录，最多 8 份，每份不超过 32 KiB。只读演练报告没有可核验的交易。",
      );
    case "NO_SALE":
    case "NO_RECEIPT":
      return t(
        "The contract or a receipt is not available yet. Check the links and try again.",
        "尚未查到合约或交易回执。请核对链接，稍后重试。",
      );
    case "REORG":
      return t(
        "The block changed during verification. Run a new check.",
        "核验过程中区块发生变化，请重新核验。",
      );
    case "UNKNOWN_SALE":
      return t(
        "The deployed code does not match either BlindLaunch contract.",
        "合约代码与当前版本的两种 BlindLaunch 合约均不匹配。",
      );
    case "BLOCK":
    case "EVENT":
    case "RECEIPT":
    case "WRONG_SALE":
    case "DUPLICATE":
    case "STATE":
      return t(
        "A transaction does not match the supplied block, contract or event. Check the original records.",
        "交易与所列区块、合约或事件不一致，请核对原始记录。",
      );
    default:
      return t(
        "Couldn't complete the testnet check. Your references are still here. Try again.",
        "测试网核验未完成，记录已保留，可稍后重试。",
      );
  }
}

export default function TransactionReview({ t, toggleLanguage }: Props) {
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const change = () => refresh((n) => n + 1);
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    document.title = t(
      "Transaction review · BlindLaunch",
      "交易核验 · BlindLaunch",
    );
  }, [t]);
  return (
    <>
      <header>
        <div className="frame bar">
          <a href={location.pathname} className="brand">
            <img src="/mark.svg" alt="" />
            BlindLaunch
          </a>
          <div className="tools">
            <button className="lang" onClick={toggleLanguage}>
              <Globe2 />
              {t("中文", "EN")}
            </button>
          </div>
        </div>
      </header>
      <main className="frame tx-review">
        <div className="between tx-nav">
          <a href={location.pathname + "#testnet"}>
            <ArrowLeft />
            {t("Testnet", "测试网")}
          </a>
          <span>
            <ShieldCheck />
            {t("Read only", "只读核验")} · BSC Testnet · 97
          </span>
        </div>
        <ReviewPanel key={revision} fragment={location.hash} t={t} />
      </main>
    </>
  );
}

function ReviewPanel({ fragment, t }: { fragment: string; t: Translate }) {
  const [source, setSource] = useState<Bundle | undefined>(() => {
    try {
      return readLink(fragment);
    } catch {
      return undefined;
    }
  });
  const [error, fail] = useState(!source && fragment ? "LINK" : "");
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState<"open" | "verify">();
  const [count, update] = useState(0);
  const ref = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => () => ref.current?.abort(), []);
  const actions: Record<Action, string> = {
    deploy: t("Deployment", "部署"),
    join: t("Bid", "认购"),
    settle: t("Settlement", "结算"),
    claim: t("Claim", "领取"),
  };
  const label = (action: Action, seat?: number) =>
    actions[action] + (seat ? t(" · Seat ", " · 席位 ") + seat : "");
  function start(step: "open" | "verify") {
    const job = new AbortController();
    ref.current = job;
    fail("");
    setBusy(step);
    setResult(undefined);
    update(0);
    return job;
  }
  function finish(job: AbortController) {
    if (ref.current !== job) return;
    ref.current = null;
    setBusy(undefined);
  }
  function cancel() {
    ref.current?.abort();
    ref.current = null;
    setBusy(undefined);
  }
  function clear() {
    cancel();
    fail("");
    setSource(undefined);
    setResult(undefined);
    history.replaceState(null, "", location.pathname + reviewQuery);
  }
  async function addFiles(files: File[]) {
    if (!files.length || ref.current) return;
    const job = start("open");
    try {
      if (files.length > 8 || files.some((f) => f.size > 32768))
        throw Error("FILE");
      const incoming = parseJournals(
        await Promise.all(files.map((f) => f.text())),
      );
      job.signal.throwIfAborted();
      const bundle = source
        ? parseJournals([exportBundle(source), exportBundle(incoming)])
        : incoming;
      setSource(bundle);
      history.replaceState(null, "", location.pathname + reviewQuery);
    } catch {
      if (!job.signal.aborted) fail("FILE");
    } finally {
      finish(job);
    }
  }
  async function verify() {
    if (!source || ref.current) return;
    const job = start("verify");
    const signal = AbortSignal.any([job.signal, AbortSignal.timeout(60000)]);
    try {
      const report = await atBlock(
        signal,
        (reader) =>
          verifyJournal(source, reader, (n) => {
            if (!signal.aborted) update(n);
          }),
        undefined,
        true,
      );
      signal.throwIfAborted();
      setResult(report);
    } catch (e) {
      if (!job.signal.aborted) fail(e instanceof Error ? e.message : "RPC");
    } finally {
      finish(job);
    }
  }

  const rows = result?.transactions ?? source?.transactions ?? [];
  const verified = !!result;
  const headline =
    busy === "verify"
      ? t("Checking transactions", "正在核验交易")
      : result?.complete
        ? t("All steps verified", "全流程交易已核验")
        : result
          ? t("Partial record", "记录不完整")
          : t("Verify a test round", "核验测试轮次");
  const status =
    busy === "verify"
      ? t("Checking", "核验中")
      : verified
        ? t("Confirmed", "已核验")
        : t("Unverified", "待核验");
  const choose = (
    <>
      <input
        type="file"
        ref={picker}
        multiple
        hidden
        accept=".json,application/json"
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files || []);
          e.currentTarget.value = "";
          void addFiles(files);
        }}
      />
      <button
        type="button"
        className={source ? "tx-add" : "primary"}
        onClick={() => picker.current?.click()}
        disabled={!!busy}
      >
        <Upload />
        {source
          ? t("Add logs", "补充记录")
          : t("Open transaction logs", "打开交易记录")}
      </button>
    </>
  );
  const issue = error && (
    <p className="tx-problem" role="alert">
      {problem(error, t)}
    </p>
  );
  if (!source)
    return (
      <section className="panel tx-empty">
        <ListChecks />
        <h1>{t("Verify a test round", "核验测试轮次")}</h1>
        <p>
          {t(
            "Use “Save links” after a testnet transaction. Open the saved JSON files here to combine up to eight logs from one round. Files stay on your device.",
            "测试网交易确认后，点击「导出记录」保存 JSON 文件。在这里可合并同一轮次的记录，每次最多 8 份。文件仅在本机读取。",
          )}
        </p>
        {issue}
        {choose}
        <small>
          {t("No wallet or signature required.", "无需钱包或签名。")}
        </small>
        <a className="tx-try" href={location.pathname + "#compare"}>
          {t(
            "No records yet? Try the two sample rounds",
            "还没有交易记录？先试试两轮盲选",
          )}{" "}
          <ArrowUpRight />
        </a>
      </section>
    );
  const body = result
    ? result.complete
      ? t(
          "Every required transaction matches this round. A claim confirms collection, but cannot prove the wallet decrypted a receipt.",
          "所需交易均与本轮匹配。领取记录可确认领取成功，无法证明钱包已解密回执。",
        )
      : t(
          "The supplied transactions match. Check what is still missing below.",
          "所列交易均已核对。下方列出了尚缺的记录或步骤。",
        )
    : t(
        "Check the contract, public seats and transaction receipts against one BSC Testnet block. No wallet needed.",
        "在同一 BSC 测试网区块核对合约、公开席位和交易回执。无需钱包。",
      );
  return (
    <div className="tx-layout">
      <section className="panel tx-summary">
        <div className="kicker">
          <span className="dot" />
          {result
            ? result.guided
              ? t("GUIDED ROUND", "单钱包演示")
              : t("STANDARD ROUND", "普通轮次")
            : t("TRANSACTION REVIEW", "交易核验")}
        </div>
        <h1 aria-live="polite">{headline}</h1>
        <p>{body}</p>
        <div className="tx-contract">
          <span>{t("Round contract", "轮次合约")}</span>
          <a
            href={testnet.explorer + "address/" + source.address}
            rel="noreferrer"
            target="_blank"
          >
            <code>{source.address}</code>
            <ArrowUpRight />
          </a>
        </div>
        {result && (
          <div className="tx-counts">
            {(Object.keys(actions) as Action[]).map((action) => {
              const expected =
                action === "deploy" || action === "settle"
                  ? 1
                  : result.participants;
              const actual = rows.filter((row) => row.action === action).length;
              return (
                <div key={action}>
                  {expected > 0 && actual === expected ? (
                    <CircleCheck />
                  ) : (
                    <Clock3 />
                  )}
                  {actions[action]}
                  <strong>
                    {actual} / {expected}
                  </strong>
                </div>
              );
            })}
          </div>
        )}
        {result && !result.participants && (
          <p>
            {t("No personal bids in this snapshot.", "此区块还没有个人认购。")}
          </p>
        )}
        {result && result.gaps.length > 0 && (
          <ul className="tx-gaps">
            {result.gaps.map(({ action, seat, pending }) => (
              <li key={action + seat}>
                <span>{label(action, seat)}</span>
                <b>
                  {pending
                    ? t("Not yet on chain", "尚未完成")
                    : t("Add log", "需补充记录")}
                </b>
              </li>
            ))}
          </ul>
        )}
        {issue}
        <div className="tx-actions">
          {busy === "verify" && (
            <p role="status">
              <RefreshCw className="spin" />
              {count === rows.length
                ? t("Confirming block hash…", "正在确认区块哈希…")
                : t("Checking receipts", "核对交易回执") +
                  " · " +
                  count +
                  " / " +
                  rows.length}
            </p>
          )}
          <button
            type="button"
            className="primary"
            disabled={busy === "open"}
            onClick={busy === "verify" ? cancel : verify}
          >
            {busy === "verify" ? (
              <>
                <X />
                {t("Cancel check", "取消核验")}
              </>
            ) : (
              <>
                <ShieldCheck />
                {result
                  ? t("Check again", "重新核验")
                  : t("Verify on BSC Testnet", "在 BSC 测试网核验")}
              </>
            )}
          </button>
          <small>
            {t(
              "The check sends the public contract address and transaction hashes to a testnet node. No transaction is sent.",
              "核验时会向测试网节点查询公开合约地址和交易哈希，不会发送交易。",
            )}
          </small>
        </div>
      </section>
      <section className="panel tx-ledger">
        <div className="between">
          <h2>
            {t("Transactions", "交易记录")} · {rows.length}
          </h2>
          <span className={verified ? "tx-good" : ""}>
            {verified ? <Check /> : <Clock3 />}
            {status}
          </span>
        </div>
        {result && (
          <a
            className="tx-block"
            href={testnet.explorer + "block/" + result.block}
            target="_blank"
            rel="noreferrer"
          >
            {t("Checked at block", "核验区块")} #{result.block}
            <ArrowUpRight />
          </a>
        )}
        <ol>
          {rows.map(({ action, hash, block }, i) => (
            <li key={hash}>
              <a
                href={testnet.explorer + "tx/" + hash}
                title={hash}
                target="_blank"
                rel="noreferrer"
              >
                <i>{verified ? <Check /> : String(i + 1).padStart(2, "0")}</i>
                <span>
                  {label(action, result?.seats[hash])}
                  <small>#{block}</small>
                </span>
                <code>{short(hash)}</code>
                <ArrowUpRight />
              </a>
            </li>
          ))}
        </ol>
        <div className="tx-options">
          {choose}
          {result && (
            <a
              download={"BlindLaunch-transactions-" + result.block + ".json"}
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(exportBundle(result))
              }
            >
              <Download />
              {t("Save links", "导出记录")}
            </a>
          )}
          <button type="button" onClick={clear} disabled={!!busy}>
            {t("Clear", "清空")}
          </button>
        </div>
        {result && (
          <TransactionShare
            viewer
            t={t}
            address={result.address}
            items={rows}
          />
        )}
      </section>
    </div>
  );
}
