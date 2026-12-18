import { useEffect, useState, useRef } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Activity,
  Check,
  Columns2,
  Download,
  Fingerprint,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Upload,
  RotateCcw,
  X,
} from "lucide-react";
import type { Progress, ProbeLog, Sample } from "./probe";
import type { CheckedInput } from "./replay.mts";
import { pair } from "./fillRange.mts";
import { fmt, short } from "./model";
import "./verifier.css";

type Translate = (en: string, zh: string) => string;
type Props = {
  t: Translate;
  visible: boolean;
  sample: Sample;
  select: (s: Sample) => void;
  receipt: boolean;
  showDemo: () => void;
  showTrace: () => void;
  showPair: () => void;
};
type Report = { run: ProbeLog; source: Sample | "file" };
const initial: Progress = { stage: -1, handles: [] };

function LogDownload({
  report: { run, source },
  label,
}: {
  report: Report;
  label: string;
}) {
  const name =
    ["BlindLaunch-BSC", source, run.block, run.inputHash.slice(2, 10)].join(
      "-",
    ) + ".json";
  return (
    <a
      className="log-download"
      download={name}
      href={
        "data:application/json;charset=utf-8," +
        encodeURIComponent(JSON.stringify(run, null, 2))
      }
    >
      <Download />
      {label}
    </a>
  );
}

