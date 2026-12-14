import "server-only";
import { db } from "@/server/db";
import { getAiSettings } from "@/server/ai/settings";
import { monthSpendUsd } from "@/server/ai/check";

/**
 * بيانات لوحة المتابعة (الصفحة الرئيسية للإدارة). كل الأرقام من جداول المنصة كما هي:
 * حالات الطلبات (template_requests) وسجل تغيّر الحالة (request_status_changes).
 * الأيام تُحسب بتوقيت الرياض (UTC+3 ثابت، لا توقيت صيفي).
 */
const DAY = 86_400_000;
const RIYADH_OFFSET = 3 * 3_600_000;

export const DASHBOARD_RANGES = [7, 30, 90] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];
export const DASHBOARD_TABS = ["today", "traffic", "performance", "rejection", "clients", "team", "compliance", "ai"] as const;
export type DashboardTab = (typeof DASHBOARD_TABS)[number];
/** بعد كم يوماً يُعدّ الطلب متأخراً: «مستلم» لم يُرفع للمزوّد، و«مُرسل» بلا رد من المزوّد. */
export const LATE_RECEIVED_DAYS = 1;
export const LATE_SENT_DAYS = 5;

/** مفتاح اليوم بتوقيت الرياض: YYYY-MM-DD */
const dayKey = (d: Date) => new Date(d.getTime() + RIYADH_OFFSET).toISOString().slice(0, 10);
/** بداية اليوم بتوقيت الرياض (كلحظة UTC) */
const startOfRiyadhDay = (d: Date) => new Date(Math.floor((d.getTime() + RIYADH_OFFSET) / DAY) * DAY - RIYADH_OFFSET);
const startOfRiyadhMonth = (d: Date, shift = 0) => {
  const r = new Date(d.getTime() + RIYADH_OFFSET);
  return new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + shift, 1) - RIYADH_OFFSET);
};

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export type StageTime = { median: number | null; mean: number | null; n: number };
export type FlowPoint = { key: string; label: Date; incoming: number; done: number };
type LateItem = { id: string; referenceNo: number | null; clientName: string; senderName: string; since: Date | null };

/**
 * clientId: يقصر الأرقام على عميل واحد (عدا قسم الذكاء الاصطناعي وقائمة العملاء بلا طلبات).
 *
 * tab: التبويب المعروض. ثلاثة استعلامات لكل منها مستهلك واحد لا يُقرأ إلا في تبويبه،
 * فتُطلب عند الحاجة فقط: doneRows (منجز المخطط ← الأداء)، aiRows (الذكاء الاصطناعي)،
 * adminChanges (عدّادات الفريق). الباقي يبقى كما هو: incomingRows وdecided يغذّيان
 * تبويبات متعددة، فقصرهما يغيّر أرقاماً معروضة.
 * tab = null تعني «حمّل كل شيء»، وهو ما يحتاجه تصدير Excel.
 */
