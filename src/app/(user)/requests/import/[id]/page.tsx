import type { Metadata } from "next";
import type React from "react";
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
import { AwarenessNames, CheckProgress, ImportDecision, PledgeUpload } from "./controls";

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

export default async function ImportPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, client } = await requireUser();
  const { t } = await getT();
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
  const checking = imp.status === "PREVIEW" && rows.some((r) => r.verdict === "pending" || r.aiPending);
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
  const canApply = preview && !expired && acceptable > 0 && !blockedByPledge;
  const notAccepted = (r: RowResult) => {
    const o = outcomeByRow.get(r.input.row);
    return o ? o.status === "skipped" : r.verdict === "fail" || r.verdict === "needsName" || (r.verdict === "needsPledge" && !pledged);
  };
  const failedCount = rows.filter(notAccepted).length;
  // خيارا التنزيل يظهران فقط حين يجتمع في الملف مجتاز وغير مجتاز
  const showDownloads = failedCount > 0 && failedCount < rows.length;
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
        <CheckProgress importId={imp.id} total={rows.length} initialDone={rows.filter((r) => r.verdict !== "pending" && !r.aiPending).length} />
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
        <LinkButton href={`/requests/import/${imp.id}/results.xlsx?scope=all`} variant="outline" prefetch={false}>
          {t("ri.dlAll")}
        </LinkButton>
      </section>
      ) : null}

      <section className="flex flex-col gap-4">
        {rows.map((r) => {
          const o = outcomeByRow.get(r.input.row);
          const i = r.input;
          const d = r.data;
          const kv = (label: string, value: React.ReactNode) => (
            <div className="flex flex-col gap-0.5">
              <dt className="text-meta text-muted">{label}</dt>
              <dd className="text-small">{value}</dd>
            </div>
          );
          return (
            <article key={i.row} className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-5">
              <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="rounded-lg bg-canvas-2 px-2.5 py-1 text-meta font-semibold tabular-nums">
                    {t("ri.col.row")} {i.row}
                  </span>
                  <span dir="auto" className="text-title font-bold">{i.templateName || "—"}</span>
                </div>
                <div className="flex items-center gap-2">
                  {o ? (
                    <span className="text-meta text-muted">{o.status === "created" ? referenceText(o.referenceNo ?? null) : t("ri.status.skipped")}</span>
                  ) : null}
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-meta font-semibold ${CHIP[r.verdict]}`}>{t(`ri.status.${r.verdict}`)}</span>
                </div>
              </header>

              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {kv(t("ri.col.sender"), <bdi dir="ltr" className="font-mono">{r.senderName ?? i.senderName ?? "—"}</bdi>)}
                {kv(t("ri.col.type"), <bdi dir="ltr">{d?.senderType ?? (i.senderType || "—")}</bdi>)}
                {d?.senderType === "Awareness" || i.awarenessClientName
                  ? kv(t("ri.col.clientName"), <bdi>{d?.awarenessClientName ?? (i.awarenessClientName || "—")}</bdi>)
                  : null}
                {kv(t("ri.col.customerType"), <bdi dir="ltr">{d?.customerType ?? "—"}</bdi>)}
              </dl>

              <dl className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {kv(t("ri.col.description"), <span dir="auto" className="whitespace-pre-wrap">{i.templateDescription || "—"}</span>)}
                {kv(
                  t("ri.col.message"),
                  <div dir="auto" className="whitespace-pre-wrap rounded-xl border border-line bg-canvas-2 px-3 py-2.5 leading-relaxed">
                    {markTokens(d?.content ?? i.message)}
                  </div>,
                )}
              </dl>

              {d && d.variables.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[420px] text-small">
                    <thead className="text-meta text-muted">
                      <tr>
                        <th className="py-1.5 pe-4 text-start font-medium">{t("ri.col.variable")}</th>
                        <th className="py-1.5 pe-4 text-start font-medium">{t("ri.col.varName")}</th>
                        <th className="py-1.5 pe-4 text-start font-medium">{t("ri.col.varType")}</th>
                        <th className="py-1.5 text-start font-medium">{t("ri.col.varLength")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.variables.map((v, k) => (
                        <tr key={k} className="border-t border-line">
                          <td dir="ltr" className="py-1.5 pe-4 font-mono">#Var{k + 1}#</td>
                          <td dir="auto" className="py-1.5 pe-4">{d.varNames?.[k] || "—"}</td>
                          <td dir="ltr" className="py-1.5 pe-4 font-mono">{v.type ?? "—"}</td>
                          <td className="py-1.5 tabular-nums">{v.length ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {r.exceptions && r.exceptions.length > 0 ? (
                <p className="text-meta text-warn-700">{t("ri.col.exceptions")}: {r.exceptions.map((e) => t.x(`exception.${e}`)).join(" · ")}</p>
              ) : null}
              {r.notes.length > 0 || (o?.status === "skipped" && o.reason) ? (
                <div className="flex flex-col gap-1 border-t border-line pt-3">
                  <span className="text-meta font-semibold text-muted">{t("ri.col.notes")}</span>
                  {noteList(o?.status === "skipped" && o.reason ? [o.reason, ...r.notes] : r.notes)}
                </div>
              ) : null}
            </article>
          );
        })}
      </section>
      </>
      )}
    </UserShell>
  );
}
