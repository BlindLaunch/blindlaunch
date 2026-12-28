import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  CircleCheck,
  Clock3,
  Download,
  ListChecks,
  CirclePlay,
  LockKeyhole,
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
import {
  threeQuery,
  reviewQuery,
  readTransactionFragment,
} from "./journalUrl.mts";
import {
  publishedRound,
  threeWalletRound,
  verifyPublishedRound,
  type PublishedView,
  type WalletPair,
} from "./publishedRound.mts";
import { normalizeSale } from "./publicRound.mts";
import { atBlock } from "./replay.mts";
import { testnet } from "./testnet.mts";
import { short } from "./model";
import DemoVideo, { DemoReceipts, receiptChapter } from "./DemoVideo";
import TransactionShare from "./TransactionShare";
import { guidedLink, rehearsalQuery } from "./guidedUrl.mts";

type Translate = (en: string, zh: string) => string;
type Result = Awaited<ReturnType<typeof verifyJournal>> &
  Partial<
    Pick<
      Awaited<ReturnType<typeof verifyPublishedRound>>,
      "fee" | "accessChecked" | "pairs"
    >
  >;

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
    case "ACCESS":
    case "CALL_REVERTED":
      return t(
        "The contract check did not pass. Receipt permissions remain unverified.",
        "合约检查未通过，暂时无法确认回执权限。",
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
        "The testnet check could not finish. Try again.",
        "测试网核验未完成，记录已保留，可稍后重试。",
      );
  }
}

// These line links describe the standard three-wallet sale only. Pin them to
// the source reviewed against its runtime, independently of subsequent UI edits.
const contractBase =
  "https://github.com/BlindLaunch/blindlaunch/blob/6c787718f398b996ce3da8ae813717e60934b41c/contracts/";

function SaleSource({
  runtimeHash,
  t,
}: {
  runtimeHash?: string;
  t: Translate;
}) {
  const steps = [
    [
      "L54-L67",
      t("Submit a sealed order", "加密认购"),
      t(
        "The contract checks the input proof and caps the encrypted request at 3,000.",
        "合约校验输入证明，将加密认购量限制在 3,000 份以内。",
      ),
    ],
    [
      "L69-L87",
      t("Allocate without revealing orders", "保密分配"),
      t(
        "Encrypted comparisons set one cap for all buyers. Smaller requests fill first. No buyer has to reveal their order at settlement.",
        "合约在密文上比较订单，算出统一的分配上限，优先满足较小的订单。结算时无需公开个人认购量。",
      ),
    ],
    [
      "L89-L103",
      t("Return unused credits", "领取与退回积分"),
      t(
        "The contract credits the difference and grants the caller access to their own receipt. Addresses and claim times remain public.",
        "合约退回未使用的积分，授权领取人查看自己的回执。钱包地址和领取时间仍然公开。",
      ),
    ],
  ];
  return (
    <details className="sale-source">
      <summary>
        {t("How the contract keeps bids private", "合约如何保护认购隐私")}
      </summary>
      <ol>
        {steps.map(([range, title, detail], index) => (
          <li key={range}>
            <span aria-hidden="true">0{index + 1}</span>
            <div>
              <a
                href={contractBase + "BlindLaunch.sol#" + range}
                target="_blank"
                rel="noreferrer"
              >
                {title}
                <ArrowUpRight />
              </a>
              <p>{detail}</p>
            </div>
          </li>
        ))}
      </ol>
      {runtimeHash && (
        <div className="sale-runtime">
          <strong>
            {t("Matched runtime · Keccak-256", "运行时代码匹配 · Keccak-256")}
          </strong>
          <code>{runtimeHash}</code>
        </div>
      )}
      <a
        href={t(
          "https://github.com/BlindLaunch/blindlaunch/blob/main/docs/judge.md#check-the-contract-code",
          "https://github.com/BlindLaunch/blindlaunch/blob/main/docs/judge-zh.md#复核合约代码",
        )}
        target="_blank"
        rel="noreferrer"
      >
        {t("Reproduce the checks locally", "查看本地核验步骤")}
        <ArrowUpRight />
      </a>
    </details>
  );
}

