import Link from "next/link";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui";
import { LinkButton } from "@/components/link-button";
import { PageHeader, RequestSteps } from "@/components/user-shell";
import { getT } from "@/i18n/server";
import { customerTypeDisplay } from "@/lib/sender-types";
import { pledgeApplies } from "@/lib/template-rules";
import { requestPath } from "@/server/requests";

/** رأس كل مرحلة: شريط المراحل ثم العنوان والوصف. */
export function StepHeader({
  current,
  draftId,
  done,
  title,
  intro,
}: {
  current: number;
  draftId?: string;
  done?: boolean[];
  title: string;
  intro: string;
}) {
  return (
    <div className="flex flex-col gap-7">
      <RequestSteps current={current} draftId={draftId} done={done} />
      <PageHeader title={title} intro={intro} />
    </div>
  );
}

/** شريط ما اختاره العميل في المراحل السابقة، مع رابط لتغيير اسم المرسل. */
export async function ChosenSender({
  name,
  clientName,
  extra,
  changeHref,
}: {
  name: string;
  clientName: string | null;
  extra?: { label: string; value: string }[];
  changeHref: string;
}) {
  const { t } = await getT();
  return (
    <section
      aria-label={t("chosen.aria")}
      className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl border border-line bg-surface px-5 py-3.5"
    >
      <dl className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex items-center gap-2.5">
          <span aria-hidden="true" className="flex size-8 flex-none items-center justify-center rounded-full bg-brand-600 text-meta font-bold text-white">
            {name.trim().charAt(0).toUpperCase()}
          </span>
          <div className="flex flex-col">
            <dt className="text-meta text-muted">{t("col.senderName")}</dt>
            <dd dir="ltr" className="font-mono text-id font-semibold leading-tight">
              {name}
            </dd>
          </div>
        </div>
        {clientName ? <Item label={t("col.clientName")}>{clientName}</Item> : null}
        {extra?.map((e) => (
          <Item key={e.label} label={e.label}>
            {e.value}
          </Item>
        ))}
      </dl>
      <Link href={changeHref} className="inline-flex min-h-10 items-center text-small font-semibold text-brand-700 underline-offset-4 hover:underline">
        {t("chosen.change")}
      </Link>
    </section>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col sm:border-s sm:border-hair sm:ps-6">
      <dt className="text-meta text-muted">{label}</dt>
      <dd className="text-small font-medium">{children}</dd>
    </div>
  );
}

/** المرسل لم يعد مرتبطاً بالعميل أو عُطّل بعد اختياره. */
export async function SenderGone({ changeHref }: { changeHref: string }) {
  const { t } = await getT();
  return (
    <div className="flex flex-col gap-4">
      <Alert>{t("gone.message")}</Alert>
      <div>
        <LinkButton href={changeHref}>{t("gone.back")}</LinkButton>
      </div>
    </div>
  );
}

/**
 * تنبيه أعلى الصفحة للجهات الحكومية والبنوك فقط: لهم استثناءات خاصة لا تُفتح إلا برفع خطاب التعهد (PDF).
 * لون الخلفية: عنبري قبل الرفع، وأزرق بعده. رابط نموذج الخطاب ظاهر دائماً.
 */
export async function ExceptionNotice({
  customerType,
  senderType,
  hasPledge,
  draftId,
}: {
  customerType: string | null | undefined;
  senderType: string | null | undefined;
  hasPledge: boolean;
  draftId: string;
}) {
  if (!pledgeApplies(senderType, customerType) || !customerType) return null;
  const { t } = await getT();
  return (
    <section
      role="note"
      aria-label={t("exceptionNotice.title")}
      className={`flex flex-col gap-2 rounded-2xl border-2 px-5 py-4 ${
        hasPledge ? "border-info-200 bg-info-50 text-info-700" : "border-warn-600 bg-warn-50 text-warn-700"
      }`}
    >
      <h2 className="text-title font-bold">{t("exceptionNotice.title")}</h2>
      <p className="text-small">{t("exceptionNotice.body", { type: customerTypeDisplay(t, customerType) })}</p>
      <p className="text-small font-semibold">{hasPledge ? t("exceptionNotice.unlocked") : t("exceptionNotice.locked")}</p>
      <a
        href={requestPath.pledgeTemplate(draftId)}
        data-no-guard
        className="inline-flex min-h-10 w-fit items-center text-small font-semibold underline underline-offset-4"
      >
        {t("exceptionNotice.link")}
      </a>
    </section>
  );
}
