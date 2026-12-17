import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  Columns2,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  Copy,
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
import Verifier from "./Verifier";
import Comparison from "./Comparison";
import Trace from "./Trace.tsx";
import PublicRoundPanel from "./PublicRoundPanel";
import TransactionList from "./TransactionList";
import AllocationLab from "./AllocationLab";
import { examples } from "./allocation.mts";
import { useWalletPicker } from "./WalletPicker";
import TestnetSetup, { AccountDialog, RoundClock } from "./TestnetSetup";
import "./setup.css";
import { useSale } from "./useSale";
import { fmt, short } from "./model";

function App() {
  const [en, setEn] = useState(() => {
    const defaultEnglish = !navigator.language.toLowerCase().startsWith("zh");
    try {
      const saved = localStorage.getItem("language");
      return saved ? saved === "en" : defaultEnglish;
    } catch {
      return defaultEnglish;
    }
  });
  const t = (a: string, b: string) => (en ? a : b);
  const s = useSale(t);
  const wallets = useWalletPicker(
    s.live && !s.wallet,
    (w, name) => s.run("connect", w, name),
    t,
  );
  type Page = "simulation" | "verify" | "testnet" | "compare" | "trace";
  const [page, setPage] = useState<Page>(() => {
    if (s.live) return "testnet";
    const hash = location.hash.slice(1);
    return hash === "verify" || hash === "compare" || hash === "trace"
      ? hash
      : "simulation";
  });
  const compare = page === "compare";
  const verify = page === "verify";
  const trace = page === "trace";
  const lab = verify || compare || trace;
  function choose(mode: Page) {
    setPage(mode);
    s.toggle(mode === "testnet");
    history.replaceState(
      null,
      "",
      location.pathname +
        location.search +
        (mode === "verify" ||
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
  const [copied, setCopied] = useState("");
  useEffect(() => {
    document.documentElement.lang = en ? "en" : "zh-CN";
    try {
      localStorage.setItem("language", en ? "en" : "zh");
    } catch {
      /* In-memory preference for restricted browsers. */
    }
  }, [en]);
  useEffect(() => {
    if (help) {
      dlg.current?.showModal();
      dlg.current?.scrollTo(0, 0);
    } else dlg.current?.close();
  }, [help]);
  const newSample =
    !s.live && s.sample.some((n, i) => i < 2 && n !== examples[0][i]);
  const self = t("You", "你");
  const labels = {
    connect: t("Connect wallet", "连接钱包"),
    deploy: s.guided
      ? t("Deploy guided round", "部署单钱包演示")
      : t("Deploy test round", "部署测试轮次"),
    refresh: t("Load round", "加载本轮数据"),
    join: s.live
      ? t("Encrypt & submit", "加密并提交")
      : t("Simulate sealed bid", "模拟密封认购"),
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
      "Your sealed bid is in. Settlement opens when all seats are taken or the window ends.",
      "认购已提交。满三人或倒计时结束后即可结算。",
    ),
    settle: t(
      "Anyone can settle. The contract calculates a fair cap without publishing any bid.",
      "任何人都可以结算。合约计算公平分配上限，不公布个人认购额。",
    ),
    claim: t(
      "Credit your NOVA and return unspent credits. Your receipt stays sealed.",
      "将 NOVA 记入你的账户并返还剩余积分。回执仍处于密封状态。",
    ),
    reveal: s.live
      ? t(
          "Authorize a private read with your wallet. This signature does not transfer funds.",
          "请在钱包签名授权读取回执，该签名不会转移资产。",
        )
      : t(
          "Open the sample receipt to check your allocation and refund.",
          "打开示例回执，核对本次分配和退款。",
        ),
    finished: t(
      "This wallet did not bid. Only participants can open their own receipts.",
      "当前钱包没有参与本轮，只有认购者可以读取个人回执。",
    ),
    join: "",
    done: "",
  };
  const demoNames = ["0xA7D2…E91B", "0x03F4…67CA", self];
  const explorer = "https://testnet.bscscan.com/";
  const action = s.action;
  return (
    <>
      <header>
        <div className="frame bar">
          <div className="brand">
            <img src="/mark.svg" alt="" />
            BlindLaunch
          </div>
          <nav>
            <button
              className="active"
              disabled={!!s.busy}
              onClick={() => {
                if (lab) choose("simulation");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              {t("Launchpad", "发行台")}
            </button>
            <button onClick={() => setHelp(true)}>
              {t("How it works", "分配规则")}
            </button>
          </nav>
          <div className="tools">
            <button
              className="compact-help"
              aria-label={t("How it works", "查看规则")}
              onClick={() => setHelp(true)}
            >
              <CircleHelp />
            </button>
            <button className="lang" onClick={() => setEn(!en)}>
              <Globe2 />
              {en ? "中文" : "EN"}
            </button>
            <button
              className="wallet"
              title={
                s.live && s.wallet
                  ? t("View account", "查看当前账号")
                  : undefined
              }
              disabled={!!s.busy}
              onClick={() => {
                if (!s.live) {
                  choose("testnet");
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
                  : s.wallet
                    ? t("Back to testnet", "返回测试网")
                    : t("BSC Testnet", "BSC 测试网")}
            </button>
          </div>
        </div>
      </header>
      <main className="frame">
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
              onClick={() => choose("simulation")}
            >
              <OrbitIcon />
              <span>{t("Simulation", "本地演示")}</span>
              <span className="compact-mode">{t("Demo", "演示")}</span>
            </button>
            <button
              className={compare ? "selected" : ""}
              disabled={!!s.busy}
              aria-pressed={page === "compare"}
              onClick={() => choose("compare")}
            >
              <Columns2 />
              <span>{t("Why privacy?", "隐私对照")}</span>
              <span className="compact-mode">{t("Compare", "对照")}</span>
            </button>
            <button
              className={trace ? "selected" : ""}
              disabled={!!s.busy}
              aria-pressed={page === "trace"}
              onClick={() => choose("trace")}
            >
              <Activity />
              <span>{t("Access & gas", "权限与 Gas")}</span>
              <span className="compact-mode">{t("Gas", "权限")}</span>
            </button>
            <button
              className={verify ? "selected" : ""}
              disabled={!!s.busy}
              aria-pressed={page === "verify"}
              onClick={() => choose("verify")}
            >
              <Fingerprint />
              <span>{t("Verify FHE", "加密实测")}</span>
              <span className="compact-mode">{t("Verify", "验证")}</span>
            </button>
            <button
              disabled={!!s.busy}
              className={s.live ? "selected" : ""}
              aria-pressed={page === "testnet"}
              onClick={() => choose("testnet")}
            >
              <Boxes />
              {t("Testnet", "测试网")}
            </button>
          </div>
          <span className="notice">
            {compare || trace
              ? t(
                  "Two public examples · no wallet needed",
                  "两组公开样例 · 无需钱包",
                )
              : verify
                ? t(
                    "BSC Testnet · no wallet needed",
                    "BSC 测试网只读验证 · 无需钱包",
                  )
                : s.live
                  ? t(
                      "BNB Smart Chain · test assets only",
                      "BNB 智能链 · 仅限测试资产",
                    )
                  : t(
                      "Sample data · no wallet or real funds",
                      "示例数据 · 无需钱包，不涉及真实资金",
                    )}
          </span>
        </div>
        <Verifier t={t} visible={verify} />
        <Comparison t={t} visible={compare} />
        <Trace
          t={t}
          visible={trace}
          showBids={() => {
            choose("compare");
            window.scrollTo(0, 0);
          }}
        />
        {s.live && !s.addr ? (
          <TestnetSetup
            s={s}
            t={t}
            walletLabel={wallets.label}
            start={wallets.start}
          />
        ) : (
          !lab && (
            <>
              <section className={s.live ? "hero round-live" : "hero"}>
                <Orbit />
                <div className="description">
                  <div className="kicker">
                    <span className="dot" />
                    {s.settled
                      ? t("SETTLED", "已结算")
                      : s.closed
                        ? t("READY TO SETTLE", "待结算")
                        : s.live && !c
                          ? t("BSC TESTNET", "BSC 测试网")
                          : t("OPEN FOR BIDS", "认购开放中")}
                    <span className="rule" />{" "}
                    <span>
                      {s.live && s.guided
                        ? t("GUIDED DEMO", "单钱包演示")
                        : newSample
                          ? t("CUSTOM SAMPLE", "自选样例")
                          : s.live
                            ? t("TEST ROUND", "测试轮次")
                            : t("LOCAL DEMO", "本地模拟")}
                    </span>
                  </div>
                  <h1>
                    Nova Protocol <b>NOVA</b>
                  </h1>
                  <p>
                    {t(
                      "Private bids. Equal access. One fair allocation.",
                      "认购金额保密，按统一规则公平分配。",
                    )}
                  </p>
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
                      <small>{t("Seats filled", "认购席位")}</small>
                      <strong>
                        {s.live && !c ? "–" : s.players.length} <em>/ 3</em>
                      </strong>
                    </div>
                  </div>
                </div>
              </section>
              {s.live && s.addr && (
                <div className="chainline">
                  <span>BSC · 97</span>
                  {c && c.deadline > 0 && !s.closed && !s.settled && (
                    <RoundClock
                      deadline={c.deadline}
                      timestamp={c.timestamp}
                      t={t}
                    />
                  )}
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={explorer + "address/" + encodeURIComponent(s.addr)}
                  >
                    {short(s.addr)}
                    <ArrowUpRight />
                  </a>
                  <button
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          location.origin +
                            location.pathname +
                            "?sale=" +
                            encodeURIComponent(s.addr),
                        );
                        setCopied(t("Link copied", "链接已复制"));
                      } catch {
                        setCopied(t("Copy browser URL", "请复制地址栏链接"));
                      }
                      setTimeout(() => setCopied(""), 2400);
                    }}
                  >
                    <Copy />
                    {copied || t("Invite", "分享链接")}
                  </button>
                  <button
                    className="new"
                    disabled={!!s.busy || !!s.tx}
                    onClick={() => {
                      if (
                        !s.confirmed.length ||
                        window.confirm(
                          t(
                            "Start a new round? Save your links first. This clears the transaction list on this device.",
                            "确定新建轮次？当前交易列表会清空，需要保留请先导出记录。",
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
              )}
              <div className="grid">
                <section className="panel bid">
                  <div className="title">
                    <h2>
                      {receipt
                        ? t("My receipt", "我的回执")
                        : t("My bid", "我的认购")}
                    </h2>
                    <span className="pill">
                      <LockKeyhole />
                      {s.live ? "Zama FHE" : t("Simulation", "模拟环境")}
                    </span>
                  </div>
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
                  ) : preview ? (
                    <div className="form">
                      <div className="between">
                        <label htmlFor="amount">
                          {t("Bid amount", "认购金额")}
                        </label>
                        <span>
                          {t("Available", "可用")} <b>3,000</b>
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
                        {[25, 50, 75, 100].map((n) => (
                          <button
                            key={n}
                            disabled={!!s.busy}
                            onClick={() => s.setInput(String(n * 30))}
                            className={s.amount === n * 30 ? "picked" : ""}
                          >
                            {n === 100 ? "MAX" : n + "%"}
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
                      <small>
                        <CircleCheck />
                        {t("Your allocation", "本次分配")}
                      </small>
                      <strong>
                        {fmt(receipt.allocation)} <em>NOVA</em>
                      </strong>
                      {[
                        [t("Bid", "认购积分"), receipt.bid],
                        [t("Refund", "退回积分"), receipt.refund],
                        [
                          t("Available after claim", "领取后可用积分"),
                          receipt.credits,
                        ],
                      ].map(([a, b]) => (
                        <div className="between" key={a}>
                          {a}
                          <b>{fmt(Number(b))}</b>
                        </div>
                      ))}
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
                      <h3>
                        {action === "waiting"
                          ? t("Bid submitted", "认购已提交")
                          : labels[action]}
                      </h3>
                      {action === "connect" && wallets.label && (
                        <span className="wallet-name">{wallets.label}</span>
                      )}
                      <p>{info[action]}</p>
                    </div>
                  )}
                  <button
                    className="primary"
                    disabled={
                      !!s.busy ||
                      (!s.tx &&
                        ((preview && !s.valid) || action === "finished"))
                    }
                    onClick={(event) => {
                      if (s.live && event.detail > 1) return;
                      if (s.tx) return s.run("recheck");
                      if (action === "connect") return wallets.start();
                      if (s.live && s.receipt) return s.hide();
                      return s.run();
                    }}
                  >
                    {s.busy ? (
                      <RefreshCw className="spin" />
                    ) : s.tx ? (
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
                      <LockKeyhole />
                    ) : (
                      <ArrowRight />
                    )}
                    {s.busy ||
                      (s.tx
                        ? t("Check transaction", "重新核对交易")
                        : labels[action])}
                  </button>
                  {s.error && (
                    <p className="error" role="alert">
                      {s.error}
                    </p>
                  )}
                  {s.tx && (
                    <a
                      className="hash"
                      href={explorer + "tx/" + s.tx}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t("Review transaction", "核对交易")} {short(s.tx)}{" "}
                      <ArrowUpRight />
                    </a>
                  )}
                  {s.live && (
                    <TransactionList
                      t={t}
                      items={s.confirmed}
                      address={s.addr}
                    />
                  )}
                  {receipt && !s.live && (
                    <button
                      className="verify-next"
                      onClick={() => {
                        choose("verify");
                        window.scrollTo(0, 0);
                      }}
                    >
                      <Fingerprint />
                      {t(
                        "Verify the standard encrypted sample",
                        "验证标准加密样例",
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
                          "Local simulation · no encryption or transactions",
                          "本地模拟 · 不执行加密或链上交易",
                        )}
                  </div>
                </section>
                {s.live && !s.wallet ? (
                  <PublicRoundPanel t={t} addr={s.addr} open={s.inspect} />
                ) : (
                  <section className="panel book">
                    <div className="title">
                      <h2>{t("Public order book", "公开认购簿")}</h2>
                      <span className="counter">
                        <UsersRound />
                        {s.live && !c ? "–" : s.players.length}/3
                      </span>
                    </div>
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
                                    ? t("Your seat", "你的席位")
                                    : s.live && !c
                                      ? t("Not loaded", "待加载")
                                      : t("Open seat", "空余席位")}
                              {player && mine && s.live ? (
                                <em> · {self}</em>
                              ) : null}
                            </span>
                            <span className={example ? "sample-amount" : "end"}>
                              {example ? (
                                fmt(i === 0 ? 600 : 2400) +
                                " " +
                                t("credits", "积分")
                              ) : player ? (
                                <>
                                  <LockKeyhole />
                                  ••••••
                                </>
                              ) : pending ? (
                                t("Awaiting bid", "等待认购")
                              ) : (
                                "—"
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="timeline">
                      {steps.map((label, i) => (
                        <div
                          key={label}
                          className={
                            i === step ? "now" : i < step ? "past" : ""
                          }
                        >
                          <i>{i < step ? <Check /> : i + 1}</i>
                          <span>{label}</span>
                        </div>
                      ))}
                    </div>
                    <button className="explain" onClick={() => setHelp(true)}>
                      <BadgeCheck />
                      {t(
                        "Try the allocation calculator",
                        "拖动三笔认购，试算分配结果",
                      )}
                      <ChevronRight />
                    </button>
                  </section>
                )}
              </div>
            </>
          )
        )}
        <footer>
          <span>
            <ShieldCheck />
            {t("Built for the Zama track", "为 Zama 赛道构建")}
          </span>
          <span>BNB Privacy Hackathon · 2026—27</span>
          <span className="project-links">
            <a
              href="https://github.com/BlindLaunch/blindlaunch"
              rel="noreferrer"
              target="_blank"
            >
              GitHub <ArrowUpRight />
            </a>
            <a
              href="https://x.com/BlindLaunchApp"
              rel="noreferrer"
              target="_blank"
            >
              @BlindLaunchApp <ArrowUpRight />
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
createRoot(document.getElementById("root")!).render(<App />);
