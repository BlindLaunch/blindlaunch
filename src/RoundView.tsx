import { useState, useEffect } from "react";
import {
  ArrowUpRight,
  RotateCcw,
  Copy,
  Check,
  RefreshCw,
  ShieldCheck,
  Clock3,
  EyeOff,
  X,
  CircleCheck,
  Wallet,
  FileCheck2,
  LockKeyhole,
} from "lucide-react";
import type { useSale } from "./useSale";
import { short, fmt } from "./model";
import { fillBound } from "./receipt.mts";
import { RoundClock } from "./TestnetSetup";

type Props = {
  s: ReturnType<typeof useSale>;
  t: (en: string, zh: string) => string;
};
const explorer = "https://testnet.bscscan.com/";

export function RoundControls({ s, t }: Props) {
  const { chain: c } = s;
  const [copied, setCopied] = useState<"done" | "manual">();
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(undefined), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  const invite = !!c && !s.closed && !s.settled;
  const allowShare = !!c && !s.stale && (!c.guided || s.joined || !invite);
  return (
    <div className="chainline">
      <span>BSC · 97</span>
      <a
        href={explorer + "address/" + encodeURIComponent(s.addr)}
        target="_blank"
        rel="noreferrer"
      >
        {short(s.addr)} <ArrowUpRight />
      </a>
      {allowShare && (
        <button
          className="copy-round"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                location.origin +
                  location.pathname +
                  "?sale=" +
                  encodeURIComponent(s.addr),
              );
              setCopied("done");
            } catch {
              setCopied("manual");
            }
          }}
        >
          <Copy />
          {copied === "manual"
            ? t("Copy browser URL", "请复制地址栏链接")
            : copied
              ? t("Link copied", "链接已复制")
              : invite
                ? t("Invite", "邀请参与")
                : t("Copy link", "复制链接")}
        </button>
      )}
      {c && c.deadline > 0 && invite && !s.stale && (
        <RoundClock deadline={c.deadline} timestamp={c.timestamp} t={t} />
      )}
      <button
        className="new"
        disabled={!!s.busy || !!s.tx}
        onClick={() => {
          if (
            !s.confirmed.length ||
            window.confirm(
              t(
                "Start a new round? Export your transaction links first. This will clear the saved list in this tab.",
                "确定新建轮次？记录将清空，请先导出需要保留的交易。",
              ),
            )
          )
            s.clearAddress();
        }}
      >
        <RotateCcw />
        {t("New round", "新建轮次")}
      </button>
    </div>
  );
}

