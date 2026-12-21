import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Check,
  ChevronRight,
  Download,
  FileUp,
  History,
  Link2,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { encodeReview, reviewFragment } from "./reviewFile.mts";
import recorded from "../fixtures/trace.json" with { type: "json" };
import { fmt } from "./model";
import { operations, stages } from "./traceKeys.mts";
import {
  matchingSteps,
  reviewFailure,
  ReviewStatus,
  type Review,
} from "./Review";
import "./trace.css";

type Translate = (en: string, zh: string) => string;

function ShareReview({ t, fragment }: { t: Translate; fragment: string }) {
  const [state, show] = useState<"copied" | "manual">();
  const url = location.origin + location.pathname + fragment;
  useEffect(() => {
    if (state !== "copied") return;
    const id = setTimeout(() => show(undefined), 2600);
    return () => clearTimeout(id);
  }, [state]);
  const label = t("Review link", "复核链接");
  return (
    <div className="review-share">
      <button
        className="copy-review"
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            show("copied");
          } catch {
            show("manual");
          }
        }}
      >
        {state === "copied" ? <Check /> : <Link2 />}
        <span aria-live="polite">
          {state === "copied"
            ? t("Link copied", "链接已复制")
            : t("Copy review link", "复制复核链接")}
        </span>
      </button>
      {state === "manual" && (
        <label>
          {t("Select and copy this link", "选中并复制下方链接")}
          <input
            readOnly
            aria-label={label}
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            onClick={(e) => e.currentTarget.select()}
          />
        </label>
      )}
    </div>
  );
}

