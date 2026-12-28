import { Eye, LockKeyhole, UserRound, UsersRound } from "lucide-react";
import { fmt } from "./model";

type Translate = (en: string, zh: string) => string;

// The local preview never receives sample bids, a wallet or a real receipt.
export default function OrderVisibility({
  amount,
  open,
  t,
}: {
  amount?: number;
  open: boolean;
  t: Translate;
}) {
  const qty = amount === undefined ? "—" : fmt(amount);
  return (
    <div
      className={"order-visibility" + (open ? " is-public" : "")}
      role="group"
      aria-label={t(
        "Who sees your order in this example?",
        "在这个示例中，谁能看到你的认购量？",
      )}
    >
      <svg
        className="sale-wires"
        viewBox="0 0 520 208"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="flow-wire">
            <stop stopColor="currentColor" stopOpacity=".07" />
            <stop offset=".5" stopColor="currentColor" stopOpacity=".88" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".07" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
          <path
            key={i}
            d={`M0 ${i * 20 + 24} H100 Q130 ${i * 20 + 24} 155 ${i * 12 + 56} T215 ${i * 4 + 88} H305 Q340 ${i * 4 + 88} 365 ${i * 12 + 56} T420 ${i * 20 + 24} H520`}
            fill="none"
            stroke="url(#flow-wire)"
            strokeWidth={i === 4 ? 1.8 : 0.72}
          />
        ))}
        <path
          d="M60 104 H460"
          className="charge"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray="1 43"
        />
      </svg>
      <div className="order-card own-card">
        <span>
          <UserRound />
          {t("Your order", "你的认购量")}
        </span>
        <b>{qty}</b>
        <em>NOVA</em>
      </div>
      <div className="seal-core" aria-hidden="true">
        <div className="seal-rings" />
        <div className="seal-glass">{open ? <Eye /> : <LockKeyhole />}</div>
        <span>{open ? t("Public", "公开示例") : "Zama FHE"}</span>
      </div>
      <div className="order-card public-card">
        <span>
          <UsersRound />
          {t("Others see", "其他人看到")}
        </span>
        <b className={!open && amount !== undefined ? "masked" : ""}>
          {open || amount === undefined ? (
            qty
          ) : (
            <>
              <span aria-hidden="true">•••••</span>
              <span className="order-reader">{t("Hidden", "数量保密")}</span>
            </>
          )}
        </b>
        <em>NOVA</em>
      </div>
    </div>
  );
}
