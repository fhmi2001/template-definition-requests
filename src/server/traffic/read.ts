import "server-only";
import ExcelJS from "exceljs";
import { plainCell } from "@/server/import/normalize";
import type { MessageKey, Params } from "@/i18n/translate";

/** خطأ يمنع قراءة الملف كله (مفتاح رسالة يُترجم عند العرض). */
export class TrafficFileError extends Error {
  constructor(
    readonly key: MessageKey,
    readonly params?: Params,
  ) {
    super(key);
  }
}

export const TRAFFIC_COLUMNS = {
  sender: "SenderName",
  client: "Client Name",
  month: "Month",
  sms: "SMS Count",
  revenue: "Revenue",
} as const;
type ColumnKey = keyof typeof TRAFFIC_COLUMNS;

/** العناوين المقبولة لكل عمود: تُقارن بعد حذف المسافات والرموز وتصغير الأحرف. */
const ALIASES: Record<ColumnKey, string[]> = {
  sender: ["sendername", "sender", "اسمالمرسل", "المرسل"],
  client: ["clientname", "client", "customername", "اسمالعميل", "العميل"],
  month: ["month", "الشهر"],
  sms: ["smscount", "sms", "count", "messages", "عددالرسائل"],
  revenue: ["revenue", "الإيراد", "الايراد", "الإيرادات", "الايرادات"],
};

export const MAX_TRAFFIC_ROWS = 50_000;
const HEADER_SCAN_ROWS = 10;
const MAX_ISSUES = 200;

export type TrafficRow = { month: string; senderName: string; senderKey: string; clientName: string; sms: number; revenue: number };
export type TrafficIssue = { row: number; reason: "missingClient" | "badMonth" | "badCount" | "badRevenue" };
export type ParsedTraffic = { rows: TrafficRow[]; months: string[]; issues: TrafficIssue[]; issueCount: number; fileRows: number };

const headerKey = (v: string) => v.toLowerCase().replace(/[\s_\-.:()]+/g, "");
const easternDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

/** الشهر كـ YYYY-MM-01، من تاريخ إكسل أو من نص مثل 2026-11 أو 11/2026 أو Nov-2026. */
export function parseMonth(v: unknown): string | null {
  const ym = (y: number, m: number) => (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 ? `${y}-${String(m).padStart(2, "0")}-01` : null);
  if (v instanceof Date && !Number.isNaN(v.getTime())) return ym(v.getUTCFullYear(), v.getUTCMonth() + 1);
  if (typeof v === "number" && v > 20000 && v < 80000) {
    // رقم تسلسلي من إكسل (أيام منذ 1899-12-30)
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000);
    return ym(d.getUTCFullYear(), d.getUTCMonth() + 1);
  }
  const s = easternDigits(String(v ?? "").trim()).toLowerCase();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?/);
  if (m) return ym(+m[1], +m[2]);
  m = s.match(/^(?:\d{1,2}[-/.])?(\d{1,2})[-/.](\d{4})$/);
  if (m) return ym(+m[2], +m[1]);
  m = s.match(/^([a-z]{3,9})[\s\-/.,]*(\d{2,4})$/) ?? s.match(/^(\d{2,4})[\s\-/.,]*([a-z]{3,9})$/);
  if (m) {
    const [word, year] = /^\d/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]];
    const mon = MONTHS[word.slice(0, 4) === "sept" ? "sept" : word.slice(0, 3)];
    const y = +year < 100 ? 2000 + +year : +year;
    return mon ? ym(y, mon) : null;
  }
  return null;
}

function parseNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = easternDigits(String(v ?? "").trim()).replace(/[,\s٬]/g, "").replace(/٫/g, ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * يقرأ ملف Traffic: يبحث عن صف العناوين في أول 10 صفوف، ثم يقرأ كل صف.
 * الأسطر المكررة (نفس الشهر والمرسل والعميل) تُجمع أرقامها في سطر واحد.
 */
export async function readTrafficFile(buffer: Buffer): Promise<ParsedTraffic> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.worksheets.find((s) => s.rowCount > 0);
  if (!ws) throw new TrafficFileError("tr.err.empty");

  let headerRow = 0;
  const col: Partial<Record<ColumnKey, number>> = {};
  for (let r = 1; r <= Math.min(HEADER_SCAN_ROWS, ws.rowCount) && !headerRow; r++) {
    const found: Partial<Record<ColumnKey, number>> = {};
    ws.getRow(r).eachCell({ includeEmpty: false }, (cell, c) => {
      const k = headerKey(String(plainCell(cell.value) ?? ""));
      for (const key of Object.keys(ALIASES) as ColumnKey[]) if (!found[key] && ALIASES[key].includes(k)) found[key] = c;
    });
    if (found.sender && found.client && found.month && found.sms) {
      headerRow = r;
      Object.assign(col, found);
    }
  }
  if (!headerRow) throw new TrafficFileError("tr.err.headers", { cols: Object.values(TRAFFIC_COLUMNS).join("، ") });
  if (ws.rowCount - headerRow > MAX_TRAFFIC_ROWS) throw new TrafficFileError("tr.err.tooManyRows", { max: MAX_TRAFFIC_ROWS });

  const merged = new Map<string, TrafficRow>();
  const issues: TrafficIssue[] = [];
  let issueCount = 0;
  let fileRows = 0;
  const flag = (row: number, reason: TrafficIssue["reason"]) => {
    issueCount++;
    if (issues.length < MAX_ISSUES) issues.push({ row, reason });
  };

  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const cell = (k: ColumnKey) => (col[k] ? plainCell(row.getCell(col[k]!).value) : null);
    const senderName = String(cell("sender") ?? "").trim().slice(0, 100);
    const clientName = String(cell("client") ?? "").replace(/\s+/g, " ").trim().slice(0, 255);
    const rawMonth = col.month ? row.getCell(col.month).value : null;
    const smsRaw = cell("sms");
    if (!senderName && !clientName && !smsRaw) continue; // صف فارغ
    fileRows++;
    // سطر بلا اسم مرسل يبقى: التقرير يقيس العميل، وحذفه يُنقص ترافيكه
    if (!clientName) {
      flag(r, "missingClient");
      continue;
    }
    const month = parseMonth(rawMonth instanceof Date ? rawMonth : plainCell(rawMonth));
    if (!month) {
      flag(r, "badMonth");
      continue;
    }
    const sms = parseNumber(smsRaw);
    if (sms === null || sms < 0 || !Number.isInteger(Math.round(sms))) {
      flag(r, "badCount");
      continue;
    }
    const revRaw = cell("revenue");
    const revenue = revRaw === null || revRaw === "" ? 0 : parseNumber(revRaw);
    if (revenue === null) {
      flag(r, "badRevenue");
      continue;
    }
    const senderKey = senderName.toLowerCase();
    const key = `${month}|${senderKey}|${clientName}`;
    const prev = merged.get(key);
    if (prev) {
      prev.sms += Math.round(sms);
      prev.revenue += revenue;
    } else merged.set(key, { month, senderName, senderKey, clientName, sms: Math.round(sms), revenue });
  }

  const rows = [...merged.values()];
  if (!rows.length) throw new TrafficFileError("tr.err.noRows");
  const months = [...new Set(rows.map((x) => x.month))].sort();
  return { rows, months, issues, issueCount, fileRows };
}