export default function Verifier({
  t,
  visible,
  sample,
  select,
  receipt,
  showDemo,
  showTrace,
  showPair,
}: Props) {
  const controller = useRef<AbortController | null>(null);
  const [state, set] = useState<Progress>(initial);
  const [last, save] = useState<Report>();
  const [error, fail] = useState("");
  const [replay, setReplay] = useState(true);
  const [uploaded, loadFile] = useState<CheckedInput>();
  const [busy, running] = useState<"file" | "node" | null>(null);
  const [seconds, clock] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const report = useRef<HTMLDivElement>(null);
  const done =
    state.stage === 3 && last && last.source === (uploaded ? "file" : sample)
      ? last
      : undefined;
  const result = done?.run;
  useEffect(() => {
    if (result && visible && window.matchMedia("(max-width: 800px)").matches)
      report.current?.scrollIntoView({ block: "nearest" });
  }, [visible, result]);
  useEffect(() => {
    if (!busy) return;
    const start = performance.now();
    const id = setInterval(
      () => clock(Math.floor((performance.now() - start) / 1000)),
      1000,
    );
    return () => clearInterval(id);
  }, [busy]);
  // Keep the last successful report separate from the active check. A hidden
  // verifier must not keep encrypting, replay a pending file or receive updates.
  useEffect(() => {
    if (!visible) {
      controller.current?.abort();
      controller.current = null;
      running(null);
      loadFile(undefined);
      fail("");
      setReplay(true);
      set(initial);
    }
    return () => controller.current?.abort();
  }, [visible]);

  function reset() {
    controller.current?.abort();
    controller.current = null;
    running(null);
    fail("");
    setReplay(true);
    set(uploaded ? { stage: 1, handles: uploaded.inputs.handles } : initial);
  }
  function choose(which: Sample) {
    reset();
    set(initial);
    loadFile(undefined);
    select(which);
  }
  function startTask(type: "file" | "node") {
    const job = new AbortController();
    controller.current = job;
    running(type);
    clock(0);
    fail("");
    return job;
  }
  function finish(job: AbortController) {
    if (controller.current === job) {
      controller.current = null;
      running(null);
    }
  }
  async function inspect(selected: File) {
    if (controller.current) return;
    const job = startTask("file");
    set(initial);
    setReplay(true);
    loadFile(undefined);
    try {
      if (selected.size > 96 * 1024) throw Error("BAD_FILE");
      const { inspectRun } = await import("./replay.mts");
      const text = await selected.text();
      job.signal.throwIfAborted();
      const checked = inspectRun(text);
      loadFile(checked);
      set({ stage: 1, handles: checked.inputs.handles });
    } catch (e) {
      if (!job.signal.aborted)
        fail(
          e instanceof Error && e.message === "VERSION"
            ? "VERSION"
            : "BAD_FILE",
        );
    } finally {
      finish(job);
    }
  }
  async function start(fresh = false) {
    if (controller.current || (fresh && uploaded)) return;
    const job = startTask("node");
    setReplay(!fresh);
    set({ stage: 0, handles: [] });
    try {
      const { runProbe } = await import("./probe");
      job.signal.throwIfAborted();
      const run = await runProbe(
        (progress) => {
          if (!job.signal.aborted && progress.stage !== 3) set(progress);
        },
        job.signal,
        uploaded ? { log: uploaded } : { sample, fresh },
      );
      job.signal.throwIfAborted();
      save({ run, source: uploaded ? "file" : sample });
      set({ stage: 3, handles: run.handles });
    } catch (e) {
      if (!job.signal.aborted)
        fail(e instanceof Error ? e.message || "ERROR" : "ERROR");
    } finally {
      finish(job);
    }
  }
  if (!visible) return null;
  const name = (source: Report["source"]) =>
    source === "file"
      ? t("Imported log", "导入记录")
      : t("Sample ", "样例 ") + source;
  const source = uploaded ? "file" : sample;
  const bids = pair[sample === "A" ? 0 : 1];
  const ready = !!uploaded && state.stage <= 1 && !busy && !error;
  const handles = uploaded?.inputs.handles ?? state.handles;
  const badFile = error === "BAD_FILE" || error === "VERSION";
  const network = t("Check BSC Testnet", "连接 BSC 测试网");
  const networkInfo = t(
    "Confirm chain ID 97 with a public node.",
    "通过公开节点确认链 ID 为 97。",
  );
  const labels = [
    replay ? t("Check inputs locally", "本机校验输入") : network,
    replay ? network : t("Encrypt three bids", "加密三笔样例认购"),
    t("Simulate settlement and claims", "模拟结算与领取"),
  ];
  const details = [
    replay
      ? t(
          "Check the input hash and contract version.",
          "核对输入哈希与合约版本。",
        )
      : networkInfo,
    replay
      ? networkInfo
      : busy && state.stage === 1
        ? t(
            "Requesting proof " +
              (state.handles.length + 1) +
              " of 3 from Zama…",
            "正在向 Zama 请求第 " + (state.handles.length + 1) + " 份输入证明…",
          )
        : t(
            "Generate new encrypted inputs with Zama.",
            "通过 Zama 生成新的加密输入。",
          ),
    t(
      "Check access to 12 fields and recheck the block hash.",
      "检查 12 个加密字段的权限，再次核对区块哈希。",
    ),
  ];
  const issue =
    error === "VERSION"
      ? t(
          "Use a v2 run log from this build. A paired summary cannot be replayed here.",
          "请选择当前合约版本的 v2 单轮记录。双轮摘要无法在这里复核。",
        )
      : error === "BAD_FILE"
        ? t(
            "Invalid record. Choose a BlindLaunch JSON log up to 96 KiB with a matching input hash.",
            "记录或输入哈希有误，请选用不超过 96 KiB 的 BlindLaunch JSON 记录。",
          )
        : error === "REORG"
          ? t(
              "The block changed during the check. Retry at a new block.",
              "复核过程中区块发生变化，请换一个新区块重试。",
            )
          : error === "CHAIN"
            ? t(
                "The node returned the wrong network. Retry on BSC Testnet.",
                "节点返回了其他网络，请稍后在 BSC 测试网重试。",
              )
            : !replay && state.stage === 1
              ? t(
                  "Encryption stopped. Try desktop Chrome or replay a bundled example.",
                  "加密中断。可用桌面 Chrome 重试，或直接复核内置样例。",
                )
              : state.stage === 2
                ? t(
                    "Could not confirm the simulation. Try again at a new block.",
                    "未能确认模拟结果，请在新区块重试。",
                  )
                : t(
                    "BSC Testnet is unavailable. Retry or view the saved example.",
                    "暂时无法连接 BSC 测试网。可重试或查看已保存的样例。",
                  );
  return (
    <div className="verification">
      <section className="probe-heading">
        <div>
          <div className="kicker">
            <span className="dot" />
            ZAMA FHE
            <span className="rule" />
            BSC TESTNET · 97
          </div>
          <h1>{t("Verify encrypted bids", "复核加密认购")}</h1>
          <p>
            {t(
              "Check who can access each field. No wallet, transaction or decryption.",
              "检查加密字段的访问权限。无需钱包，不发交易，不解密金额。",
            )}
          </p>
        </div>
        <div
          role="group"
          className="probe-samples"
          aria-label={t("Choose a public sample", "选择公开样例")}
        >
          {(["A", "B"] as const).map((id, i) => (
            <button
              key={id}
              aria-pressed={source === id}
              disabled={!!busy}
              onClick={() => choose(id)}
            >
              <b>{name(id)}</b>
              <span>{pair[i].map(fmt).join(" · ")}</span>
            </button>
          ))}
        </div>
      </section>
      <div className="grid">
        <section className="panel">
          <div className="title">
            <h2>{t("Execution log", "执行记录")}</h2>
            <span className="pill">
              <ShieldCheck />
              {t("Read only", "只读")}
            </span>
          </div>
          <div className="run-list" aria-live="polite">
            {labels.map((name, i) => (
              <div
                key={i}
                className={
                  i === state.stage && error
                    ? "failed"
                    : i < state.stage
                      ? "checked"
                      : i === state.stage && busy === "node"
                        ? "working"
                        : ""
                }
              >
                <span>
                  {i < state.stage ? (
                    <Check />
                  ) : i === state.stage && error ? (
                    <X />
                  ) : i === state.stage && busy === "node" ? (
                    <RefreshCw className="spin" />
                  ) : (
                    i + 1
                  )}
                </span>
                <div>
                  <b>{name}</b>
                  <p>{details[i]}</p>
                </div>
              </div>
            ))}
          </div>

          {uploaded && (
            <div className="file-summary">
              <div>
                <b>{t("Local checks passed", "本机校验通过")}</b>
                <button disabled={!!busy} onClick={() => choose(sample)}>
                  {t("Remove log", "移除记录")}
                  <X />
                </button>
              </div>
              <code>{uploaded.inputHash}</code>
              <p>
                {ready
                  ? t(
                      "Replay sends the caller address, encrypted handles and proofs to a public node.",
                      "点击复核后会向公开节点发送调用地址、密文句柄和输入证明。",
                    )
                  : t(
                      "The saved block and claimed outcome are ignored. Each replay uses a new block.",
                      "不采信文件内的区块和结果。每次都在新区块重新执行。",
                    )}
              </p>
            </div>
          )}
          {error && (
            <div role="alert" className="run-error">
              {issue}
              {!badFile && (
                <button className="saved-trace" onClick={showTrace}>
                  <Activity />
                  {t(
                    "View saved access & gas example",
                    "查看已保存的权限与 Gas 样例",
                  )}
                </button>
              )}
            </div>
          )}
          {busy ? (
            <button className="primary cancel" onClick={reset}>
              <X />
              {t("Stop check", "停止复核")} · {seconds}s
            </button>
          ) : (
            <button className="primary" onClick={() => start()}>
              <RotateCcw />
              {uploaded
                ? t("Replay imported log", "联网复核导入的记录")
                : t(
                    "Replay sample " + sample,
                    "复核 " + sample + " 轮加密样例",
                  )}
            </button>
          )}
          {!busy && (
            <div className="replay-actions">
              {!uploaded && (
                <button onClick={() => start(true)}>
                  <Fingerprint />
                  {t(
                    "Encrypt " + sample + " again",
                    "重新加密 " + sample + " 轮",
                  )}
                </button>
              )}
              <button onClick={() => file.current?.click()}>
                <Upload />
                {t("Open log locally", "本机导入记录")}
              </button>
            </div>
          )}
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const selected = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (selected) void inspect(selected);
            }}
          />
          <div className="caption">
            {uploaded
              ? t(
                  "Only replay sends inputs to the testnet node.",
                  "仅在点击联网复核后向测试网节点发送输入。",
                )
              : t(
                  "Replay uses public nodes. New encryption can take several minutes.",
                  "复核使用公开节点，重新加密可能需要几分钟。",
                )}
          </div>
        </section>
        <section className="panel">
          <div className="title">
            <h2>{name(source)}</h2>
            <span className="counter">
              <Fingerprint /> euint32
            </span>
          </div>
          <div className="probe-rows">
            {bids.map((n, i) => (
              <div className="seat" key={i}>
                <i className={"avatar a" + i}>
                  <LockKeyhole />
                </i>
                <span>{t("Seat ", "席位 ") + (i + 1)}</span>
                {!uploaded && (
                  <b>
                    {fmt(n)} <em>{t("credits", "积分")}</em>
                  </b>
                )}
                <span className="hash-id" title={handles[i]}>
                  {handles[i] ? short(handles[i]) : "—"}
                </span>
              </div>
            ))}
          </div>
          {result && done ? (
            <div className="log-result" role="status" ref={report}>
              <b>
                <Check />
                {replay
                  ? t("Replay passed", "复核通过")
                  : t("Simulation passed", "模拟通过")}{" "}
                · {result.elapsedSeconds}s
              </b>
              <a
                href={"https://testnet.bscscan.com/block/" + result.block}
                target="_blank"
                rel="noreferrer"
              >
                #{result.block}
                <ArrowUpRight />
              </a>
              <div className="acl-summary">
                <strong>
                  {t("12 / 12 fields checked", "12 / 12 项权限通过")}
                </strong>
                <code title={result.inputHash}>{short(result.inputHash)}</code>
                <p>
                  {t(
                    "Each holder and the sale have access. Neither peer has a grant. Public decryption is off.",
                    "持有人和合约有权访问，另两席均未获授权，公开解密已关闭。",
                  )}
                </p>
              </div>
              <details className="access-grid">
                <summary>
                  {t("Who can access each field?", "查看 12 项权限明细")}
                </summary>
                <table>
                  <caption>
                    {t(
                      "Same checks for all three seats",
                      "三位参与者各检查以下四项",
                    )}
                  </caption>
                  <thead>
                    <tr>
                      {[
                        t("Field", "字段"),
                        t("Holder", "本人"),
                        t("Sale", "合约"),
                        t("Peers", "另两席"),
                        t("Public", "公开"),
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      t("Bid", "认购"),
                      t("Allocation", "分配"),
                      t("Refund", "退款"),
                      t("Balance", "余额"),
                    ].map((name) => (
                      <tr key={name}>
                        <th scope="row">{name}</th>
                        <td>{t("Yes", "是")}</td>
                        <td>{t("Yes", "是")}</td>
                        <td>{t("No", "否")}</td>
                        <td>{t("No", "否")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p>
                  {t(
                    "The contract checks persistent grants and the public decryption flag. It never reads the amounts.",
                    "合约逐项检查持久授权及公开解密标志，未读取明文数值。",
                  )}
                </p>
              </details>

              <LogDownload
                report={done}
                label={t("Save run log", "下载复核记录") + " · JSON"}
              />
            </div>
          ) : (
            <div className="log-placeholder" role="status">
              <ShieldCheck />
              <div>
                <b>
                  {busy
                    ? t("Check in progress", "正在校验")
                    : error
                      ? t("No new result", "暂无新结果")
                      : ready
                        ? t("Ready to replay", "等待联网复核")
                        : t("What this checks", "复核内容")}
                </b>
                <p>
                  {t(
                    "Three seats, four encrypted fields each. Check access to bids, allocations, refunds and balances.",
                    "三席各有四个加密字段，分别检查认购、分配、退款和余额的访问权限。",
                  )}
                </p>
              </div>
            </div>
          )}
          {!result && last && (
            <div className="prior-check">
              <span>
                <b>{t("Last successful check", "上次成功复核")}</b>
                <small>
                  {name(last.source)} · #{last.run.block} ·{" "}
                  {short(last.run.inputHash)}
                </small>
              </span>
              <LogDownload report={last} label="JSON" />
            </div>
          )}
          <p className="limits">
            {uploaded
              ? t(
                  "A replay checks execution and access only. It cannot recover or verify private amounts.",
                  "复核只能检查执行与权限，无法还原或验证私密金额。",
                )
              : t(
                  "Amounts shown are public examples. The simulation does not verify plaintext values or deploy a contract.",
                  "所列金额来自公开样例。只读模拟不验证明文数值，也不部署合约。",
                )}
          </p>
        </section>
      </div>
      <nav
        className="probe-links"
        aria-label={t("Continue exploring", "继续体验")}
      >
        <button onClick={showDemo}>
          <ArrowLeft />
          {receipt
            ? t("Back to my local receipt", "返回我的模拟回执")
            : t("Local demo", "本地演示")}
        </button>
        <button onClick={showPair}>
          <Columns2 />
          {t("Compare both rounds", "对照两轮")}
        </button>
        <button onClick={showTrace}>
          <Activity />
          {t("Access & gas", "权限与 Gas")}
        </button>
      </nav>
    </div>
  );
}
