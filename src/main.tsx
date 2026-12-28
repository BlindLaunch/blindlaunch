import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  Zap,
  ListOrdered,
  Calculator,
  Columns2,
  ArrowUpRight,
  ChevronRight,
  ChevronDown,
  CircleHelp,
  Clock3,
  Eye,
  EyeOff,
  Globe2,
  LockKeyhole,
  ShieldCheck,
  Wallet,
  UsersRound,
  RefreshCw,
  RotateCcw,
  Boxes,
  Fingerprint,
  CircleCheck,
  ScanLine,
  Activity,
  Orbit as OrbitIcon,
  Rows3,
  BadgeCheck,
} from "lucide-react";
import "@fontsource-variable/manrope";
import "@fontsource-variable/space-grotesk";
import "./style.css";
import Orbit from "./Orbit";
import OrderVisibility from "./OrderVisibility";
import DemoVideo from "./DemoVideo";
import Verifier from "./Verifier";
import Comparison from "./Comparison";
import Trace from "./Trace.tsx";
import { useReview } from "./Review";
import { reviewPrefix } from "./reviewFile.mts";
import Invitation from "./Invitation";
import { usePublicRound } from "./usePublicRound";
import TransactionList from "./TransactionList";
import AllocationLab from "./AllocationLab";
import { allocate, examples } from "./allocation.mts";
import { exampleName } from "./fillRange.mts";
import { useWalletPicker } from "./WalletPicker";
import TestnetSetup, { AccountDialog, PendingLink } from "./TestnetSetup";
import "./setup.css";
import Recovery from "./Recovery";
import {
  RoundControls,
  BidProgress,
  PrivateRead,
  ReceiptChecks,
  Progress,
  RoundHint,
  BlockStatus,
  FillBreakdown,
} from "./RoundView";
import "./round.css";
import { useSale } from "./useSale";
import { fmt, short } from "./model";
import { DemoMath, SplitReason } from "./DemoMath";
import { rehearsalQuery } from "./guidedUrl.mts";
import { reviewQuery, threeQuery } from "./journalUrl.mts";
import "./demo.css";
import "./onboarding.css";
import { BidReplay, DemoBalance, LocalOrder } from "./LocalOrder";
import "./localOrder.css";
import "./saleIntro.css";

const Studio = React.lazy(() => import("./Studio.tsx"));
const ReadOnly = React.lazy(() => import("./ReadOnly"));
function Root() {
  const [en, setEn] = useState(() => {
    const defaultEnglish = !navigator.language.toLowerCase().startsWith("zh");
    try {
      const saved = localStorage.getItem("language");
      return saved === "en" || saved === "zh" ? saved === "en" : defaultEnglish;
    } catch {
      return defaultEnglish;
    }
  });
  const t = (a: string, b: string) => (en ? a : b);
  useEffect(() => {
    document.documentElement.lang = en ? "en" : "zh-CN";
  }, [en]);
  useEffect(() => {
    function syncLanguage(event: StorageEvent) {
      if (event.key !== "language") return;
      try {
        if (event.storageArea !== localStorage) return;
        const saved = localStorage.getItem("language");
        if (saved === "en" || saved === "zh") setEn(saved === "en");
      } catch {
        /* Keep the current language when storage is blocked. */
      }
    }
    window.addEventListener("storage", syncLanguage);
    return () => window.removeEventListener("storage", syncLanguage);
  }, []);
  function selectLanguage(english: boolean) {
    setEn(english);
    try {
      localStorage.setItem("language", english ? "en" : "zh");
    } catch {
      /* In-memory preference for restricted browsers. */
    }
  }
  const views = new URLSearchParams(location.search).getAll("view");
  const readOnlyView = (
    ["transactions", "rehearsal", "proof", "three"] as const
  ).find((view) => views.includes(view));
  if (!readOnlyView && views.length === 1 && views[0] === "studio")
    return (
      <React.Suspense
        fallback={
          <main className="frame" role="status">
            BlindLaunch · {t("Loading…", "载入中…")}
          </main>
        }
      >
        <Studio t={t} toggleLanguage={() => selectLanguage(!en)} />
      </React.Suspense>
    );
  if (readOnlyView)
    return (
      <React.Suspense
        fallback={
          <main className="frame" role="status">
            BlindLaunch · {t("Loading…", "载入中…")}
          </main>
        }
      >
        <ReadOnly
          view={readOnlyView}
          t={t}
          toggleLanguage={() => selectLanguage(!en)}
        />
      </React.Suspense>
    );
  return <App en={en} setEn={selectLanguage} t={t} />;
}

