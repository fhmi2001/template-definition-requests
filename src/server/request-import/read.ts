import "server-only";
import ExcelJS from "exceljs";
import { plainCell } from "@/server/import/normalize";
import { IMPORT_MAX_ROWS, IMPORT_MAX_VARIABLES, type RowInput } from "@/lib/request-import";
import type { MessageKey, Params } from "@/i18n/translate";

export class RequestFileError extends Error {
  constructor(
    readonly key: MessageKey,
    readonly params?: Params,
  ) {
    super(key);
  }
}

const INVISIBLE = /[​-‏‪-‮⁦-⁩﻿]/g;

const norm = (h: string) =>
  h
    .replace(INVISIBLE, "")
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[\s_\-.:/()#]+/g, "");

type Field = "senderName" | "senderType" | "awarenessClientName" | "templateName" | "templateDescription" | "message";

export const COLUMNS: { field: Field; label: string; aliases: string[]; hidden?: boolean }[] = [
  { field: "senderName", label: "Sender Name", aliases: ["Sender Name", "Sender", "اسم المرسل", "المرسل"] },
  { field: "senderType", label: "Sender Type", aliases: ["Sender Type", "Type", "نوع المرسل", "النوع"] },
  { field: "templateName", label: "Template Name", aliases: ["Template Name", "اسم القالب"] },
  { field: "templateDescription", label: "Description", aliases: ["Description", "Template Description", "وصف القالب", "الوصف"] },
  { field: "message", label: "Message", aliases: ["Message", "Template", "Content", "Template Text", "نص القالب", "الرسالة", "النص"] },
  // Awareness only: STC's separate «Company Name» box under the message (required for Awareness)
  {
    field: "awarenessClientName",
    label: "Company Name (Awareness)",
    aliases: ["Company Name (Awareness)", "Company Name", "Client Name (Awareness)", "Client Name", "Awareness Client Name", "اسم الشركة", "اسم العميل"],
  },
];
export const varHeader = (n: number, part: "Name" | "Type" | "Length") => `Var${n} ${part}`;

const FIELD_INDEX = new Map(COLUMNS.flatMap((c) => c.aliases.map((a) => [norm(a), c.field] as const)));
const VAR_RE = /^(?:var|variable|متغير)(\d{1,2})(name|type|length|اسم|نوع|طول|الاسم|الطول|النوع)$/;

function cellText(value: unknown): string {
  const v = plainCell(value);
  if (v === null || v instanceof Date) return v instanceof Date ? v.toISOString().slice(0, 10) : "";
  // الأسطر الجديدة في نص القالب تبقى كما كتبها العميل
  return String(v).replace(INVISIBLE, "").replace(/\r\n?/g, "\n").trim();
}

/** يقرأ ملف طلبات القوالب: ورقة واحدة بصف عناوين ثم صف لكل قالب. */
export async function readRequestsFile(buffer: Buffer): Promise<RowInput[]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer, {
      ignoreNodes: ["tableParts", "conditionalFormatting", "drawing", "picture", "legacyDrawing", "extLst", "hyperlinks"],
    });
  } catch {
    throw new RequestFileError("ri.file.unreadable");
  }

  for (const sheet of wb.worksheets) {
    if (sheet.actualRowCount === 0) continue;
    for (let r = 1; r <= Math.min(10, sheet.rowCount); r++) {
      const cols = new Map<Field, number>();
      const varCols = new Map<number, { name?: number; type?: number; length?: number }>();
      sheet.getRow(r).eachCell((cell, col) => {
        const h = norm(cellText(cell.value));
        if (!h) return;
        const f = FIELD_INDEX.get(h);
        if (f && !cols.has(f)) cols.set(f, col);
        const m = VAR_RE.exec(h);
        if (m) {
          const n = Number(m[1]);
          const part = m[2];
          const e = varCols.get(n) ?? {};
          if (part === "name" || part === "اسم" || part === "الاسم") e.name ??= col;
          else if (part === "type" || part === "نوع" || part === "النوع") e.type ??= col;
          else e.length ??= col;
          varCols.set(n, e);
        }
      });
      if (!cols.has("senderName") || !cols.has("message")) continue;

      const rows: RowInput[] = [];
      for (let i = r + 1; i <= sheet.rowCount; i++) {
        const row = sheet.getRow(i);
        const get = (f: Field) => (cols.has(f) ? cellText(row.getCell(cols.get(f)!).value) : "");
        const vars = Array.from({ length: IMPORT_MAX_VARIABLES }, (_, k) => {
          const c = varCols.get(k + 1);
          return {
            name: c?.name ? cellText(row.getCell(c.name).value) : "",
            type: c?.type ? cellText(row.getCell(c.type).value) : "",
            length: c?.length ? cellText(row.getCell(c.length).value) : "",
          };
        });
        const input: RowInput = {
          row: i,
          senderName: get("senderName"),
          senderType: get("senderType"),
          awarenessClientName: get("awarenessClientName"),
          templateName: get("templateName"),
          templateDescription: get("templateDescription"),
          message: get("message"),
          vars,
        };
        const blank = !input.senderName && !input.senderType && !input.templateName && !input.templateDescription && !input.message && vars.every((v) => !v.name && !v.type && !v.length);
        if (blank) continue;
        rows.push(input);
        if (rows.length > IMPORT_MAX_ROWS) throw new RequestFileError("ri.file.tooManyRows", { max: IMPORT_MAX_ROWS });
      }
      if (rows.length === 0) throw new RequestFileError("ri.file.empty");
      return rows;
    }
  }
  throw new RequestFileError("ri.file.noHeader");
}
