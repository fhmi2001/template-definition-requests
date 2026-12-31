import type { Metadata } from "next";
import { DIGEST_SUPERSEDED, digestKindOf } from "@/lib/email-digest";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/dal";
import { getPledge, referenceText } from "@/server/requests";
import { requestRecipient } from "@/server/request-review";
import { getT } from "@/i18n/server";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { formatDateTime } from "@/lib/format";
import { REVIEW_STATUSES, REVIEW_STYLE } from "@/lib/review-status";
import { messageSignature, sanitizeSpecs } from "@/lib/template-rules";
import { uuidSchema } from "@/lib/validation";
import { RequestDetails } from "@/app/(user)/request/request-details";
import { AutoRefresh } from "../../imports/[id]/auto-refresh";
import { DeleteRequestForm, ResendEmailButton, StatusForm } from "./review-forms";
import { EditRequestForm } from "./edit-form";
import { linkedSendersForAdmin } from "@/server/client-senders";
import { KNOWN_CUSTOMER_TYPES } from "@/server/import/columns";
import { customerTypeDisplay } from "@/lib/sender-types";
import { RevealOnUpdate, StatusBadge } from "@/components/status-motion";
import { CARD_SHELL, TextLink } from "@/components/surfaces";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { t } = await getT();
  const id = uuidSchema.safeParse((await params).id);
  const r = id.success ? await db.templateRequest.findUnique({ where: { id: id.data }, select: { referenceNo: true } }) : null;
  return { title: r ? t("rq.detailTitle", { ref: referenceText(r.referenceNo) }) : t("rq.d.title") };
}

const card = `${CARD_SHELL} flex flex-col gap-4 p-5 sm:p-6`;

