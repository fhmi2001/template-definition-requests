import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { referenceText } from "@/server/requests";
import { importIsExpired } from "@/server/request-import/apply";
import { uuidSchema } from "@/lib/validation";
import type { ApplyOutcome, Note, RowResult } from "@/lib/request-import";
import { markTokens } from "@/lib/template-rules";
import { PageHeader, UserShell } from "@/components/user-shell";
import { LinkButton } from "@/components/link-button";
import { Alert } from "@/components/ui";
import { AwarenessNames, CheckProgress, StartAi, ImportDecision, PledgeUpload } from "./controls";

export const maxDuration = 60;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("ri.previewTitle") };
}

const CHIP = {
  pass: "bg-brand-50 text-brand-700",
  needsPledge: "bg-warn-50 text-warn-700",
  needsName: "bg-warn-50 text-warn-700",
  pending: "bg-canvas-2 text-muted",
  fail: "bg-danger-50 text-danger-700",
} as const;
const NOTE_STYLE = { error: "text-danger-700", warning: "text-warn-700", info: "text-muted" } as const;

export default async function ImportPreviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { user, client } = await requireUser();
  const { t } = await getT();
  const tabParam = (await searchParams).tab;
  const id = uuidSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const imp = await db.requestImport.findFirst({
    where: { id: id.data, clientId: client.id },
    select: { id: true, fileName: true, status: true, rows: true, result: true, pledgeName: true, pledgeSha256: true, createdAt: true },
  });
  if (!imp) notFound();

  const rows = imp.rows as unknown as RowResult[];
  const outcomes = (imp.result as unknown as ApplyOutcome[] | null) ?? null;
  const outcomeByRow = new Map(outcomes?.map((o) => [o.row, o]));
  const checking = imp.status === "PREVIEW" && rows.some((r) => r.verdict === "pending" || (r.aiPending && r.aiQueued));
  const aiWaiting = rows.filter((r) => r.aiPending && !r.aiQueued).length;
  const pledged = !!imp.pledgeSha256;
  const count = (v: RowResult["verdict"]) => rows.filter((r) => r.verdict === v).length;
  const pass = count("pass");
  const needsPledge = count("needsPledge");
  const needsName = count("needsName");
  const fail = count("fail");
  const preview = imp.status === "PREVIEW";
  const expired = preview && importIsExpired(imp.createdAt);
  const acceptable = pass + (pledged ? needsPledge : 0);
  const blockedByPledge = needsPledge > 0 && !pledged;
  const canApply = preview && !expired && acceptable > 0 && !blockedByPledge && aiWaiting === 0;
  const notAccepted = (r: RowResult) => {
    const o = outcomeByRow.get(r.input.row);
    return o ? o.status === "skipped" : r.verdict === "fail" || r.verdict === "needsName" || (r.verdict === "needsPledge" && !pledged);
  };
  const failedCount = rows.filter(notAccepted).length;
  // «غير المجتازة» يظهر متى وُجد منها شيء، و«المجتازة وغير المجتازة» فقط حين يجتمع النوعان
  const showDownloads = failedCount > 0;
  const showBoth = failedCount > 0 && failedCount < rows.length;
  // تبويبان: المجتازة وغير المجتازة (بعد الاعتماد: ما أُنشئ وما تُخطّي)
  const isPassed = (r: RowResult) => {
    const o = outcomeByRow.get(r.input.row);
    return o ? o.status === "created" : r.verdict === "pass" || r.verdict === "needsPledge";
  };
  const passedRows = rows.filter(isPassed);
  const failedRows = rows.filter((r) => !isPassed(r));
  const tab: "passed" | "failed" = tabParam === "failed" || (tabParam !== "passed" && passedRows.length === 0) ? "failed" : "passed";
  const shownRows = tab === "failed" ? failedRows : passedRows;
  const created = outcomes?.filter((o) => o.status === "created").length ?? 0;

  const noteList = (notes: Note[]) => (
    <ul className="flex flex-col gap-0.5">
      {notes.map((n, i) => (
        <li key={i} className={`${NOTE_STYLE[n.level]} ${n.sub ? "ps-4 text-meta" : "text-small"}`}>
          {t.x(n.k, n.p)}
        </li>
      ))}
    </ul>
  );

  const tile = (label: string, value: number, tone = "") => (
    <div className="flex flex-col gap-1 rounded-xl border border-line bg-white p-4">
      <span className="text-meta text-muted">{label}</span>
      <span className={`text-display font-bold tabular-nums ${tone}`}>{value}</span>
    </div>
  );

  return (
    <UserShell email={user.email} clientName={client.name} section="import">
      <PageHeader title={t(outcomes ? "ri.resultTitle" : "ri.previewTitle")} intro={<span dir="ltr" className="font-mono text-sm">{imp.fileName}</span>}>
        <LinkButton href="/requests/import" variant="outline">
          {t("ri.newUpload")}
        </LinkButton>
      </PageHeader>

      {checking ? (
        <CheckProgress importId={imp.id} total={rows.length} initialDone={rows.filter((r) => r.verdict !== "pending" && !(r.aiPending && r.aiQueued)).length} />
      ) : null}

      {checking ? null : (
      <>
      <section className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {tile(t("ri.tile.total"), rows.length)}
        {tile(t("ri.tile.pass"), pass, "text-brand-700")}
        {tile(t("ri.tile.needsPledge"), needsPledge, "text-warn-700")}
        {tile(t("ri.tile.needsName"), needsName, "text-warn-700")}
        {tile(t("ri.tile.fail"), fail, "text-danger-700")}
      </section>

      {imp.status === "CANCELLED" ? <Alert tone="info">{t("ri.cancelled")}</Alert> : null}
      {expired ? <Alert tone="warning">{t("ri.err.expired")}</Alert> : null}
      {outcomes ? (
        <Alert tone={created > 0 ? "success" : "warning"}>{t("ri.applied", { created, skipped: outcomes.length - created })}</Alert>
      ) : null}

      {preview && !expired && aiWaiting > 0 ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-warn-200 bg-white p-5">
          <h2 className="text-title font-bold">{t("ri.aiHoldTitle")}</h2>
          <p className="text-meta text-ink-2">{t("ri.aiHoldBody", { n: aiWaiting })}</p>
          <StartAi importId={imp.id} />
        </section>
      ) : null}

      {preview && !expired && needsName > 0 ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-warn-200 bg-white p-5">
          <h2 className="text-title font-bold">{t("ri.nameTitle")}</h2>
          <p className="text-meta text-ink-2">{t("ri.nameBody", { n: needsName })}</p>
          <AwarenessNames
            importId={imp.id}
            rows={rows.filter((r) => r.verdict === "needsName").map((r) => ({ row: r.input.row, sender: r.senderName ?? r.input.senderName, template: r.input.templateName }))}
          />
        </section>
      ) : null}

      {preview && !expired && needsPledge > 0 ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-warn-200 bg-white p-5">
          <h2 className="text-title font-bold">{t("ri.pledgeTitle")}</h2>
          <p className="text-meta text-ink-2">{t("ri.pledgeBody", { n: needsPledge })}</p>
          <PledgeUpload importId={imp.id} uploadedName={imp.pledgeName} />
        </section>
      ) : null}

      {preview && !expired ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-brand-200 bg-white p-5">
          <h2 className="text-title font-bold">{t("ri.decision")}</h2>
          {needsName > 0 ? <Alert tone="warning">{t("ri.nameSkipWarn", { n: needsName })}</Alert> : null}
          {blockedByPledge ? <Alert tone="warning">{t("ri.blockedByPledge")}</Alert> : null}
          <ImportDecision importId={imp.id} count={acceptable} canApply={canApply} />
        </section>
      ) : null}

      {showDownloads ? (
      <section className="flex flex-wrap items-center gap-2">
        <LinkButton href={`/requests/import/${imp.id}/results.xlsx?scope=failed`} variant="outline" prefetch={false}>
          {t("ri.dlFailed")}
        </LinkButton>
        {showBoth ? (
          <LinkButton href={`/requests/import/${imp.id}/results.xlsx?scope=all`} variant="outline" prefetch={false}>
            {t("ri.dlAll")}
          </LinkButton>
        ) : null}
      </section>
      ) : null}

      <nav className="flex gap-2" aria-label="results">
        {([["passed", passedRows.length, "ri.tab.passed"], ["failed", failedRows.length, "ri.tab.failed"]] as const).map(([k, n, label]) => (
          <a
            key={k}
            href={`/requests/import/${imp.id}?tab=${k}`}
            aria-current={tab === k ? "page" : undefined}
            className={`rounded-xl border px-4 py-2 text-small font-semibold ${tab === k ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line bg-white text-ink-2"}`}
          >
            {t(label)} <span className="tabular-nums">({n})</span>
          </a>
        ))}
      </nav>

      <section className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[880px] table-fixed border-collapse text-small">
          <colgroup>
            <col className="w-[44px]" />
            <col className="w-[160px]" />
            <col className="w-[130px]" />
            <col className="w-[210px]" />
            <col className="w-[180px]" />
            <col />
          </colgroup>
          <thead className="bg-canvas-2 text-meta text-muted">
            <tr>
              {(["ri.col.row", "ri.col.template", "ri.col.senderInfo", "ri.col.message", "ri.col.variables", "ri.col.status"] as const).map((k) => (
                <th key={k} className="border-b border-line px-3 py-3 text-start font-semibold">
                  {t(k)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shownRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-muted">—</td>
              </tr>
            ) : null}
            {shownRows.map((r) => {
              const o = outcomeByRow.get(r.input.row);
              const i = r.input;
              const d = r.data;
              // الخانات الفارغة (حتى 10 متغيرات في الملف) لا تُعرض
              const enteredVars = i.vars.filter((v) => v.name || v.type || v.length);
              const notes = o?.status === "skipped" && o.reason ? [o.reason, ...r.notes] : r.notes;
              return (
                <tr key={i.row} className="border-b border-line align-top last:border-b-0">
                  <td className="px-3 py-3 tabular-nums text-muted">{i.row}</td>
                  <td className="px-3 py-3">
                    <div dir="auto" className="font-semibold">{i.templateName || "—"}</div>
                    <div dir="auto" className="mt-1 whitespace-pre-wrap text-meta text-muted">{i.templateDescription || "—"}</div>
                  </td>
                  <td className="px-3 py-3">
                    <div dir="ltr" className="font-mono">{r.senderName ?? (i.senderName || "—")}</div>
                    <div dir="ltr" className="mt-1 text-meta text-ink-2">{d?.senderType ?? (i.senderType || "—")}</div>
                    {d?.customerType ? <div dir="ltr" className="text-meta text-muted">{d.customerType}</div> : null}
                    {d?.awarenessClientName || i.awarenessClientName ? (
                      <div dir="auto" className="mt-1 text-meta">
                        <span className="text-muted">{t("ri.col.clientName")}: </span>
                        {d?.awarenessClientName ?? i.awarenessClientName}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-3">
                    <div dir="auto" className="whitespace-pre-wrap rounded-lg border border-line bg-canvas-2 px-2.5 py-2 leading-relaxed">
                      {markTokens(d?.content ?? i.message)}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    {d && d.variables.length > 0 ? (
                      <ul className="flex flex-col gap-2">
                        {d.variables.map((v, k) => (
                          <li key={k} className="flex flex-col rounded-lg bg-canvas-2 px-2 py-1.5">
                            <span className="flex items-center justify-between gap-2">
                              <span dir="ltr" className="font-mono text-meta font-semibold">#Var{k + 1}#</span>
                              <span dir="auto" className="truncate text-meta">{d.varNames?.[k] || "—"}</span>
                            </span>
                            <span dir="ltr" className="text-meta text-muted">
                              {v.type ?? "—"} · {t("ri.col.varLength")} {v.length ?? "—"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : enteredVars.length > 0 ? (
                      // الصف غير المجتاز: تُعرض المتغيرات كما أدخلها العميل في الملف
                      <ul className="flex flex-col gap-2">
                        {enteredVars.map((v, k) => (
                          <li key={k} className="flex flex-col rounded-lg bg-canvas-2 px-2 py-1.5">
                            <span dir="auto" className="truncate text-meta font-semibold">{v.name || "—"}</span>
                            <span dir="ltr" className="text-meta text-muted">
                              {v.type || "—"} · {t("ri.col.varLength")} {v.length || "—"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                    {r.exceptions && r.exceptions.length > 0 ? (
                      <p className="mt-2 text-meta text-warn-700">{r.exceptions.map((e) => t.x(`exception.${e}`)).join(" · ")}</p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-meta font-semibold ${CHIP[r.verdict]}`}>{t(`ri.status.${r.verdict}`)}</span>
                    {o ? (
                      <div className="mt-1 text-meta text-muted">{o.status === "created" ? referenceText(o.referenceNo ?? null) : t("ri.status.skipped")}</div>
                    ) : null}
                    {notes.length ? <div className="mt-2">{noteList(notes)}</div> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      </>
      )}
    </UserShell>
  );
}
