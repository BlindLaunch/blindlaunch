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
  Wallet,
  ReceiptText,
  FileCheck2,
  LockKeyhole,
} from "lucide-react";
import type { useSale } from "./useSale";
import { short, fmt } from "./model";
import { RoundClock } from "./TestnetSetup";
import PublicRoundPanel from "./PublicRoundPanel";

type Props = {
  s: ReturnType<typeof useSale>;
  t: (en: string, zh: string) => string;
};
const explorer = "https://testnet.bscscan.com/";

export function Recovery({ s, t, start }: Props & { start: () => void }) {
  const saved = s.saved!;
  const last = saved.links[saved.links.length - 1];
  return (
    <div className="grid recovery">
      <section className="panel bid">
        <div className="title">
          <h1>{t("Resume your round", "继续上次的轮次")}</h1>
          <span className="pill">
            <ShieldCheck />
            {t("Read only", "只读")}
          </span>
        </div>
        <div className="resume-state">
          <ReceiptText />
          <h3>{t("Check the last transaction", "核对上次交易")}</h3>
          <p>
            {t(
              "Reconnect the original account to check the public transactions saved in this tab. This will not submit a bid or request a signature.",
              "重新连接原账号，核对当前标签页暂存的公开交易。不会发送交易或请求签名。",
            )}
          </p>
          <a
            href={explorer + "tx/" + last.hash}
            target="_blank"
            rel="noreferrer"
          >
            {short(last.hash)} <ArrowUpRight />
          </a>
        </div>
        <button className="primary" disabled={!!s.busy} onClick={start}>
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
          disabled={!!s.busy}
          onClick={() => {
            if (
              window.confirm(
                t(
                  "Clear the saved links in this tab? This does not cancel any transaction. Check your wallet before sending another one.",
                  "清除此标签页的交易记录？链上交易不会取消。再次操作前请核对钱包记录。",
                ),
              )
            )
              s.forget();
          }}
        >
          {t("Clear saved links", "清除暂存记录")}
        </button>
      </section>
      <PublicRoundPanel addr={s.addr} t={t} open={s.inspect} />
    </div>
  );
}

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

export function RoundHint({ s, t }: Props) {
  if (!s.chain || s.tx || s.stale || s.action === "finished") return null;
  if (s.receipt)
    return (
      <div className="round-hint">
        <EyeOff />
        {t(
          "Hidden after 60 seconds or when you leave this tab.",
          "离开本标签页或 60 秒后自动隐藏。",
        )}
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
  if (s.action === "join" && s.guided)
    return (
      <div className="round-hint">
        <LockKeyhole />
        {t(
          "Last seat open to anyone. Bid before sharing.",
          "最后一席对所有人开放，请先认购再分享。",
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
