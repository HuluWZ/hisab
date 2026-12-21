// Ethiopian <-> Gregorian conversion via Julian Day Number. Ethiopian months: 12 x 30 days + Pagume (5 or 6).

export const ETH_MONTHS = ["Meskerem", "Tikimt", "Hidar", "Tahsas", "Tir", "Yekatit", "Megabit", "Miazia", "Genbot", "Sene", "Hamle", "Nehase", "Pagume"];
const EPOCH = 1723856;

const gregToJdn = (y: number, m: number, d: number) => {
  const a = Math.floor((14 - m) / 12), y2 = y + 4800 - a, m2 = m + 12 * a - 3;
  return d + Math.floor((153 * m2 + 2) / 5) + 365 * y2 + Math.floor(y2 / 4) - Math.floor(y2 / 100) + Math.floor(y2 / 400) - 32045;
};

const jdnToGreg = (jdn: number) => {
  const a = jdn + 32044, b = Math.floor((4 * a + 3) / 146097), c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461), e = c - Math.floor((1461 * d) / 4), m = Math.floor((5 * e + 2) / 153);
  return { y: 100 * b + d - 4800 + Math.floor(m / 10), m: m + 3 - 12 * Math.floor(m / 10), d: e - Math.floor((153 * m + 2) / 5) + 1 };
};

export type EthDate = { year: number; month: number; day: number };

export function toEthiopian(iso: string): EthDate {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const r = (gregToJdn(y, m, d) - EPOCH) % 1461, n = (r % 365) + 365 * Math.floor(r / 1460);
  return {
    year: 4 * Math.floor((gregToJdn(y, m, d) - EPOCH) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460),
    month: Math.floor(n / 30) + 1,
    day: (n % 30) + 1,
  };
}

export function fromEthiopian({ year, month, day }: EthDate): string {
  const jdn = EPOCH + 365 + 365 * (year - 1) + Math.floor(year / 4) + 30 * month + day - 31;
  const g = jdnToGreg(jdn);
  return `${g.y}-${String(g.m).padStart(2, "0")}-${String(g.d).padStart(2, "0")}`;
}

export const ETH_MONTHS_AM = ["መስከረም", "ጥቅምት", "ኅዳር", "ታኅሣሥ", "ጥር", "የካቲት", "መጋቢት", "ሚያዝያ", "ግንቦት", "ሰኔ", "ሐምሌ", "ነሐሴ", "ጳጉሜ"];

export const formatEthiopian = (iso: string, months: readonly string[] = ETH_MONTHS) => {
  const e = toEthiopian(iso);
  return `${months[e.month - 1]} ${e.day}, ${e.year}`;
};

/** What the owner sees: Amharic month names. The model's prompt keeps the English names it parses reliably. */
export const displayEthiopian = (iso: string) => formatEthiopian(iso, ETH_MONTHS_AM);

/** "Dec 21, 2026" regardless of the viewer's locale or timezone. */
export const formatGregorian = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Pagume has 6 days in an Ethiopian leap year (year % 4 === 3). */
export const daysInEthMonth = (year: number, month: number) => (month < 13 ? 30 : year % 4 === 3 ? 6 : 5);

export const addDays = (iso: string, n: number) => {
  const g = jdnToGreg(gregToJdn(...(iso.split("-").map(Number) as [number, number, number])) + n);
  return `${g.y}-${String(g.m).padStart(2, "0")}-${String(g.d).padStart(2, "0")}`;
};

export const daysBetween = (a: string, b: string) => {
  const j = (s: string) => gregToJdn(...(s.split("-").map(Number) as [number, number, number]));
  return j(b) - j(a);
};