export async function loadDashboard(range: DashboardRange, clientId: string | null = null, tab: DashboardTab | null = null) {
  const forTab = (t: DashboardTab) => tab === null || tab === t;
  const now = new Date();
  const rangeStart = new Date(startOfRiyadhDay(now).getTime() - (range - 1) * DAY);
  const monthStart = startOfRiyadhMonth(now);
  const prevMonthStart = startOfRiyadhMonth(now, -1);
  const lateReceivedBefore = new Date(now.getTime() - LATE_RECEIVED_DAYS * DAY);
  const lateSentBefore = new Date(now.getTime() - LATE_SENT_DAYS * DAY);
  const submitted = { status: "SUBMITTED" as const, ...(clientId ? { clientId } : {}) };
  const ofClient = clientId ? { request: { clientId } } : {};
  const lateSelect = { id: true, referenceNo: true, senderName: true, submittedAt: true, reviewedAt: true, client: { select: { name: true } } };

  const [
    byStatus,
    oldestPending,
    monthApproved,
    monthRejected,
    prevApproved,
    prevRejected,
    monthIncoming,
    prevIncoming,
    lateReceivedCount,
    lateReceived,
    lateSentCount,
    lateSent,
    failedEmailCount,
    failedEmails,
    incomingRows,
    doneRows,
    decided,
    idleClientCount,
    idleClients,
    activeClientCount,
    approvedClientCount,
    aiRows,
    aiSettings,
    aiMonthSpend,
    adminChanges,
    admins,
  ] = await Promise.all([
    db.templateRequest.groupBy({ by: ["reviewStatus"], where: submitted, _count: { _all: true } }),
    db.templateRequest.findFirst({
      where: { ...submitted, reviewStatus: { in: ["RECEIVED", "UNDER_REVIEW"] } },
      orderBy: { submittedAt: "asc" },
      select: { id: true, submittedAt: true, referenceNo: true },
    }),
    db.templateRequest.count({ where: { ...submitted, reviewStatus: "APPROVED", reviewedAt: { gte: monthStart } } }),
    db.templateRequest.count({ where: { ...submitted, reviewStatus: "REJECTED", reviewedAt: { gte: monthStart } } }),
    db.templateRequest.count({ where: { ...submitted, reviewStatus: "APPROVED", reviewedAt: { gte: prevMonthStart, lt: monthStart } } }),
    db.templateRequest.count({ where: { ...submitted, reviewStatus: "REJECTED", reviewedAt: { gte: prevMonthStart, lt: monthStart } } }),
    db.templateRequest.count({ where: { ...submitted, submittedAt: { gte: monthStart } } }),
    db.templateRequest.count({ where: { ...submitted, submittedAt: { gte: prevMonthStart, lt: monthStart } } }),
    db.templateRequest.count({ where: { ...submitted, reviewStatus: "RECEIVED", submittedAt: { lt: lateReceivedBefore } } }),
    db.templateRequest.findMany({
      where: { ...submitted, reviewStatus: "RECEIVED", submittedAt: { lt: lateReceivedBefore } },
      orderBy: { submittedAt: "asc" },
      take: 5,
      select: lateSelect,
    }),
    db.templateRequest.count({ where: { ...submitted, reviewStatus: "UNDER_REVIEW", reviewedAt: { lt: lateSentBefore } } }),
    db.templateRequest.findMany({
      where: { ...submitted, reviewStatus: "UNDER_REVIEW", reviewedAt: { lt: lateSentBefore } },
      orderBy: { reviewedAt: "asc" },
      take: 5,
      select: lateSelect,
    }),
    db.requestStatusChange.count({ where: { ...ofClient, emailStatus: "FAILED", createdAt: { gte: new Date(now.getTime() - 30 * DAY) } } }),
    db.requestStatusChange.findMany({
      where: { ...ofClient, emailStatus: "FAILED", createdAt: { gte: new Date(now.getTime() - 30 * DAY) } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { createdAt: true, request: { select: lateSelect } },
    }),
    db.templateRequest.findMany({
      where: { ...submitted, submittedAt: { gte: rangeStart } },
      take: 20_000,
      select: {
        submittedAt: true,
        clientId: true,
        senderName: true,
        createdByAdminId: true,
        exceptions: true,
        variables: true,
        client: { select: { name: true } },
        // بريد الاستلام «ملخص دفعة» يميّز ما قُدّم عبر ملف إكسل
        statusChanges: { where: { toStatus: "RECEIVED" }, take: 1, select: { emailError: true } },
      },
    }),
    forTab("performance") ? db.requestStatusChange.findMany({
      where: { ...ofClient, toStatus: { in: ["APPROVED", "REJECTED"] }, createdAt: { gte: rangeStart } },
      select: { createdAt: true },
      take: 20_000,
    }) : [],
    db.templateRequest.findMany({
      where: { ...submitted, reviewStatus: { in: ["APPROVED", "REJECTED"] }, reviewedAt: { gte: rangeStart } },
      orderBy: { reviewedAt: "desc" },
      take: 3_000,
      select: {
        submittedAt: true,
        clientId: true,
        senderType: true,
        customerType: true,
        reviewStatus: true,
        rejectionReason: true,
        client: { select: { name: true } },
        statusChanges: { orderBy: { createdAt: "asc" }, select: { toStatus: true, createdAt: true } },
      },
    }),
    db.client.count({ where: { isActive: true, requests: { none: { status: "SUBMITTED" } } } }),
    db.client.findMany({ where: { isActive: true, requests: { none: { status: "SUBMITTED" } } }, orderBy: { createdAt: "desc" }, take: 6, select: { id: true, name: true, createdAt: true } }),
    db.client.count({ where: { isActive: true } }),
    db.client.count({ where: { isActive: true, requests: { some: { status: "SUBMITTED", reviewStatus: "APPROVED" } } } }),
    forTab("ai") ? db.aiCheck.findMany({
      where: { kind: "check", createdAt: { gte: rangeStart } },
      take: 20_000,
      select: { status: true, flags: true, costUsd: true, latencyMs: true, error: true },
    }) : [],
    getAiSettings().catch(() => null),
    monthSpendUsd().catch(() => 0),
    forTab("team") ? db.requestStatusChange.findMany({
      where: { ...ofClient, adminId: { not: null }, createdAt: { gte: rangeStart } },
      take: 20_000,
      select: { adminId: true, toStatus: true },
    }) : [],
    db.admin.findMany({ select: { id: true, username: true, displayName: true } }),
  ]);

  const counts = { RECEIVED: 0, UNDER_REVIEW: 0, APPROVED: 0, REJECTED: 0 };
  for (const g of byStatus) if (g.reviewStatus && g.reviewStatus in counts) counts[g.reviewStatus as keyof typeof counts] = g._count._all;

  // حركة الطلبات: الوارد (تاريخ التقديم) مقابل المنجز (قرار قبول أو رفض). 90 يوماً تُجمع أسبوعياً
  const bucketDays = range === 90 ? 7 : 1;
  const points: FlowPoint[] = [];
  const index = new Map<string, FlowPoint>();
  for (let i = 0; i < range; i++) {
    const day = new Date(rangeStart.getTime() + i * DAY);
    const bucketStart = new Date(rangeStart.getTime() + Math.floor(i / bucketDays) * bucketDays * DAY);
    let p = index.get(dayKey(bucketStart));
    if (!p) {
      p = { key: dayKey(bucketStart), label: bucketStart, incoming: 0, done: 0 };
      points.push(p);
    }
    index.set(dayKey(day), p);
  }
  for (const r of incomingRows) if (r.submittedAt) { const p = index.get(dayKey(r.submittedAt)); if (p) p.incoming++; }
  for (const r of doneRows) { const p = index.get(dayKey(r.createdAt)); if (p) p.done++; }

  // زمن الإنجاز للطلبات التي حُسمت في المدة: من سجل تغيّر الحالة الفعلي
  const toSent: number[] = [];
  const toDecision: number[] = [];
  const total: number[] = [];
  for (const r of decided) {
    if (!r.submittedAt) continue;
    const sent = r.statusChanges.find((c) => c.toStatus === "UNDER_REVIEW")?.createdAt;
    const decision = [...r.statusChanges].reverse().find((c) => c.toStatus === "APPROVED" || c.toStatus === "REJECTED")?.createdAt;
    if (!decision) continue;
    total.push((decision.getTime() - r.submittedAt.getTime()) / DAY);
    if (sent && sent <= decision) {
      toSent.push((sent.getTime() - r.submittedAt.getTime()) / DAY);
      toDecision.push((decision.getTime() - sent.getTime()) / DAY);
    }
  }
  const stage = (xs: number[]): StageTime => ({ median: median(xs), mean: mean(xs), n: xs.length });

  // ── المرحلة الثانية: تحليل الرفض، والعملاء والمرسلون (كلها ضمن المدة المختارة) ──
  type Split = { key: string; approved: number; rejected: number };
  const split = (pick: (r: (typeof decided)[number]) => string) => {
    const m = new Map<string, Split>();
    for (const r of decided) {
      const key = pick(r);
      const s = m.get(key) ?? { key, approved: 0, rejected: 0 };
      if (r.reviewStatus === "REJECTED") s.rejected++;
      else s.approved++;
      m.set(key, s);
    }
    return [...m.values()].sort((a, b) => b.approved + b.rejected - (a.approved + a.rejected));
  };
  const bySenderType = split((r) => r.senderType ?? "—");
  const byCustomerType = split((r) => r.customerType ?? "—");
  const clientNames = new Map<string, string>();
  for (const r of decided) clientNames.set(r.clientId, r.client.name);
  for (const r of incomingRows) clientNames.set(r.clientId, r.client.name);
  // العملاء الأعلى رفضاً: من له 3 قرارات على الأقل ورفض واحد على الأقل
  const rejectingClients = split((r) => r.clientId)
    .filter((s) => s.approved + s.rejected >= 3 && s.rejected > 0)
    .map((s) => ({ ...s, name: clientNames.get(s.key) ?? "—", rate: s.rejected / (s.approved + s.rejected) }))
    .sort((a, b) => b.rate - a.rate || b.rejected - a.rejected)
    .slice(0, 6);
  const decisionsByClient = new Map(split((r) => r.clientId).map((s) => [s.key, s]));

  const tally = (keys: string[], top: number) => {
    const m = new Map<string, number>();
    for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
    return [...m.entries()].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n).slice(0, top);
  };
  const rejectedRows = decided.filter((r) => r.reviewStatus === "REJECTED");
  const reasons = tally(rejectedRows.map((r) => (r.rejectionReason ?? "").replace(/\s+/g, " ").trim() || "—"), 6);
  const topClients = tally(incomingRows.map((r) => r.clientId), 8).map((c) => {
    const dec = decisionsByClient.get(c.key);
    const decidedN = dec ? dec.approved + dec.rejected : 0;
    return { id: c.key, name: clientNames.get(c.key) ?? "—", n: c.n, approvalRate: dec && decidedN ? dec.approved / decidedN : null };
  });
  const topSenders = tally(incomingRows.map((r) => r.senderName), 8);
  const method = { manual: 0, excel: 0, admin: 0 };
  for (const r of incomingRows) {
    if (r.createdByAdminId) method.admin++;
    else if (r.statusChanges[0]?.emailError === "bulk-summary") method.excel++;
    else method.manual++;
  }

  // ── المرحلة الثالثة: الاستثناءات، الذكاء الاصطناعي، نشاط فريق الإدارة ──
  const exceptionCounts = tally(incomingRows.flatMap((r) => r.exceptions), 10);
  const withException = incomingRows.filter((r) => r.exceptions.length > 0);
  const exceptionClients = tally(withException.map((r) => r.clientId), 6).map((c) => ({ id: c.key, name: clientNames.get(c.key) ?? "—", n: c.n }));
  // توزيع عدد المتغيرات في القوالب الواردة: 0 إلى 5، ثم 6 فأكثر
  const varBuckets = [0, 0, 0, 0, 0, 0, 0];
  for (const r of incomingRows) {
    const n = Array.isArray(r.variables) ? r.variables.length : 0;
    varBuckets[Math.min(n, 6)]++;
  }

  const aiErrors = aiRows.filter((r) => r.status === "error");
  const aiLatency = aiRows.filter((r) => r.status !== "error" && r.latencyMs > 0).map((r) => r.latencyMs);
  const ai = {
    enabled: !!aiSettings?.enabled,
    checks: aiRows.length,
    flagged: aiRows.filter((r) => r.status === "flagged").length,
    errors: aiErrors.length,
    costUsd: aiRows.reduce((s, r) => s + Number(r.costUsd), 0),
    meanLatencyMs: mean(aiLatency),
    monthSpendUsd: aiMonthSpend,
    monthlyBudgetUsd: aiSettings?.monthlyBudgetUsd ?? 0,
    flags: tally(aiRows.flatMap((r) => r.flags), 6),
    // نوع الخطأ: ما قبل أول «:» أو «(» (مثل bad_output أو timeout أو rate_limit_error)
    errorKinds: tally(aiErrors.map((r) => (r.error ?? "—").split(/[:(]/)[0].trim().slice(0, 40) || "—"), 5),
  };

  type Member = { id: string; name: string; sent: number; approved: number; rejected: number; uploads: number };
  const adminName = new Map<string, string>(admins.map((a): [string, string] => [a.id, a.displayName || a.username]));
  const team = new Map<string, Member>();
  const member = (id: string): Member => {
    const found = team.get(id);
    if (found) return found;
    const created: Member = { id, name: adminName.get(id) ?? "—", sent: 0, approved: 0, rejected: 0, uploads: 0 };
    team.set(id, created);
    return created;
  };
  for (const c of adminChanges) {
    if (!c.adminId) continue;
    const m = member(c.adminId);
    if (c.toStatus === "UNDER_REVIEW") m.sent++;
    else if (c.toStatus === "APPROVED") m.approved++;
    else if (c.toStatus === "REJECTED") m.rejected++;
  }
  for (const r of incomingRows) if (r.createdByAdminId) member(r.createdByAdminId).uploads++;
  const teamRows = [...team.values()].sort((a, b) => b.sent + b.approved + b.rejected + b.uploads - (a.sent + a.approved + a.rejected + a.uploads));

  const late = (r: { id: string; referenceNo: number | null; senderName: string; client: { name: string } }, since: Date | null): LateItem => ({
    id: r.id,
    referenceNo: r.referenceNo,
    clientName: r.client.name,
    senderName: r.senderName,
    since,
  });

  return {
    now,
    counts,
    month: { approved: monthApproved, rejected: monthRejected, incoming: monthIncoming },
    prevMonth: { approved: prevApproved, rejected: prevRejected, incoming: prevIncoming },
    oldestPending: oldestPending?.submittedAt ? { id: oldestPending.id, days: Math.floor((now.getTime() - oldestPending.submittedAt.getTime()) / DAY) } : null,
    attention: {
      lateReceived: { count: lateReceivedCount, items: lateReceived.map((r) => late(r, r.submittedAt)) },
      lateSent: { count: lateSentCount, items: lateSent.map((r) => late(r, r.reviewedAt)) },
      failedEmails: { count: failedEmailCount, items: failedEmails.map((c) => late(c.request, c.createdAt)) },
    },
    flow: points,
    cycle: { toSent: stage(toSent), toDecision: stage(toDecision), total: stage(total) },
    rejection: { total: rejectedRows.length, decided: decided.length, reasons, bySenderType, byCustomerType, clients: rejectingClients },
    clients: { top: topClients, activeInRange: new Set(incomingRows.map((r) => r.clientId)).size, idleCount: idleClientCount, idle: idleClients },
    // تبنّي المنصة: من كل العملاء المفعّلين، من قدّم قالباً واحداً على الأقل، ومن له قالب مقبول (لا يتأثر بالمدة ولا بفلتر العميل)
    adoption: { total: activeClientCount, withRequests: activeClientCount - idleClientCount, withApproved: approvedClientCount, without: idleClientCount },
    senders: topSenders,
    method,
    incomingInRange: incomingRows.length,
    exceptions: { requests: withException.length, counts: exceptionCounts, clients: exceptionClients, varBuckets },
    ai,
    team: teamRows,
    range,
    clientId,
  };
}

export type DashboardData = Awaited<ReturnType<typeof loadDashboard>>;
