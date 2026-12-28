import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleCheck,
  ChevronDown,
  Fuel,
  Clock3,
  Copy,
  Droplets,
  FileCheck2,
  LockKeyhole,
  LogOut,
  Play,
  RefreshCw,
  ShieldCheck,
  UserRound,
  UsersRound,
  Wallet,
  X,
} from "lucide-react";
import type { useSale } from "./useSale";
import type { PublicEstimate } from "./deployment.mts";
import type { RoundBudget } from "./roundBudget.mts";
import { testnet } from "./testnet.mts";
import { short, fmt } from "./model";
import { allocate, examples } from "./allocation.mts";
import Orbit from "./Orbit";
import PublicRoundPanel from "./PublicRoundPanel";
import GuidedCheck from "./GuidedCheck";
import BrowserCheck from "./BrowserCheck";

type Sale = ReturnType<typeof useSale>;
type Translate = (en: string, zh: string) => string;
type Props = { s: Sale; t: Translate };
const faucet = "https://www.bnbchain.org/en/testnet-faucet";

function Budget({
  result,
  t,
  wallet,
}: {
  result: RoundBudget;
  t: Translate;
  wallet: boolean;
}) {
  const labels = {
    deploy: t("Deploy", "部署"),
    join: t("Bid", "认购"),
    settle: t("Settle", "结算"),
    claim: t("Claim", "领取"),
  };
  return (
    <div className="fee-result round-budget">
      <div>
        <span>{t("Est. total for 4 transactions", "预计四笔交易合计")}</span>
        <b>{result.fee} tBNB</b>
      </div>
      <div>
        <span>
          {t("1,800-credit sample", "1,800 积分公开样例")} · {result.gwei} Gwei
        </span>
        <a
          href={testnet.explorer + "block/" + result.block}
          target="_blank"
          rel="noreferrer"
        >
          #{result.block}
          <ArrowUpRight />
        </a>
      </div>
      {result.shortfall && (
        <strong className="budget-short">
          {t("Estimated shortfall for all four steps", "完成整轮预计还差")}{" "}
          {result.shortfall} tBNB
        </strong>
      )}
      <details>
        <summary>
          {t("Cost by step", "查看每笔费用")}
          <ChevronDown />
        </summary>
        <ol>
          {result.steps.map(({ action, fee }) => (
            <li key={action}>
              <span>{labels[action]}</span>
              <span>{fee} tBNB</span>
            </li>
          ))}
        </ol>
      </details>
      <p>
        {wallet
          ? t(
              "Uses your wallet’s deployment estimate and gas price. The last three steps use simulated gas. Actual costs may vary.",
              "部署费和 Gas 单价取自钱包预检，后三步用量来自公开样例模拟。实际费用可能变化。",
            )
          : t(
              "Simulated with a public example. No tBNB spent. Check your wallet for final fees.",
              "只读模拟未花费测试币。实际费用以钱包确认为准。",
            )}
      </p>
    </div>
  );
}

