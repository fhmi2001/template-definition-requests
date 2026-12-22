import type { Metadata } from "next";
import { getT } from "@/i18n/server";
import { notFound } from "next/navigation";
import { deleteSenderAction, toggleSenderAction } from "@/actions/senders";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/dal";
import { uuidSchema } from "@/lib/validation";
import { formatDateTime, excelDate } from "@/lib/format";
import { senderStatus } from "@/lib/sender-status";
import { Alert, ConfirmButton } from "@/components/ui";
import { EditSenderDataForm, EditSenderForm, ManualBadge } from "../sender-forms";
import { loadOverrides } from "@/server/sender-overrides";
import { KNOWN_CUSTOMER_TYPES } from "@/server/import/columns";
import { SENDER_TYPES, customerTypeDisplay, senderTypeDisplay } from "@/lib/sender-types";
import type { SenderDataKey } from "@/lib/sender-fields";
import { SenderStatusChip } from "../sender-ui";
import { customerTypeLabel, senderTypeLabel } from "@/lib/sender-types";
import { TextLink } from "@/components/surfaces";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("senderDetail.title") };
}

function Row({ label, children, ltr, badge }: { label: string; children: React.ReactNode; ltr?: boolean; badge?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-hair py-3 sm:flex-row sm:gap-4">
      <dt className="flex flex-col items-start gap-1 text-meta text-muted sm:w-48 sm:flex-none">
        {label}
        {badge}
      </dt>
      <dd dir={ltr ? "ltr" : undefined} className={`min-w-0 break-words text-sm ${ltr ? "font-mono" : ""}`}>
        {children ?? <span className="text-muted">—</span>}
      </dd>
    </div>
  );
}