export default function Trace({
  t,
  visible,
  showBids,
  review,
}: {
  t: Translate;
  visible: boolean;
  review: Review;
  showBids: () => void;
}) {
  const [selected, select] = useState(0);
  const { reports, progress: pending, failed: error, cancel, run } = review;
  const live = review.reference ? undefined : reports?.trace;
  const { reference, comparison, opening, invalid } = review;
  const picker = useRef<HTMLInputElement>(null);
  if (!visible) return null;
  const report = live ?? recorded;
  const preview = reference?.target;
  const display = preview
    ? preview.readings.map((row) => ({
        gas: Object.fromEntries(operations.map((key, i) => [key, row[i]])),
        sum: row.reduce((a, b) => a + b, 0),
      }))
    : report.rounds;
  const [a, b] = display;
  const block = preview?.block ?? report.block;
  const labels = [
    t("After bids", "认购后"),
    t("After settlement", "结算后"),
    t("After claims", "领取后"),
  ];
  const details = [
    t(
      "Each seat has an encrypted bid and a remaining balance. The allocation and refund have no handles yet.",
      "每个席位已有加密的出价和余额。尚未生成份额和退款的密文标识。",
    ),
    t(
      "Settlement sets the cap. The same two fields per seat are checked again. Allocation and refund remain unset.",
      "结算生成分配上限。再次检查每席的出价和余额，份额和退款仍未生成。",
    ),
    t(
      "Each receipt now has a bid, allocation, refund and updated balance. The earlier balance can still have its original grants.",
      "每份回执包含出价、份额、退款和更新后的余额。原余额的既有权限仍可能保留。",
    ),
  ];
  const roles = [
    t("Holder", "持有人"),
    t("Sale contract", "发行合约"),
    t("Other two seats", "另两席"),
    t("Public decryption", "公开解密"),
  ];
  const steps = [
    t("Deploy", "部署"),
    ...["1", "2", "3"].map((n) => t("Bid ", "认购 ") + n),
    t("Settle", "结算"),
    ...["1", "2", "3"].map((n) => t("Claim ", "领取 ") + n),
  ];
  const max = Math.max(...operations.flatMap((op) => [a.gas[op], b.gas[op]]));
  const same = matchingSteps(display);
  const checked = live && !review.previous && !invalid && !opening;
  const latestOnly = reference && error === "history";
  const fields = report.rounds.reduce((sum, r) => sum + r.fields.claims, 0);
  return (
    <div className="trace">
      <section className="pair-intro">
        <div>
          <div className="kicker">
            <Activity />
            BSC TESTNET · ZAMA FHE · {t("READ ONLY", "只读模拟")}
          </div>
          <h1 tabIndex={-1} aria-live="polite">
            {pending
              ? t("Checking both rounds…", "正在复核两轮…")
              : checked && comparison && comparison.matched !== 16
                ? t("Gas differs from the report", "Gas 读数与报告不一致")
                : checked
                  ? t(
                      "Both rounds passed the access checks",
                      "两轮权限核验均通过",
                    )
                  : reference
                    ? t("Do all 16 readings match?", "16 项 Gas 读数都一致吗？")
                    : t("Different fills. Same gas?", "份额不同，Gas 会变吗？")}
          </h1>
          <p>
            {checked
              ? t(
                  "For each receipt, the contract granted access to its holder and the sale contract. Neither other bidder received access. No amounts were decrypted.",
                  "每份回执都授权给持有人和发行合约，另外两席均未获授权。模拟只核验权限，未解密金额。",
                )
              : pending
                ? t(
                    "Running the fixed A and B samples with read-only calls. The table below keeps its previous source until the block is confirmed.",
                    "正在只读模拟固定样例 A、B。区块确认前，下表仍显示原记录。",
                  )
                : reference
                  ? latestOnly
                    ? t(
                        "The requested state is unavailable. Compare both examples at the latest block without a wallet.",
                        "节点暂时无法读取所需状态。可在最新区块对照同一组样例，无需钱包。",
                      )
                    : t(
                        "Check the recorded block first. Only if both nodes lack its state will we compare at the latest block. Read only, no wallet required.",
                        "先复跑原区块。仅当两个节点均缺少历史状态时，才改用最新区块对照。全程只读，无需钱包。",
                      )
                  : t(
                      "The last bidder receives 1,200 NOVA in A and 1,000 in B in the local model. Check both encrypted examples at one block. The comparison page shares this result.",
                      "本地模型中，最后一席在 A 轮分得 1,200 份，B 轮分得 1,000 份。两组加密样例在同一区块复核，结果与「隐私对照」同步。",
                    )}
          </p>
          {checked && (
            <div className="checked-summary" role="status">
              <span>
                <Check />
                {t("6 claims", "6 次领取")}
              </span>
              <span>
                <ShieldCheck />
                {fields} {t("encrypted fields", "个加密字段")}
              </span>
              <span>
                <Activity />
                {same} / {operations.length}{" "}
                {t("gas readings equal", "步 Gas 一致")}
              </span>
            </div>
          )}
        </div>
        <button
          className="primary"
          disabled={opening}
          onClick={
            pending ? cancel : reference && !latestOnly ? review.check : run
          }
        >
          {pending ? (
            <>
              <RefreshCw className="spin" />
              {t("Cancel check", "停止复核")}
              <X />
            </>
          ) : (
            <>
              <RefreshCw />
              {reference
                ? latestOnly
                  ? t("Compare at latest block", "在最新区块对照")
                  : t("Check report", "复核报告")
                : t("Run on BSC Testnet", "在测试网重跑")}
            </>
          )}
        </button>
      </section>
      {reference && (
        <div className="report-target">
          <History aria-hidden="true" />
          <div>
            <b>
              {reference.source === "tab"
                ? t("From this tab", "本标签页上次记录")
                : reference.source === "link"
                  ? t("Shared link", "分享链接")
                  : t("Opened file", "本地报告")}{" "}
              · #{reference.target.block}
            </b>
            <p>
              {t(
                "Unverified · 2 rounds, 8 steps each",
                "待复核 · 两轮样例，每轮八项",
              )}
            </p>
          </div>
          <div className="report-options">
            <button
              disabled={!!pending}
              className="replay-target"
              onClick={review.replay}
            >
              {t("Original block only", "只复跑原区块")}
            </button>
            {!latestOnly && (
              <button
                className="latest-target"
                disabled={!!pending}
                onClick={run}
              >
                {t("Latest block only", "只对照最新区块")}
              </button>
            )}
          </div>
          <button
            disabled={!!pending}
            className="dismiss-target"
            onClick={review.dismiss}
            aria-label={
              reference.source === "tab"
                ? t("Forget tab record", "清除标签页记录")
                : reference.source === "link"
                  ? t("Close shared report", "关闭分享报告")
                  : t("Close file", "关闭文件")
            }
          >
            <X />
          </button>
        </div>
      )}
      {pending && <ReviewStatus progress={pending} t={t} />}
      {comparison && checked && (
        <div
          className={
            "report-match" + (comparison.matched === 16 ? "" : " differs")
          }
          role="status"
        >
          {comparison.matched === 16 ? <Check /> : <Activity />}
          <b>
            {comparison.mode === "original"
              ? t("Original block replayed", "原区块复跑通过")
              : comparison.mode === "fallback"
                ? t(
                    "Original state unavailable · Latest block comparison",
                    "原区块状态不可用 · 最新区块对照",
                  )
                : t("Latest block comparison", "最新区块对照")}
          </b>
          <span>
            #{comparison.block}
            {comparison.mode !== "original" && " → #" + live.block}
          </span>
          <span>
            {comparison.matched} / 16{" "}
            {t("gas readings match the report", "项 Gas 读数与报告一致")}
          </span>
        </div>
      )}
      <div className="trace-source">
        <div role="status" aria-live="polite">
          <b className={checked ? "fresh" : ""}>
            {preview
              ? t("Unverified report", "待复核报告")
              : live
                ? t("Last successful run", "最近成功记录")
                : t("Saved example", "已保存样例")}
          </b>
          <a
            target="_blank"
            rel="noreferrer"
            href={"https://testnet.bscscan.com/block/" + block}
          >
            #{block}
            <ArrowUpRight />
          </a>
        </div>
        <div className="report-actions">
          <input
            ref={picker}
            hidden
            type="file"
            accept=".json,application/json"
            aria-label={t(
              "Choose a review JSON file",
              "选择复核报告 JSON 文件",
            )}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (file) void review.open(file);
            }}
          />
          <button
            className="open-review"
            disabled={!!pending || opening}
            onClick={() => picker.current?.click()}
          >
            <FileUp />
            {t("Open report", "打开报告")}
          </button>
          {checked && (
            <ShareReview
              key={live.blockHash}
              t={t}
              fragment={reviewFragment(live)}
            />
          )}
          {!preview && (
            <a
              download={
                (reports ? "BlindLaunch-review-" : "BlindLaunch-trace-") +
                report.block +
                ".json"
              }
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(
                  reports
                    ? encodeReview(reports)
                    : JSON.stringify(report, null, 2),
                )
              }
            >
              <Download />
              {reports
                ? t("Save full report", "保存完整报告")
                : t("Save example", "下载样例")}
            </a>
          )}
        </div>
      </div>
      {invalid && (
        <p className="trace-failure" role="alert">
          {invalid === "link"
            ? t(
                "This link is incomplete or for a different build. Ask for a new review link or open a saved JSON report.",
                "复核链接不完整或与本版本不匹配。请重新复制链接，或打开已保存的 JSON 报告。",
              )
            : t(
                "Open a BlindLaunch full report or gas trace up to 16 KiB. The file must match these two examples and this build.",
                "请选择不超过 16 KiB 的 BlindLaunch 完整报告或 Gas 报告。样例及合约版本必须匹配。",
              )}
        </p>
      )}
      {error && (
        <p className="trace-failure" role="alert">
          {reviewFailure(error, t)}{" "}
          {live
            ? t(
                "Showing the last successful check.",
                "仍显示上次成功的复核记录。",
              )
            : preview
              ? t(
                  "The readings below remain unverified.",
                  "下方仍为未复核的报告读数。",
                )
              : t("Showing the saved example.", "仍显示已保存的样例。")}
        </p>
      )}
      <div className="grid">
        {preview ? (
          <section className="panel report-details">
            <div className="title">
              <h2>{t("What will be checked?", "将复核哪些内容？")}</h2>
              <History />
            </div>
            <p>
              {t(
                "This reference uses the two built-in samples. A replay checks the block hash, six claims, permissions at three stages and every gas reading.",
                "报告与内置的两组样例相符。原区块复跑将核验区块哈希、六次领取、三个阶段的字段权限和每一步的 Gas 读数。",
              )}
            </p>
            <dl>
              <div>
                <dt>{t("Recorded block hash", "报告中的区块哈希")}</dt>
                <dd>{preview.blockHash}</dd>
              </div>
              {recorded.rounds.map((r, i) => (
                <div key={r.inputHash}>
                  <dt>
                    {i ? "B" : "A"} · {t("Input hash", "输入哈希")}
                  </dt>
                  <dd>{r.inputHash}</dd>
                </div>
              ))}
            </dl>
            <small>
              {t(
                "The reference opens locally. The check uses public examples and local code. No wallet is needed.",
                "打开报告时仅在本地读取。复跑使用公开样例和本地代码，无需钱包。",
              )}
            </small>
          </section>
        ) : (
          <section className="panel access-panel">
            <div className="title">
              <h2>{t("Who has access?", "谁有访问权限？")}</h2>
              <ShieldCheck />
            </div>
            <p>
              {t(
                "Select a stage to see which encrypted fields were checked across both rounds.",
                "选择阶段，查看两轮中核验过的加密字段。",
              )}
            </p>
            <div className="trace-stages">
              {stages.map((stage, i) => (
                <button
                  key={stage}
                  aria-pressed={selected === i}
                  onClick={() => select(i)}
                >
                  <span className="stage-num">0{i + 1}</span>
                  {labels[i]}
                  <span className="observed">
                    <Check />
                    {report.rounds[0].fields[stage] +
                      report.rounds[1].fields[stage]}{" "}
                    {t("checks", "项")}
                  </span>
                </button>
              ))}
            </div>
            <div className="trace-detail" aria-live="polite">
              <p>{details[selected]}</p>
              {roles.map((label, i) => (
                <div key={i}>
                  <span>{label}</span>
                  <b>
                    {i < 2
                      ? t("Granted", "已授权")
                      : i === 2
                        ? t("Neither granted", "均未授权")
                        : t("Off", "已关闭")}
                  </b>
                </div>
              ))}
            </div>
            <small>
              {t(
                "Repeated fields count again at each stage. The checks inspect permissions without decrypting any amount.",
                "同一字段跨阶段重复计数。这里只核验权限，不解密金额。",
              )}
            </small>
          </section>
        )}
        <section className="panel gas-panel">
          <div className="title">
            <h2>
              {preview
                ? t("Recorded gas", "报告中的 Gas")
                : t("Gas by step", "分步 Gas 消耗")}
            </h2>
            <span className="pill">
              {same} / 8 {t("equal across rounds", "步两轮相同")}
            </span>
          </div>
          <table
            aria-label={t(
              "EVM gas in two simulated rounds",
              "两轮模拟 EVM Gas 消耗",
            )}
          >
            <thead>
              <tr>
                <th>{t("Step", "步骤")}</th>
                <th>{t("Round A", "A 轮")}</th>
                <th>{t("Round B", "B 轮")}</th>
              </tr>
            </thead>
            <tbody>
              {operations.map((op, i) => (
                <tr key={op}>
                  <th scope="row">{steps[i]}</th>
                  {[a, b].map((round, k) => (
                    <td key={k}>
                      <span>{fmt(round.gas[op])}</span>
                      {comparison &&
                        !review.previous &&
                        !reference &&
                        !invalid &&
                        comparison.readings[k][i] !== round.gas[op] && (
                          <small className="gas-before">
                            {t("Recorded ", "原值 ")}
                            {fmt(comparison.readings[k][i])}
                          </small>
                        )}
                      <i
                        aria-hidden="true"
                        style={{ width: (round.gas[op] / max) * 100 + "%" }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{t("Sum", "合计")}</th>
                <td>{fmt(a.sum)}</td>
                <td>{fmt(b.sum)}</td>
              </tr>
            </tfoot>
          </table>
          <small>
            {t(
              "Each gas measurement covers one step within a single call per round, including helper contracts. Gas for separate transactions may differ. These results apply to this pair only.",
              "每轮的八项 Gas 数据来自同一次只读调用，包含辅助合约调用并共享已访问的状态。分笔交易的费用可能不同。结果仅限本次样例。",
            )}
          </small>
          {live && (
            <a
              className="trace-only"
              download={"BlindLaunch-trace-" + live.block + ".json"}
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(JSON.stringify(live, null, 2))
              }
            >
              <Download />
              {t("Save gas trace only", "单独保存 Gas 报告")}
            </a>
          )}
          <button className="trace-link" onClick={showBids}>
            {t("Compare the two order books", "对照两轮认购簿")}
            <ChevronRight />
          </button>
        </section>
      </div>
    </div>
  );
}
