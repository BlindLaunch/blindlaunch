import { CirclePlay } from "lucide-react";

const film = "https://youtu.be/BvC96zdfZ6E";

export default function DemoVideo({
  receipts = false,
  t,
}: {
  receipts?: boolean;
  t: (en: string, zh: string) => string;
}) {
  return (
    <a
      className="demo-video"
      href={receipts ? film + "?t=106" : film}
      target="_blank"
      rel="noreferrer"
    >
      <CirclePlay aria-hidden="true" />
      {receipts
        ? t("Watch receipt decryption", "观看回执解密")
        : t("Watch demo", "观看演示")}
      <span>{receipts ? "1:46" : "3:00"}</span>
    </a>
  );
}