export function Progress({ labels, step }: { labels: string[]; step: number }) {
  return (
    <div className="timeline">
      {labels.map((label, i) => (
        <div
          key={label}
          aria-current={i === step ? "step" : undefined}
          className={i === step ? "now" : i < step ? "past" : ""}
        >
          <i>{i < step ? <Check /> : i + 1}</i>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

export function BidProgress({ s, t }: Props) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(
      () => setElapsed(Math.floor((performance.now() - start) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, []);
  const steps = [
    ["preflight", t("Check open seats", "检查剩余席位")],
    ["encrypt", t("Encrypt bid with Zama", "用 Zama 加密认购额")],
    ["recheck", t("Recheck round and account", "复核轮次与账号")],
    ["wallet", t("Confirm in wallet", "在钱包中确认")],
  ];
  const current = steps.findIndex(([phase]) => phase === s.bidPhase);
  const handoff = s.bidPhase === "wallet";
  const hint = handoff
    ? t(
        "The transfer value should be 0 tBNB. You pay gas only. Reject the request in your wallet to stop.",
        "请核对转账金额为 0 tBNB，仅支付 Gas。如需取消，请在钱包中拒绝。",
      )
    : s.bidPhase === "encrypt"
      ? t(
          "Encryption can take a few minutes. Seats stay open to others. No transaction sent.",
          "加密可能需要几分钟，期间其他人仍可认购。尚未发送交易。",
        )
      : s.bidPhase === "recheck"
        ? t(
            "Checking that the seat is still open before asking your wallet.",
            "正在确认席位仍然开放，检查完成后才会请求钱包确认。",
          )
        : t(
            "Checking the contract and deadline before encryption. No transaction sent.",
            "正在核对合约与截止时间。尚未发送交易。",
          );
  return (
    <div className="bid-progress" data-phase={s.bidPhase}>
      <div className="bid-status">
        <span>
          {handoff
            ? t("Waiting for wallet", "等待钱包确认")
            : t("Preparing your bid", "正在准备认购")}
        </span>
        <time dateTime={"PT" + elapsed + "S"}>
          <span>{t("Elapsed", "已用")}</span>
          {String(Math.floor(elapsed / 60)).padStart(2, "0")}:
          {String(elapsed % 60).padStart(2, "0")}
        </time>
      </div>
      <ol aria-label={t("Submission steps", "提交步骤")}>
        {steps.map(([phase, title], index) => (
          <li
            key={phase}
            className={index < current ? "complete" : ""}
            aria-current={index === current ? "step" : undefined}
          >
            {index < current ? (
              <CircleCheck />
            ) : index === current ? (
              <RefreshCw className="spin" />
            ) : (
              <i>{index + 1}</i>
            )}
            {title}
          </li>
        ))}
      </ol>
      <p role="status">{hint}</p>
      {handoff ? (
        <div className="wallet-handoff">
          <Wallet />
          {t("Review the request in your wallet", "请在钱包中核对交易请求")}
        </div>
      ) : (
        <button className="cancel-bid" type="button" onClick={s.cancelBid}>
          <X />
          {t("Cancel preparation", "取消准备")}
        </button>
      )}
    </div>
  );
}

export function PrivateRead({ s, t }: Props) {
  const { phase, stop, resume, deadline } = s.readStep!;
  const [title, detail] = {
    check: [
      t("Checking your claim", "正在核对领取记录"),
      t(
        "Checking the round, your account and the encrypted receipt before requesting a signature.",
        "签名前会核对轮次、当前账号和加密回执。",
      ),
    ],
    permit: [
      t("Review the read permit", "请核对读取授权"),
      t(
        "Check the contract in your wallet before signing. This request reads your receipt and costs no gas.",
        "请在钱包中核对合约地址后签名。本次仅读取回执，不消耗 Gas。",
      ),
    ],
    resume: [
      t("Ready to decrypt?", "现在解密回执吗？"),
      t(
        "You left this tab during signing. Continue when your screen is private.",
        "签名期间你离开了本页。确认周围没人能看到你的屏幕后再继续。",
      ),
    ],
    decrypt: [
      t("Decrypting your receipt", "正在解密回执"),
      t(
        "Stay on this tab while we check your allocation and refund. Leaving stops this read.",
        "正在核对分配和退款。请留在本页，离开会停止读取。",
      ),
    ],
  }[phase];
  return (
    <div className="private-read" data-phase={phase}>
      <div role="status">
        <h3>
          {resume ? <EyeOff /> : <RefreshCw className="spin" />}
          {title}
        </h3>
        <p>{detail}</p>
      </div>
      <dl>
        <div>
          <dt>{t("Wallet", "当前钱包")}</dt>
          <dd>{short(s.wallet!.account)}</dd>
        </div>
        <div>
          <dt>{t("Round contract", "轮次合约")}</dt>
          <dd>{s.addr}</dd>
        </div>
      </dl>
      <div className="read-actions">
        {resume && (
          <button type="button" className="primary" onClick={resume}>
            <LockKeyhole />
            {t("Continue decryption", "继续解密")}
            {deadline && <SecondsLeft deadline={deadline} t={t} />}
          </button>
        )}
        <button type="button" className="stop-read" onClick={stop}>
          <X />
          {t("Stop reading", "停止读取")}
        </button>
      </div>
    </div>
  );
}

function SecondsLeft({ deadline, t }: { deadline: number; t: Props["t"] }) {
  const remaining = () =>
    Math.min(60, Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
  const [seconds, setSeconds] = useState(remaining);
  useEffect(() => {
    const tick = () => setSeconds(remaining());
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [deadline]);
  return (
    <time dateTime={"PT" + seconds + "S"}>
      {seconds}
      {t("s", " 秒")}
    </time>
  );
}

export function ReceiptChecks({ s, t }: Props) {
  const { bid, allocation, credits } = s.receipt!;
  const bound = fillBound(bid, s.guided, s.players.length);
  return (
    <details className="receipt-checks">
      <summary>{t("How was this checked?", "核对了哪些数据？")}</summary>
      <p>
        {s.guided
          ? t(
              "The 600-unit example fills in full. You receive your bid up to half of the remaining 2,400 NOVA.",
              "600 份的示例订单可全额分配。你最多能拿到剩余 2,400 份的一半，认购不足 1,200 份时按认购额分配。",
            )
          : t(
              "We check the minimum fill using the seat count. Other bids stay private, so this check cannot confirm the exact split.",
              "按参与席位数核对最低份额。其他认购额保密，无法据此还原完整分配。",
            )}
      </p>
      <div>
        <span>
          {s.guided
            ? t("Expected fill", "应分配")
            : t("Minimum fill", "最低份额")}
        </span>
        <b>{fmt(bound)} NOVA</b>
      </div>
      <div>
        <span>{t("Credits left", "剩余积分")}</span>
        <b>
          3,000 − {fmt(allocation)} = {fmt(credits)}
        </b>
      </div>
    </details>
  );
}

export function RoundHint({ s, t }: Props) {
  if (s.bidPhase || s.readStep) return null;
  if (s.readNotice && !s.stale && s.action === "reveal")
    return (
      <div className="round-hint read-notice" role="status">
        <EyeOff />
        {
          {
            wallet: t(
              "Read stopped. Reject any open signature request in your wallet.",
              "已停止读取。如钱包仍在请求签名，请在钱包中拒绝。",
            ),
            stopped: t(
              "Read stopped. Your claim is unchanged.",
              "已停止读取，不影响已领取的份额。",
            ),
            expired: t(
              "The 60-second window closed. Start a new read when ready.",
              "已超过 60 秒，请在方便时重新读取。",
            ),
            away: t(
              "Read stopped when you left this tab. Your receipt stays hidden.",
              "离开本页后已停止读取，回执仍然隐藏。",
            ),
          }[s.readNotice]
        }
      </div>
    );
  if (s.cancelledBid && s.action === "join" && !s.stale)
    return (
      <div role="status" className="round-hint bid-stopped">
        <CircleCheck />
        {t(
          "Cancelled. No transaction sent. You can edit your bid.",
          "已取消，未发送交易。你可以继续修改认购额。",
        )}
      </div>
    );
  if (!s.chain || s.tx || s.stale || s.action === "finished") return null;
  if (s.receipt)
    return (
      <div className="round-hint receipt-clock">
        <EyeOff />
        <span>{t("Hides when you leave or in", "离开本页即隐藏，剩余")}</span>
        <SecondsLeft deadline={s.visibleUntil} t={t} />
      </div>
    );
  if (s.action === "reveal")
    return (
      <div className="round-hint">
        <FileCheck2 />
        {t(
          "Private read · wallet signature only · no gas",
          "私密读取 · 仅需钱包签名 · 不消耗 Gas",
        )}
      </div>
    );
  if (s.action === "waiting")
    return (
      <div className="round-hint">
        <Clock3 />
        {t(
          "Auto-refresh every 12 seconds · no signature",
          "每 12 秒自动刷新 · 无需签名",
        )}
      </div>
    );
  if (
    s.action === "join" &&
    s.chain.deadline &&
    s.chain.deadline - s.chain.timestamp <= 90
  )
    return (
      <div role="status" className="round-hint bid-urgent">
        <Clock3 />
        {t(
          "Bidding ends soon. Encryption may take longer than the time left.",
          "认购即将截止，加密可能来不及完成。",
        )}
      </div>
    );
  if (s.action === "join" && s.guided)
    return (
      <div className="round-hint">
        <LockKeyhole />
        {t(
          "Use test credits. Bid before sharing the open seat. The transaction sends 0 tBNB plus gas.",
          "用测试积分认购，转账金额应为 0 tBNB，另付测试网 Gas。最后一席对外开放，请先认购再分享。",
        )}
      </div>
    );
  return (
    <div className="round-hint">
      <Wallet />
      {t(
        "Wallet transaction · 0 tBNB value plus gas",
        "钱包交易 · 转账金额为 0，仅支付测试网 Gas",
      )}
    </div>
  );
}

export function BlockStatus({ s, t }: Props) {
  return (
    <div className="block-status">
      <span>
        {s.stale
          ? t("Last known block", "上次核对区块")
          : t("Checked at block", "已核对区块")}
        {s.chain && (
          <a
            href={explorer + "block/" + s.chain.block}
            rel="noreferrer"
            target="_blank"
          >
            #{s.chain.block}
            <ArrowUpRight />
          </a>
        )}
      </span>
      {!s.receipt && (
        <button
          type="button"
          disabled={!!s.busy || !!s.tx}
          onClick={() => s.run("refresh")}
        >
          <RefreshCw />
          {t("Refresh", "刷新")}
        </button>
      )}
    </div>
  );
}

export function FillBreakdown({ s, t }: Props) {
  const r = s.receipt!;
  const percent = r.bid ? (100 * r.allocation) / r.bid : 0;
  return (
    <div className="fill-breakdown">
      <div className="split-bar" aria-hidden="true">
        <i style={{ width: percent + "%" }} />
      </div>
      <div className="split-values">
        <span>
          {t("Spent", "已用")} <b>{fmt(r.allocation)}</b>
        </span>
        <span>
          {t("Refund", "退回")} <b>{fmt(r.refund)}</b>
        </span>
      </div>
      <div className="reconciled">
        <ShieldCheck />
        {s.live
          ? t("Bid checked", "已核对认购额")
          : t("Sample bid", "模拟认购额")}{" "}
        <b>
          {fmt(r.allocation)} + {fmt(r.refund)} = {fmt(r.bid)}
        </b>
      </div>
    </div>
  );
}
