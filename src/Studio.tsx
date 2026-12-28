import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  EyeOff,
  Globe2,
  LockKeyhole,
  RefreshCw,
  Wallet,
  ArrowRight,
  ShieldCheck,
  Users,
} from "lucide-react";
import { connect, type Session } from "./chain";
import { useWalletPicker } from "./WalletPicker";
import { fmt, short } from "./model";
import { defaults, valid, type Receipt } from "./studio.mts";
import {
  inspect,
  prepare,
  send,
  confirm,
  decrypt,
  fees,
  type Pending,
  type Quote,
  type Round,
} from "./studioChain";
import { Preview, TermsForm } from "./StudioTerms";
import "./studio.css";
type T = (a: string, b: string) => string;
const base = "?view=studio";
const params = new URLSearchParams(location.search).getAll("round");
const initial =
  params.length === 1 && params[0] ? params[0] : params.length ? "invalid" : "";
const scan = "https://testnet.bscscan.com/";
function addressLink(address: string) {
  return (
    <a
      href={scan + "address/" + address}
      title={address}
      target="_blank"
      rel="noreferrer"
    >
      {short(address)} <ArrowUpRight />
    </a>
  );
}
function PublicRound({ r, t, user }: { r: Round; t: T; user?: Session }) {
  const [copied, setCopied] = useState(false);
  const url =
    location.origin + location.pathname + base + "&round=" + r.address;
  return (
    <section className="st-panel st-sandbox">
      <div className="st-flex">
        <h2>
          <Users />
          {t("Participants", "参与钱包")} · {r.buyers.length}/{r.seats}
        </h2>
        <span className="st-tag">#{r.block}</span>
      </div>
      <p>
        {t(
          "Addresses are public. Order sizes, balances and refunds are encrypted.",
          "钱包地址公开，认购量、余额和退款金额加密。",
        )}
      </p>
      <div className="st-list">
        {Array.from({ length: r.seats }, (_, i) => {
          const addr = r.buyers[i];
          return (
            <div className="st-party" key={i}>
              <span>{String(i + 1).padStart(2, "0")}</span>
              <strong>
                {addr
                  ? addressLink(addr)
                  : r.closed
                    ? t("Unused", "未使用")
                    : t("Open", "可参与")}{" "}
                {addr && addr === user?.account && t("· You", "· 你")}
              </strong>
              {addr && (
                <b>
                  {i < r.processed ? (
                    <>
                      <Check />
                      {t("Delivered", "已到账")}
                    </>
                  ) : (
                    <>
                      <LockKeyhole />
                      {t("Sealed", "已加密")}
                    </>
                  )}
                </b>
              )}
            </div>
          );
        })}
      </div>
      <label>
        {t("Public link · no order amounts", "活动链接 · 不含认购量")}
        <input readOnly value={url} onClick={(e) => e.currentTarget.select()} />
      </label>
      <button
        className="st-secondary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          } catch {
            document
              .querySelector<HTMLInputElement>(".st-sandbox input[readonly]")
              ?.select();
          }
        }}
      >
        <Copy />
        {copied ? t("Copied", "已复制") : t("Copy sale link", "复制活动链接")}
      </button>
      <div className="st-contracts">
        {[
          [t("Issuer", "发行方"), r.creator],
          [t("Sale", "活动合约"), r.address],
          ["tUSD", r.usd],
          [r.ticker, r.asset],
        ].map(([key, addr]) => (
          <div key={addr + key}>
            {key} {addressLink(addr)}
          </div>
        ))}
      </div>
    </section>
  );
}
function problem(e: unknown, t: T) {
  const err = e as { message?: string; code?: unknown };
  if (err?.code === 4001 || err?.code === "ACTION_REJECTED")
    return t("Request cancelled in wallet.", "已在钱包中取消。");
  switch (err?.message) {
    case "UNKNOWN":
      return t(
        "This link does not match the Studio contracts. Check the sale address.",
        "活动地址或合约代码不匹配，请核对邀请链接。",
      );
    case "FUNDS":
      return t(
        "Insufficient test gas. Get tBNB for network fees, then retry.",
        "测试网手续费余额不足，请领取 tBNB 后重试。",
      );
    case "REPRICE":
      return t(
        "Gas estimate increased. Review a fresh estimate before signing.",
        "手续费预估已上涨，请重新预估后再确认。",
      );
    case "STALE":
      return t(
        "Sale state changed. Refresh the round and try again.",
        "活动状态有更新，请刷新后再操作。",
      );
    case "REVERT":
      return t(
        "Transaction reverted. Refresh the round before trying again.",
        "交易已回退，请刷新活动后再试。",
      );
    case "RECEIPT":
      return t(
        "The decrypted totals did not reconcile. Receipt hidden.",
        "解密结果未通过金额核对，已隐藏回执。",
      );
    case "CHAIN":
    case "SESSION":
      return t(
        "Reconnect a test wallet on BSC Testnet (97).",
        "请重新连接 BSC 测试网（97）钱包。",
      );
    case "PENDING":
    case "HASH":
      return t(
        "Check the transaction in the explorer before continuing.",
        "请先在浏览器查看交易状态，再继续确认。",
      );
    default:
      return t(
        "Could not complete this step. Check the network and wallet, then retry.",
        "本步未完成，请检查网络和钱包状态后重试。",
      );
  }
}
export default function Studio({
  t,
  toggleLanguage,
}: {
  t: T;
  toggleLanguage: () => void;
}) {
  useEffect(() => {
    document.title = t(
      "BlindLaunch · Private sale studio",
      "BlindLaunch · 加密认购活动",
    );
  }, [t]);
  const [terms, setTerms] = useState(defaults);
  const [address, setAddress] = useState(initial);
  const [round, setRound] = useState<Round>();
  const [user, setUser] = useState<Session>();
  const [quote, setQuote] = useState<Quote>();
  const [pending, setPending] = useState<Pending>();
  const [last, setLast] = useState("");
  const [receipt, setReceipt] = useState<Receipt>();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState("");
  const [eight, setEight] = useState<{ block: number; used: number } | null>();
  const [block, setBlock] = useState(0);
  const [failed, setFailed] = useState(false);
  function probe() {
    if (locked) return;
    setBlock(0);
    setEight(undefined);
    setFailed(false);
    void run(t("Simulating on testnet…", "测试网只读模拟中…"), async (s) => {
      try {
        const [batch, access] = await Promise.allSettled([
          import("./studioEight.mts").then((m) => m.runEight(s)),
          import("./studioCheck.mts").then((m) => m.checkStudio(s)),
        ]);
        if (s.aborted) return;
        setEight(batch.status === "fulfilled" ? batch.value : null);
        if (access.status === "fulfilled") setBlock(access.value);
        else setFailed(true);
      } catch {
        if (!s.aborted) {
          setFailed(true);
          setEight(null);
        }
      }
    });
  }
  const [issue, setIssue] = useState("");
  const job = useRef<AbortController | null>(null);
  const reading = useRef(false);
  const wallets = useWalletPicker(
    true,
    (w) =>
      void run(t("Connecting…", "连接中…"), async (signal) => {
        const session = await connect(w);
        signal.throwIfAborted();
        setUser(session);
        if (address) await load(address, signal, session);
      }),
    t,
    () => location.assign("/"),
  );
  function clear() {
    job.current?.abort();
    job.current = null;
    reading.current = false;
    setUser(undefined);
    setQuote(undefined);
    setReceipt(undefined);
    setAmount("");
    setBusy("");
    setIssue("");
  }
  useEffect(() => {
    const w = user?.wallet;
    const events = ["accountsChanged", "chainChanged", "disconnect"];
    events.forEach((e) => w?.on?.(e, clear));
    return () => {
      events.forEach((e) => w?.removeListener?.(e, clear));
    };
  }, [user]);
  useEffect(() => {
    const hide = () => {
      setReceipt(undefined);
      if (reading.current) {
        job.current?.abort();
        job.current = null;
        setBusy("");
        reading.current = false;
      }
    };
    const changed = () => {
      if (document.hidden) hide();
    };
    document.addEventListener("visibilitychange", changed);
    window.addEventListener("pagehide", hide);
    if (initial) void refresh();
    return () => {
      job.current?.abort();
      job.current = null;
      document.removeEventListener("visibilitychange", changed);
      window.removeEventListener("pagehide", hide);
    };
  }, []);
  useEffect(() => {
    if (receipt) {
      const timer = setTimeout(() => setReceipt(undefined), 60000);
      return () => clearTimeout(timer);
    }
  }, [receipt]);
  async function run(label: string, fn: (s: AbortSignal) => Promise<void>) {
    if (job.current) return;
    const task = (job.current = new AbortController());
    setBusy(label);
    setIssue("");
    setReceipt(undefined);
    try {
      await fn(task.signal);
    } catch (e) {
      if (!task.signal.aborted) setIssue(problem(e, t));
    } finally {
      if (job.current === task) {
        job.current = null;
        reading.current = false;
        setBusy("");
      }
    }
  }
  async function load(addr: string, s: AbortSignal, session = user) {
    const next = await inspect(addr, session);
    s.throwIfAborted();
    setRound(next);
  }
  function refresh() {
    setQuote(undefined);
    return run(t("Checking sale…", "正在核对活动…"), (s) => load(address, s));
  }
  function review() {
    if (!user) {
      wallets.start();
      return;
    }
    void run(
      round && !round.closed
        ? t("Encrypting your order…", "正在加密认购…")
        : t("Checking transaction…", "正在预检…"),
      async (s) => {
        const q = await prepare(
          user,
          terms,
          s,
          round,
          round && !round.closed ? Number(amount) : undefined,
        );
        s.throwIfAborted();
        setQuote(q);
      },
    );
  }
  function submit() {
    if (!user || (!pending && !quote)) return;
    void run(t("Confirming…", "等待确认…"), async (s) => {
      setQuote(undefined);
      const tx = pending ?? (await send(user, quote!, s));
      s.throwIfAborted();
      setPending(tx);
      setLast(tx.hash);
      let addr;
      try {
        addr = await confirm(user, tx, s);
      } catch (e) {
        if ((e as Error).message === "REVERT") setPending(undefined);
        throw e;
      }
      s.throwIfAborted();
      setPending(undefined);
      setAmount("");
      if (!address) {
        history.replaceState(null, "", base + "&round=" + addr);
        setAddress(addr);
      }
      setRound(undefined);
      await load(addr, s);
    });
  }
  function reveal() {
    if (!user || !round) return;
    void run(t("Opening private receipt…", "正在读取私密回执…"), async (s) => {
      reading.current = true;
      const r = await decrypt(user, round, s);
      s.throwIfAborted();
      if (!document.hidden) setReceipt(r);
    });
  }
  const index = round && user ? round.buyers.indexOf(user.account) : -1;
  const delivered = !!round && index >= 0 && index < round.processed;
  const placing = !!round && !round.closed && index < 0;
  const canReview = address
    ? !!round &&
      !round.settled &&
      (round.closed ||
        (placing &&
          /^\d+$/.test(amount) &&
          Number(amount) > 0 &&
          Number(amount) <= round.supply))
    : valid(terms);
  const locked = !!busy || !!pending || !!quote;
  const title = round
    ? round.ticker + " · " + t("Private sale", "加密认购")
    : address
      ? t("Open a sale", "查看活动")
      : t("Create a private sale", "创建加密认购活动");
  const step =
    quote?.kind === "deploy"
      ? t("Deploy sale", "确认部署")
      : quote?.kind === "join"
        ? t("Confirm encrypted order", "确认加密认购")
        : t("Confirm settlement", "确认本批结算");
  const next = !round
    ? t("Review deployment", "预检部署")
    : round.closed
      ? t("Review settlement", "预检本批结算")
      : t("Encrypt & review", "加密并预检");
  const disabled = !!busy || !!pending;
  return (
    <div className="studio">
      <header>
        <div className="frame bar">
          <a href="/" className="brand">
            <img src="/mark.svg" alt="" />
            BlindLaunch
          </a>
          <button className="lang" onClick={toggleLanguage}>
            <Globe2 />
            {t("中文", "EN")}
          </button>
          {user && (
            <button
              className="st-account"
              disabled={!!busy}
              onClick={clear}
              title={t("Disconnect", "断开连接")}
            >
              <Wallet />
              {short(user.account)} ×
            </button>
          )}
        </div>
      </header>
      <main className="frame">
        <div className="st-flex st-breadcrumb">
          <a href={address ? base : "/"}>
            <ArrowLeft />
            {address
              ? t("Create another sale", "创建新活动")
              : t("Launchpad", "返回发行台")}
          </a>
          <span>
            <ShieldCheck /> BSC {t("Testnet", "测试网")} · 97
          </span>
        </div>
        <h1>{title}</h1>
        <p className="st-intro">
          {address
            ? t(
                "One private order per wallet. Settlement delivers tokens and returns unused tUSD to each buyer.",
                "每个钱包可加密认购一次。结算时自动发放代币并退回未使用的 tUSD。",
              )
            : t(
                "Set the supply and price. Invite up to eight wallets to order privately. A shared cap limits large orders and refunds the difference.",
                "设置总量与单价，邀请最多 8 个钱包加密认购。优先满足小额订单，大额订单按统一上限分配，差额自动退回。",
              )}
        </p>
        {!address && (
          <a className="st-jump" href="#preview">
            {t(
              "See sample refunds without a wallet ↓",
              "免钱包查看分配与退款 ↓",
            )}
          </a>
        )}
        <div className="st-grid">
          <section className="st-panel st-config">
            {!address ? (
              <TermsForm
                t={t}
                value={terms}
                locked={locked}
                change={(v) => {
                  setTerms(v);
                  setIssue("");
                }}
              />
            ) : round ? (
              <div className="st-live">
                <div className="st-flex">
                  <h2>
                    {round.settled
                      ? t("Sale settled", "结算完成")
                      : round.closed
                        ? t("Ready to settle", "等待结算")
                        : t("Orders open", "认购中")}
                  </h2>
                  <button
                    className="st-text"
                    disabled={locked}
                    onClick={refresh}
                  >
                    <RefreshCw />
                    {t("Refresh", "刷新")}
                  </button>
                </div>
                <div className="st-totals">
                  <div>
                    {t("Supply", "供应量")}
                    <b>{fmt(round.supply)}</b>
                  </div>
                  <div>
                    {t("Price · tUSD", "单价 · tUSD")}
                    <b>{round.price}</b>
                  </div>
                  <div>
                    {t("Delivered", "已分配钱包")}
                    <b>
                      {round.processed}/{round.buyers.length}
                    </b>
                  </div>
                </div>
                {!round.closed && (
                  <p>
                    {t("Closes when full or at ", "满员即截止，最迟至 ")}
                    {new Date(round.deadline * 1000).toLocaleString(
                      t("en-US", "zh-CN"),
                    )}{" "}
                    {t("(local time)", "（本地时间）")}
                  </p>
                )}
                {placing && (
                  <label>
                    {t("Your order", "你的认购量")} · {round.ticker}
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder={"1 – " + fmt(round.supply)}
                      value={amount}
                      autoComplete="off"
                      disabled={locked}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  </label>
                )}
                {placing && (
                  <p>
                    {canReview
                      ? t(
                          "Deposit " +
                            fmt(Number(amount) * round.price) +
                            " tUSD from your test grant.",
                          "从测试额度中锁定 " +
                            fmt(Number(amount) * round.price) +
                            " tUSD。",
                        )
                      : t(
                          "You receive " +
                            fmt(round.supply * round.price) +
                            " test tUSD when you order. Enter a whole number within supply.",
                          "认购时会发放 " +
                            fmt(round.supply * round.price) +
                            " 测试 tUSD，请输入发行总量以内的正整数。",
                        )}
                  </p>
                )}
                {!round.closed && index >= 0 && (
                  <p className="st-note">
                    {t(
                      "Order sealed. Refresh after the last order or the deadline.",
                      "已加密认购。满员或到期后刷新即可结算。",
                    )}
                  </p>
                )}
                {round.closed && !round.settled && (
                  <p className="st-note">
                    {t(
                      "Anyone can advance settlement. This transaction pays up to two buyers. No separate claims.",
                      "任何人均可推进结算，每笔最多处理两个钱包，参与者无需另行领取。",
                    )}{" "}
                    {t("Batches left · ", "剩余批次 · ")}
                    {Math.max(
                      1,
                      Math.ceil((round.buyers.length - round.processed) / 2),
                    )}
                  </p>
                )}
                {round.settled && index < 0 && user && (
                  <p>
                    {t(
                      "This wallet did not place an order.",
                      "当前钱包未参与认购。",
                    )}
                  </p>
                )}
              </div>
            ) : (
              !busy && (
                <button className="st-secondary" onClick={refresh}>
                  <RefreshCw />
                  {t("Retry sale lookup", "重新核对活动")}
                </button>
              )
            )}
            {(!address || round) && (
              <div className="st-info">
                <LockKeyhole />
                <div>
                  <strong>{t("Test assets only", "仅限测试资产")}</strong>
                  <p>
                    {t(
                      "Each sale issues its own test tokens and unbacked tUSD. No real funds or approvals. Network fees use tBNB.",
                      "每轮独立发行测试代币和无储备、不可兑付的 tUSD，无需转入资金或授权扣款。测试网手续费使用 tBNB。",
                    )}
                  </p>
                </div>
              </div>
            )}
            {!address && (
              <p>
                {t(
                  "After deployment, share the link. When full or expired, anyone can settle two orders per transaction.",
                  "部署后分享链接。满员或到期后，任何人都可以发起结算，每笔处理最多两个订单。",
                )}
              </p>
            )}
            {quote && (
              <div className="st-review">
                <b>{step}</b>
                <p>
                  {quote.kind === "deploy"
                    ? [
                        terms.ticker,
                        fmt(terms.supply) + " × " + terms.price + " tUSD",
                        terms.seats + t(" wallets", " 个钱包"),
                        terms.minutes + t(" min", " 分钟"),
                      ].join(" · ")
                    : quote.amount && round
                      ? fmt(quote.amount) +
                        " " +
                        round.ticker +
                        " · " +
                        fmt(quote.amount * round.price) +
                        " tUSD"
                      : t(
                          "Automatic delivery and refunds",
                          "自动到账并退回差额",
                        )}
                </p>
                <p>
                  {t("Gas budget", "手续费预算")} · {fees(quote)} tBNB
                </p>
                <button className="st-text" onClick={() => setQuote(undefined)}>
                  {t("Cancel", "取消")}
                </button>
              </div>
            )}
            {issue && <p role="alert">{issue}</p>}
            {busy ? (
              <div className="st-secondary" role="status">
                {busy}
              </div>
            ) : !user && (!address || round || pending) ? (
              <button
                className="st-action"
                onClick={wallets.start}
                disabled={!address && !valid(terms)}
              >
                <Wallet />
                {t("Connect test wallet", "连接测试钱包")}
              </button>
            ) : pending && user ? (
              <button
                className="st-action"
                onClick={submit}
                disabled={pending.account !== user.account}
              >
                {pending.account === user.account
                  ? t("Check transaction", "检查交易")
                  : t("Reconnect sending wallet", "请重连原钱包")}
              </button>
            ) : quote ? (
              <button className="st-action" onClick={submit}>
                {step}
                <ArrowRight />
              </button>
            ) : (
              (!address ||
                (round && !round.settled && (round.closed || placing))) && (
                <button
                  className="st-action"
                  disabled={!canReview}
                  onClick={review}
                >
                  {next}
                  <ArrowRight />
                </button>
              )
            )}
            {last && (
              <a href={scan + "tx/" + last} target="_blank" rel="noreferrer">
                {t("View transaction", "查看交易")} · {short(last)}{" "}
                <ArrowUpRight />
              </a>
            )}
            {delivered &&
              !disabled &&
              !quote &&
              (!receipt ? (
                <button className="st-secondary" onClick={reveal}>
                  <LockKeyhole />
                  {t("Sign to view my receipt", "签名查看我的回执")}
                </button>
              ) : (
                <div className="st-review">
                  <b>{t("Your private receipt", "你的私密回执")}</b>
                  <p>
                    {t("Ordered", "认购")} · {fmt(receipt.quantity)}{" "}
                    {round?.ticker}
                  </p>
                  <p>
                    {t("Received", "到账")} · {fmt(receipt.allocation)}{" "}
                    {round?.ticker}
                  </p>
                  <p>
                    {t("Paid", "扣款")} · {fmt(receipt.cost)} tUSD
                  </p>
                  <p>
                    {t("Refunded", "退回")} · {fmt(receipt.refund)} tUSD
                  </p>
                  <button
                    className="st-text"
                    onClick={() => setReceipt(undefined)}
                  >
                    <EyeOff />
                    {t(
                      "Hide receipt · auto-hides after 60s",
                      "隐藏回执 · 60 秒后自动隐藏",
                    )}
                  </button>
                </div>
              ))}
            {!address && (
              <div className="st-probe">
                <button
                  disabled={locked}
                  className="st-secondary"
                  onClick={probe}
                >
                  <ShieldCheck />
                  {t("Check contracts without a wallet", "免钱包核验合约")}
                </button>
                <p>
                  {t(
                    "Simulate eight orders and check receipt access on BSC Testnet. Fixed samples only. No wallet or gas.",
                    "在 BSC 测试网模拟八笔认购并核验权限。只使用固定样例，免签名、免手续费。",
                  )}
                </p>
                {eight && (
                  <div className="st-eight" role="status">
                    <a
                      href={scan + "block/" + eight.block}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Check />
                      {t("8-wallet simulation", "八钱包只读模拟")} · 13/13{" "}
                      <ArrowUpRight />
                    </a>
                    <p>
                      {t(
                        "1 deployment, 8 deposits, 4 batches. All 33 encrypted transfer events matched.",
                        "1 次部署、8 笔付款、4 批结算，33 条加密转账事件均匹配。",
                      )}
                    </p>
                    <small>
                      #{eight.block} · {fmt(eight.used)} gas ·{" "}
                      {t("No broadcast or decryption", "未广播、未解密")}
                    </small>
                  </div>
                )}
                {eight === null && (
                  <p role="alert">
                    {t(
                      "Eight-wallet simulation unavailable. Retry to check all 13 steps.",
                      "八钱包模拟未能核实，请重试以检查完整 13 步。",
                    )}
                  </p>
                )}
                {block > 0 && (
                  <div role="status">
                    <a
                      href={scan + "block/" + block}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Check />
                      {t(
                        "Simulation passed · 2-wallet access",
                        "双钱包权限模拟通过",
                      )}{" "}
                      · #{block}
                      <ArrowUpRight />
                    </a>
                    <p>
                      {t(
                        "Checked an independent two-wallet round. Each buyer had access to their own receipt and encrypted balances. Neither could read the other’s fields.",
                        "另一轮使用两个样例钱包，分别检查回执和余额权限。双方均获本人授权，未获对方授权。",
                      )}
                    </p>
                  </div>
                )}
                {failed && (
                  <p role="alert">
                    {t(
                      "Receipt permissions could not be confirmed. Retry the check.",
                      "双钱包回执权限未能核实，请重试。",
                    )}
                  </p>
                )}
              </div>
            )}
          </section>
          {!address ? (
            <Preview t={t} terms={terms} />
          ) : round ? (
            <PublicRound t={t} r={round} user={user} />
          ) : null}
        </div>
        <div className="st-end">
          <span>BlindLaunch Studio · {t("Experimental", "实验版")}</span>
          <a href="?view=three">
            {t("Verify the original three-wallet test", "核验原版三钱包实测")}
            <ArrowUpRight />
          </a>
        </div>
      </main>
      {wallets.picker}
    </div>
  );
}
