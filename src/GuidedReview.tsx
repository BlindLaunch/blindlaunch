import { useState, useEffect, useRef } from "react";
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  FileUp,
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
  readGuidedReport,
  type GuidedReference,
  type GuidedReport,
} from "./guidedReplay.mts";
import { guidedLink, rehearsalQuery } from "./guidedUrl.mts";
import { testnet } from "./testnet.mts";
import { allocate, examples } from "./allocation.mts";
import { fmt } from "./model";
import "./guidedReview.css";
import BrowserCheck from "./BrowserCheck";

type Translate = (en: string, zh: string) => string;
type Request = "open" | "original" | "latest";
type Outcome = { report: GuidedReport; original: boolean };

function problem(code: string, t: Translate) {
  switch (code) {
    case "REFERENCE":
      return t(
        "This report or link doesn't match a built-in sample. Open an unedited BlindLaunch rehearsal report.",
        "文件或链接与内置样例不符，请打开原始演练报告。",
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

function fromLink(fragment: string) {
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
  const [bid, setBid] = useState(pin?.sampleBid ?? 1800);
  const [issue, fail] = useState(fragment && !pin ? "REFERENCE" : "");
  const [result, show] = useState<Outcome>();
  const [pruned, setPruned] = useState(false);
  const [task, busy] = useState<Request>();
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
  }
  function select(bid: number, source?: GuidedReference) {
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
    fail("");
    show(undefined);
    const timeout = window.setTimeout(() => {
      if (job.current !== work) return;
      cancel();
      fail("TIMEOUT");
    }, 40000);
    work.signal.addEventListener("abort", () => window.clearTimeout(timeout), {
      once: true,
    });
    try {
      if (mode === "open") {
        if (!file || file.size > 8192) throw Error("REFERENCE");
        const source = readGuidedReport(await file.text());
        work.signal.throwIfAborted();
        select(source.sampleBid, source);
      } else {
        const original = mode === "original";
        if (original && !pin) throw Error("REFERENCE");
        const report = await rehearseGuided(
          bid,
          work.signal,
          original ? pin : undefined,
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
        } else if (code === "HISTORY" && mode === "original") {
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
  const { allocation, refund } = allocate([examples[0][0], examples[0][1], bid])
    .orders[2];
  const ready = !!result,
    original = result?.original;
  const bad = !pin && issue === "REFERENCE";
  const status = task
    ? task === "open"
      ? t("Reading file…", "正在读文件…")
      : t("Checking…", "核验中…")
    : !result
      ? t("Unchecked", "待核验")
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
            : t("Take the last seat", "试试最后一席")}
        </h1>
        <p>
          {t(
            "Three bidders share 3,000 NOVA. The first two request 600 and 2,400. Try a public sample for the last seat.",
            "三人分配 3,000 NOVA。前两席分别认购 600 和 2,400，最后一席使用公开样例。",
          )}
        </p>
        {pin ? (
          <div className="gr-pin">
            <span>
              {t("Original block", "报告区块")} <Block block={pin.block} />
            </span>
            <b>
              {fmt(bid)} {t("credits", "积分")}
            </b>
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
                onClick={() => select(v)}
              >
                {fmt(v)} <small>{t("credits", "积分")}</small>
              </button>
            ))}
          </div>
        )}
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
        </div>
        {issue && (
          <p
            role="alert"
            className={
              issue === "HISTORY" ? "tx-problem gr-history" : "tx-problem"
            }
          >
            {problem(issue, t)}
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
              {t("Run on BSC Testnet", "在 BSC 测试网演练")}
            </>
          )}
        </button>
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
            "One read-only simulation. No wallet, transaction or gas fee.",
            "只读模拟，无需钱包，不发交易，不花测试币。",
          )}
        </small>
      </section>
      <section className="panel gr-access" ref={access}>
        <div className="between gr-heading">
          <h2>{t("Sample access", "内置样例权限")}</h2>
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
                "The encrypted bid, settlement and claim ran successfully. The contract checked access to all four fields.",
                "加密认购、结算和领取均已模拟完成。合约逐项检查了四个字段的访问权限。",
              )
            : t(
                "Run the selected sample to check who can access its receipt after settlement and claim.",
                "运行所选内置样例，查看模拟结算和领取后谁有权访问各项回执数据。",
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
                    "Only the holder and sale contract were granted access. Public decryption was off.",
                    "仅持有人和发行合约获得授权，未开启公开解密。",
                  )}
            </p>
            <ShareRun report={result.report} t={t} />
          </div>
        ) : (
          <div className="gr-hint">
            <ShieldCheck />
            <span>
              {t(
                "Only the built-in encrypted input is sent to the node. Opening a file or link stays offline.",
                "只使用内置的加密样例向节点发起查询。打开报告或链接时不会查链。",
              )}
            </span>
          </div>
        )}
        <small>
          {t(
            "The simulation checks permissions. It never decrypts a receipt or confirms the local amounts.",
            "演练只检查权限，未解密回执，也未验证本地试算金额。",
          )}
        </small>
      </section>
      {!pin && !bad && <BrowserCheck t={t} disabled={!!task} />}
    </div>
  );
}
