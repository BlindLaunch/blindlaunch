import { useState, useEffect, useRef } from "react";
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  FileUp,
  Fingerprint,
  LockKeyhole,
  Minus,
  Play,
  RefreshCw,
  ShieldCheck,
  X,
  CircleCheck,
  CircleDashed,
} from "lucide-react";
import {
  rehearseGuided,
  readGuidedFragment,
  readRehearsal,
  rehearsalLimit,
  runBrowserSample,
  type BrowserReport,
  type RehearsalSource,
  type GuidedReport,
} from "./guidedReplay.mts";
import { guidedLink, rehearsalQuery } from "./guidedUrl.mts";
import { testnet } from "./testnet.mts";
import { allocate, examples } from "./allocation.mts";
import { SplitReason } from "./DemoMath";
import { fmt } from "./model";
import "./guidedReview.css";
import {
  BrowserSteps,
  browserFailure,
  SaveBrowserReport,
} from "./BrowserCheck";
import type { CheckStep } from "./browserProbe";

type Translate = (en: string, zh: string) => string;
type Request = "open" | "original" | "latest" | "encrypt";
type Outcome = {
  report: GuidedReport | BrowserReport;
  original: boolean;
  seconds?: number;
};

function Elapsed() {
  const [seconds, tick] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const id = window.setInterval(
      () => tick(Math.floor((performance.now() - start) / 1000)),
      1000,
    );
    return () => window.clearInterval(id);
  }, []);
  return <span aria-hidden="true">{seconds}s</span>;
}

function problem(code: string, t: Translate) {
  switch (code) {
    case "REFERENCE":
      return t(
        "This file or link failed validation. Open an unedited BlindLaunch rehearsal report or browser replay file.",
        "文件或链接未通过校验，请使用原始演练报告或浏览器复验文件。",
      );
    case "HISTORY":
      return t(
        "The nodes no longer have the original state. Run on the latest block for a separate result.",
        "节点未保留原区块状态。可在最新区块单独演练。",
      );
    case "BLOCK_MISMATCH":
    case "REORG":
      return t(
        "The block number or hash changed. Check the original report.",
        "区块号或哈希不匹配，请核对原始报告。",
      );
    case "RUNTIME":
    case "SAMPLE":
    case "CALL_REVERTED":
    case "CHAIN":
      return t(
        "The network, sample or simulated contract failed verification. No result was confirmed.",
        "网络、样例或模拟合约未通过核验，暂无可确认的结果。",
      );
    default:
      return t(
        "The testnet check couldn't finish. Check your connection and retry.",
        "测试网核验未完成，请检查网络后重试。",
      );
  }
}

function ShareRun({ report, t }: { report: GuidedReport; t: Translate }) {
  const [state, set] = useState<"copied" | "manual">();
  const link = location.origin + location.pathname + guidedLink(report);
  useEffect(() => {
    if (state !== "copied") return;
    const timer = window.setTimeout(() => set(undefined), 2500);
    return () => window.clearTimeout(timer);
  }, [state]);
  return (
    <div className="gr-share">
      <div className="between">
        <button
          type="button"
          aria-live="polite"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              set("copied");
            } catch {
              set("manual");
            }
          }}
        >
          {state === "copied" ? (
            <>
              <Check />
              {t("Link copied", "已复制链接")}
            </>
          ) : (
            <>
              <Copy />
              {t("Copy replay link", "复制复验链接")}
            </>
          )}
        </button>
        <a
          href={
            "data:application/json;charset=utf-8," +
            encodeURIComponent(JSON.stringify(report, null, 2))
          }
          download={`BlindLaunch-guided-${report.sampleBid}-${report.block}.json`}
        >
          <Download />
          {t("Save report", "保存报告")}
        </a>
      </div>
      {state === "manual" && (
        <input
          autoFocus
          readOnly
          value={link}
          aria-label={t("Copy this link", "手动复制复验链接")}
          onClick={(e) => e.currentTarget.select()}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </div>
  );
}