export default async function SenderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { t, locale } = await getT();
  const parsed = uuidSchema.safeParse((await params).id);
  if (!parsed.success) notFound();

  const s = await db.sender.findUnique({
    where: { id: parsed.data },
    include: {
      lastImport: { select: { id: true, startedAt: true } },
      createdBy: { select: { username: true } },
      client: { select: { id: true, name: true } },
    },
  });
  if (!s) notFound();

  const status = senderStatus(s);
  const linked = s.requestId !== null;
  const manual = [...((await loadOverrides([s.id])).get(s.id) ?? [])];
  const isManual = new Set<SenderDataKey>(manual);
  const mark = (k: SenderDataKey) => (isManual.has(k) ? <ManualBadge label={t("senderData.manual")} /> : undefined);
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const customerTypes = [...KNOWN_CUSTOMER_TYPES, ...(s.customerType && !KNOWN_CUSTOMER_TYPES.includes(s.customerType) ? [s.customerType] : [])].map(
    (c) => ({ value: c, label: customerTypeDisplay(t, c) }),
  );

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-3">
        <div className="text-meta text-muted">
          <TextLink href="/admin/senders">
            {t("senders.title")}
          </TextLink>{" "}
          <span aria-hidden="true">/</span> <span dir="ltr">{s.name}</span>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h1 dir="ltr" className="font-mono text-3xl font-medium">
              {s.name}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <SenderStatusChip status={status} />
              <span className="rounded-md bg-chip px-2 py-0.5 text-meta font-semibold text-ink-2">
                {linked ? t("senderDetail.fromExcel") : t("senderDetail.manual")}
              </span>
            </div>
            <p className="text-sm text-muted">
              {s.client ? (
                <>
                  {t("senderDetail.linkedTo")}{" "}
                  <TextLink href={`/admin/clients/${s.client.id}`} bold>
                    {s.client.name}
                  </TextLink>
                </>
              ) : (
                t("senderDetail.notLinked")
              )}
            </p>
          </div>
          <form action={toggleSenderAction.bind(null, s.id)}>
            {s.isActive ? (
              <ConfirmButton message={t("senderDetail.disableConfirm", { name: s.name })}>{t("senderDetail.disable")}</ConfirmButton>
            ) : (
              <ConfirmButton variant="primary" message={t("senderDetail.enableConfirm", { name: s.name })}>
                {t("senderDetail.enable")}
              </ConfirmButton>
            )}
          </form>
        </div>
      </div>

      {s.missingFromFile ? (
        <Alert tone="warning">
          {t("senderDetail.missingNote")}
        </Alert>
      ) : null}

      <section aria-labelledby="excel-title" className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="excel-title" className="text-title font-semibold">
            {t("senderDetail.lastPaid")}
          </h2>
          {s.lastImport ? (
            <span className="text-meta text-muted">
              {t("senderDetail.lastSeen")}{" "}
              <TextLink href={`/admin/imports/${s.lastImport.id}`}>
                {formatDateTime(s.lastImport.startedAt, locale)}
              </TextLink>
            </span>
          ) : null}
        </div>
        {linked ? (
          <dl className="flex flex-col">
            <Row label="Request Id" ltr>{s.requestId}</Row>
            <Row label={t("senderDetail.requestStatus")} ltr>{s.requestStatus}</Row>
            <Row label={t("senderDetail.requestDate")} ltr>{excelDate(s.requestDate)}</Row>
            <Row label={t("senderDetail.requestExpiry")} badge={mark("expiryDate")} ltr>{excelDate(s.expiryDate)}</Row>
            <Row label={t("senderDetail.senderExpiry")} badge={mark("senderExpiryDate")} ltr>{excelDate(s.senderExpiryDate)}</Row>
            <Row label={t("col.senderType")} badge={mark("senderTypes")}>{s.senderTypes.length ? s.senderTypes.map((x) => senderTypeLabel(t, x)).join(t("common.listSep")) : null}</Row>
            <Row label={t("col.client")} badge={mark("clientName")}>{s.clientName}</Row>
            <Row label={t("senderDetail.customerType")} badge={mark("customerType")}>{customerTypeLabel(t, s.customerType)}</Row>
            <Row label={t("senderDetail.unified")} badge={mark("enterpriseUnifiedNumber")} ltr>{s.enterpriseUnifiedNumber}</Row>
            <Row label={t("senderDetail.cr")} badge={mark("crNumber")} ltr>{s.crNumber}</Row>
            <Row label={t("senderDetail.repName")} badge={mark("representativeName")}>{s.representativeName}</Row>
            <Row label={t("senderDetail.repEmail")} badge={mark("representativeEmail")} ltr>{s.representativeEmail}</Row>
            <Row label={t("senderDetail.repMobile")} badge={mark("representativeMobile")} ltr>{s.representativeMobile}</Row>
          </dl>
        ) : (
          <p className="text-sm leading-6 text-muted">
            {t("senderDetail.manualNote")}
            {s.createdBy ? <> {t("clientDetail.by")} <span dir="ltr">{s.createdBy.username}</span></> : null}
            {t("senderDetail.manualNoteTail")}
          </p>
        )}
      </section>

      <section aria-labelledby="data-title" className="flex flex-col gap-5 rounded-2xl border border-line bg-surface p-6">
        <div className="flex flex-col gap-1.5">
          <h2 id="data-title" className="text-title font-semibold">
            {t("senderData.title")}
          </h2>
          <p className="text-sm leading-6 text-muted">{t("senderData.intro")}</p>
        </div>
        <EditSenderDataForm
          senderId={s.id}
          manual={manual}
          customerTypes={customerTypes}
          senderTypes={SENDER_TYPES.map((x) => ({ value: x, label: senderTypeDisplay(t, x) }))}
          initial={{
            clientName: s.clientName ?? "",
            customerType: s.customerType ?? "",
            senderTypes: s.senderTypes,
            expiryDate: day(s.expiryDate),
            senderExpiryDate: day(s.senderExpiryDate),
            enterpriseUnifiedNumber: s.enterpriseUnifiedNumber ?? "",
            crNumber: s.crNumber ?? "",
            representativeName: s.representativeName ?? "",
            representativeEmail: s.representativeEmail ?? "",
            representativeMobile: s.representativeMobile ?? "",
          }}
        />
      </section>

      <section aria-labelledby="edit-title" className="flex flex-col gap-5 rounded-2xl border border-line bg-surface p-6">
        <h2 id="edit-title" className="text-title font-semibold">
          {t("senderDetail.nameDesc")}
        </h2>
        <EditSenderForm senderId={s.id} name={s.name} description={s.description} linkedToExcel={linked} />
      </section>

      <section aria-labelledby="danger-title" className="flex flex-col gap-3 rounded-2xl border border-danger-200 bg-surface p-6">
        <h2 id="danger-title" className="text-title font-semibold text-danger-700">
          {t("senderDetail.delete")}
        </h2>
        {linked ? (
          <p className="text-sm leading-6 text-muted">
            {t("senderDetail.cantDelete")}
          </p>
        ) : (
          <>
            <p className="text-sm leading-6 text-muted">{t("senderDetail.deleteIntro")}</p>
            <form action={deleteSenderAction.bind(null, s.id)}>
              <ConfirmButton variant="danger" pendingText={t("common.deleting")} message={t("senderDetail.deleteConfirm", { name: s.name })}>
                {t("senderDetail.deleteForever")}
              </ConfirmButton>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