function FeeLine({
  t,
  guided,
  available,
  quote,
}: {
  t: Translate;
  guided: boolean;
  available: boolean;
  quote?: Sale["quote"];
}) {
  const [result, setResult] = useState<PublicEstimate | RoundBudget>();
  const [status, setStatus] = useState<
    "idle" | "pending" | "unavailable" | "mismatch"
  >("idle");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const pending = status === "pending";
  function cancel() {
    active.current?.abort();
    active.current = null;
    setStatus("idle");
  }
  async function estimate() {
    if (!available || active.current) return;
    const job = new AbortController();
    active.current = job;
    setResult(undefined);
    setStatus("pending");
    const timer = setTimeout(() => {
      if (active.current !== job) return;
      job.abort();
      active.current = null;
      setStatus("unavailable");
    }, 25000);
    try {
      if (guided) {
        const { estimateGuidedRound } = await import("./roundBudget.mts");
        job.signal.throwIfAborted();
        try {
          const budget = await estimateGuidedRound(job.signal, quote);
          if (!job.signal.aborted) {
            setResult(budget);
            setStatus("idle");
          }
          return;
        } catch (error) {
          job.signal.throwIfAborted();
          // If neither public node supports block simulation, preserve the
          // deployment-only estimate. Never replace a failed integrity check.
          if (quote || !(error instanceof Error) || error.message !== "RPC")
            throw error;
        }
      }
      const { estimateWithoutWallet } = await import("./deployment.mts");
      const fee = await estimateWithoutWallet(guided, job.signal);
      if (!job.signal.aborted) {
        setResult(fee);
        setStatus("idle");
      }
    } catch (e) {
      if (!job.signal.aborted)
        setStatus(
          e instanceof Error && e.message === "RUNTIME"
            ? "mismatch"
            : "unavailable",
        );
    } finally {
      clearTimeout(timer);
      if (active.current === job) active.current = null;
    }
  }
  return (
    <>
      <div className="faucet-line">
        {!available ? (
          <span>{t("Gas uses test tokens only", "仅用测试币支付 Gas")}</span>
        ) : (
          <button
            type="button"
            className="public-fee"
            onClick={pending ? cancel : estimate}
          >
            {pending ? (
              <RefreshCw className="spin" />
            ) : result ? (
              <RefreshCw />
            ) : (
              <Fuel />
            )}
            {pending
              ? t("Estimating… Cancel", "估算中 · 取消")
              : result
                ? guided
                  ? t("Refresh round estimate", "刷新整轮估算")
                  : t("Refresh estimate", "刷新估算")
                : status !== "idle"
                  ? t("Retry estimate", "重新估算")
                  : guided
                    ? quote
                      ? t("Estimate all 4 steps", "估算整轮费用")
                      : t("Estimate round · No wallet", "免连钱包估算整轮费用")
                    : t("Estimate fee · No wallet", "免连钱包估算部署费")}
          </button>
        )}
        <a href={faucet} target="_blank" rel="noreferrer">
          <Droplets />
          {t("Get tBNB", "领取测试币 tBNB")}
          <ArrowUpRight />
        </a>
      </div>
      <div role="status" aria-live="polite" aria-atomic="true">
        {result &&
          ("steps" in result ? (
            <Budget result={result} wallet={!!quote} t={t} />
          ) : (
            <div className="fee-result">
              <div>
                <span>{t("Est. deployment fee", "预计部署费用")}</span>
                <b>{result.fee} tBNB</b>
              </div>
              <div>
                <span>
                  {result.units} gas × {result.gwei} Gwei
                </span>
                <a
                  href={testnet.explorer + "block/" + result.block}
                  target="_blank"
                  rel="noreferrer"
                >
                  #{result.block} <ArrowUpRight />
                </a>
              </div>
              <p>
                {guided &&
                  t(
                    "Full simulation unavailable. Deployment only. ",
                    "整轮模拟暂不可用，仅显示部署费。",
                  )}
                {t(
                  "Uses the node’s current gas price. Bids, settlement and claims cost extra gas. Connect to check your balance.",
                  "按节点当前 Gas 单价估算。认购、结算和领取另需 Gas。连接后可核对余额。",
                )}
              </p>
            </div>
          ))}
        {status === "mismatch" && (
          <p className="fee-error">
            {t(
              "Simulated code did not match this build. No estimate available.",
              "模拟合约代码与当前版本不一致，无法提供估算。",
            )}
          </p>
        )}
        {status === "unavailable" && (
          <p className="fee-error">
            {quote
              ? t(
                  "Round estimate unavailable. Your wallet check covers deployment only.",
                  "整轮估算暂不可用，钱包预检仅覆盖部署费用。",
                )
              : t(
                  "Couldn’t verify a testnet estimate. Retry or use the wallet check.",
                  "暂时无法核实测试网费用。可重试，或连接后进行钱包预检。",
                )}
          </p>
        )}
      </div>
    </>
  );
}

