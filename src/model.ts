export type { Receipt } from "./allocation.mts";
export const short = (s: string) => s.slice(0, 6) + "…" + s.slice(-4);
export const fmt = (x: number) => x.toLocaleString("en-US");
export type OnChain = {
  guided: boolean;
  participants: string[];
  deadline: number;
  settled: boolean;
  joined: boolean;
  claimed: boolean;
  handles: string[];
  timestamp: number;
  block: number;
};