function AccessGrid({ ok, t }: { ok: boolean; t: Translate }) {
  const roles = [
    t("Holder", "本人"),
    t("Sale", "合约"),
    t("Others", "另两席"),
    t("Public", "公开"),
  ];
  const fields = [
    t("Bid", "认购额"),
    t("Allocation", "分配"),
    t("Refund", "退款"),
    t("Balance", "积分余额"),
  ];
  return (
    <table className="gr-grid">
      <thead>
        <tr>
          <th scope="col">{t("Field", "字段")}</th>
          {roles.map((r) => (
            <th key={r} scope="col">
              {r}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {fields.map((f) => (
          <tr key={f}>
            <th scope="row">{f}</th>
            {roles.map((role, i) => {
              const label = !ok
                ? t("Unchecked", "待核验")
                : i < 2
                  ? t("Granted", "已授权")
                  : i === 2
                    ? t("Neither seat has a grant", "两个席位均未授权")
                    : t("Public decryption off", "未开启公开解密");
              return (
                <td key={role}>
                  <span role="img" aria-label={label} title={label}>
                    {!ok ? (
                      <Minus />
                    ) : i < 2 ? (
                      <Check className="gr-granted" />
                    ) : (
                      <LockKeyhole className="gr-private" />
                    )}
                  </span>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Block({ block }: { block: number }) {
  return (
    <a
      className="gr-block"
      href={testnet.explorer + "block/" + block}
      target="_blank"
      rel="noreferrer"
    >
      #{block}
      <ArrowUpRight />
    </a>
  );
}

function fromLink(fragment: string): RehearsalSource | undefined {
  try {
    return fragment ? readGuidedFragment(fragment) : undefined;
  } catch {
    return undefined;
  }
}

export default function GuidedReview({
  fragment,
  t,
}: {
  fragment: string;
  t: Translate;
}) {
  const [pin, setPin] = useState(() => fromLink(fragment));
  const [bid, setBid] = useState(
    pin && "sampleBid" in pin ? pin.sampleBid : 1800,
  );
  const imported = pin && "proof" in pin ? pin : undefined;
  const [issue, fail] = useState(fragment && !pin ? "REFERENCE" : "");
  const [result, show] = useState<Outcome>();
  const [pruned, setPruned] = useState(false);
  const [task, busy] = useState<Request>();
  const [step, setStep] = useState<CheckStep>();
  const job = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const access = useRef<HTMLElement>(null);
  useEffect(() => {
    if (result && window.matchMedia("(max-width: 850px)").matches) {
      access.current?.scrollIntoView({ block: "nearest" });
    }
  }, [result]);
  useEffect(() => () => job.current?.abort(), []);
  function cancel() {
    job.current?.abort();
    job.current = null;
    busy(undefined);
    setStep(undefined);
  }
  function select(bid: number, source?: RehearsalSource) {
    cancel();
    show(undefined);
    fail("");
    setPruned(false);
    setBid(bid);
    setPin(source);
    history.replaceState(null, "", location.pathname + rehearsalQuery);
  }
  async function perform(mode: Request, file?: File) {
    if (job.current) return;
    const work = new AbortController();
    job.current = work;
    busy(mode);
    setStep(mode === "encrypt" ? "network" : undefined);
    fail("");
    show(undefined);
    const timeout = window.setTimeout(
      () => {
        if (job.current !== work) return;
        work.abort();
        job.current = null;
        busy(undefined);
        fail("TIMEOUT");
      },
      mode === "encrypt" ? 240000 : 40000,
    );
    work.signal.addEventListener("abort", () => window.clearTimeout(timeout), {
      once: true,
    });
    try {
      if (mode === "open") {
        if (!file || file.size > rehearsalLimit) throw Error("REFERENCE");
        const source = readRehearsal(await file.text());
        work.signal.throwIfAborted();
        select("sampleBid" in source ? source.sampleBid : 1800, source);
      } else if (mode === "encrypt") {
        if (pin) throw Error("REFERENCE");
        const started = performance.now();
        const { checkBrowser } = await import("./browserProbe");
        work.signal.throwIfAborted();
        const report = await checkBrowser(
          work.signal,
          (next) => {
            if (!work.signal.aborted) setStep(next);
          },
          bid,
        );
        work.signal.throwIfAborted();
        setStep(undefined);
        show({
          report,
          original: false,
          seconds: Math.floor((performance.now() - started) / 1000),
        });
      } else {
        const original = mode === "original";
        if (original && !pin) throw Error("REFERENCE");
        const report = imported
          ? await runBrowserSample(
              imported,
              work.signal,
              original ? imported : undefined,
            )
          : await rehearseGuided(
              bid,
              work.signal,
              original && pin && "sampleBid" in pin ? pin : undefined,
            );
        work.signal.throwIfAborted();
        if (original) setPruned(false);
        show({ report, original });
      }
    } catch (e) {
      if (!work.signal.aborted) {
        const code = e instanceof Error ? e.message : "RPC";
        if (mode === "open") {
          select(1800);
          fail("REFERENCE");
        } else if (mode === "encrypt") fail("PROOF_RUN");
        else if (code === "HISTORY" && mode === "original") {
          setPruned(true);
          fail("HISTORY");
        } else fail(code === "HISTORY" ? "RPC" : code);
      }
    } finally {
      window.clearTimeout(timeout);
      if (job.current === work) {
        job.current = null;
        busy(undefined);
      }
    }
  }
  const split = allocate([examples[0][0], examples[0][1], bid]);
  const { allocation, refund } = split.orders[2];
  const ready = !!result,
    original = result?.original;
  const bad = !pin && issue === "REFERENCE";
  const fresh = result?.seconds !== undefined;
  const status = task
    ? task === "open"
      ? t("Reading file…", "正在读文件…")
      : t("Checking…", "核验中…")
    : !result
      ? t("Unchecked", "待核验")
      : fresh
        ? t("Fresh proof passed", "新证明已通过核验")
        : original
          ? t("Original block matched", "原区块复验通过")
          : t("New run passed", "新演练通过");
  return (
    <div className="tx-layout gr-layout">
      <section className="panel gr-try">
        <div className="between gr-top">
          <span className="kicker">
            {t("ZAMA FHE · SAMPLE", "ZAMA FHE · 公开样例")}
          </span>
          <input
            type="file"
            hidden
            ref={picker}
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (file) void perform("open", file);
            }}
          />
          <button
            type="button"
            className="gr-open"
            disabled={!!task}
            onClick={() => picker.current?.click()}
          >
            <FileUp />
            {t("Open report", "打开报告")}
          </button>
        </div>
        <h1>
          {pin
            ? t("Replay a saved run", "复验已保存的演练")
            : t("Try a private bid", "体验私密认购")}
        </h1>
        {imported ? (
          <div className="gr-import">
            <p>
              {t(
                "This file contains an encrypted input and proof. The bid amount is unknown. Replay sends the input to a public BSC Testnet node.",
                "文件含加密输入和证明，无法从中确认认购金额。点击复验后才会把输入发给 BSC 测试网公共节点。",
              )}
            </p>
            <strong>{t("Input hash", "输入哈希")}</strong>
            <code>{imported.inputHash}</code>
          </div>
        ) : (
          <p>
            {t(
              "Two sample bids of 600 and 2,400 compete for 3,000 NOVA. Pick your bid to see the split, then check who can access your receipt.",
              "共 3,000 份 NOVA，前两笔样例认购为 600 和 2,400 份。先选你想要的数量，看能分到多少，再验证谁能查看你的认购记录。",
            )}
          </p>
        )}
        {pin ? (
          <div className="gr-pin">
            <span>
              {t("Original block", "报告区块")} <Block block={pin.block} />
            </span>
            {imported ? (
              <b>{t("Replay file", "复验文件")}</b>
            ) : (
              <b>
                {fmt(bid)} {t("credits", "积分")}
              </b>
            )}
          </div>
        ) : (
          <div
            role="group"
            aria-label={t("Sample bid in credits", "认购样例，单位为积分")}
            className="gr-options"
          >
            {[900, 1800, 3000].map((v) => (
              <button
                type="button"
                key={v}
                aria-pressed={v === bid}
                onClick={() => {
                  if (v !== bid || bad) select(v);
                }}
              >
                {fmt(v)} <small>{t("credits", "积分")}</small>
              </button>
            ))}
          </div>
        )}
        {!imported && (
          <div className="gr-calc" aria-live="polite">
            <div className="between">
              <b>{t("Local estimate", "本地试算")}</b>
              <span>{t("1 credit per NOVA", "1 积分 / NOVA")}</span>
            </div>
            <div className="gr-strip" aria-hidden="true">
              <i style={{ width: (allocation / bid) * 100 + "%" }} />
            </div>
            <div className="between gr-values">
              <div>
                <span>{t("Your fill", "你的分配")}</span>
                <b>
                  {fmt(allocation)} <small>NOVA</small>
                </b>
              </div>
              <div>
                <span>{t("Refund", "退回")}</span>
                <b>
                  {fmt(refund)} <small>{t("credits", "积分")}</small>
                </b>
              </div>
            </div>
            <p className="split-reason">
              <SplitReason result={split} t={t} />
            </p>
          </div>
        )}
        {step && (
          <div className="gr-progress" role="status">
            <BrowserSteps step={step} failed={!!issue} t={t} />
            {!issue && (
              <p>
                {t(
                  "Keep this tab open. The first proof can take a few minutes.",
                  "请保持页面打开。首次生成证明可能需要几分钟。",
                )}
              </p>
            )}
          </div>
        )}
        {issue && (
          <p
            role="alert"
            className={
              issue === "HISTORY" ? "tx-problem gr-history" : "tx-problem"
            }
          >
            {step
              ? browserFailure(step, issue === "TIMEOUT", t)
              : problem(issue, t)}
          </p>
        )}
        <button
          type="button"
          className="primary"
          onClick={() =>
            task
              ? cancel()
              : bad
                ? select(1800)
                : perform(pin && !pruned ? "original" : "latest")
          }
        >
          {task ? (
            <>
              <X />
              {t("Cancel", "取消")}
              {task === "encrypt" && <Elapsed />}
            </>
          ) : bad ? (
            <>{t("Start with a fresh sample", "改用内置样例")}</>
          ) : pin ? (
            <>
              <RefreshCw />
              {pruned
                ? t("Run at latest block", "改用最新区块演练")
                : t("Replay original block", "在原区块复验")}
            </>
          ) : (
            <>
              <Play />
              {t("Check who can see my bid", "验证谁能看到我的认购额")}
            </>
          )}
        </button>
        {!pin && !bad && !task && (
          <button
            type="button"
            className="gr-encrypt"
            onClick={() => perform("encrypt")}
          >
            <Fingerprint />{" "}
            {t(
              `Encrypt ${fmt(bid)} in this browser`,
              `在浏览器加密 ${fmt(bid)} 积分并演练`,
            )}
          </button>
        )}
        {pin && (
          <div className="between gr-alternatives">
            <button
              type="button"
              disabled={!!task}
              onClick={() => perform(pruned ? "original" : "latest")}
            >
              {pruned
                ? t("Retry original block", "重试原区块")
                : t("Run at latest block", "改用最新区块演练")}
            </button>
            <button type="button" disabled={!!task} onClick={() => select(bid)}>
              {t("Change sample", "更换样例")}
            </button>
          </div>
        )}
        <small>
          {t(
            "BSC Testnet · Read-only simulation. No wallet or gas fee.",
            "BSC 测试网只读模拟，无需钱包，不花测试币。",
          )}
        </small>
      </section>
      <section className="panel gr-access" ref={access}>
        <div className="between gr-heading">
          <h2>{t("Who can see my bid?", "谁能看我的认购额？")}</h2>
          <span role="status" className={ready ? "gr-ok" : ""}>
            {ready ? (
              <CircleCheck />
            ) : task ? (
              <RefreshCw className="spin" />
            ) : (
              <CircleDashed />
            )}
            {status}
          </span>
        </div>
        <p>
          {result
            ? t(
                "The simulated contract granted access to the bidder and the sale contract. The other two bidders received no access.",
                "模拟结果显示，本人和发行合约有访问权限。其他两位参与者没有获得授权。",
              )
            : t(
                "Run a simulation to see who can access the receipt after settlement and claim.",
                "运行演练，查看结算和领取后谁有权访问回执里的各项数据。",
              )}
        </p>
        <AccessGrid ok={ready} t={t} />
        {result ? (
          <div className="gr-confirmed">
            <div className="between">
              <strong>
                {original
                  ? t("Original block", "原区块")
                  : t("New run", "新演练区块")}
              </strong>
              <Block block={result.report.block} />
            </div>
            <p>
              {pin && !original
                ? t(
                    "This fresh run does not verify the saved block.",
                    "本次为独立演练，未复验报告中的原区块。",
                  )
                : t(
                    "Public decryption was off for all four fields.",
                    "四项数据均未开启公开解密。",
                  )}
            </p>
            {"proof" in result.report ? (
              <div className="gr-file">
                <div className="between">
                  <span>
                    <Fingerprint />
                    {fresh
                      ? t(
                          `Encrypted here · ${result.seconds}s`,
                          `本机生成 · ${result.seconds} 秒`,
                        )
                      : t("File input", "文件输入")}
                  </span>
                  <SaveBrowserReport report={result.report} t={t} />
                </div>
                {!imported && (
                  <details>
                    <summary>{t("Input hash", "输入哈希")}</summary>
                    <code>{result.report.inputHash}</code>
                  </details>
                )}
              </div>
            ) : (
              <ShareRun report={result.report} t={t} />
            )}
          </div>
        ) : (
          <div className="gr-hint">
            <ShieldCheck />
            <span>
              {pin
                ? t(
                    "Opened locally. The file or link alone cannot confirm access. Replay the original block to check.",
                    "已在本地打开。点击「在原区块复验」后才会查询节点、核验权限。",
                  )
                : t(
                    "The fast run uses a saved proof. Encrypt here to generate a new Zama proof for your selected sample.",
                    "快速演练使用已有证明。选择浏览器加密，Zama 会为所选样例生成新证明。",
                  )}
            </span>
          </div>
        )}
        {ready && (
          <a className="gr-next" href={location.pathname + "#testnet"}>
            {t("Try it with a test wallet", "下一步，用测试钱包认购")}{" "}
            <ArrowUpRight />
          </a>
        )}
        <small>
          {imported
            ? t(
                "Replay checks execution and access only. It cannot verify the file's author or decrypt the receipt.",
                "复验只检查执行和权限，无法验证文件作者或解密回执。",
              )
            : t(
                "The simulation checks permissions. It never decrypts a receipt or confirms the local amounts.",
                "演练只检查权限，未解密回执，也未验证本地试算金额。",
              )}
        </small>
      </section>
    </div>
  );
}
