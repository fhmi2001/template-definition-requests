import "server-only";
import ExcelJS from "exceljs";
import { COLUMNS, varHeader } from "./read";
import { SENDER_TYPES } from "@/lib/sender-types";
import { variableTypeCode } from "@/lib/template-rules";
import { IMPORT_MAX_ROWS, IMPORT_MAX_VARIABLES, type ApplyOutcome, type Note, type RowResult } from "@/lib/request-import";
import type { T, TX } from "@/i18n/translate";
import { IMPORT_EXAMPLES, IMPORT_MISTAKES } from "./examples";

const GREEN = "FF0B6E57";

const REQUIRED = "إلزامي — يجب تعبئته في كل صف.\nRequired — must be filled in every row.";
const VAR_REQUIRED =
  "إلزامي لكل متغير موجود في الرسالة. اتركه فارغاً فقط إذا لم يكن في الرسالة متغير بهذا الرقم.\nRequired for every variable in the message. Leave it empty only when the message has no variable with this number.";

/** تعليق كل عنوان عمود: عربي ثم إنجليزي، مع مثال. */
function headerNote(h: string): string | null {
  const v = /^Var(\d+) (Name|Type|Length)$/.exec(h);
  if (v) {
    const n = v[1];
    if (v[2] === "Name")
      return `اسم المتغير رقم ${n} كما هو مكتوب في الرسالة حرفياً (نفس الأحرف والحالة). مثال: OTP_CODE\nName of variable ${n}, exactly as written in the message (same letters and case). e.g. OTP_CODE\n\n${VAR_REQUIRED}`;
    if (v[2] === "Type")
      return `نوع المتغير رقم ${n}، اختر من القائمة:\nNUMBER أرقام فقط (رمز تحقق، رقم حساب)\nTEXT حروف فقط (اسم)\nTEXT & NUMBER حروف وأرقام (رقم طلب)\nURL نهاية رابط يأتي ملاصقاً لرابط https:// كامل\nFORMATTED VALUE مبلغ أو تاريخ بصيغة، مثل 1,250.50 ريال\nEMOJI إيموجي\n\nType of variable ${n}, pick from the list:\nNUMBER digits only · TEXT letters only · TEXT & NUMBER letters and digits · URL end of an https:// link written right before it · FORMATTED VALUE formatted amount or date · EMOJI\n\n${VAR_REQUIRED}`;
    return `أقصى عدد أحرف لقيمة المتغير رقم ${n} (حروف وأرقام ومسافات). الحد الأقصى 30 حرفاً. مثال: 6 لرمز تحقق من 6 أرقام\nMaximum characters for the value of variable ${n} (letters, digits and spaces). Max 30 characters. e.g. 6 for a 6-digit code\n\n${VAR_REQUIRED}`;
  }
  switch (h) {
    case "Sender Name":
      return `اسم المرسل: اختر من القائمة المنسدلة (مرسلو حسابك فقط). مثال: SALAFA\nSender name: pick from the dropdown (your account's senders only). e.g. SALAFA\n\n${REQUIRED}`;
    case "Sender Type":
      return `نوع الرسالة:\nService خدمي: رموز تحقق، إشعارات، عمليات مالية\nAdvertisement دعائي: عروض وترويج فقط (اسم المرسل 8 خانات أو أقل)\nAwareness توعوي: بلا بيع ولا عرض\nWarning تحذيري\n\nMessage type: Service (OTP, notices, transactions) · Advertisement (offers and promotion only) · Awareness (no sale or offer) · Warning\n\n${REQUIRED}`;
    case "Template Name":
      return `اسم قصير يميّز القالب، من 3 إلى 100 حرف. مثال: otp_login_ar\nA short name that identifies the template, 3 to 100 characters. e.g. otp_login_ar\n\n${REQUIRED}`;
    case "Description":
      return `جملة توضح الغرض من الرسالة ومتى تُرسل، من 3 إلى 160 حرفاً. مثال: رمز التحقق لتسجيل الدخول إلى التطبيق\nOne sentence on the purpose of the message and when it is sent, 3 to 160 characters. e.g. Verification code to sign in to the app\n\n${REQUIRED}`;
    case "Message":
      return `نص الرسالة كاملاً كما سيصل إلى المستلم. اكتب اسم كل متغير في موضعه مطابقاً لعمود VarN Name. لا تبدأ الرسالة بمتغير، ولا تضع متغيرين متجاورين. الروابط كاملة تبدأ بـ https:// بلا اختصار. مثال:\nرمز التحقق لتسجيل الدخول إلى تطبيق سلفة هو OTP_CODE، صالح لمدة 5 دقائق. لا تشارك الرمز مع أي شخص.\n\nThe full message as the recipient will get it. Write each variable's name where it belongs, matching VarN Name. Do not start with a variable or put two variables side by side. Links in full, starting with https://, no shorteners. See the Examples sheet.\n\n${REQUIRED}`;
    case "Company Name (Awareness)":
      return `للرسائل التوعوية (Awareness) فقط، وإلزامي لها: اسم الشركة كما في السجل التجاري أو جزء منه، ويظهر في خانة Company Name تحت الرسالة. اتركه فارغاً لبقية الأنواع. مثال: سلفة\nAwareness messages only, and required for them: the company name as registered, or part of it; it goes in the Company Name box under the message. Leave empty for other types. e.g. Sulfah`;
  }
  return null;
}

