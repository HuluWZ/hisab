import { displayEthiopian, formatGregorian } from "../domain/ethcal";
import { formatBirr } from "../domain/money";

const FLAG_LABELS: Record<string, string> = {
  possible_duplicate: "possible duplicate",
  unusual_amount: "unusually large amount",
  items_total_mismatch: "line items don't add up to the total",
  large_entry_needs_owner: "large entry needs the owner's approval",
  low_confidence: "low confidence",
};

export const humanFlags = (flags: string[]) => (flags.length ? flags : ["low_confidence"]).map((f) => FLAG_LABELS[f] ?? f).join(", ");

/** "+1,350 ETB · sales" for income, "-1,350 ETB · rent" for expenses. */
export const amountLine = (kind: string, santim: number, category: string) => `${kind === "income" ? "+" : "-"}${formatBirr(santim)} · ${category}`;

export const dateLabel = (iso: string) => `${formatGregorian(iso)} (${displayEthiopian(iso)})`;
