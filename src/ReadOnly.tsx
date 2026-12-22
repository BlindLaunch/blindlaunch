import { useEffect, useState, lazy, Suspense } from "react";
import { ArrowLeft, Globe2, ShieldCheck } from "lucide-react";
import "./transactionReview.css";

const GuidedReview = lazy(() => import("./GuidedReview"));
const TransactionReview = lazy(() => import("./TransactionReview"));
type Props = {
  t: (a: string, b: string) => string;
  toggleLanguage: () => void;
  rehearsal: boolean;
};

export default function ReadOnly({ t, toggleLanguage, rehearsal }: Props) {
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const change = () => refresh((n) => n + 1);
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    document.title = rehearsal
      ? t("Testnet rehearsal · BlindLaunch", "测试网演练 · BlindLaunch")
      : t("Transaction review · BlindLaunch", "交易核验 · BlindLaunch");
  }, [rehearsal, t]);
  return (
    <>
      <header>
        <div className="frame bar">
          <a href={location.pathname} className="brand">
            <img src="/mark.svg" alt="" />
            BlindLaunch
          </a>
          <div className="tools">
            <button className="lang" onClick={toggleLanguage}>
              <Globe2 />
              {t("中文", "EN")}
            </button>
          </div>
        </div>
      </header>
      <main className="frame tx-review">
        <div className="between tx-nav">
          <a href={location.pathname + "#testnet"}>
            <ArrowLeft />
            {t("Testnet", "测试网")}
          </a>
          <span>
            <ShieldCheck />
            {t("Read only", "只读核验")} · BSC Testnet · 97
          </span>
        </div>
        <Suspense fallback={<p role="status">{t("Loading…", "载入中…")}</p>}>
          {rehearsal ? (
            <GuidedReview key={revision} fragment={location.hash} t={t} />
          ) : (
            <TransactionReview key={revision} fragment={location.hash} t={t} />
          )}
        </Suspense>
      </main>
    </>
  );
}