function NetworkHelp({ t }: { t: Translate }) {
  return (
    <details className="network-help">
      <summary className="caption">
        <ShieldCheck />
        {t(
          "No transaction to connect · Network settings",
          "连接无需交易签名 · 网络设置",
        )}
        <ChevronDown />
      </summary>
      <p>
        {t(
          "If the switch fails, select this test network in your wallet, then reconnect. If it’s missing, add it manually.",
          "切换失败时，请在钱包中手动选择以下测试网，再重新连接。若列表里没有，可手动添加。",
        )}
      </p>
      <dl>
        {[
          [t("Network", "网络名称"), testnet.name],
          [t("Chain ID", "链 ID"), String(testnet.id)],
          [t("Currency", "货币符号"), testnet.currency],
          ["RPC URL", testnet.rpc],
          [t("Explorer", "浏览器"), testnet.explorer],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd dir="ltr">{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function CopyAccount({ account, t }: { account: string; t: Translate }) {
  const [result, set] = useState<"copy" | "manual">();
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(
      () => set(undefined),
      result === "copy" ? 2100 : 12000,
    );
    return () => clearTimeout(timer);
  }, [result]);
  return result === "manual" ? (
    <input
      className="manual-copy"
      readOnly
      aria-label={t("Wallet address", "钱包地址")}
      value={account}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
    />
  ) : (
    <button
      type="button"
      className="copy-account"
      title={account}
      aria-live="polite"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(account);
          set("copy");
        } catch {
          set("manual");
        }
      }}
    >
      {result === "copy" ? (
        <>
          <Check />
          {t("Copied", "已复制")}
        </>
      ) : (
        <>
          <Copy />
          {t("Copy address", "复制地址")}
        </>
      )}
    </button>
  );
}

export function PendingLink({ s, t }: Props) {
  if (!s.tx) return null;
  return (
    <>
      <a
        className="hash"
        href={testnet.explorer + "tx/" + s.tx}
        target="_blank"
        rel="noreferrer"
        title={s.tx}
      >
        {t("Review transaction", "核对交易")} {short(s.tx)} <ArrowUpRight />
      </a>
      {!s.stored && (
        <p role="alert" className="storage-warning">
          {t(
            "Storage unavailable. Save this transaction link before refreshing or leaving.",
            "无法暂存记录，请在刷新或离开前保存这笔交易的链接。",
          )}
        </p>
      )}
    </>
  );
}

export function AccountDialog({ s, t, close }: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="wallet-picker account-dialog"
      aria-labelledby="account-title"
      ref={ref}
      onClose={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <article>
        <div className="title">
          <h2 id="account-title">
            {s.walletName || t("Connected wallet", "已连接的钱包")}
          </h2>
          <button aria-label={t("Close", "关闭")} onClick={close}>
            <X />
          </button>
        </div>
        <p>BSC Testnet · 97</p>
        <code>{s.wallet?.account}</code>
        {s.wallet && <CopyAccount account={s.wallet.account} t={t} />}
        {s.tx && (
          <p>
            {t(
              "A transaction is awaiting confirmation. Save its hash before disconnecting.",
              "有一笔交易待确认，请先保存交易哈希。",
            )}
          </p>
        )}
        {s.confirmed.length > 0 && (
          <p>
            {t(
              "Save your transaction links before disconnecting. Disconnecting clears this session’s list.",
              "断开会清空本次交易列表，需要保留时请先导出记录。",
            )}
          </p>
        )}
        <button
          className="wallet-retry"
          onClick={() => {
            close();
            s.disconnect();
          }}
        >
          <LogOut />
          {t("Disconnect", "断开连接")}
        </button>
      </article>
    </dialog>
  );
}

