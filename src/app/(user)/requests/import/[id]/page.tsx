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

      <section className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[820px] text-start text-small">
          <thead className="bg-canvas-2 text-meta text-muted">
            <tr>
              <th className="px-4 py-3 text-start">{t("ri.col.row")}</th>
              <th className="px-4 py-3 text-start">{t("ri.col.sender")}</th>
              <th className="px-4 py-3 text-start">{t("ri.col.template")}</th>
              <th className="px-4 py-3 text-start">{t("ri.col.status")}</th>
              <th className="px-4 py-3 text-start">{t("ri.col.notes")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const o = outcomeByRow.get(r.input.row);
              const verdict = r.verdict;
              return (
                <tr key={r.input.row} className="border-t border-line align-top">
                  <td className="px-4 py-3 tabular-nums">{r.input.row}</td>
                  <td className="px-4 py-3">
                    <div dir="ltr" className="font-mono">{r.senderName ?? r.input.senderName}</div>
                    <div className="text-meta text-muted">{r.input.senderType || "—"}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div dir="auto">{r.input.templateName || "—"}</div>
                    {r.data ? (
                      <div dir="auto" className="mt-1 max-w-[320px] whitespace-pre-wrap text-meta text-muted">
                        {markTokens(r.data.content)}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-meta font-semibold ${CHIP[verdict]}`}>
                      {t(`ri.status.${verdict}`)}
                    </span>
                    {o ? (
                      <div className="mt-1 text-meta text-muted">
                        {o.status === "created" ? referenceText(o.referenceNo ?? null) : t("ri.status.skipped")}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">{noteList(o?.status === "skipped" && o.reason ? [o.reason, ...r.notes] : r.notes)}</td>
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