// ReceiptAccessProbe checks every field for the holder, sale, both peers and
// public decryption. Render this view only after the entire pinned check passes.
function ReceiptAccess({ pairs, t }: { pairs: WalletPair[]; t: Translate }) {
  const [index, select] = useState(0);
  const viewer = pairs[index];
  const walletName = (seat: number) =>
    t("Wallet ", "钱包 ") + receiptChapter(seat).wallet;
  return (
    <section
      className="grant-view"
      aria-label={t("Receipt permissions", "回执权限")}
    >
      <h3>
        {t("Whose receipts can each wallet read?", "每个钱包能查看谁的回执？")}
      </h3>
      <div
        className="grant-accounts"
        role="group"
        aria-label={t("Check access for", "选择查看权限的钱包")}
      >
        {pairs.map(({ seat, account }, i) => (
          <button
            key={account}
            type="button"
            aria-pressed={viewer.account === account}
            onClick={() => select(i)}
          >
            {walletName(seat)}
          </button>
        ))}
      </div>
      <div className="grant-records" aria-live="polite" aria-atomic="true">
        <div className="grant-viewer">
          {t("Checking access for ", "查看权限 ")}
          <a
            href={testnet.explorer + "address/" + viewer.account}
            target="_blank"
            rel="noreferrer"
            title={viewer.account}
          >
            <code>{short(viewer.account)}</code>
            <ArrowUpRight />
          </a>
        </div>
        {pairs.map(({ seat, account }) => {
          const granted = account === viewer.account;
          return (
            <div className="grant-row" key={account} data-granted={granted}>
              <span>
                {t("Receipt ", "回执 ")}
                {receiptChapter(seat).wallet}
              </span>
              <strong>
                {granted ? <CircleCheck /> : <LockKeyhole />}
                {granted
                  ? t("All 4 fields", "可查看全部 4 项")
                  : t("No access", "无权查看")}
              </strong>
            </div>
          );
        })}
      </div>
      <p>
        {t(
          "Only the holder and the sale contract have grants among the addresses checked. The contract uses the encrypted order, allocation, refund and balance. Public decryption is off.",
          "核验的地址中，只有回执持有人和发行合约获得授权。合约使用加密的认购量、获配量、退款和余额。四项均未开放公开解密。",
        )}
      </p>
      <a
        href={contractBase + "test/ReceiptAccessProbe.sol"}
        target="_blank"
        rel="noreferrer"
      >
        {t("Inspect the permission checks", "查看权限核验代码")}
        <ArrowUpRight />
      </a>
    </section>
  );
}

