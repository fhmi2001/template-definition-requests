import "server-only";
import ExcelJS from "exceljs";
import type { DashboardData } from "@/server/admin-dashboard";
import type { T } from "@/i18n/core";

type Cell = string | number | null;

/** ملف Excel للوحة المتابعة: ورقة لكل تقرير، بالأرقام نفسها المعروضة في الصفحة. */
export async function buildDashboardWorkbook(d: DashboardData, t: T & { x: (k: string) => string }, rtl: boolean, clientName: string | null) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Template Definition Requests";
  const days = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);
  const pct = (n: number, total: number) => (total ? Math.round((n / total) * 1000) / 10 : null);

  const sheet = (name: string, header: string[], rows: Cell[][], widths: number[] = []) => {
    const ws = wb.addWorksheet(name.slice(0, 31), { views: [{ state: "frozen", ySplit: 1, rightToLeft: rtl }] });
    ws.columns = header.map((h, i) => ({ header: h, key: String(i), width: widths[i] ?? 22 }));
    const head = ws.getRow(1);
    head.font = { name: "Arial", bold: true, color: { argb: "FFFFFFFF" } };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF22804E" } };
    head.alignment = { vertical: "middle" };
    head.height = 22;
    // القيم نصوص وأرقام عادية: لا تُفسَّر كمعادلات
    for (const r of rows) ws.addRow(r).font = { name: "Arial" };
  };

  const two = [t("dash.x.metric"), t("dash.x.value")];
  sheet(t("dash.x.summary"), two, [
    [t("dash.x.period"), t("dash.rangeNote", { n: d.range })],
    [t("col.client"), clientName ?? t("dash.filter.all")],
    [t("dash.kpi.received"), d.counts.RECEIVED],
    [t("dash.kpi.sent"), d.counts.UNDER_REVIEW],
    [t("rv.APPROVED"), d.counts.APPROVED],
    [t("rv.REJECTED"), d.counts.REJECTED],
    [t("dash.month.incoming"), d.month.incoming],
    [t("dash.month.approved"), d.month.approved],
    [t("dash.month.rejected"), d.month.rejected],
    [t("dash.kpi.oldest"), d.oldestPending?.days ?? null],
    [t("dash.attention.lateReceived", { n: 1 }), d.attention.lateReceived.count],
    [t("dash.attention.lateSent", { n: 5 }), d.attention.lateSent.count],
    [t("dash.attention.failedEmails"), d.attention.failedEmails.count],
  ], [46, 28]);

  sheet(t("dash.flow.title"), [t("dash.x.date"), t("dash.flow.incoming"), t("dash.flow.done")], d.flow.map((p) => [p.key, p.incoming, p.done]), [16, 14, 14]);

  sheet(t("dash.cycle.title"), [t("dash.x.stage"), t("dash.x.medianDays"), t("dash.x.meanDays"), t("dash.x.count")], [
    [t("dash.cycle.toSent"), days(d.cycle.toSent.median), days(d.cycle.toSent.mean), d.cycle.toSent.n],
    [t("dash.cycle.toDecision"), days(d.cycle.toDecision.median), days(d.cycle.toDecision.mean), d.cycle.toDecision.n],
    [t("dash.cycle.total"), days(d.cycle.total.median), days(d.cycle.total.mean), d.cycle.total.n],
  ], [34, 16, 16, 12]);

  sheet(t("dash.rej.reasons"), [t("dash.x.reason"), t("dash.x.count")], d.rejection.reasons.map((r) => [r.key, r.n]), [80, 12]);
  const splitHeader = [t("dash.x.group"), t("rv.APPROVED"), t("rv.REJECTED"), t("dash.x.rejectPct")];
  sheet(t("dash.rej.bySenderType"), splitHeader, d.rejection.bySenderType.map((s) => [s.key, s.approved, s.rejected, pct(s.rejected, s.approved + s.rejected)]));
  sheet(t("dash.rej.byCustomerType"), splitHeader, d.rejection.byCustomerType.map((s) => [s.key, s.approved, s.rejected, pct(s.rejected, s.approved + s.rejected)]));
  sheet(t("dash.rej.clients"), splitHeader, d.rejection.clients.map((s) => [s.name, s.approved, s.rejected, pct(s.rejected, s.approved + s.rejected)]), [44]);

  sheet(t("dash.cl.top"), [t("col.client"), t("dash.x.requests"), t("dash.x.approvalPct")], d.clients.top.map((c) => [c.name, c.n, c.approvalRate === null ? null : Math.round(c.approvalRate * 1000) / 10]), [44, 14, 16]);
  sheet(t("dash.cl.senders"), [t("col.senderName"), t("dash.x.requests")], d.senders.map((s) => [s.key, s.n]));
  sheet(t("dash.cl.method"), two, [
    [t("dash.cl.manual"), d.method.manual],
    [t("dash.cl.excel"), d.method.excel],
    [t("dash.cl.admin"), d.method.admin],
  ], [44, 14]);

  sheet(t("dash.exc.title"), two, [
    [t("dash.exc.requests"), d.exceptions.requests],
    ...d.exceptions.counts.map((e): Cell[] => [t.x(`exception.${e.key}`), e.n]),
    ...d.exceptions.varBuckets.map((n, i): Cell[] => [t("dash.exc.vars", { n: i === 6 ? "6+" : String(i) }), n]),
  ], [52, 14]);

  sheet(t("dash.ai.title"), two, [
    [t("dash.ai.checks"), d.ai.checks],
    [t("dash.ai.flagged"), d.ai.flagged],
    [t("dash.ai.errors"), d.ai.errors],
    [t("dash.ai.cost"), Math.round(d.ai.costUsd * 10000) / 10000],
    [t("dash.ai.monthSpend"), Math.round(d.ai.monthSpendUsd * 10000) / 10000],
    [t("dash.ai.budget"), d.ai.monthlyBudgetUsd],
    [t("dash.ai.latency"), d.ai.meanLatencyMs === null ? null : Math.round(d.ai.meanLatencyMs)],
    ...d.ai.flags.map((f): Cell[] => [t.x(`ai.flag.${f.key}`), f.n]),
    ...d.ai.errorKinds.map((e): Cell[] => [`${t("dash.ai.errorKind")}: ${e.key}`, e.n]),
  ], [46, 16]);

  sheet(t("dash.team.title"), [t("dash.team.admin"), t("rv.UNDER_REVIEW"), t("rv.APPROVED"), t("rv.REJECTED"), t("dash.team.uploads")], d.team.map((m) => [m.name, m.sent, m.approved, m.rejected, m.uploads]), [30, 12, 12, 12, 18]);

  return wb.xlsx.writeBuffer();
}