/** ورقة الأمثلة: صف عربي وآخر إنجليزي لكل نوع رسالة، ثم الأخطاء الشائعة. عناوينها ثنائية اللغة حتى لا تُقرأ كورقة بيانات. */
function addExamplesSheet(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet("Examples - أمثلة");
  const maxVars = Math.max(...IMPORT_EXAMPLES.map((e) => e.vars.length));
  // نفس ترتيب أعمدة ورقة Requests حتى يُنسخ الصف كما هو؛ النوع والشروط في النهاية
  const headers = [
    "Sender Name / اسم المرسل",
    "Sender Type / نوع المرسل",
    "Template Name / اسم القالب",
    "Description / الوصف",
    "Message / نص الرسالة",
    "Company Name (Awareness) / اسم الشركة",
    ...Array.from({ length: maxVars }, (_, i) => [`Var${i + 1} Name / اسم المتغير`, `Var${i + 1} Type / النوع`, `Var${i + 1} Length / الطول`]).flat(),
    "نوع الرسالة / Kind",
    "الشروط المحققة / Conditions met",
  ];
  const lastCopy = 6 + maxVars * 3;
  const colName = (n: number) => ws.getColumn(n).letter;
  ws.columns = headers.map((_, i) => ({ width: i === 4 ? 60 : i === headers.length - 1 ? 70 : i === headers.length - 2 ? 26 : i === 3 ? 30 : i < 3 ? 22 : 16 }));
  const title = ws.addRow([
    `أمثلة جاهزة تجتاز الشروط — انسخ الخلايا من A إلى ${colName(lastCopy)} والصقها في ورقة Requests ثم عدّل القيم / Ready examples that pass the rules — copy cells A to ${colName(lastCopy)} into the Requests sheet, then change the values`,
  ]);
  title.font = { bold: true, size: 13 };
  ws.addRow([]);
  styleHeader(ws.addRow(headers));
  for (const e of IMPORT_EXAMPLES) {
    const vars = Array.from({ length: maxVars }, (_, i) => {
      const v = e.vars[i];
      return v ? [v.name, v.type, v.length] : ["", "", ""];
    }).flat();
    const row = ws.addRow([e.senderName, e.senderType, e.templateName, e.description, e.message, e.companyName ?? "", ...vars, e.kind, e.covers]);
    row.alignment = { wrapText: true, vertical: "top" };
    row.height = 75;
  }
  ws.addRow([]);
  ws.addRow(["أخطاء شائعة تُرفض / Common mistakes that get rejected"]).font = { bold: true, size: 13 };
  const mh = ws.addRow(["الخطأ / Mistake", "", "", "", "", "الصحيح / Correct"]);
  styleHeader(mh);
  ws.mergeCells(mh.number, 1, mh.number, 5);
  for (const m of IMPORT_MISTAKES) {
    const row = ws.addRow([m.mistake, "", "", "", "", m.fix]);
    ws.mergeCells(row.number, 1, row.number, 5);
    row.alignment = { wrapText: true, vertical: "top" };
  }
  ws.views = [{ state: "frozen", ySplit: 3 }];
}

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
  sheet.columns = headers.map((h, i) => ({ header: h, key: `c${i}`, width: i === 4 ? 60 : i === 5 ? 26 : i === 3 ? 36 : i < 3 ? 24 : 16 }));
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
  headers.forEach((h, i) => {
    const note = headerNote(h);
    if (note) sheet.getCell(1, i + 1).note = note;
  });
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
    // ارتفاع يكفي لنص رسالة من عدة أسطر
    sheet.getRow(r).height = 75;
  }

  const help = wb.addWorksheet(t("ri.tpl.help"), { views: [{ rightToLeft: locale === "ar" }] });
  help.columns = [{ width: 110 }];
  help.addRow([t("ri.tpl.help")]).font = { bold: true, size: 14 };
  for (const k of ["ri.tpl.l1", "ri.tpl.l9", "ri.tpl.l2", "ri.tpl.l3", "ri.tpl.l4", "ri.tpl.l5", "ri.tpl.l6", "ri.tpl.l7", "ri.tpl.l8", "ri.tpl.l10"] as const) {
    help.addRow([`• ${t(k, { max: IMPORT_MAX_ROWS, vars: IMPORT_MAX_VARIABLES })}`]).alignment = { wrapText: true };
  }
  help.addRow([]);
  help.addRow([t("ri.tpl.example")]).font = { bold: true };
  help.addRow(["Sender Name: EXAMPLE | Sender Type: Service | Template Name: Order ready"]);
  help.addRow(["Message: Dear customer, your order ORDER_NO is ready. Pick it up by PICKUP_DATE."]);
  help.addRow(["Var1 Name: ORDER_NO | Var1 Type: TEXT & NUMBER | Var1 Length: 10"]);
  help.addRow(["Var2 Name: PICKUP_DATE | Var2 Type: TEXT | Var2 Length: 12"]);
  addExamplesSheet(wb);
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
      i.awarenessClientName,
      ...i.vars.flatMap((v) => [v.name, variableTypeCode(v.type), v.length]),
      status,
      notesText(t.x, notes),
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
