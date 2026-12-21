import { env } from "../config/env";
import { today } from "../core/clock";
import { ExternalServiceError } from "../core/errors";
import { DAYS, LAYOUT, ledgerValues, summaryValues, topExpenseCategories } from "../domain/sheetSummary";
import { exportRows } from "../repos/entries";
import { saveSheetId, shopSheet } from "../repos/people";

const NOT_CONNECTED = "Google Sheets is not connected yet. The owner needs to run the one-time Google sign-in (npm run google-auth).";
const API = "https://sheets.googleapis.com/v4/spreadsheets";

async function accessToken(): Promise<string> {
  const e = env();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: e.GOOGLE_CLIENT_ID ?? "", client_secret: e.GOOGLE_CLIENT_SECRET ?? "", refresh_token: e.GOOGLE_REFRESH_TOKEN ?? "", grant_type: "refresh_token" }),
  });
  const body: any = await res.json();
  if (!body.access_token) throw new ExternalServiceError("Google", `auth failed: ${body.error_description ?? body.error}`);
  return body.access_token;
}

type Call = (path: string, method: string, body?: unknown) => Promise<any>;

function client(token: string): Call {
  return async (path, method, body) => {
    const res = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new ExternalServiceError("Google Sheets", json.error?.message ?? `HTTP ${res.status}`);
    return json;
  };
}

const range = (sheetId: number, startRow: number, endRow: number, startCol: number, endCol: number) => ({ sheetId, startRowIndex: startRow, endRowIndex: endRow, startColumnIndex: startCol, endColumnIndex: endCol });
const source = (r: ReturnType<typeof range>) => ({ sourceRange: { sources: [r] } });
const bold = (r: ReturnType<typeof range>) => ({ repeatCell: { range: r, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: "userEnteredFormat.textFormat.bold" } });
const format = (r: ReturnType<typeof range>, type: "NUMBER" | "PERCENT" | "DATE", pattern: string) => ({ repeatCell: { range: r, cell: { userEnteredFormat: { numberFormat: { type, pattern } } }, fields: "userEnteredFormat.numberFormat" } });

/** Summary tab styling plus two charts: daily income vs expenses, and spending by category. */
function summaryRequests(summaryId: number, ledgerId: number, categoryCount: number) {
  const dayStart = LAYOUT.daysHeaderRow - 1;
  const dayEnd = dayStart + 1 + DAYS;
  const catStart = LAYOUT.categoryHeaderRow - 1;
  const catEnd = catStart + 1 + categoryCount;

  const requests: unknown[] = [
    bold(range(summaryId, 0, 1, 0, 1)),
    bold(range(summaryId, 3, 6, 0, 1)),
    bold(range(summaryId, dayStart, dayStart + 1, 0, 4)),
    bold(range(summaryId, catStart, catStart + 1, 0, 2)),
    format(range(summaryId, 3, 6, 1, 2), "NUMBER", "#,##0.00"),
    format(range(summaryId, 6, 7, 1, 2), "PERCENT", "0.0%"),
    format(range(summaryId, dayStart + 1, dayEnd, 1, 4), "NUMBER", "#,##0.00"),
    format(range(summaryId, dayStart + 1, dayEnd, 0, 1), "DATE", "mmm d"),
    format(range(summaryId, catStart + 1, catEnd, 1, 2), "NUMBER", "#,##0.00"),
    { updateDimensionProperties: { range: { sheetId: summaryId, dimension: "COLUMNS", startIndex: 0, endIndex: 4 }, properties: { pixelSize: 120 }, fields: "pixelSize" } },
    bold(range(ledgerId, 0, 1, 0, 11)),
    { updateSheetProperties: { properties: { sheetId: ledgerId, gridProperties: { frozenRowCount: 1 } }, fields: "gridProperties.frozenRowCount" } },
    { addChart: { chart: { spec: {
      title: "Income vs expenses, last 14 days (ETB)",
      basicChart: {
        chartType: "COLUMN", legendPosition: "BOTTOM_LEGEND", headerCount: 1,
        axis: [{ position: "BOTTOM_AXIS", title: "Date" }, { position: "LEFT_AXIS", title: "ETB" }],
        domains: [{ domain: source(range(summaryId, dayStart, dayEnd, 0, 1)) }],
        series: [
          { series: source(range(summaryId, dayStart, dayEnd, 1, 2)), targetAxis: "LEFT_AXIS", color: { red: 0.18, green: 0.55, blue: 0.34 } },
          { series: source(range(summaryId, dayStart, dayEnd, 2, 3)), targetAxis: "LEFT_AXIS", color: { red: 0.8, green: 0.25, blue: 0.2 } },
        ],
      },
    }, position: { overlayPosition: { anchorCell: { sheetId: summaryId, rowIndex: 1, columnIndex: 5 }, widthPixels: 560, heightPixels: 300 } } } } },
  ];

  if (categoryCount > 0) {
    requests.push({ addChart: { chart: { spec: {
      title: "Where the money goes (expenses by category)",
      pieChart: { legendPosition: "RIGHT_LEGEND", domain: source(range(summaryId, catStart, catEnd, 0, 1)), series: source(range(summaryId, catStart, catEnd, 1, 2)) },
    }, position: { overlayPosition: { anchorCell: { sheetId: summaryId, rowIndex: 17, columnIndex: 5 }, widthPixels: 560, heightPixels: 320 } } } } });
  }
  return requests;
}

/** Writes the ledger to the shop's Google Sheet (created on first use) and rebuilds the Summary tab with formulas and charts. */
export async function exportLedger(shopId: number): Promise<string> {
  if (!env().GOOGLE_REFRESH_TOKEN) return NOT_CONNECTED;
  const call = client(await accessToken());
  const shop = await shopSheet(shopId);

  let sheetId = shop.sheet_id;
  if (!sheetId) {
    const created = await call("", "POST", { properties: { title: `Hisab ledger - ${shop.name}` } });
    if (!created.spreadsheetId) throw new ExternalServiceError("Google Sheets", "could not create the sheet");
    sheetId = created.spreadsheetId as string;
    await saveSheetId(shopId, sheetId);
  }

  const rows = await exportRows(shopId);
  const meta = await call(`/${sheetId}?fields=sheets.properties`, "GET");
  const tabs: { sheetId: number; title: string }[] = meta.sheets.map((s: any) => s.properties);
  const ledgerTab = tabs.find((t) => t.title === "Sheet1") ?? tabs[0]!;

  // Rebuild the Summary tab from scratch so repeated syncs never stack duplicate charts.
  const stale = tabs.find((t) => t.title === "Summary");
  const swap = await call(`/${sheetId}:batchUpdate`, "POST", {
    requests: [...(stale ? [{ deleteSheet: { sheetId: stale.sheetId } }] : []), { addSheet: { properties: { title: "Summary", index: 0 } } }],
  });
  const summaryTab: number = swap.replies[swap.replies.length - 1].addSheet.properties.sheetId;

  await call(`/${sheetId}/values/Sheet1:clear`, "POST", {});
  const put = (tab: string, values: unknown[][]) => call(`/${sheetId}/values/${tab}!A1?valueInputOption=USER_ENTERED`, "PUT", { values });
  await put("Sheet1", ledgerValues(rows));
  await put("Summary", summaryValues(rows, today()));

  await call(`/${sheetId}:batchUpdate`, "POST", { requests: summaryRequests(summaryTab, ledgerTab.sheetId, topExpenseCategories(rows).length) });
  return `Exported ${rows.length} entries to Google Sheets, with a Summary tab (net, margin, charts): https://docs.google.com/spreadsheets/d/${sheetId}`;
}
