import type { Metadata } from "next";
import { requireAdmin } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { StcStatusForms } from "./stc-status-forms";

export const maxDuration = 60;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("stc.title") };
}

/** تحديث حالات الطلبات من تقرير STC: المقبول يصبح «مقبول»، والمرفوض «مرفوض» مع سببه. لكل حسابات الإدارة. */
export default async function StcStatusPage() {
  await requireAdmin();
  const { t } = await getT();
  return (
    <div className="flex flex-col gap-7">
      <div className="flex max-w-[760px] flex-col gap-1.5">
        <h1 className="text-page font-bold">{t("stc.title")}</h1>
        <p className="text-small leading-6 text-muted">{t("stc.intro")}</p>
      </div>
      <StcStatusForms />
    </div>
  );
}
