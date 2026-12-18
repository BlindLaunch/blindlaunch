import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CircleCheck,
  Clock3,
  RefreshCw,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import type { useSale } from "./useSale";
import type { SavedReview } from "./journal.mts";
import { short } from "./model";
import { testnet } from "./testnet.mts";
import TransactionList from "./TransactionList";
import PublicRoundPanel from "./PublicRoundPanel";

type Translate = (en: string, zh: string) => string;
type Props = { s: ReturnType<typeof useSale>; t: Translate; start: () => void };

function guidance(review: SavedReview, t: Translate) {
  if (review.claimed)
    return t(
      "Claim confirmed. Reconnect the original wallet to decrypt your receipt privately.",
      "已领取。重新连接原钱包后，可单独授权解密回执。",
    );
  if (review.settled)
    return review.joined
      ? t(
          "The round has settled. Reconnect to claim your allocation and refund.",
          "已结算。重新连接后可领取份额和退回的积分。",
        )
      : t(
          "This round has settled. The sending account did not bid.",
          "本轮已结算。这些交易的发送账号未参与认购。",
        );
  if (review.full)
    return t(
      "All seats are filled. Anyone can settle the round.",
      "席位已满，任何人都能结算本轮。",
    );
  if (review.expired)
    return t(
      "Bidding has ended. Anyone can settle this round.",
      "认购已截止，任何人都可以结算本轮。",
    );
  if (review.joined)
    return t(
      "Bid confirmed. Settlement opens when all seats fill or bidding ends.",
      "认购已确认。席位满或认购截止后即可结算。",
    );
  return t(
    "The contract is live. Reconnect to check whether bidding is still open.",
    "合约已部署。重新连接后可查看认购是否仍开放。",
  );
}

function issue(reason: string, t: Translate) {
  if (["NO_SALE", "NO_RECEIPT", "BLOCK"].includes(reason))
    return t(
      "The contract or a receipt isn’t visible at this block yet. Check the transaction link before trying again.",
      "该区块还查不到合约或交易回执。请先查看交易链接，稍后再核对。",
    );
  if (
    [
      "OTHER_WALLET",
      "EVENT",
      "WRONG_SALE",
      "UNKNOWN_SALE",
      "BAD_ADDRESS",
      "STATE",
      "RECEIPT",
      "DUPLICATE",
    ].includes(reason)
  )
    return t(
      "Couldn’t match every link to one account and round. Inspect the transactions before continuing.",
      "未能确认所有交易均来自同一账号和轮次，请逐笔查看记录。",
    );
  return t(
    "The testnet check didn’t finish. Your saved links are still here.",
    "测试网核对未完成，暂存记录仍然保留。",
  );
}