export function RoundClock({
  deadline,
  timestamp,
  t,
}: {
  deadline: number;
  timestamp: number;
  t: Translate;
}) {
  const [clock, setClock] = useState({ timestamp, elapsed: 0 });
  useEffect(() => {
    const at = performance.now();
    function update() {
      setClock({
        timestamp,
        elapsed: Math.floor((performance.now() - at) / 1000),
      });
    }
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [timestamp]);
  const left = Math.max(
    0,
    deadline - timestamp - (clock.timestamp === timestamp ? clock.elapsed : 0),
  );
  return (
    <span className={"round-clock" + (left <= 90 ? " soon" : "")}>
      <Clock3 />
      {left === 0 ? (
        t("Checking deadline…", "等待区块确认截止时间…")
      ) : (
        <>
          {t("Bidding ends in", "距截止约")}{" "}
          <b>
            {String(Math.floor(left / 60)).padStart(2, "0")}:
            {String(left % 60).padStart(2, "0")}
          </b>
        </>
      )}
    </span>
  );
}

function SampleSplit({ t, available }: { t: Translate; available: boolean }) {
  const [bid, setBid] = useState(examples[0][2]);
  const { allocation, refund } = allocate([examples[0][0], examples[0][1], bid])
    .orders[2];
  return (
    <div className="split-trial" id="guided-trial">
      <div className="split-choices">
        <b>{t("Preview only", "仅供试算")}</b>
        <div role="group" aria-label={t("Sample credits", "试算积分")}>
          {[900, 1800, 3000].map((v) => (
            <button key={v} aria-pressed={v === bid} onClick={() => setBid(v)}>
              {fmt(v)}
            </button>
          ))}
        </div>
      </div>
      <div className="split-bar" aria-hidden="true">
        <i style={{ width: (allocation * 100) / bid + "%" }} />
      </div>
      <div className="split-values" aria-live="polite">
        <span>
          {t("Fill", "分配")} <b>{fmt(allocation)} NOVA</b>
        </span>
        <span>
          {t("Refund", "退回")}{" "}
          <b>
            {fmt(refund)} {t("credits", "积分")}
          </b>
        </span>
      </div>
      <p className="sample-boundary">
        {t(
          "These examples never set your wallet bid.",
          "这里只演示怎么分。上链认购时需另外输入金额。",
        )}
      </p>
      {available && (
        <details className="guided-tools">
          <summary>
            {t("Try without a wallet", "免钱包演练")} <ChevronDown />
          </summary>
          <GuidedCheck key={bid} bid={bid} t={t} />
        </details>
      )}
    </div>
  );
}
function Preview({ s, t }: Props) {
  return (
    <section className="round-preview">
      <div className="hero">
        <Orbit />
        <div className="kicker">
          <span className="dot" />
          {t("SAMPLE SALE · TEST CREDITS", "模拟发行 · 仅用测试积分")}
        </div>
        <h2>Nova Protocol</h2>
        <div className="nova-facts">
          <b>3,000 NOVA</b>
          <i /> {t("3 seats", "3 个席位")}
        </div>
      </div>
      <div className="preview-body">
        <div className="between">
          <h3>{t("Seat plan", "席位安排")}</h3>
          <span>
            <Clock3 />
            {t("10 min window", "认购时间 10 分钟")}
          </span>
        </div>
        {[0, 1, 2].map((i) => {
          const mine = s.guided && i === 2;
          const sample = s.guided && !mine;
          return (
            <div key={i} className={"planned-seat" + (mine ? " yours" : "")}>
              <i>0{i + 1}</i>
              <b>
                {mine
                  ? t("Last seat", "最后一席")
                  : sample
                    ? t("Public example", "公开样例")
                    : t("Open seat", "待认购")}
              </b>
              <span>
                {sample ? (
                  <>
                    {i === 0 ? "600" : "2,400"} {t("credits", "积分")}
                  </>
                ) : (
                  <>
                    <LockKeyhole />
                    {t("Sealed bid", "加密认购")}
                  </>
                )}
              </span>
            </div>
          );
        })}
        {s.guided ? (
          <SampleSplit t={t} available={!s.wallet && !s.busy && !s.tx} />
        ) : (
          <p className="preview-note">
            {t(
              "Share the round link with two other participants after deployment. Seats are filled in order of submission.",
              "部署后将链接发给另外两个参与者。席位按提交顺序分配。",
            )}
          </p>
        )}
      </div>
    </section>
  );
}

export default function TestnetSetup({
  s,
  t,
  walletLabel,
  start,
  demo,
}: Props & { walletLabel: string; start: () => void; demo: () => void }) {
  const { wallet, quote: q, guided, busy } = s;
  const step = !wallet ? 0 : q?.funded || s.tx ? 2 : 1;
  const low = q && !q.funded;
  const name = s.walletName || walletLabel || t("Browser wallet", "浏览器钱包");
  const modes = [
    {
      value: true,
      title: t("One wallet", "单钱包演示"),
      desc: t("2 public examples", "另两席用公开样例"),
      icon: UserRound,
    },
    {
      value: false,
      title: t("Three wallets", "三钱包协作"),
      desc: t("Invite 2 participants", "邀请另外两人参与"),
      icon: UsersRound,
    },
  ];
  return (
    <>
      <div className="setup-grid">
        <section
          className="panel bid setup-panel"
          tabIndex={-1}
          aria-labelledby="setup-title"
        >
          <div className="title">
            <h1 id="setup-title">
              {t("Try a private token sale", "用测试钱包体验私密认购")}
            </h1>
            <span className="network-chip">
              <span className="dot" />
              BSC · 97
            </span>
          </div>
          <p className="setup-purpose">
            {guided
              ? t(
                  "Take the last seat alongside two example bids. Open your private receipt to see your allocation and refund.",
                  "前两席使用公开样例。认购最后一席，查看你的分配和退款。",
                )
              : t(
                  "Invite two other wallets. Each bidder submits a private amount and opens their own receipt.",
                  "邀请另外两个钱包。各自加密认购，分别查看自己的回执。",
                )}
          </p>
          {guided && !wallet && !busy && !s.tx && (
            <button
              className="jump-to-trial"
              type="button"
              onClick={() => {
                const trial = document.getElementById("guided-trial");
                const tools =
                  trial?.querySelector<HTMLDetailsElement>(".guided-tools");
                if (tools) tools.open = true;
                trial
                  ?.querySelector<HTMLButtonElement>(
                    ".split-choices [aria-pressed=true]",
                  )
                  ?.focus({ preventScroll: true });
                trial?.scrollIntoView({ block: "center" });
              }}
            >
              <Play />
              {t("Rehearse without a wallet", "免钱包演练")}
              <ArrowRight />
            </button>
          )}
          {!s.wallet && (
            <a className="studio-route" href="?view=studio">
              {t(
                "Create a custom sale · 2–8 wallets →",
                "自定义活动 · 支持 2–8 个钱包 →",
              )}
            </a>
          )}
          <ol className="setup-steps">
            {[
              t("Connect", "连接钱包"),
              t("Check", "部署预检"),
              t("Deploy", "确认部署"),
            ].map((title, i) => (
              <li
                key={i}
                aria-current={i === step ? "step" : undefined}
                className={i < step ? "passed" : ""}
              >
                <i>{i < step ? <Check /> : i + 1}</i>
                {title}
              </li>
            ))}
          </ol>
          <div
            className="round-kind"
            role="group"
            aria-label={t("Round type", "轮次类型")}
          >
            {modes.map(({ value, title, desc, icon: Icon }) => (
              <button
                type="button"
                key={title}
                disabled={!!busy || !!s.tx}
                aria-pressed={guided === value}
                onClick={() => s.setGuided(value)}
              >
                <Icon />
                <i>{guided === value && <Check />}</i>
                <b>{title}</b>
                <small>{desc}</small>
              </button>
            ))}
          </div>
          <p className="round-rule">
            {guided
              ? t(
                  "4 transactions (deploy, bid, settle, claim) and a signature to decrypt. The last seat is open to anyone. Bid within 10 minutes of deployment before sharing.",
                  "4 笔交易（部署、认购、结算、领取），再签名解密。最后一席对外开放，部署后 10 分钟内先认购，再分享。",
                )
              : t(
                  "The first bid starts a 10-minute window. Anyone can settle when all three seats fill or time runs out.",
                  "第一笔认购开始 10 分钟计时。满三席或到期后，任何人都可以结算。",
                )}
          </p>
          <div className="setup-wallet">
            <Wallet />
            <div>
              <b className="wallet-name">{name}</b>
              <small>
                {wallet
                  ? short(wallet.account)
                  : t("Connect a test account", "请选择测试账号")}
              </small>
            </div>
            {wallet ? (
              <CopyAccount account={wallet.account} t={t} />
            ) : (
              <span>{t("Not connected", "未连接")}</span>
            )}
          </div>
          {!busy && !s.tx && (
            <p className="setup-next" role="status">
              <ArrowRight />
              {!wallet
                ? t(
                    "Connect a test wallet to check your tBNB balance.",
                    "连接测试钱包，先检查 tBNB 余额。",
                  )
                : !q
                  ? t(
                      "Check that your test BNB covers deployment. No signature needed.",
                      "点击部署预检，核对测试币余额和部署费，无需签名。",
                    )
                  : low
                    ? t(
                        "Get test BNB and check again before deploying.",
                        "领取测试币后重新预检。",
                      )
                    : guided
                      ? t(
                          "Check the full cost first. Deployment starts the 10-minute clock.",
                          "先估算整轮费用。确认部署后，认购倒计时只有 10 分钟。",
                        )
                      : t(
                          "Deploy when ready. The first bid starts the 10-minute clock.",
                          "准备好后再部署，首笔认购开始 10 分钟计时。",
                        )}
            </p>
          )}
          {q && (
            <section className="deploy-quote" aria-live="polite">
              <div className="between">
                <strong>
                  <ShieldCheck />
                  {t("Simulated code matches", "合约代码核验通过")}
                </strong>
                {q.funded && (
                  <button
                    disabled={!!busy || !!s.tx}
                    onClick={() => s.run("check")}
                  >
                    <RefreshCw />
                    {t("Refresh estimate", "刷新估算")}
                  </button>
                )}
              </div>
              <span>
                {t("Balance", "测试币余额")}
                <b>{q.balance} tBNB</b>
              </span>
              <span>
                {t("Est. deployment fee", "预计部署费用")}
                <b>{q.fee} tBNB</b>
              </span>
              {q.previousFee && q.funded && (
                <div role="alert" className="fee-increase">
                  {t("The estimate rose from ", "原估算为 ")}
                  {q.previousFee} tBNB
                  {t(
                    ". No transaction sent. Review the new fee before continuing.",
                    "，费用已上调。尚未发起交易，请核对新费用后再继续。",
                  )}
                </div>
              )}
              {low && (
                <span className="fee-gap">
                  {t("Est. shortfall", "预计还差")}
                  <b>{q.shortfall} tBNB</b>
                </span>
              )}
              {low && (
                <em>
                  {t(
                    q.previousFee
                      ? "You need test BNB for gas. Get tBNB below, then check again."
                      : "Insufficient test BNB. Copy your address, get tBNB below, then check again.",
                    "测试币不足。复制上方地址，在下方领取 tBNB 后重新预检。",
                  )}
                </em>
              )}
            </section>
          )}
          <div className="setup-foot">
            <FeeLine
              key={
                busy || s.tx
                  ? "busy"
                  : String(guided) + (wallet ? "wallet" : "public")
              }
              t={t}
              guided={guided}
              available={!busy && !s.tx && (!wallet || (guided && !!q))}
              quote={q}
            />
            <button
              key={s.tx || step}
              className="primary"
              disabled={!!busy}
              onClick={(event) => {
                if (event.detail > 1) return;
                if (s.tx) return s.run("recheck");
                if (!wallet) return start();
                return s.run(q?.funded ? "deploy" : "check");
              }}
            >
              {busy ? (
                <RefreshCw className="spin" />
              ) : s.tx ? (
                <RefreshCw />
              ) : step === 0 ? (
                <Wallet />
              ) : step === 1 ? (
                <FileCheck2 />
              ) : (
                <ArrowRight />
              )}
              {busy ||
                (s.tx
                  ? t("Check transaction", "重新核对交易")
                  : step === 0
                    ? t("Connect wallet", "连接钱包")
                    : step === 1
                      ? t("Check setup · No signature", "部署预检 · 无需签名")
                      : guided
                        ? t("Deploy guided round", "部署单钱包演示")
                        : t("Deploy test round", "部署测试轮次"))}
            </button>
            {s.error && (
              <p className="error" role="alert">
                {s.error}
              </p>
            )}
            <PendingLink s={s} t={t} />
            {(!wallet || low) && !s.tx && (
              <button className="try-demo" disabled={!!busy} onClick={demo}>
                {low
                  ? t("Try the demo without tBNB", "无需测试币，试试本地演示")
                  : t(
                      "Try a local demo without a wallet",
                      "无需钱包，先试本地演示",
                    )}
              </button>
            )}
            {!wallet && !s.tx ? (
              <NetworkHelp t={t} />
            ) : (
              <div className="caption" aria-live="polite">
                {step === 2 ? <CircleCheck /> : <ShieldCheck />}
                {s.tx
                  ? t(
                      "Checks your existing transaction without resending it.",
                      "只核对已有交易，不会重新发送。",
                    )
                  : step === 1
                    ? t(
                        "Checks the contract, balance and gas. No transaction.",
                        "只读检查合约、余额和 Gas，不发送交易。",
                      )
                    : t(
                        "Review in your wallet. Value must be 0 tBNB. Later steps also use gas.",
                        "请在钱包核对转账金额为 0 tBNB。后续操作还需 Gas。",
                      )}
              </div>
            )}
          </div>
        </section>
        <Preview s={s} t={t} />
      </div>
      {!busy && !s.tx && (
        <div className="setup-inspect">
          <PublicRoundPanel t={t} addr="" open={s.inspect} />
        </div>
      )}
      {!s.tx && (
        <details className="optional-check">
          <summary>
            <ShieldCheck />
            {t("Check browser compatibility", "检查浏览器兼容性")}
            <ChevronDown />
          </summary>
          <BrowserCheck t={t} disabled={!!busy} />
        </details>
      )}
    </>
  );
}
