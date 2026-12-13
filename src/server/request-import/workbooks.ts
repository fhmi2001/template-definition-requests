import "server-only";
import ExcelJS from "exceljs";
import { COLUMNS, varHeader } from "./read";
import { SENDER_TYPES } from "@/lib/sender-types";
import { variableTypeCode } from "@/lib/template-rules";
import { IMPORT_MAX_ROWS, IMPORT_MAX_VARIABLES, type ApplyOutcome, type Note, type RowResult } from "@/lib/request-import";
import type { T, TX } from "@/i18n/translate";

const GREEN = "FF0B6E57";

function styleHeader(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GREEN } };
  row.alignment = { vertical: "middle", wrapText: true };
  row.height = 24;
}

function addDataSheet(wb: ExcelJS.Workbook) {
  const sheet = wb.addWorksheet("Requests");
  const headers = [
    ...COLUMNS.filter((c) => !c.hidden).map((c) => c.label),
    ...Array.from({ length: IMPORT_MAX_VARIABLES }, (_, i) => [varHeader(i + 1, "Name"), varHeader(i + 1, "Type"), varHeader(i + 1, "Length")]).flat(),
  ];
  sheet.columns = headers.map((h, i) => ({ header: h, key: `c${i}`, width: i === 4 ? 60 : i === 3 ? 36 : i < 3 ? 24 : 16 }));
  styleHeader(sheet.getRow(1));
  sheet.views = [{ state: "frozen", ySplit: 1, xSplit: 1 }];
  return { sheet, headers };
}

/** نموذج رفع الطلبات: ورقة بيانات بقوائم منسدلة، وورقة تعليمات بأسماء مرسلي العميل. */
export async function buildRequestsTemplate(t: T, locale: string, senderNames: string[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Template Definition Requests";
  const { sheet, headers } = addDataSheet(wb);
  const col = (n: number, part: "Name" | "Type" | "Length") => headers.indexOf(varHeader(n, part)) + 1;
  // أسماء المرسلين في ورقة مستقلة وقائمة منسدلة صارمة: لا يمكن إدخال اسم غير موجود
  const list = wb.addWorksheet("Senders");
  list.columns = [{ header: "Sender Name", key: "n", width: 30 }];
  styleHeader(list.getRow(1));
  senderNames.forEach((n) => list.addRow([n]));
  for (let r = 2; r <= IMPORT_MAX_ROWS + 1; r++) {
    if (senderNames.length) {
      sheet.getCell(r, 1).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`Senders!$A$2:$A$${senderNames.length + 1}`],
        showErrorMessage: true,
        errorStyle: "stop",
        errorTitle: "Sender Name",
        error: t("ri.tpl.senderError"),
      };
    }
    sheet.getCell(r, 2).dataValidation = { type: "list", allowBlank: true, formulae: [`"${SENDER_TYPES.join(",")}"`] };
    for (let n = 1; n <= IMPORT_MAX_VARIABLES; n++) {
      sheet.getCell(r, col(n, "Type")).dataValidation = { type: "list", allowBlank: true, formulae: ['"NUMBER,TEXT,TEXT & NUMBER,URL,FORMATTED VALUE,EMOJI"'] };
    }
    sheet.getCell(r, 5).alignment = { wrapText: true, vertical: "top" };
  }

  const help = wb.addWorksheet(t("ri.tpl.help"), { views: [{ rightToLeft: locale === "ar" }] });
  help.columns = [{ width: 110 }];
  help.addRow([t("ri.tpl.help")]).font = { bold: true, size: 14 };
  for (const k of ["ri.tpl.l1", "ri.tpl.l2", "ri.tpl.l3", "ri.tpl.l4", "ri.tpl.l5", "ri.tpl.l6", "ri.tpl.l7", "ri.tpl.l8"] as const) {
    help.addRow([`• ${t(k, { max: IMPORT_MAX_ROWS, vars: IMPORT_MAX_VARIABLES })}`]).alignment = { wrapText: true };
  }
  help.addRow([]);
  help.addRow([t("ri.tpl.example")]).font = { bold: true };
  help.addRow(["Sender Name: EXAMPLE | Sender Type: Service | Template Name: Order ready"]);
  help.addRow(["Message: Dear customer, your order ORDER_NO is ready. Pick it up by PICKUP_DATE."]);
  help.addRow(["Var1 Name: ORDER_NO | Var1 Type: TEXT & NUMBER | Var1 Length: 10"]);
  help.addRow(["Var2 Name: PICKUP_DATE | Var2 Type: TEXT | Var2 Length: 12"]);
  return wb.xlsx.writeBuffer();
}

const noteText = (tx: TX, n: Note) => `${n.sub ? "   – " : n.level === "error" ? "✗ " : n.level === "warning" ? "! " : "ℹ "}${tx(n.k, n.p)}`;
export const notesText = (tx: TX, notes: Note[]) => notes.map((n) => noteText(tx, n)).join("\n");

/** ملف النتائج: نفس أعمدة الرفع (لتصحيحها وإعادة رفعها) ثم الحالة والملاحظات. */
export async function buildResultsWorkbook(args: {
  t: T & { x: TX };
  rows: RowResult[];
  outcomes: ApplyOutcome[] | null;
  pledgeUploaded: boolean;
  scope: "failed" | "all";
}) {
  const { t, rows, outcomes, pledgeUploaded, scope } = args;
  const out = new Map(outcomes?.map((o) => [o.row, o]));
  const wb = new ExcelJS.Workbook();
  wb.creator = "Template Definition Requests";
  const { sheet, headers } = addDataSheet(wb);
  const start = headers.length;
  sheet.getColumn(start + 1).width = 24;
  sheet.getColumn(start + 2).width = 80;
  sheet.getColumn(start + 3).width = 28;
  sheet.getCell(1, start + 3).value = "Client Name (Awareness)";
  sheet.getCell(1, start + 1).value = t("ri.xl.status");
  sheet.getCell(1, start + 2).value = t("ri.xl.notes");
  styleHeader(sheet.getRow(1));

  for (const r of rows) {
    const o = out.get(r.input.row);
    const failed = o ? o.status === "skipped" : r.verdict === "fail" || r.verdict === "needsName" || (r.verdict === "needsPledge" && !pledgeUploaded);
    if (scope === "failed" && !failed) continue;
    const status = o
      ? o.status === "created"
        ? `${t("ri.status.created")}`
        : t("ri.status.skipped")
      : r.verdict === "pass"
        ? t("ri.status.pass")
        : r.verdict === "needsPledge"
          ? t("ri.status.needsPledge")
          : r.verdict === "needsName"
            ? t("ri.status.needsName")
            : t("ri.status.fail");
    const notes = o?.status === "skipped" && o.reason ? [o.reason, ...r.notes] : r.notes;
    const i = r.input;
    const row = sheet.addRow([
      i.senderName,
      i.senderType,
      i.templateName,
      i.templateDescription,
      i.message,
      ...i.vars.flatMap((v) => [v.name, variableTypeCode(v.type), v.length]),
      status,
      notesText(t.x, notes),
      i.awarenessClientName,
    ]);
    row.alignment = { wrapText: true, vertical: "top" };
    row.getCell(start + 1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: failed ? "FFFDE2E1" : r.verdict === "needsPledge" ? "FFFFF1D6" : "FFDDF3E8" },
    };
  }
  return wb.xlsx.writeBuffer();
}
