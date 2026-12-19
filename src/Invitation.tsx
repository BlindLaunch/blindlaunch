import {
  ArrowUpRight,
  Check,
  Clock3,
  LockKeyhole,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import type { useSale } from "./useSale";
import type { PublicView } from "./usePublicRound";
import { RoundInspector } from "./PublicRoundPanel";
import { RoundClock } from "./TestnetSetup";
import { short } from "./model";
import { testnet } from "./testnet.mts";
import Orbit from "./Orbit";
import "./invitation.css";

type Props = {
  s: ReturnType<typeof useSale>;
  view: PublicView;
  t: (en: string, zh: string) => string;
  start: () => void;
  demo: () => void;
  walletLabel: string;
};

export default function Invitation({
  s,
  view,
  t,
  start,
  demo,
  walletLabel,
}: Props) {
  const { round, dirty, busy } = view;
  const count = round?.seats.length ?? 0;
  const expired = !!round?.deadline && round.timestamp >= round.deadline;
  const closed = count === 3 || expired;
  const complete = !!round?.settled && round.claims === round.eligible;
  const checking = !round && busy;
  const phase = !round
    ? dirty
      ? "edit"
      : checking
        ? "loading"
        : "error"
    : round.settled
      ? "settled"
      : closed
        ? "closed"
        : "open";
  const [heading, detail] = {
    edit: [
      t("Check the new address", "核对新地址"),
      t(
        "Inspect the new link below or return to the original invitation.",
        "请核对新链接，或返回原邀请。",
      ),
    ],
    loading: [
      t("Checking this round…", "正在核对轮次…"),
      t(
        "Reading the contract and seats at one testnet block. Your wallet stays disconnected.",
        "正在读取同一区块的合约代码和席位，无需连接钱包。",
      ),
    ],
    error: [
      t("Round not verified", "轮次未核实"),
      t(
        "Check the invitation or retry the public read. No wallet is needed.",
        "请核对邀请链接或重试，无需连接钱包。",
      ),
    ],
    open: [
      count === 2
        ? t("One seat left", "仅剩 1 席")
        : count === 1
          ? t("Two seats left", "还剩 2 席")
          : t("All three seats open", "3 个席位均可认购"),
      !count
        ? t(
            "The first bid starts a 10-minute window. Connecting does not place a bid.",
            "首笔认购开始 10 分钟计时。连接钱包不会提交认购。",
          )
        : round?.guided
          ? t(
              "Two public examples are in. The last bid is encrypted. Connecting does not reserve the seat.",
              "前两席是公开样例，最后一笔将加密提交。连接钱包不会占用席位。",
            )
          : t(
              "Connect to check your seat or submit an encrypted bid. Connecting does not reserve a seat.",
              "连接后可核对自己的席位或加密认购。连接钱包不会占用席位。",
            ),
    ],
    closed: [
      count === 3
        ? t("All seats filled", "三席已满")
        : t("Bidding ended", "认购已截止"),
      t(
        "No more bids can enter. Anyone can settle the round. Only bidders can claim.",
        "本轮不再接受认购。任何人都可结算，只有参与者可以领取。",
      ),
    ],
    settled: [
      !round?.eligible
        ? t("No personal bids", "无个人认购")
        : complete
          ? t("All claims complete", "领取已完成")
          : t("Round settled", "本轮已结算"),
      !round?.eligible
        ? t(
            "The round ended without a personal bid. There is no private receipt to open.",
            "本轮没有个人认购，无个人回执可读取。",
          )
        : complete
          ? t(
              "Use the original bidding account to read your private receipt.",
              "使用原认购账号连接后，可读取你的私密回执。",
            )
          : t(
              "Use the original bidding account to claim or read your receipt.",
              "使用原认购账号连接后，可领取份额或读取回执。",
            ),
    ],
  }[phase];
  return (
    <div className="setup-grid invite-grid">
      <section
        className="round-preview bid invite-panel"
        aria-labelledby="invite-title"
        data-phase={phase}
      >
        <div className="hero">
          <Orbit />
          <div className="kicker">
            <span className="dot" />
            BSC TESTNET · 97
          </div>
          <h1>{round ? "Nova Protocol" : t("Round invitation", "轮次邀请")}</h1>
          <div className="nova-facts">
            {round ? (
              <>
                <b>3,000 NOVA</b>
                <i />
                {round.guided
                  ? t("Guided", "单钱包演示")
                  : t("Standard", "普通轮次")}
              </>
            ) : (
              t("Read-only preview", "只读预览")
            )}
          </div>
        </div>
        <div className="preview-body">
          <div className="between invite-meta">
            {round ? (
              <a
                href={testnet.explorer + "address/" + round.address}
                title={round.address}
                target="_blank"
                rel="noreferrer"
              >
                <ShieldCheck />
                {t("Verified code", "合约已核对")} {short(round.address)}
                <ArrowUpRight />
              </a>
            ) : (
              <span>
                <LockKeyhole />
                {t("No wallet required", "无需钱包")}
              </span>
            )}
            <button
              className="new"
              disabled={!!s.busy}
              onClick={s.clearAddress}
            >
              <RotateCcw />
              {t("New round", "新建轮次")}
            </button>
          </div>
          <div className="invite-heading" role="status">
            <h2 id="invite-title">{heading}</h2>
            {round && (
              <b>
                {count} / 3 {t("filled", "已占用")}
              </b>
            )}
          </div>
          {round && (
            <div className="invite-seats" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className={i < count ? "taken" : closed ? "ended" : ""}
                >
                  {i < count && <Check />}
                  {round.seats[i]?.example
                    ? t("Example", "样例")
                    : i < count
                      ? t("Joined", "已认购")
                      : closed
                        ? t("Closed", "已关闭")
                        : t("Open", "空席")}
                </span>
              ))}
            </div>
          )}
          <p className="invite-info">{detail}</p>
          {round && (
            <div className="invite-time">
              {closed ? (
                <>
                  <Clock3 />
                  {round.settled
                    ? t("Settled", "已结算")
                    : t("Ready for settlement", "等待结算")}
                </>
              ) : round.deadline ? (
                <RoundClock
                  t={t}
                  timestamp={round.timestamp}
                  deadline={round.deadline}
                />
              ) : (
                <>
                  <Clock3 />
                  {t("Timer has not started", "尚未开始计时")}
                </>
              )}
              <span>
                {t("Block", "区块")} #{round.block}
              </span>
            </div>
          )}
          <div className="invite-actions">
            {round?.settled && !round.eligible ? (
              <button key="new" className="primary" onClick={s.clearAddress}>
                <RotateCcw />
                {t("Create a test round", "创建测试轮次")}
              </button>
            ) : round ? (
              <button
                key="connect"
                className="primary"
                disabled={!!s.busy}
                onClick={(event) => {
                  if (event.detail <= 1) start();
                }}
              >
                <Wallet />
                {s.busy || t("Connect wallet", "连接钱包")}
                {!s.busy && walletLabel && <small>· {walletLabel}</small>}
              </button>
            ) : (
              <button
                key="inspect"
                className="primary"
                disabled={checking || !!s.busy}
                onClick={view.refresh}
              >
                <RefreshCw className={checking ? "spin" : ""} />
                {dirty
                  ? t("Restore invitation", "返回原邀请")
                  : checking
                    ? t("Checking…", "核对中…")
                    : t("Retry check", "重新核对")}
              </button>
            )}
            {s.error && (
              <p className="error" role="alert">
                {s.error}
              </p>
            )}
            <button className="try-demo" disabled={!!s.busy} onClick={demo}>
              {t("Try a local demo without a wallet", "无需钱包，先试本地演示")}
            </button>
          </div>
        </div>
      </section>
      <RoundInspector
        t={t}
        addr={s.addr}
        open={s.inspect}
        view={view}
        locked={!!s.busy}
      />
    </div>
  );
}