export default function TransactionReview({
  fragment,
  featured,
  t,
}: {
  fragment: string;
  featured?: PublishedView;
  t: Translate;
}) {
  const three = featured === "three";
  const [source, setSource] = useState<Bundle | undefined>(() => {
    if (three) return threeWalletRound;
    if (featured) return publishedRound;
    try {
      return readLink(fragment);
    } catch {
      return undefined;
    }
  });
  const [error, fail] = useState(!source && fragment ? "LINK" : "");
  const [result, setResult] = useState<Result>();
  const [sample, setSample] = useState("");
  const [busy, setBusy] = useState<"open" | "verify">();
  const [count, update] = useState(0);
  const [group, setGroup] = useState<"wallet" | "access" | "timeline">(
    "wallet",
  );
  const ref = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  // Only the two built-in rounds trigger a check on entry. Manual
  // reviews still wait for a click, including links shared by other users.
  useEffect(() => {
    if (featured) void verify();
    return () => {
      ref.current?.abort();
      ref.current = null;
    };
  }, [featured]);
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
    setGroup("wallet");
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
    setSample("");
    try {
      if (files.length > 8 || files.some((f) => f.size > 32768))
        throw Error("FILE");
      const texts = await Promise.all(files.map((f) => f.text()));
      job.signal.throwIfAborted();
      if (
        texts.length === 1 &&
        ["blindlaunch-guided-v1", "blindlaunch-browser-v1"].includes(
          JSON.parse(texts[0])?.schema,
        )
      ) {
        const { readRehearsal } = await import("./guidedReplay.mts");
        const ref = readRehearsal(texts[0]);
        job.signal.throwIfAborted();
        setSample("sampleBid" in ref ? guidedLink(ref) : rehearsalQuery);
        fail("GUIDED");
        return;
      }
      const incoming = parseJournals(texts);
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
      const progress = (n: number) => {
        if (!signal.aborted) update(n);
      };
      const report = await atBlock(
        signal,
        (reader) =>
          featured
            ? verifyPublishedRound(reader, progress, featured)
            : verifyJournal(source, reader, progress),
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
  const headline = featured
    ? busy === "verify"
      ? t(
          `Checking ${rows.length} transactions`,
          `正在核验 ${rows.length} 笔交易`,
        )
      : result
        ? t(
            `${rows.length} transactions verified`,
            `${rows.length} 笔交易核验通过`,
          )
        : error
          ? t("Check incomplete", "核验未完成")
          : t("Verify this round", "核验本轮交易")
    : busy === "verify"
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
      {error === "GUIDED" ? (
        <>
          {t("This file contains a simulation. ", "这份文件记录的是只读演练。")}
          <a href={sample} target="_blank" rel="noreferrer">
            {sample === rehearsalQuery
              ? t("Open this file in Rehearsal", "请在演练页重新打开文件")
              : t("Replay it at its original block", "打开原区块复验")}{" "}
            <ArrowUpRight />
          </a>
        </>
      ) : (
        problem(error, t)
      )}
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
        {!error && (
          <a className="tx-try" href={threeQuery}>
            {t(
              "Verify 8 testnet transactions without a file",
              "无需文件，核验已完成的 8 笔交易",
            )}
            <ArrowUpRight />
          </a>
        )}
        {choose}
        <small>
          {t("No wallet or signature required.", "无需钱包或签名。")}
        </small>
        <a className="tx-try" href={rehearsalQuery}>
          {t(
            "Run a simulation or open a rehearsal report",
            "免钱包演练或打开演练报告",
          )}{" "}
          <ArrowUpRight />
        </a>
        <a className="tx-alternate" href={location.pathname + "#compare"}>
          {t(
            "No records yet? Try the two sample rounds",
            "还没有交易记录？先试试两轮盲选",
          )}{" "}
          <ArrowUpRight />
        </a>
      </section>
    );
  const body = three
    ? result
      ? t(
          "One tester used three wallets. Zama FHE kept order sizes encrypted through settlement. Each wallet can open only its own receipt.",
          "一位测试者用三个钱包分别认购。合约通过 Zama FHE 在认购量保密的情况下完成结算，每个钱包只能查看自己的回执。",
        )
      : t(
          "BlindLaunch allocates tokens using encrypted bids. Check three test wallets’ bids, claims and receipt permissions directly on BSC Testnet. No wallet or signature needed.",
          "BlindLaunch 用加密的认购额分配代币。这里直接从 BSC 测试网核对三个测试钱包的认购、领取和回执权限。无需钱包或签名。",
        )
    : featured
      ? result
        ? t(
            "The first two bids were public examples. One wallet placed an encrypted bid for NOVA and claimed its share after settlement.",
            "前两席为公开样例，第三席用钱包加密认购 NOVA。结算后，同一钱包已领取份额。",
          )
        : t(
            "Check the contract and four public receipts directly on BSC Testnet. No wallet, signature or upload required.",
            "直接从 BSC 测试网核对合约和四笔交易回执。无需连接钱包、签名或上传文件。",
          )
      : result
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
    <div className={featured ? "tx-layout tx-featured" : "tx-layout"}>
      <section className="panel tx-summary">
        <div className="kicker">
          <span className="dot" />
          {three
            ? t("NOVA · THREE TEST WALLETS", "NOVA · 三钱包实测")
            : featured
              ? t("NOVA · SINGLE-WALLET DEMO", "NOVA · 单钱包演示")
              : result
                ? result.guided
                  ? t("GUIDED ROUND", "单钱包演示")
                  : t("STANDARD ROUND", "普通轮次")
                : t("TRANSACTION REVIEW", "交易核验")}
        </div>
        <h1 aria-live="polite">{headline}</h1>
        {featured && error ? (
          <>
            {issue}
            <p className="tx-alternative">
              {t(
                "Open the transaction links on BscScan to inspect the senders and events. Receipt permissions are still unverified.",
                "可用下方的交易链接前往 BscScan 核对发送地址和交易事件。回执权限仍待核验。",
              )}
            </p>
          </>
        ) : (
          <p>{body}</p>
        )}
        {three && result?.complete && result.accessChecked && (
          <ol
            className="sale-steps"
            aria-label={t("Verified transactions by step", "按步骤核验的交易")}
          >
            {(["deploy", "join", "settle", "claim"] as const).map((action) => (
              <li key={action}>
                <strong>
                  {
                    result.transactions.filter((tx) => tx.action === action)
                      .length
                  }
                </strong>
                {action === "join"
                  ? t("Sealed orders", "加密认购")
                  : action === "claim"
                    ? t("Claims", "领取")
                    : actions[action]}
              </li>
            ))}
          </ol>
        )}
        {(result?.pairs || (featured && !result)) && (
          <a className="tx-jump" href="#round-transactions">
            {result?.pairs
              ? t("View transactions and access", "查看交易和权限")
              : t(
                  "View " + rows.length + " transaction links",
                  "查看 " + rows.length + " 笔交易链接",
                )}{" "}
            <ArrowDown />
          </a>
        )}
        {three && (
          <div className="receipt-film">
            <DemoVideo receipts t={t} />
            <small>
              {t(
                "The amounts come from the video. The public check verifies permissions without decrypting amounts.",
                "金额来自演示视频。链上核验只检查访问权限，不解密金额。",
              )}
            </small>
            <DemoReceipts t={t} />
          </div>
        )}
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
        {three && (
          <SaleSource
            runtimeHash={result?.accessChecked ? result.runtimeHash : undefined}
            t={t}
          />
        )}
        {featured && result && (
          <dl className="proof-facts">
            <div>
              <dt>{t("Contract code", "合约代码")}</dt>
              <dd>
                <CircleCheck />
                {t("Matches BlindLaunch", "与 BlindLaunch 合约一致")}
              </dd>
            </div>
            {result.accessChecked ? (
              <>
                <div>
                  <dt>
                    {t("Wallets that bid and claimed", "完成认购和领取的钱包")}
                  </dt>
                  <dd>
                    <CircleCheck />3 / 3
                  </dd>
                </div>
                <div>
                  <dt>
                    {t("Fields with public decryption", "允许公开解密的字段")}
                  </dt>
                  <dd>
                    <CircleCheck />0 / 12
                  </dd>
                </div>
                <div>
                  <dt>
                    {t("Access grants to other seats", "授权其他席位查看")}
                  </dt>
                  <dd>
                    <CircleCheck />0 / 24
                  </dd>
                </div>
              </>
            ) : (
              <div>
                <dt>{t("Bid and claim", "认购与领取")}</dt>
                <dd>
                  <CircleCheck />
                  {t("Same wallet", "同一钱包")}
                </dd>
              </div>
            )}
            {result.fee !== undefined && (
              <div>
                <dt>{t("Gas for these transactions", "所列交易的 Gas 费")}</dt>
                <dd>{result.fee} tBNB</dd>
              </div>
            )}
          </dl>
        )}
        {!featured && result && (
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
        {!featured && issue}
        <div className="tx-actions">
          {featured && busy === "verify" && (
            <progress
              value={count}
              max={rows.length + 1}
              aria-label={t("Receipt and block checks", "回执与区块核验进度")}
            />
          )}
          {busy === "verify" && (
            <p role="status">
              <RefreshCw className="spin" />
              {featured && count === 0
                ? t("Checking contract and seats…", "正在核对合约和席位…")
                : count === rows.length
                  ? three
                    ? t(
                        "Checking access and block hash…",
                        "正在核对权限和区块哈希…",
                      )
                    : t("Confirming block hash…", "正在确认区块哈希…")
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
                {result || (featured && error)
                  ? t("Check again", "重新核验")
                  : t("Verify on BSC Testnet", "在 BSC 测试网核验")}
              </>
            )}
          </button>
          <small>
            {three
              ? t(
                  "The sale contract can use four encrypted fields per wallet. These cover the bid, allocation, refund and balance. A claim alone cannot prove decryption.",
                  "合约可使用每个钱包的四项密文数据，包括认购额、分配、退款和余额。领取记录无法证明钱包已解密回执。",
                )
              : featured
                ? t(
                    "Bid and allocation amounts stay encrypted. The claim event cannot confirm that the wallet decrypted the receipt.",
                    "认购额和分配结果保持加密。链上领取记录无法证明钱包已解密私密回执。",
                  )
                : t(
                    "The check sends the public contract address and transaction hashes to a testnet node. No transaction is sent.",
                    "核验时会向测试网节点查询公开合约地址和交易哈希，不会发送交易。",
                  )}
          </small>
        </div>
      </section>
      <section
        className="panel tx-ledger"
        id="round-transactions"
        tabIndex={-1}
      >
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
        {result?.pairs && (
          <div
            className="tx-switch"
            role="group"
            aria-label={t("Group transactions", "交易显示方式")}
          >
            <button
              type="button"
              aria-pressed={group === "wallet"}
              onClick={() => setGroup("wallet")}
            >
              {t("By wallet", "按钱包")}
            </button>
            {result.accessChecked && (
              <button
                type="button"
                aria-pressed={group === "access"}
                onClick={() => setGroup("access")}
              >
                {t("Access", "查看权限")}
              </button>
            )}
            <button
              type="button"
              aria-pressed={group === "timeline"}
              onClick={() => setGroup("timeline")}
            >
              {t("Timeline", "按时间")}
            </button>
          </div>
        )}
        {result?.pairs && result.accessChecked && group === "access" ? (
          <ReceiptAccess pairs={result.pairs} t={t} />
        ) : result?.pairs && group === "wallet" ? (
          <div className="wallet-pairs">
            <p>
              {t(
                "Match each bid and claim by sender on BscScan. The video timestamps open the corresponding receipts.",
                "在 BscScan 核对同一钱包的认购和领取地址。点击时间可跳到视频中对应的回执。",
              )}
            </p>
            {result.pairs.map(({ seat, account, bid, claim }) => (
              <div key={account} className="wallet-pair">
                <div className="between">
                  <strong>
                    {t("Wallet ", "钱包 ")}
                    {receiptChapter(seat).wallet}
                  </strong>
                  <a
                    className="pair-film"
                    href={receiptChapter(seat).href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t(
                      `Watch wallet ${receiptChapter(seat).wallet} at ${receiptChapter(seat).time}`,
                      `观看钱包 ${receiptChapter(seat).wallet} 的回执，${receiptChapter(seat).time}`,
                    )}
                  >
                    <CirclePlay />
                    {receiptChapter(seat).time}
                  </a>
                  <a
                    href={testnet.explorer + "address/" + account}
                    target="_blank"
                    rel="noreferrer"
                    title={account}
                  >
                    <code>{short(account)}</code>
                    <ArrowUpRight />
                  </a>
                </div>
                <div className="pair-links">
                  {(
                    [
                      ["join", bid],
                      ["claim", claim],
                    ] as const
                  ).map(([action, hash]) => (
                    <a
                      key={hash}
                      href={testnet.explorer + "tx/" + hash}
                      title={hash}
                      aria-label={label(action, seat) + " · " + short(hash)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {actions[action]} <code>{short(hash)}</code>
                      <ArrowUpRight />
                    </a>
                  ))}
                </div>
              </div>
            ))}
            <div className="pair-common">
              {rows
                .filter(
                  ({ action }) => action === "deploy" || action === "settle",
                )
                .map(({ action, hash }) => (
                  <a
                    key={hash}
                    title={hash}
                    href={testnet.explorer + "tx/" + hash}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {actions[action]} <ArrowUpRight />
                  </a>
                ))}
            </div>
          </div>
        ) : (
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
        )}
        {featured && (!result?.pairs || group === "timeline") && (
          <small>
            {t(
              "Open any transaction to inspect it on BscScan.",
              "点击任意一笔，在 BscScan 查看原始交易。",
            )}
          </small>
        )}
        <div className="tx-options">
          {!featured && choose}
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
          {featured ? (
            <a href={reviewQuery}>
              {t("Verify other records", "核验其他记录")} <ArrowUpRight />
            </a>
          ) : (
            <button type="button" onClick={clear} disabled={!!busy}>
              {t("Clear", "清空")}
            </button>
          )}
        </div>
        {result && (
          <TransactionShare
            viewer
            featured={featured}
            t={t}
            address={result.address}
            items={rows}
          />
        )}
      </section>
    </div>
  );
}