export default async function RequestReviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { t, locale } = await getT();
  const statusLabels = Object.fromEntries(REVIEW_STATUSES.map((s) => [s, t(`rv.${s}`)])) as Record<(typeof REVIEW_STATUSES)[number], string>;
  const id = uuidSchema.safeParse((await params).id);
  if (!id.success) notFound();

  const r = await db.templateRequest.findFirst({
    where: { id: id.data, status: "SUBMITTED" },
    include: {
      client: { select: { id: true, name: true } },
      user: { select: { email: true, isActive: true } },
      sender: { select: { id: true, clientName: true, enterpriseUnifiedNumber: true, crNumber: true } },
      statusChanges: { orderBy: { createdAt: "desc" }, include: { admin: { select: { username: true } } } },
    },
  });
  if (!r) notFound();

  const editable = r.reviewStatus === "RECEIVED";
  const [pledge, recipient, linked, edits] = await Promise.all([
    getPledge(r.id),
    requestRecipient(r),
    editable ? linkedSendersForAdmin(r.client.id) : Promise.resolve([]),
    db.auditLog.findMany({
      where: { entityType: "template_request", entityId: r.id, action: "request.edit" },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, createdAt: true, metadata: true, admin: { select: { username: true } } },
    }),
  ]);
  // The client's senders it can still use, plus the request's current one
  const editSenders = linked.filter((s) => (s.isActive && !s.missingFromFile) || s.id === r.senderId).map((s) => ({ id: s.id, name: s.name, customerType: s.customerType }));
  const ref = referenceText(r.referenceNo);
  const reqLocale = isLocale(r.locale) ? r.locale : DEFAULT_LOCALE;
  // بريد ما زال يُرسل: نحدّث الصفحة تلقائياً لنعرض النتيجة
  const sending = r.statusChanges.some((c) => c.emailStatus === null && !digestKindOf(c.toStatus) && Date.now() - c.createdAt.getTime() < 2 * 60 * 1000);

  return (
    <div className="flex flex-col gap-6">
      {sending ? <AutoRefresh everyMs={2500} /> : null}
      <div className="flex flex-col gap-3">
        <div className="text-meta text-muted">
          <TextLink href="/admin/requests">
            {t("rq.title")}
          </TextLink>{" "}
          <span aria-hidden="true">/</span> <span dir="ltr">{ref}</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-page font-bold">
            <span dir="ltr" className="font-mono">
              {ref}
            </span>
          </h1>
          {r.reviewStatus ? (
            <StatusBadge status={r.reviewStatus} labels={statusLabels} styles={REVIEW_STYLE} className="px-3 py-1 text-sm font-semibold" />
          ) : null}
          {r.authorityRef ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-chip px-3 py-1 text-sm text-ink-2">
              {t("authorityRef.label")}
              <span dir="ltr" className="font-mono font-semibold text-ink">
                {r.authorityRef}
              </span>
            </span>
          ) : null}
        </div>
        <p className="text-sm leading-6 text-muted">
          <TextLink href={`/admin/clients/${r.client.id}`} bold>
            {r.client.name}
          </TextLink>{" "}
          ·{" "}
          {r.user
            ? t("rq.d.submittedBy", { email: r.user.email, date: formatDateTime(r.submittedAt, locale) })
            : t("rq.d.submittedOn", { date: formatDateTime(r.submittedAt, locale) })}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          {r.reviewStatus === "REJECTED" && r.rejectionReason ? (
            <div className="rounded-2xl bg-danger-50 px-5 py-4 text-danger-700">
              <div className="text-meta font-semibold">{t("rq.d.lastReason")}</div>
              <p dir="auto" className="mt-1 whitespace-pre-wrap text-[15px] leading-7 [text-align:match-parent]">
                {r.rejectionReason}
              </p>
            </div>
          ) : null}
          <RequestDetails
            copyable
            r={{
              senderName: r.senderName,
              senderClientName: r.sender?.clientName ?? null,
              senderType: r.senderType,
              awarenessClientName: r.awarenessClientName,
              templateName: r.templateName,
              templateDescription: r.templateDescription,
              content: r.content,
              signature: messageSignature(r.senderType, r.awarenessClientName),
              specs: sanitizeSpecs(r.variables),
              customerType: r.customerType,
              exceptions: r.exceptions,
              pledge: pledge ? { fileName: pledge.fileName, href: `/admin/requests/${r.id}/attachments/${pledge.id}` } : null,
              // أرقام المنشأة من بيانات المرسل المستوردة من ملف الإكسل (للإدارة فقط)
              enterprise: { unified: r.sender?.enterpriseUnifiedNumber ?? null, cr: r.sender?.crNumber ?? null },
            }}
          />
        </div>

        <aside className="flex flex-col gap-6 lg:sticky lg:top-6 lg:self-start">
          <section aria-labelledby="status-title" className={card}>
            <h2 id="status-title" className="text-title font-semibold">
              {t("rq.d.statusTitle")}
            </h2>
            <StatusForm requestId={r.id} current={r.reviewStatus} authorityRef={r.authorityRef} />
            <p className="text-meta leading-5 text-muted">
              {recipient ? t("rq.d.emailTo", { email: `\u2068${recipient}\u2069`, lang: t(`lang.${reqLocale}`) }) : t("rq.d.noEmail")}
            </p>
          </section>

          {editable && r.senderId ? (
            <section aria-labelledby="edit-title" className={card}>
              <h2 id="edit-title" className="text-title font-semibold">
                {t("rq.edit.title")}
              </h2>
              <p className="text-meta leading-5 text-muted">{t("rq.edit.note")}</p>
              <EditRequestForm
                key={r.updatedAt.toISOString()}
                requestId={r.id}
                senders={editSenders}
                customerTypes={KNOWN_CUSTOMER_TYPES.map((c) => ({ value: c, label: customerTypeDisplay(t, c) }))}
                initial={{
                  senderId: r.senderId,
                  senderType: r.senderType ?? "",
                  customerType: r.customerType ?? "",
                  awarenessClientName: r.awarenessClientName ?? "",
                  templateName: r.templateName ?? "",
                  templateDescription: r.templateDescription ?? "",
                  content: r.content ?? "",
                  variables: sanitizeSpecs(r.variables),
                }}
              />
            </section>
          ) : null}

          {edits.length ? (
            <section aria-labelledby="edits-title" className={card}>
              <h2 id="edits-title" className="text-title font-semibold">
                {t("rq.edit.history")}
              </h2>
              <ol className="flex flex-col">
                {edits.map((e) => {
                  const changed = ((e.metadata as { changed?: string[] } | null)?.changed ?? []).map((f) => t(`rq.edit.field.${f}` as Parameters<typeof t>[0]));
                  return (
                    <li key={String(e.id)} className="border-t border-hair py-2.5 text-meta leading-6 first:border-0 first:pt-0">
                      <span className="text-muted">{formatDateTime(e.createdAt, locale)}</span> · {t("rq.edit.historyItem", { fields: changed.join("، ") })}
                      {e.admin ? (
                        <>
                          {" "}
                          · {t("rq.h.by")} <span dir="ltr">{e.admin.username}</span>
                        </>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </section>
          ) : null}

          <section aria-labelledby="delete-title" className={card}>
            <h2 id="delete-title" className="text-title font-semibold">
              {t("rq.del.title")}
            </h2>
            <p className="text-meta leading-5 text-muted">{t("rq.del.note")}</p>
            <DeleteRequestForm requestId={r.id} refText={referenceText(r.referenceNo)} />
          </section>

          <section aria-labelledby="history-title" className={card}>
            <h2 id="history-title" className="text-title font-semibold">
              {t("rq.h.title")}
            </h2>
            <ol className="flex flex-col">
              {r.statusChanges.map((c) => (
                <li key={c.id} className="border-t border-hair py-3 first:border-0 first:pt-0">
                  <RevealOnUpdate>
                  <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-meta font-semibold ${REVIEW_STYLE[c.toStatus]}`}>{t(`rv.${c.toStatus}`)}</span>
                    <span className="text-meta text-muted">{formatDateTime(c.createdAt, locale)}</span>
                  </div>
                  <div className="text-meta leading-6 text-ink-2">
                    {c.fromStatus ? t("rq.h.changed", { from: t(`rv.${c.fromStatus}`), to: t(`rv.${c.toStatus}`) }) : t("rq.h.received")}
                    {c.admin ? (
                      <>
                        {" "}
                        · {t("rq.h.by")} <span dir="ltr">{c.admin.username}</span>
                      </>
                    ) : null}
                  </div>
                  {c.reason ? (
                    <div className="rounded-lg bg-canvas px-3 py-2 text-meta leading-6">
                      <span className="font-semibold">{t("rq.h.reason")}</span>{" "}
                      <span dir="auto" className="whitespace-pre-wrap">
                        {c.reason}
                      </span>
                    </div>
                  ) : null}
                  <div
                    className={`text-meta ${
                      c.emailStatus === "SENT" ? "text-brand-700" : c.emailStatus === "FAILED" ? "text-danger-700" : "text-muted"
                    }`}
                  >
                    {c.emailStatus === null
                      ? t(digestKindOf(c.toStatus) === "sent" ? "rq.mail.queuedSent" : digestKindOf(c.toStatus) === "decided" ? "rq.mail.queuedDecided" : "rq.mail.pending")
                      : c.emailStatus === "SKIPPED"
                        ? t(c.emailError === "silent" ? "rq.mail.SILENT" : c.emailError === DIGEST_SUPERSEDED ? "rq.mail.SUPERSEDED" : "rq.mail.SKIPPED")
                        : t(`rq.mail.${c.emailStatus}`, { email: c.emailTo ?? "—" })}
                    {c.emailStatus === "FAILED" && c.emailError ? (
                      <span dir="ltr" className="mt-0.5 block font-mono text-meta text-muted">
                        {c.emailError}
                      </span>
                    ) : null}
                  </div>
                  {c.emailStatus === "FAILED" || c.emailStatus === "SKIPPED" ? <ResendEmailButton changeId={c.id} /> : null}
                  </div>
                  </RevealOnUpdate>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
