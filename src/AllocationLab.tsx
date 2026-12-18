import { useState } from "react";
import { ArrowRight, ShieldCheck, X, SlidersHorizontal } from "lucide-react";
import { allocate, examples, supply, type Bids } from "./allocation.mts";
import { fmt } from "./model";
import "./lab.css";

type Props = {
  t: (english: string, chinese: string) => string;
  initial: Bids;
  close: () => void;
  apply?: (bids: Bids) => void;
};

export default function AllocationLab({ t, initial, close, apply }: Props) {
  const [bids, setBids] = useState<Bids>(initial);
  const [privacy, showPrivacy] = useState(false);
  const result = allocate(bids);
  const { demand, total, unissued, participants, cap, remaining } = result;
  const titles = [
    t("Launch", "默认"),
    t("Low demand", "需求较低"),
    t("Equal bids", "等额认购"),
    t("Rounding", "取整"),
  ];
  const seats = [t("Seat 1", "席位一"), t("Seat 2", "席位二"), t("You", "你")];
  const percent = (n: number) => (100 * n) / supply + "%";
  return (
    <article>
      <div className="title">
        <h2 id="lab-title">{t("How it works", "分配与隐私规则")}</h2>
        <button aria-label={t("Close", "关闭")} onClick={close}>
          <X />
        </button>
      </div>
      <div className="lab-tabs">
        <button aria-pressed={!privacy} onClick={() => showPrivacy(false)}>
          <SlidersHorizontal />
          {t("Try a split", "分配试算")}
        </button>
        <button aria-pressed={privacy} onClick={() => showPrivacy(true)}>
          <ShieldCheck />
          {t("Privacy", "隐私边界")}
        </button>
      </div>
      {privacy ? (
        <div className="privacy-guide">
          <h3>{t("What can everyone see?", "哪些信息公开？")}</h3>
          <p>
            {t(
              "Wallet addresses, timing, claim events and occupied seats stay public. Two bids in guided mode are public examples. Small groups may infer ranges. A person can use several wallets.",
              "参与地址、时间、领取事件和席位数公开。单钱包模式前两笔是公开样例。小样本可能让人推断认购范围，一个人也可以有多个钱包。",
            )}
          </p>
          <h3>{t("What does the contract protect?", "合约保护哪些信息？")}</h3>
          <p>
            {t(
              "On BSC Testnet the contract computes on encrypted bids. Each receipt holds the bid, allocation, refund and balance. The contract grants access to itself and the participant. Wallet decryption requires a permit.",
              "BSC 测试网合约在密文上计算。每份回执包含认购额、分配、退款和余额，授权给合约及本人。钱包解密需要签名授权。",
            )}
          </p>
          <h3>{t("Which mode am I using?", "三种模式有什么区别？")}</h3>
          <p>
            {t(
              "The calculator and simulation use local plaintext. Verify FHE checks a public example with a read-only testnet call. Testnet mode needs a wallet. It accepts one bid per address and closes after three bids or ten minutes from the first bid. Guided rounds start the timer on deployment.",
              "试算和本地演示只用明文。加密实测对公开样例做测试网只读验证。测试网模式需要钱包，每个地址限一次，满三人或首笔认购十分钟后可结算。单钱包模式部署即开始计时。",
            )}
          </p>
          <p>
            {t(
              "Credits and NOVA are non-transferable test units.",
              "积分和 NOVA 都是不可转让的测试单位。",
            )}
          </p>
        </div>
      ) : (
        <>
          <p className="lab-intro">
            {t(
              "Drag the three bids to share 3,000 NOVA. Each credit buys one unit. These examples stay on this device.",
              "拖动三笔认购，试分 3,000 NOVA。每积分认购一份，试算数据仅留在本机。",
            )}
          </p>
          <div className="lab-presets">
            {examples.map((values, i) => (
              <button
                key={i}
                aria-pressed={values.every((n, j) => n === bids[j])}
                onClick={() => setBids(values)}
              >
                {titles[i]}
              </button>
            ))}
          </div>
          <div className="lab-rows">
            <div className="lab-line lab-key">
              <span>{t("Seat", "席位")}</span>
              <span>{t("Bid", "认购")}</span>
              <span>{t("Allocated", "分配")}</span>
              <span>{t("Refund", "退款")}</span>
            </div>
            {result.orders.map(({ bid, allocation, refund }, i) => (
              <label key={i} className="lab-order">
                <span className="lab-line">
                  <span>{seats[i]}</span>
                  <b>{fmt(bid)}</b>
                  <b>{fmt(allocation)}</b>
                  <b>{fmt(refund)}</b>
                </span>
                <span className="lab-track">
                  <span aria-hidden="true">
                    <i style={{ width: percent(allocation) }} />
                    <i style={{ width: percent(refund) }} />
                  </span>
                  <input
                    aria-label={seats[i] + " " + t("bid", "认购")}
                    aria-valuetext={fmt(bid) + " " + t("credits", "积分")}
                    type="range"
                    min="1"
                    max={supply}
                    value={bid}
                    onChange={(e) => {
                      const next: [number, number, number] = [...bids];
                      next[i] = Number(e.currentTarget.value);
                      setBids(next);
                    }}
                  />
                </span>
              </label>
            ))}
          </div>
          <div className="lab-output" role="status">
            <div>
              {t("Demand", "总需求")}
              <b>{fmt(demand)}</b>
            </div>
            <div>
              {t("Issued", "已分配")}
              <b>{fmt(total)}</b>
            </div>
            <div>
              {t("Unissued", "未发行")}
              <b>{fmt(unissued)}</b>
            </div>
            <p>
              {participants === 0
                ? t(
                    "All bids fit. Each seat gets its full request.",
                    "总需求未超出供应，三笔认购均全额满足。",
                  )
                : participants === 3
                  ? t(
                      "All three bids exceed the equal share of 1,000. Each seat gets 1,000 NOVA.",
                      "三笔认购都超过均分额度，每人分得 1,000 NOVA。",
                    )
                  : participants === 1
                    ? t(
                        `The two smaller bids are filled. The largest order gets the remaining ${fmt(cap)} NOVA.`,
                        `两笔较小认购已满足，剩余 ${fmt(cap)} 份分给最大一笔认购。`,
                      )
                    : t(
                        `The smallest bid is filled. The other two seats split ${fmt(remaining)} NOVA and get ${fmt(cap)} each.`,
                        `先满足最小一笔认购，剩余 ${fmt(remaining)} 份由两席均分，每席 ${fmt(cap)} 份。`,
                      )}
              {participants > 0 &&
                unissued > 0 &&
                t(
                  " One unit stays unissued to keep the split equal.",
                  "为保持均分，余下 1 份不发行。",
                )}
            </p>
          </div>
          {apply && (
            <button className="primary" onClick={() => apply(bids)}>
              {t(
                "Start a simulation with these bids",
                "用这组数据开始本地演示",
              )}
              <ArrowRight />
            </button>
          )}
        </>
      )}
    </article>
  );
}