function App({
  en,
  setEn,
  t,
}: {
  en: boolean;
  setEn: (english: boolean) => void;
  t: (a: string, b: string) => string;
}) {
  const s = useSale(t);
  const invited = s.live && !s.wallet && !s.saved && !!s.addr;
  const invite = usePublicRound(invited ? s.addr : "", true);
  const blocked = invited && !invite.round;
  const demo = () => goTop("simulation");
  const wallets = useWalletPicker(
    s.live && !s.wallet && !blocked,
    (w, name) => s.run("connect", w, name),
    t,
    demo,
  );
  type Page =
    "simulation" | "verify" | "verify-b" | "testnet" | "compare" | "trace";
  const [page, setPage] = useState<Page>(() => {
    if (s.live) return "testnet";
    if (location.hash.startsWith(reviewPrefix)) return "trace";
    const hash = location.hash.slice(1);
    return hash === "verify" ||
      hash === "verify-b" ||
      hash === "compare" ||
      hash === "trace"
      ? hash
      : "simulation";
  });
  const compare = page === "compare";
  const verify = page === "verify" || page === "verify-b";
  const trace = page === "trace";
  const review = useReview(compare || trace);
  const lab = verify || compare || trace;
  const checks = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const dismiss = (e: PointerEvent) => {
      if (checks.current && !checks.current.contains(e.target as Node))
        checks.current.open = false;
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  const openLink = review.openLink;
  useEffect(() => {
    if (s.live) return;
    function visitReport() {
      if (!location.hash.startsWith(reviewPrefix)) return;
      if (location.search)
        history.replaceState(null, "", location.pathname + location.hash);
      openLink(location.hash);
      setPage("trace");
      window.scrollTo(0, 0);
    }
    visitReport();
    window.addEventListener("hashchange", visitReport);
    return () => window.removeEventListener("hashchange", visitReport);
  }, [s.live, openLink]);
  // Fragment-only links can navigate a tab that already has the app open.
  // Keep an active round, recovery or wallet action in its current view.
  useEffect(() => {
    function followView() {
      if (s.busy || s.addr || s.saved || s.tx || location.search) return;
      const hash = location.hash.slice(1);
      if (
        hash === "" ||
        hash === "simulation" ||
        hash === "testnet" ||
        hash === "verify" ||
        hash === "verify-b" ||
        hash === "compare" ||
        hash === "trace"
      ) {
        if (hash !== page) goTop(hash || "simulation");
      }
    }
    window.addEventListener("hashchange", followView);
    return () => window.removeEventListener("hashchange", followView);
  });
  function choose(mode: Page) {
    if (checks.current) checks.current.open = false;
    setPage(mode);
    s.toggle(mode === "testnet");
    history.replaceState(
      null,
      "",
      location.pathname +
        location.search +
        (mode === "verify" ||
        mode === "verify-b" ||
        mode === "compare" ||
        mode === "trace" ||
        (mode === "testnet" && !s.addr)
          ? "#" + mode
          : ""),
    );
  }
  const [accountOpen, showAccount] = useState(false);
  useEffect(() => {
    if (!s.wallet) showAccount(false);
  }, [s.wallet]);
  const [help, setHelp] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (help) {
      dlg.current?.showModal();
      dlg.current?.scrollTo(0, 0);
    } else dlg.current?.close();
  }, [help]);
  const demoRound = !s.live && s.valid ? exampleName(s.sample) : undefined;
  function goTop(mode: Page) {
    choose(mode);
    window.scrollTo(0, 0);
  }
  const self = t("You", "你");
  const labels = {
    connect: t("Connect wallet", "连接钱包"),
    deploy: s.guided
      ? t("Deploy guided round", "部署单钱包演示")
      : t("Deploy test round", "部署测试轮次"),
    refresh: t("Load round", "加载本轮数据"),
    join: s.live
      ? t("Encrypt & submit", "加密并提交")
      : t("Step by step", "分步体验"),
    waiting: t("Refresh round", "刷新轮次"),
    settle: t("Settle round", "结算本轮"),
    claim: t("Claim allocation", "领取份额和退款"),
    finished: t("Round closed", "本轮已结束"),
    reveal: s.live
      ? t("Decrypt my receipt", "解密我的回执")
      : t("Reveal my receipt", "查看我的模拟回执"),
    done: s.live ? t("Hide receipt", "隐藏回执") : t("Run again", "再试一次"),
  };
  const steps = [
    t("Bid", "认购"),
    t("Settle", "结算"),
    t("Claim", "领取"),
    t("Receipt", "回执"),
  ];
  const step = s.receipt
    ? 4
    : s.claimed
      ? 3
      : s.settled
        ? 2
        : s.joined || s.closed
          ? 1
          : 0;
  const preview = s.action === "join";
  const c = s.chain;
  const receipt = s.receipt;
  const [mathOpen, setMathOpen] = useState(false);
  const [publicExample, setPublicExample] = useState(false);
  // Only the local, unsubmitted example can illustrate an open order book.
  const beforeBid = page === "simulation" && !s.live && preview && !s.joined;
  const showExample = beforeBid && publicExample && s.valid;
  const projected = showExample ? allocate(s.sample).orders[2] : null;
  useEffect(() => {
    if (!beforeBid || !s.valid) setPublicExample(false);
  }, [beforeBid, s.valid]);
  const canExplain = !s.live && !!receipt;
  const showMath = canExplain && mathOpen;
  function openLocalReceipt() {
    s.showLocalReceipt();
    focusPanel(".demo-page .receipt-hero");
  }
  useEffect(() => {
    setMathOpen(false);
  }, [receipt]);
  function focusPanel(selector: string) {
    requestAnimationFrame(() => {
      const panel = document.querySelector<HTMLElement>(selector);
      if (!panel) return;
      panel.focus({ preventScroll: true });
      panel.scrollIntoView({ block: "nearest" });
    });
  }
  const info = {
    connect: t(
      "Use a browser wallet on BSC Testnet (97). Only test BNB is used for gas.",
      "请用浏览器钱包连接 BSC 测试网（97），仅需 tBNB 支付 Gas。",
    ),
    deploy: "",
    refresh: t(
      "Read the round and verify its bytecode before joining.",
      "读取轮次，核验合约代码后再参与。",
    ),
    waiting: t(
      "Invite the remaining bidders. Settlement opens when all seats fill or the timer ends.",
      "可将邀请链接发给其他参与者。满三席或倒计时结束后即可结算。",
    ),
    settle: !s.live
      ? t(
          "Your bid is in. The public book still hides all three amounts. Settle to apply the same rule to everyone.",
          "你已认购，公开认购簿仍隐藏三笔金额。下一步按同一规则为三人计算份额。",
        )
      : !s.joined
        ? t(
            "You did not bid. You can settle for the participants, but you will receive no allocation.",
            "你未参与认购。你可以为其他参与者结算，本账号不会获得份额。",
          )
        : t(
            "The contract calculates allocations and refunds on encrypted bids. You can claim after settlement.",
            "合约对加密认购额计算份额和退款，结算后即可领取。",
          ),
    claim: !s.live
      ? t(
          "The split is ready. Claim your sample NOVA and any unused bid credits.",
          "分配已完成。领取模拟份额和未用完的认购积分。",
        )
      : t(
          "Collect your NOVA and unused test credits. You can open your private receipt after the claim.",
          "领取 NOVA 和退回的测试积分。领取成功后，可以单独解密回执。",
        ),
    reveal: s.live
      ? t(
          "Your claim is complete. Review the permit for this round in your wallet to see the allocation and refund.",
          "领取已完成。请核对钱包中的本轮读取授权，签名后查看分配和退款。",
        )
      : t(
          "See what you received. The public book still shows only the seats.",
          "打开模拟回执核对分配和退款，公开认购簿仍只显示席位。",
        ),
    finished: t(
      "This wallet did not bid. Only participants can open their own receipts.",
      "当前钱包没有参与本轮，只有认购者可以读取个人回执。",
    ),
    join: "",
    done: "",
  };
  const demoNames = [
    t("Bidder 1", "认购者 1"),
    t("Bidder 2", "认购者 2"),
    self,
  ];
  const action = s.action;
  const nextTask = s.tx
    ? t("Check confirmation", "核对交易确认")
    : s.stale
      ? t("Refresh round", "刷新本轮状态")
      : !c
        ? t("Check round", "核对轮次")
        : action === "join"
          ? t("Place a private bid", "提交加密认购")
          : action === "waiting"
            ? t("Wait for bids", "等待其他人认购")
            : action === "settle"
              ? t("Settle round", "结算本轮")
              : action === "claim"
                ? t("Claim your share", "领取份额和退款")
                : action === "reveal"
                  ? t("Open your receipt", "解密你的回执")
                  : action === "done"
                    ? t("Your receipt", "你的私密回执")
                    : t("Round closed", "本轮已结束");
  const promptTitle: Partial<Record<typeof action, string>> = {
    waiting: t("Bid submitted", "认购已提交"),
    settle:
      s.players.length === 3
        ? t("All three seats are filled", "三席已满")
        : t("Bidding has ended", "认购时间已结束"),
    claim: t("Your allocation is ready", "结算完成，可以领取"),
    reveal: s.live
      ? t("Your receipt is sealed", "回执已加密")
      : t("Your sample is ready", "模拟回执已生成"),
    finished: t("This round has settled", "本轮已结算"),
  };
  return (
    <>
      <header>
        <div className="frame bar launch-bar">
          <div className="brand">
            <img src="/mark.svg" alt="" />
            BlindLaunch
          </div>
          <div className="subbar">
            <div
              className="modes"
              role="group"
              aria-label={t("Launchpad views", "发行台页面")}
            >
              <button
                disabled={!!s.busy}
                className={!s.live && !lab ? "selected" : ""}
                aria-pressed={page === "simulation"}
                onClick={() => goTop("simulation")}
              >
                <OrbitIcon />
                <span>{t("Try a bid", "模拟认购")}</span>
                <span className="compact-mode">
                  {t("Try a bid", "模拟认购")}
                </span>
              </button>
              <button
                className={compare ? "selected" : ""}
                disabled={!!s.busy}
                aria-pressed={page === "compare"}
                onClick={() => goTop("compare")}
              >
                <Columns2 />
                <span>{t("Why privacy?", "为什么保密")}</span>
                <span className="compact-mode">{t("Compare", "隐私对照")}</span>
              </button>
              <button
                disabled={!!s.busy}
                className={s.live ? "selected" : ""}
                aria-pressed={page === "testnet"}
                onClick={() => goTop("testnet")}
              >
                <Boxes />
                {t("Testnet", "测试网")}
              </button>
            </div>
          </div>
          {!lab && !s.addr && !s.saved && !s.wallet && (
            <div className="proof-tools">
              <a
                className="proof-link"
                title={t(
                  "Verify 8 BSC Testnet transactions without a wallet",
                  "无需钱包，核验 8 笔测试网交易",
                )}
                aria-label={t(
                  "Verify 8 testnet transactions",
                  "核验 8 笔测试网交易",
                )}
                href={threeQuery}
                target="_blank"
                rel="noreferrer"
              >
                <BadgeCheck />
                <b>{t("Verify 8 transactions", "核验 8 笔交易")}</b>
                <b className="proof-short">{t("Verify", "链上核验")}</b>
                <ArrowUpRight />
              </a>
              <DemoVideo t={t} />
            </div>
          )}
          <div className="tools">
            <button
              className="compact-help"
              title={t("How it works", "查看分配规则")}
              aria-label={t("How it works", "查看规则")}
              onClick={() => setHelp(true)}
            >
              <CircleHelp />
            </button>
            <button className="lang" onClick={() => setEn(!en)}>
              <Globe2 />
              {en ? "中文" : "EN"}
            </button>
            {(s.live || s.addr || s.wallet || s.saved) && (
              <button
                className="wallet"
                title={
                  s.live && s.wallet
                    ? t("View account", "查看当前账号")
                    : undefined
                }
                disabled={!!s.busy || blocked}
                onClick={() => {
                  if (!s.live) {
                    goTop("testnet");
                    return;
                  }
                  if (s.wallet) showAccount(true);
                  else wallets.start();
                }}
              >
                <Wallet />
                {s.live && s.wallet
                  ? short(s.wallet.account)
                  : s.live
                    ? t("Connect wallet", "连接钱包")
                    : s.addr
                      ? t("Back to round", "返回轮次")
                      : t("Back to testnet", "返回测试网")}
              </button>
            )}
          </div>
        </div>
      </header>
      <main
        className={
          !lab && !s.live ? "frame demo-page launch-main" : "frame launch-main"
        }
      >
        <Verifier
          t={t}
          visible={verify}
          sample={page === "verify-b" ? "B" : "A"}
          select={(sample) => choose(sample === "A" ? "verify" : "verify-b")}
          receipt={!!receipt && !s.live}
          showDemo={() => goTop("simulation")}
          showTrace={() => goTop("trace")}
          showPair={() => goTop("compare")}
        />
        <Comparison
          review={review}
          t={t}
          visible={compare}
          showTrace={() => {
            goTop("trace");
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLElement>(".trace h1")
                ?.focus({ preventScroll: true }),
            );
          }}
          simulate={(bids) => {
            s.applySample(bids);
            goTop("simulation");
            if (window.matchMedia("(pointer: fine)").matches)
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLInputElement>("#amount")
                  ?.focus({ preventScroll: true }),
              );
          }}
        />
        <Trace
          review={review}
          t={t}
          visible={trace}
          showBids={() => goTop("compare")}
        />
        {s.live && s.saved ? (
          <Recovery key={s.saved.address} s={s} t={t} start={wallets.start} />
        ) : s.live && !s.addr ? (
          <TestnetSetup
            s={s}
            t={t}
            walletLabel={wallets.label}
            start={wallets.start}
            demo={demo}
          />
        ) : invited ? (
          <Invitation
            s={s}
            t={t}
            view={invite}
            walletLabel={wallets.label}
            start={wallets.start}
            demo={demo}
          />
        ) : (
          !lab && (
            <>
              <section
                className={
                  s.live
                    ? "hero round-live"
                    : canExplain
                      ? "hero receipt-hero"
                      : beforeBid
                        ? "hero sale-intro"
                        : "hero"
                }
                tabIndex={canExplain ? -1 : undefined}
                aria-labelledby={canExplain ? "local-receipt-title" : undefined}
              >
                {!canExplain && !beforeBid && <Orbit />}
                <div className="description">
                  <div className="kicker">
                    {beforeBid && (
                      <a className="studio-launch" href="?view=studio">
                        {t("+ Create sale", "＋ 创建活动")}
                      </a>
                    )}
                    <span className="dot" />
                    {!s.live ? (
                      beforeBid ? (
                        <span className="st-wallet-free">
                          {t("NO WALLET NEEDED", "无需钱包")}
                        </span>
                      ) : (
                        "NOVA"
                      )
                    ) : s.stale ? (
                      t("UPDATE NEEDED", "待刷新")
                    ) : s.settled ? (
                      t("SETTLED", "已结算")
                    ) : s.closed ? (
                      t("READY TO SETTLE", "待结算")
                    ) : s.live && !c ? (
                      t("BSC TESTNET", "BSC 测试网")
                    ) : (
                      t("OPEN FOR BIDS", "认购开放中")
                    )}
                    <span className="rule" />{" "}
                    <span>
                      {s.live && s.guided
                        ? t("GUIDED DEMO", "单钱包演示")
                        : s.live
                          ? t("TEST ROUND", "测试轮次")
                          : demoRound
                            ? t(
                                "DEMO · " + demoRound,
                                "本地模拟 · " + demoRound + " 轮",
                              )
                            : t("CUSTOM SAMPLE", "自选样例")}
                    </span>
                  </div>
                  {s.live ? (
                    <h1>
                      {nextTask} <b>NOVA</b>
                    </h1>
                  ) : (
                    <h1
                      className="bid-headline"
                      id={canExplain ? "local-receipt-title" : undefined}
                    >
                      {receipt ? (
                        <>
                          {t("You got ", "你分到 ")}
                          <span>{fmt(receipt.allocation)} NOVA</span>
                        </>
                      ) : (
                        <>
                          {showExample
                            ? t("What if orders ", "如果认购数量")
                            : t("Token sales, ", "代币认购，")}
                          <span>
                            {showExample
                              ? t("were public?", "公开呢？")
                              : t("private orders", "数量保密")}
                          </span>
                        </>
                      )}
                    </h1>
                  )}
                  {!s.live && (
                    <p>
                      {receipt
                        ? t(
                            `You requested ${fmt(receipt.bid)} NOVA. You spent ${fmt(receipt.allocation)} credits and got ${fmt(receipt.refund)} back.`,
                            `你申请了 ${fmt(receipt.bid)} 份，实际使用 ${fmt(receipt.allocation)} 积分，退回 ${fmt(receipt.refund)} 积分。`,
                          )
                        : s.joined
                          ? t(
                              "You took the last seat. Follow the steps below to see your allocation and refund.",
                              "你已占到最后一席。按下方提示完成结算和领取，查看分配与退款。",
                            )
                          : t(
                              showExample
                                ? "In a public sale, the last buyer can see earlier orders and predict their share before placing an order."
                                : "Two buyers have placed private orders. Take the last spot in this community sale to see your share and refund.",
                              showExample
                                ? "公开认购时，最后入场的人能看到前两笔订单，在下单前就能算出自己能分多少。"
                                : "社区向三人分配 3,000 份 NOVA，前两笔认购量保密。填入你的数量，试算能分到多少、退回多少积分。",
                            )}
                    </p>
                  )}
                  <div className="stats">
                    <div>
                      <small>{t("Token supply", "发行总量")}</small>
                      <strong>
                        3,000 <em>NOVA</em>
                      </strong>
                    </div>
                    <div>
                      <small>{t("Unit price", "认购单价")}</small>
                      <strong>
                        1 <em>{t("credit", "积分")}</em>
                      </strong>
                    </div>
                    <div>
                      <small>{t("Seats filled", "已参与")}</small>
                      <strong>
                        {s.live && !c ? "–" : s.players.length} <em>/ 3</em>
                      </strong>
                    </div>
                  </div>
                </div>
                {beforeBid && (
                  <OrderVisibility
                    amount={s.valid ? s.amount : undefined}
                    open={showExample}
                    t={t}
                  />
                )}
                {canExplain && <BidReplay bids={s.sample} t={t} />}
              </section>
              {s.live && s.addr && <RoundControls key={s.addr} s={s} t={t} />}
              <div className={s.live ? "grid live-workspace" : "grid"}>
                <section
                  className="panel bid"
                  tabIndex={-1}
                  aria-labelledby="bid-heading"
                >
                  <div className="title">
                    <h2 id="bid-heading">
                      {receipt
                        ? t("My receipt", "我的回执")
                        : s.live && s.action === "finished"
                          ? t("Round summary", "轮次概览")
                          : s.live && s.claimed
                            ? t("Private receipt", "私密回执")
                            : s.live && s.settled
                              ? t("My allocation", "我的分配")
                              : s.live && s.closed
                                ? t("Settlement", "本轮结算")
                                : !s.live && preview
                                  ? t("Your NOVA order", "你想认购多少份？")
                                  : t("My bid", "我的认购")}
                    </h2>
                    {beforeBid && <DemoBalance t={t} />}
                    {s.live && (
                      <span className="pill">
                        <LockKeyhole />
                        Zama FHE
                      </span>
                    )}
                  </div>
                  {(!s.live ? !preview : c && (s.joined || !s.closed)) && (
                    <Progress labels={steps} step={step} />
                  )}
                  {s.tx ? (
                    <div className="prompt" role="status">
                      <div>
                        <Clock3 />
                      </div>
                      <h3>{t("Awaiting confirmation", "等待交易确认")}</h3>
                      <p>
                        {t(
                          "This transaction has been sent. Checking its receipt will not send it again.",
                          "交易已发出。重新核对只查询回执，不会重复提交。",
                        )}
                      </p>
                    </div>
                  ) : s.readStep ? (
                    <PrivateRead s={s} t={t} />
                  ) : s.bidPhase ? (
                    <BidProgress s={s} t={t} />
                  ) : beforeBid ? (
                    <LocalOrder
                      input={s.input}
                      edit={s.setInput}
                      valid={s.valid}
                      projected={projected?.allocation}
                      togglePublic={() => setPublicExample(!showExample)}
                      submit={openLocalReceipt}
                      t={t}
                    />
                  ) : preview ? (
                    <div className="form">
                      <div className="between">
                        <label htmlFor="amount">
                          {t("Bid amount", "认购金额")}
                        </label>
                        <span>
                          {t("Available", "可用")} <b>3,000</b>{" "}
                          {t("credits", "积分")}
                        </span>
                      </div>
                      <div className={"amount" + (s.valid ? "" : " invalid")}>
                        <input
                          id="amount"
                          value={s.input}
                          inputMode="numeric"
                          placeholder="0"
                          autoComplete="off"
                          maxLength={8}
                          disabled={!!s.busy}
                          onChange={(e) => s.setInput(e.target.value)}
                          aria-invalid={!s.valid}
                        />
                        <span>
                          <span className="coin">C</span>
                          {t("Credits", "测试积分")}
                        </span>
                      </div>
                      <div className="quick">
                        {[750, 1500, 2250, 3000].map((n) => (
                          <button
                            key={n}
                            disabled={!!s.busy}
                            onClick={() => s.setInput(String(n))}
                            aria-pressed={s.amount === n}
                            className={s.amount === n ? "picked" : ""}
                          >
                            {n === 3000 ? "MAX" : n / 30 + "%"}
                          </button>
                        ))}
                      </div>
                      <div className="between estimate">
                        {s.valid ? (
                          <>
                            <span>{t("Requested", "申请份额")}</span>
                            <b>{fmt(s.amount)} NOVA</b>
                          </>
                        ) : (
                          <span role="alert">
                            {t(
                              "Enter a whole number from 1 to 3,000.",
                              "请输入 1 至 3,000 的整数。",
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : receipt ? (
                    <div className="results">
                      <div className="between">
                        <small>
                          <CircleCheck />
                          {t("Your allocation", "本次分配")}
                        </small>
                        {!s.live && (
                          <button
                            className="why-fill"
                            aria-controls="demo-book"
                            aria-expanded={showMath}
                            onClick={() => {
                              setMathOpen(!showMath);
                              focusPanel("#demo-book");
                            }}
                          >
                            <Calculator />
                            {showMath
                              ? t("Show public view", "看公开认购簿")
                              : t("Why this fill?", "分配怎么算？")}
                          </button>
                        )}
                      </div>
                      <strong>
                        {fmt(receipt.allocation)} <em>NOVA</em>
                      </strong>
                      <FillBreakdown t={t} s={s} />
                      {!s.live && (
                        <p className="split-reason">
                          <SplitReason result={allocate(s.sample)} t={t} />
                        </p>
                      )}
                      <div className="between">
                        {t("Available after claim", "领取后可用积分")}
                        <b>{fmt(receipt.credits)}</b>
                      </div>
                      {s.live && <ReceiptChecks s={s} t={t} />}
                    </div>
                  ) : (
                    <div className="prompt">
                      <div>
                        {action === "connect" ? (
                          <Wallet />
                        ) : action === "deploy" ? (
                          <Boxes />
                        ) : s.claimed ? (
                          <Fingerprint />
                        ) : (
                          <ScanLine />
                        )}
                      </div>
                      <h3>{promptTitle[action] ?? labels[action]}</h3>
                      {action === "connect" && wallets.label && (
                        <span className="wallet-name">{wallets.label}</span>
                      )}
                      <p>{info[action]}</p>
                    </div>
                  )}
                  {s.live && <RoundHint t={t} s={s} />}
                  {!s.bidPhase && !s.readStep && (
                    <div
                      className={
                        !s.live && preview
                          ? "demo-actions"
                          : canExplain
                            ? "receipt-actions"
                            : "single-action"
                      }
                    >
                      {!s.live && preview && (
                        <button
                          className="instant"
                          disabled={!s.valid || !!s.busy}
                          onClick={openLocalReceipt}
                        >
                          <Zap />
                          {t("See my allocation", "查看分配和退款")}
                        </button>
                      )}
                      {canExplain && (
                        <button
                          className="to-testnet"
                          onClick={() => goTop("testnet")}
                        >
                          <Wallet />
                          {s.addr
                            ? t("Return to my round", "返回我的测试轮次")
                            : t("Try with a wallet", "去测试网认购")}
                          <ArrowRight />
                        </button>
                      )}
                      {/* A press that starts on Refresh must never finish on Submit
                      if a background read changes the action mid-gesture. */}
                      <button
                        key={
                          s.live
                            ? s.tx
                              ? "recheck"
                              : s.stale
                                ? "refresh"
                                : action
                            : "local"
                        }
                        className="primary"
                        disabled={
                          !!s.busy ||
                          (!s.tx &&
                            !s.stale &&
                            ((preview && !s.valid) || action === "finished"))
                        }
                        onClick={(event) => {
                          if (s.live && event.detail > 1) return;
                          if (s.tx) return s.run("recheck");
                          if (action === "connect") return wallets.start();
                          if (s.live && s.receipt) return s.hide();
                          if (s.stale) return s.run("refresh");
                          if (!s.live && action === "reveal")
                            return openLocalReceipt();
                          if (!s.live && action === "done")
                            focusPanel(".demo-page .bid");
                          return s.run();
                        }}
                      >
                        {s.busy ? (
                          <RefreshCw className="spin" />
                        ) : s.tx || s.stale ? (
                          <RefreshCw />
                        ) : receipt ? (
                          s.live ? (
                            <EyeOff />
                          ) : (
                            <RotateCcw />
                          )
                        ) : action === "reveal" ? (
                          <Eye />
                        ) : action === "join" ? (
                          s.live ? (
                            <LockKeyhole />
                          ) : (
                            <ListOrdered />
                          )
                        ) : (
                          <ArrowRight />
                        )}
                        {s.busy ||
                          (s.tx
                            ? t("Check transaction", "重新核对交易")
                            : s.stale
                              ? t("Refresh round", "刷新轮次")
                              : labels[action])}
                      </button>
                    </div>
                  )}
                  {s.error && (
                    <p className="error" role="alert">
                      {s.error}
                    </p>
                  )}
                  <PendingLink s={s} t={t} />
                  {receipt && !s.live && (
                    <button
                      className="verify-next"
                      onClick={() =>
                        goTop(
                          demoRound === "A"
                            ? "verify"
                            : demoRound === "B"
                              ? "verify-b"
                              : "compare",
                        )
                      }
                    >
                      {demoRound ? <Fingerprint /> : <Columns2 />}
                      {demoRound === "A"
                        ? t("Replay sample A", "重放 A 轮模拟")
                        : demoRound === "B"
                          ? t("Replay sample B", "重放 B 轮模拟")
                          : t(
                              "Explore the two standard examples",
                              "查看两组标准样例",
                            )}
                      <ChevronRight />
                    </button>
                  )}
                  <div className="caption">
                    <ShieldCheck />
                    {s.live
                      ? t(
                          "Only use test wallets · no assets for sale",
                          "请使用测试钱包 · 无真实资产发行",
                        )
                      : t(
                          "Local simulation · no wallet, encryption or transactions",
                          "免费模拟 · 无需钱包，不执行加密或链上交易",
                        )}
                  </div>
                </section>
                <section
                  className={
                    beforeBid ? "panel book preview-book" : "panel book"
                  }
                  tabIndex={-1}
                  id={s.live ? undefined : "demo-book"}
                  aria-labelledby="book-heading"
                >
                  <div className="title">
                    <h2 id="book-heading">
                      {showMath
                        ? t("Sample math", "模拟分配明细")
                        : s.live
                          ? t("Public order book", "公开认购簿")
                          : showExample
                            ? t("Public example", "公开认购示例")
                            : t("Sealed orders", "私密认购")}
                    </h2>
                    {canExplain ? (
                      <button
                        className="math-toggle"
                        aria-pressed={showMath}
                        onClick={() => {
                          setMathOpen(!showMath);
                        }}
                      >
                        {showMath ? (
                          <>
                            <LockKeyhole />
                            {t("Public view", "公开视角")}
                          </>
                        ) : (
                          <>
                            <Calculator />
                            {t("Show math", "查看明细")}
                          </>
                        )}
                      </button>
                    ) : beforeBid ? (
                      <button
                        className="visibility-example"
                        type="button"
                        disabled={!s.valid}
                        aria-pressed={showExample}
                        aria-controls="demo-visibility"
                        onClick={() => setPublicExample(!showExample)}
                      >
                        {showExample ? <EyeOff /> : <Eye />}
                        {showExample
                          ? t("Back to sealed", "返回私密认购")
                          : t("Try public orders", "对比公开认购")}
                      </button>
                    ) : (
                      <span className="counter">
                        <UsersRound />
                        {s.live && !c ? "–" : s.players.length}/3
                      </span>
                    )}
                  </div>
                  {s.live && c && <BlockStatus s={s} t={t} />}
                  {showMath ? (
                    <DemoMath bids={s.sample} t={t} />
                  ) : (
                    <div className="seats">
                      {[0, 1, 2].map((i) => {
                        const player = s.players[i];
                        const example = s.live && s.guided && i < 2;
                        const mine = s.live
                          ? player === s.wallet?.account && !!player
                          : i === 2;
                        const pending = mine && !player;
                        return (
                          <div
                            key={i}
                            className={
                              "seat " +
                              (mine ? "mine " : "") +
                              (!player ? "vacant" : "")
                            }
                          >
                            <i className={"avatar a" + i}>
                              {pending ? (
                                <Fingerprint />
                              ) : !player ? (
                                <UsersRound />
                              ) : i === 0 ? (
                                <OrbitIcon />
                              ) : i === 1 ? (
                                <Rows3 />
                              ) : (
                                <Activity />
                              )}
                            </i>
                            <span>
                              {example
                                ? t("Public example", "公开样例") +
                                  " 0" +
                                  (i + 1)
                                : player
                                  ? s.live
                                    ? short(player)
                                    : demoNames[i]
                                  : pending
                                    ? s.live
                                      ? t("Your seat", "你的席位")
                                      : t("You", "你")
                                    : s.live && !c
                                      ? t("Not loaded", "待加载")
                                      : s.live && s.closed
                                        ? t("Closed seat", "已关闭")
                                        : t("Open seat", "空余席位")}
                              {player && mine && s.live ? (
                                <em> · {self}</em>
                              ) : null}
                            </span>
                            {!s.live && i < 2 && (
                              <span
                                className={
                                  "order-track" +
                                  (showExample ? " disclosed" : "")
                                }
                                aria-hidden="true"
                              >
                                {showExample && (
                                  <i
                                    style={{
                                      width: (s.sample[i] / 3000) * 100 + "%",
                                    }}
                                  />
                                )}
                              </span>
                            )}
                            <span
                              className={
                                example || (showExample && i < 2)
                                  ? "sample-amount"
                                  : "end"
                              }
                            >
                              {showExample && i < 2 ? (
                                fmt(s.sample[i]) + " NOVA"
                              ) : example ? (
                                fmt(i === 0 ? 600 : 2400) +
                                " " +
                                t("credits", "积分")
                              ) : player ? (
                                <>
                                  <LockKeyhole />
                                  ••••••
                                </>
                              ) : pending ? (
                                beforeBid && s.valid ? (
                                  <span className="draft-amount">
                                    {t("Draft", "拟认购")} · {fmt(s.amount)}{" "}
                                    NOVA
                                  </span>
                                ) : (
                                  t("Awaiting bid", "等待认购")
                                )
                              ) : (
                                "—"
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {s.live ? (
                    <>
                      {s.confirmed.length > 0 ? (
                        <TransactionList
                          t={t}
                          items={s.confirmed}
                          address={s.addr}
                          stored={s.stored}
                        />
                      ) : (
                        <p className="public-note">
                          <LockKeyhole />
                          {s.guided
                            ? t(
                                "The first two amounts are public examples. The last bid stays encrypted.",
                                "前两笔为公开样例，最后一席的认购额保持加密。",
                              )
                            : t(
                                "Seat addresses and timing are public. Bid amounts stay encrypted.",
                                "席位地址和参与时间公开，认购金额保持加密。",
                              )}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      {!showMath && (
                        <div
                          className={
                            "demo-privacy" +
                            (projected ? " preview-public" : "")
                          }
                          id="demo-visibility"
                          aria-live="polite"
                        >
                          {projected ? <Eye /> : <LockKeyhole />}
                          {projected
                            ? t(
                                `With both earlier orders visible, you can calculate your allocation of ${fmt(projected.allocation)} NOVA before you commit.`,
                                `前两笔订单公开后，你可以在提交认购前算出自己将分得 ${fmt(projected.allocation)} 份 NOVA。`,
                              )
                            : beforeBid
                              ? t(
                                  "With sealed orders, you can’t use earlier bids to decide whether to join. Try public orders to see the difference.",
                                  "认购量保密时，你无法根据前两笔订单决定是否参与。切换到公开认购，看看有什么变化。",
                                )
                              : t(
                                  "Seats are public. Order sizes stay private. On testnet, each bidder signs to open their own receipt.",
                                  "席位状态公开，认购数量保密。在测试网上，每人用钱包签名查看自己的回执。",
                                )}
                        </div>
                      )}
                      {canExplain && !showMath && (
                        <a
                          className="sale-record"
                          href={threeQuery}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <BadgeCheck />
                          <span>
                            <b>
                              {t(
                                "Check a completed testnet sale",
                                "核验已完成的测试网轮次",
                              )}
                            </b>
                            <small>
                              {t(
                                "3 wallets · 8 transactions · No wallet needed",
                                "3 个钱包 · 8 笔交易 · 无需连接钱包",
                              )}
                            </small>
                          </span>
                          <ArrowUpRight />
                        </a>
                      )}
                      <button
                        className="open-experiment"
                        onClick={() => goTop("compare")}
                      >
                        <Columns2 />
                        <span>
                          <b>
                            {t(
                              "The last buyer’s advantage",
                              "最后一位认购者的信息优势",
                            )}
                          </b>
                          <small>
                            {t(
                              "Compare two sales with the same total demand",
                              "对比总需求相同、分配结果不同的两轮发行",
                            )}
                          </small>
                        </span>
                        <ChevronRight />
                      </button>
                    </>
                  )}
                  <button className="explain" onClick={() => setHelp(true)}>
                    <BadgeCheck />
                    {t(
                      "Try the allocation calculator",
                      "拖动三笔认购，试算分配结果",
                    )}
                    <ChevronRight />
                  </button>
                </section>
              </div>
            </>
          )
        )}
        <footer>
          <details
            ref={checks}
            className={"check-menu" + (trace || verify ? " current" : "")}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.currentTarget.open = false;
              e.currentTarget.querySelector("summary")?.focus();
            }}
            onBlur={(e) => {
              if (
                e.relatedTarget &&
                !e.currentTarget.contains(e.relatedTarget as Node)
              )
                e.currentTarget.open = false;
            }}
          >
            <summary>
              <ShieldCheck />
              <span>{t("Verification tools", "核验工具")}</span>
              <ChevronDown />
            </summary>
            <div>
              <a
                className="review-link"
                href={reviewQuery}
                target="_blank"
                rel="noreferrer"
              >
                <BadgeCheck />
                {t("Verify transactions", "核验交易记录")}
                <ArrowUpRight />
              </a>
              <a
                className="home-rehearsal"
                href={rehearsalQuery}
                target="_blank"
                rel="noreferrer"
              >
                <OrbitIcon />
                {t("Try without a wallet", "免钱包演练")}
                <ArrowUpRight />
              </a>
              <button
                disabled={!!s.busy}
                aria-pressed={verify}
                onClick={() => {
                  if (verify) checks.current!.open = false;
                  else goTop(demoRound === "B" ? "verify-b" : "verify");
                }}
              >
                <Fingerprint />
                {t("Verify FHE", "加密实测")}
              </button>
              <button
                disabled={!!s.busy}
                aria-pressed={trace}
                onClick={() => goTop("trace")}
              >
                <Activity />
                {t("Access & gas", "权限与 Gas")}
              </button>
            </div>
          </details>
          <span className="project-links">
            <a
              href="https://github.com/BlindLaunch/blindlaunch"
              rel="noreferrer"
              target="_blank"
            >
              GitHub <ArrowUpRight />
            </a>
            <a
              href={
                canExplain && !lab
                  ? "https://x.com/BlindLaunchApp/status/2137527797493215525"
                  : "https://x.com/BlindLaunchApp"
              }
              rel="noreferrer"
              target="_blank"
            >
              {canExplain && !lab
                ? t("Feedback on X", "在 X 上反馈")
                : "@BlindLaunchApp"}{" "}
              <ArrowUpRight />
            </a>
          </span>
        </footer>
      </main>
      {wallets.picker}
      {s.wallet && accountOpen && (
        <AccountDialog s={s} t={t} close={() => showAccount(false)} />
      )}
      <dialog
        className="lab"
        aria-labelledby="lab-title"
        ref={dlg}
        onClose={() => setHelp(false)}
        onClick={(e) => {
          if (e.target === dlg.current) setHelp(false);
        }}
      >
        {help && (
          <AllocationLab
            t={t}
            initial={lab || s.live ? examples[0] : s.sample}
            close={() => setHelp(false)}
            apply={
              lab || s.live
                ? undefined
                : (bids) => {
                    s.applySample(bids);
                    setHelp(false);
                    requestAnimationFrame(() =>
                      document
                        .querySelector(".panel.bid")
                        ?.scrollIntoView({ block: "nearest" }),
                    );
                  }
            }
          />
        )}
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Root />);
