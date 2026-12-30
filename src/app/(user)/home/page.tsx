import type { Metadata } from "next";
import { getT } from "@/i18n/server";
import { requireUser } from "@/server/auth/dal";
import { availableSendersForClient } from "@/server/client-senders";
import { LinkButton } from "@/components/link-button";
import { db } from "@/server/db";
import { getDraft, isFromReview, requestPath, stepsDone } from "@/server/requests";
import { formatDateTime, formatNumber } from "@/lib/format";
import { todayRiyadh } from "@/lib/sender-status";
import { TextLink } from "@/components/surfaces";
import { UserShell } from "@/components/user-shell";
import { StepHeader } from "@/app/(user)/request/request-ui";
import { SenderPicker, type PickableSender } from "./sender-picker";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("home.title") };
}

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ draft?: string; from?: string }> }) {
  const { user, client } = await requireUser();
  const { t, locale } = await getT();
  const sp = await searchParams;
  // الاستعلامات الثلاثة معاً بدل التتالي (كل رحلة لقاعدة البيانات لها كلفة زمنية)
  const [rows, draft, saved, savedCount] = await Promise.all([
    availableSendersForClient(client.id),
    sp.draft ? getDraft(client.id, sp.draft) : null,
    // آخر طلب حُفظ بـ«حفظ والعودة لاحقاً»: نعرض رابط متابعته، ومعه رابط لبقية المحفوظ (غير المحفوظ يُحذف عند الخروج)
    db.templateRequest.findFirst({
      where: { clientId: client.id, status: "DRAFT", keepDraft: true },
      orderBy: { updatedAt: "desc" },
      select: { id: true, senderName: true, templateName: true, content: true, updatedAt: true },
    }),
    db.templateRequest.count({ where: { clientId: client.id, status: "DRAFT", keepDraft: true } }),
  ]);
  const unfinished = draft ? null : saved;
  const today = todayRiyadh();

  const senders: PickableSender[] = rows.map((s) => ({
    id: s.id,
    name: s.name,
    clientName: s.clientName,
    expired: s.senderExpiryDate !== null && s.senderExpiryDate <= today,
  }));
  const review = !!draft && isFromReview(sp.from);
  // العودة من مرحلة لاحقة تُبقي الاختيار وتحدّث نفس المسودة، بشرط أن يكون المرسل من قائمة هذا العميل
  const initialSelected = draft && senders.some((s) => s.id === draft.senderId) ? (draft.senderId ?? undefined) : undefined;

  return (
    <UserShell email={user.email} clientName={client.name}>
      <StepHeader current={1} draftId={draft?.id} done={draft ? stepsDone(draft) : undefined} title={t("home.title")} intro={t("home.intro")} />

      {unfinished ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-200 bg-brand-25 px-5 py-4">
          <p className="text-body">
            {t("home.unfinished")} <span dir="ltr" className="font-mono text-id font-semibold">{unfinished.senderName}</span> · <bdi>{unfinished.templateName}</bdi>
            <span className="block text-meta tabular-nums text-muted">{t("home.lastEdit", { date: formatDateTime(unfinished.updatedAt, locale) })}</span>
            {savedCount > 1 ? (
              <TextLink href="/requests#drafts-title" bold className="mt-1 inline-block text-meta">
                {t("home.allSaved", { n: formatNumber(savedCount) })}
              </TextLink>
            ) : null}
          </p>
          <LinkButton href={requestPath.content(unfinished.id)} variant="outline" size="sm">
            {t("home.resume")}
          </LinkButton>
        </div>
      ) : null}

      {senders.length === 0 ? (
        <section className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-14 text-center">
          <h2 className="text-title font-bold">{t("home.noSenders")}</h2>
          <p className="max-w-[520px] text-body text-muted">{t("home.noSendersHint")}</p>
        </section>
      ) : (
        <SenderPicker
          senders={senders}
          initialSelected={initialSelected}
          draftId={draft?.id}
          reviewHref={review && draft ? requestPath.summary(draft.id) : null}
        />
      )}
    </UserShell>
  );
}