export default function Recovery({ s, t, start }: Props) {
  const saved = s.saved!;
  const [report, show] = useState<SavedReview>();
  const [problem, fail] = useState("");
  const [checking, setChecking] = useState(false);
  const [inspect, setInspect] = useState(false);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  function stop() {
    job.current?.abort();
    job.current = null;
    setChecking(false);
  }
  async function review() {
    if (s.busy || job.current) return;
    const task = new AbortController();
    job.current = task;
    show(undefined);
    fail("");
    setChecking(true);
    try {
      const { reviewSaved } = await import("./journal.mts");
      const result = await reviewSaved(saved, task.signal);
      if (!task.signal.aborted) show(result);
    } catch (e) {
      if (!task.signal.aborted) fail(e instanceof Error ? e.message : "RPC");
    } finally {
      if (job.current === task) {
        job.current = null;
        setChecking(false);
      }
    }
  }
  const names = {
    deploy: t("Deployment", "部署"),
    join: t("Bid", "认购"),
    settle: t("Settlement", "结算"),
    claim: t("Claim", "领取"),
  };
  const discard = t(
    "Clear the saved links in this tab? This does not cancel any transaction. Check your wallet before sending another one.",
    "清除此标签页的交易记录？链上交易不会取消。再次操作前请核对钱包记录。",
  );
  return (
    <>
      <div className="grid recovery">
        <section className="panel bid">
          <div className="title">
            <h1>{t("Resume your round", "继续上次的轮次")}</h1>
            <span className="network-chip">
              <span className="dot" />
              BSC · 97
            </span>
          </div>
          <div className="resume-state">
            <div className="resume-meta">
              {t("Contract", "轮次合约")}
              <a
                href={testnet.explorer + "address/" + saved.address}
                target="_blank"
                rel="noreferrer"
                title={saved.address}
              >
                {short(saved.address)}
                <ArrowUpRight />
              </a>
            </div>
            <div role="status" aria-live="polite">
              {report ? (
                <>
                  <div className="resume-meta">
                    {t("Sender", "交易账号")}
                    <a
                      href={testnet.explorer + "address/" + report.account}
                      target="_blank"
                      rel="noreferrer"
                      title={report.account}
                    >
                      {short(report.account)}
                      <ArrowUpRight />
                    </a>
                  </div>
                  <p className="resume-guide">{guidance(report, t)}</p>
                </>
              ) : (
                <p>
                  {t(
                    "Check the saved transactions without a wallet, or reconnect the original account to continue. Neither step sends a transaction.",
                    "可以先免连钱包核对暂存交易，也可以直接重新连接原账号继续。两种操作都不会发送交易。",
                  )}
                </p>
              )}
              {!s.stored && (
                <p className="review-issue">
                  {t(
                    "Storage unavailable. Save the transaction links before refreshing or leaving.",
                    "无法暂存记录，请在刷新或离开前保存交易链接。",
                  )}
                </p>
              )}
              {problem && <p className="review-issue">{issue(problem, t)}</p>}
            </div>
          </div>
          <button
            className="check-saved"
            type="button"
            disabled={!!s.busy}
            onClick={checking ? stop : review}
          >
            {checking ? <X /> : report ? <RefreshCw /> : <ShieldCheck />}
            {checking
              ? t("Cancel check", "取消核对")
              : report
                ? t("Check again", "重新核对")
                : problem
                  ? t("Retry without wallet", "免连钱包重试")
                  : t("Check without wallet", "免连钱包核对")}
          </button>
          <button
            className="primary"
            disabled={!!s.busy}
            onClick={() => {
              stop();
              start();
            }}
          >
            {s.busy ? <RefreshCw className="spin" /> : <Wallet />}
            {s.busy || t("Connect & check", "连接钱包并核对")}
          </button>
          {s.error && (
            <p className="error" role="alert">
              {s.error}
            </p>
          )}
          <button
            className="discard"
            disabled={!!s.busy || checking}
            onClick={() => {
              if (window.confirm(discard)) s.forget();
            }}
          >
            {t("Clear saved links", "清除暂存记录")}
          </button>
        </section>
        <section className="panel saved-activity">
          <div className="title">
            <h2>{t("Saved activity", "暂存交易")}</h2>
            <span className={report ? "pill" : "saved-state"}>
              {checking ? (
                <RefreshCw className="spin" />
              ) : report ? (
                <CircleCheck />
              ) : (
                <Clock3 />
              )}
              {checking
                ? t("Checking…", "核对中…")
                : report
                  ? t("Verified", "已核对")
                  : t("Unverified", "未核对")}
            </span>
          </div>
          {report ? (
            <TransactionList
              address={saved.address}
              items={report.transactions}
              stored={s.stored}
              reviewed
              t={t}
            />
          ) : (
            <ol className="saved-list">
              {saved.links.map(({ hash, action }, i) => (
                <li key={hash}>
                  <i>0{i + 1}</i>
                  {names[action]}
                  <a
                    href={testnet.explorer + "tx/" + hash}
                    target="_blank"
                    rel="noreferrer"
                    title={hash}
                  >
                    {short(hash)}
                    <ArrowUpRight />
                  </a>
                </li>
              ))}
            </ol>
          )}
          <p className="saved-note">
            {report
              ? t("Checked at block", "核对区块")
              : t(
                  "Only public links are kept in this tab. A saved link alone cannot confirm a transaction.",
                  "当前标签页仅保留公开链接。交易是否成功需要核对链上回执。",
                )}
            {report && (
              <a
                href={testnet.explorer + "block/" + report.block}
                target="_blank"
                rel="noreferrer"
              >
                #{report.block}
                <ArrowUpRight />
              </a>
            )}
          </p>
          <button
            className="inspect-saved"
            aria-expanded={inspect}
            onClick={() => setInspect(!inspect)}
          >
            {inspect
              ? t("Hide round details", "收起轮次详情")
              : t("Inspect public seats", "查看公开席位")}
          </button>
        </section>
      </div>
      {inspect && (
        <div className="resume-inspect">
          <PublicRoundPanel t={t} addr={saved.address} />
        </div>
      )}
    </>
  );
}
