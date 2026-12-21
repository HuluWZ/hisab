// Money is integer santim everywhere. No floats are stored; conversion rounds once.

/** "12,500", "1,800.50", "ETB 300", "300 birr" -> santim. Returns null if no amount found. */
export function parseBirr(text: string): number | null {
  const m = text.replace(/,/g, "").match(/(\d+(?:\.\d{1,2})?)/);
  return m ? Math.round(parseFloat(m[1]!) * 100) : null;
}

export function formatBirr(santim: number): string {
  const neg = santim < 0 ? "-" : "";
  const abs = Math.abs(santim);
  const birr = Math.floor(abs / 100).toLocaleString("en-US");
  const cents = abs % 100;
  return `${neg}${birr}${cents ? "." + String(cents).padStart(2, "0") : ""} ETB`;
}

/** Foreign minor units (cents) at an ETB-per-unit rate -> santim. Rounds half up, once. */
export function convertToSantim(minorUnits: number, etbPerUnit: number): number {
  return Math.round(minorUnits * etbPerUnit);
}
