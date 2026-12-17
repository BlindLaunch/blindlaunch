import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Download,
  Fingerprint,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Upload,
  RotateCcw,
  X,
} from "lucide-react";
import type { Progress, ProbeLog, Source } from "./probe";
import { fmt, short } from "./model";
import { examples } from "./allocation.mts";
import Orbit from "./Orbit";
import "./verifier.css";

type Translate = (en: string, zh: string) => string;
export default function Verifier({
  t,
  visible,
}: {
  t: Translate;
  visible: boolean;
}) {
  const controller = useRef<AbortController | null>(null);
  const [state, set] = useState<Progress>({ stage: -1, handles: [] });
  const [result, save] = useState<ProbeLog>();
  const [error, fail] = useState("");
  const [replay, setReplay] = useState(true);
  const [imported, setImported] = useState(false);
  const report = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (visible && result && window.matchMedia("(max-width: 800px)").matches) {
      report.current?.scrollIntoView({ block: "nearest" });
    }
  }, [result, visible]);
  const file = useRef<HTMLInputElement>(null);
  const [busy, running] = useState(false);
  const [seconds, clock] = useState(0);
  const time = useRef(0);
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(
      () => clock(Math.floor((performance.now() - time.current) / 1000)),
      1000,
    );
    return () => clearInterval(id);
  }, [busy]);
  useEffect(() => () => controller.current?.abort(), []);
  async function start(source?: Source) {
    if (controller.current) return;
    const ctx = new AbortController();
    controller.current = ctx;
    time.current = performance.now();
    running(true);
    setReplay(!!source);
    setImported(!!source && source !== "sample");
    clock(0);
    save(undefined);
    fail("");
    set({ stage: 0, handles: [] });
    try {
      const { runProbe } = await import("./probe");
      ctx.signal.throwIfAborted();
      const log = await runProbe(set, ctx.signal, source);
      if (!ctx.signal.aborted) save(log);
    } catch (e) {
      if (!ctx.signal.aborted) {
        console.warn(
          "Read-only probe failed",
          e instanceof Error ? e.message.slice(0, 160) : "Unknown",
        );
        fail(e instanceof Error ? e.message || "ERROR" : "ERROR");
      }
    } finally {
      if (controller.current === ctx) {
        controller.current = null;
        running(false);
      }
    }
  }
  function stop() {
    controller.current?.abort();
    controller.current = null;
    running(false);
    setReplay(true);
    setImported(false);
    fail("");
    set({ stage: -1, handles: [] });
  }
  function download() {
    if (!result) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }),
    );
    a.download = "BlindLaunch-BSC-" + result.block + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  if (!visible) return null;
  const network = t("Check BSC Testnet", "连接 BSC 测试网");
  const networkInfo = t(
    "Confirm chain ID 97 on a public RPC.",
    "通过公开节点确认链 ID 为 97。",
  );
  const labels = [
    replay ? t("Validate the record", "校验记录") : network,
    replay ? network : t("Encrypt three sample bids", "加密三笔样例认购"),
    t("Settle and check access", "结算并检查权限"),
  ];
  const details = [
    replay
      ? t(
          "Match the input hash and local contract version.",
          "核对输入哈希与本地合约版本。",
        )
      : networkInfo,
    replay
      ? networkInfo
      : t(
          busy && state.stage === 1
            ? `Getting proof ${state.handles.length + 1} of 3 from Zama…`
            : "Request three input proofs from Zama.",
          busy && state.stage === 1
            ? `正在向 Zama 请求第 ${state.handles.length + 1} 份输入证明，共 3 份…`
            : "浏览器生成密文，向 Zama 请求三份输入证明。",
        ),
    t(
      "Simulate three bids and three claims in one eth_call.",
      "用一次 eth_call 模拟三人认购、结算和各自领取。",
    ),
  ];
  const issue =
    error === "VERSION"
      ? t(
          "Choose a v2 log from this build or replay the sample.",
          "请导入本版生成的 v2 记录，或点击复核样例。",
        )
      : error === "BAD_FILE" || (replay && state.stage === 0)
        ? t(
            "Invalid file or input hash. Choose a BlindLaunch JSON log up to 96 KiB.",
            "文件格式或输入哈希有误，请选用 96 KiB 以内的 BlindLaunch JSON 记录。",
          )
        : state.stage === 2
          ? t(
              "Simulation unconfirmed. Retry with fresh inputs or run npm run probe locally.",
              "未能确认模拟结果，请重新实测或在本机运行 npm run probe。",
            )
          : !replay && state.stage === 1
            ? t(
                "Encryption interrupted. Retry in desktop Chrome or replay the sample.",
                "加密中断，请在桌面 Chrome 重试，或直接复核样例。",
              )
            : t(
                "Cannot reach BSC Testnet. Check your connection and retry.",
                "无法连接 BSC 测试网，请检查网络后重试。",
              );
  return (
    <div className="verification">
      <section className="hero">
        <Orbit />
        <div className="description">
          <div className="kicker">
            <span className="dot" />
            ZAMA FHE <span className="rule" />
            <span>BSC · 97</span>
          </div>
          <h1>{t("Verify a round", "加密实测")}</h1>
          <p>
            {t(
              "Replay a sample in seconds or encrypt three new bids.",
              "几秒复核公开样例，也可重新加密三笔订单。",
            )}
          </p>
          <div className="stats">
            <div>
              <small>{t("Sample bids", "样例订单")}</small>
              <strong>3</strong>
            </div>
            <div>
              <small>{t("Input proofs", "输入证明")}</small>
              <strong>
                {state.handles.length} <em>/ 3</em>
              </strong>
            </div>
            <div>
              <small>{t("Transactions", "发送交易")}</small>
              <strong>0</strong>
            </div>
          </div>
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
                      : i === state.stage
                        ? "working"
                        : ""
                }
              >
                <span>
                  {i < state.stage ? (
                    <Check />
                  ) : i === state.stage && error ? (
                    <X />
                  ) : i === state.stage && busy ? (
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
          {error && (
            <p role="alert" className="run-error">
              {issue}
            </p>
          )}
          {busy ? (
            <button className="primary cancel" onClick={stop}>
              <X />
              {t("Stop check", "停止实测")} · {seconds}s
            </button>
          ) : (
            <button className="primary" onClick={() => start("sample")}>
              <RotateCcw />
              {t("Replay sample", "复核样例")}
            </button>
          )}
          {!busy && (
            <div className="replay-actions">
              <button onClick={() => start()}>
                <Fingerprint />
                {t("Run encrypted check", "开始加密实测")}
              </button>
              <button onClick={() => file.current?.click()}>
                <Upload />
                {t("Open log", "导入记录")}
              </button>
              <input
                ref={file}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(e) => {
                  const selected = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (selected) void start(selected);
                }}
              />
            </div>
          )}
          <div className="caption">
            {busy && !replay
              ? t(
                  "First run may take several minutes.",
                  "首次运行需加载加密组件，可能耗时几分钟。",
                )
              : t(
                  "Replay uses public testnet nodes. Fresh encryption takes longer.",
                  "复核使用测试网公开节点。重新加密可能需要几分钟。",
                )}
          </div>
        </section>
        <section className="panel">
          <div className="title">
            <h2>{t("Encrypted inputs", "加密输入")}</h2>
            <span className="counter">
              <Fingerprint />
              euint32
            </span>
          </div>
          <div className="probe-rows">
            {examples[0].map((n, i) => (
              <div className="seat" key={n}>
                <i className={"avatar a" + i}>
                  <LockKeyhole />
                </i>
                <span>
                  {imported
                    ? t("Seat ", "席位 ") + (i + 1)
                    : fmt(n) + " " + t("credits", "积分")}
                </span>
                <span className="hash-id">
                  {state.handles[i]
                    ? short(state.handles[i])
                    : t("Pending", "待处理")}
                </span>
              </div>
            ))}
          </div>
          {result ? (
            <div className="log-result" role="status" ref={report}>
              <b>
                <Check />
                {replay
                  ? t("Replay passed", "复核通过")
                  : t("Simulation passed", "只读模拟通过")}{" "}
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
                    "Holder and sale have access. Neither peer has a grant. Public decryption is off.",
                    "持有人和合约有权访问。另两席均未获授权，公开解密已关闭。",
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
              <button onClick={download}>
                <Download />
                {t("Save run log", "下载实测记录")} · JSON
              </button>
            </div>
          ) : (
            <div className="log-placeholder">
              {t(
                "Each seat has four encrypted fields. Check access to bids, allocations, refunds and balances.",
                "每人四个加密字段，分别检查认购、分配、退款及余额的访问权限。",
              )}
            </div>
          )}
          <p className="limits">
            {t(
              "Simulation only. No contract is deployed or receipt decrypted. Replay uses a new block and cannot verify plaintext amounts.",
              "只读模拟，不部署合约或解密回执。复核会在新区块重新执行，无法验证明文金额。",
            )}
          </p>
        </section>
      </div>
    </div>
  );
}
