import type { Metadata } from "next";
import { getT } from "@/i18n/server";
import type { MessageKey } from "@/i18n/translate";
import { requireUser } from "@/server/auth/dal";
import { LinkButton } from "@/components/link-button";
import { PageHeader, UserShell } from "@/components/user-shell";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("guide.title") };
}

/** أبرز شروط القالب بإيجاز؛ الشروط التفصيلية تظهر بجانب النص أثناء الكتابة. */
const ITEMS: { title: MessageKey; text: MessageKey }[] = [
  { title: "guide.i1.t", text: "guide.i1.d" },
  { title: "guide.i2.t", text: "guide.i2.d" },
  { title: "guide.i3.t", text: "guide.i3.d" },
  { title: "guide.i4.t", text: "guide.i4.d" },
  { title: "guide.i5.t", text: "guide.i5.d" },
  { title: "guide.i6.t", text: "guide.i6.d" },
  { title: "guide.i7.t", text: "guide.i7.d" },
  { title: "guide.i8.t", text: "guide.i8.d" },
  { title: "guide.i9.t", text: "guide.i9.d" },
];

export default async function GuidePage() {
  const { user, client } = await requireUser();
  const { t } = await getT();
  return (
    <UserShell email={user.email} clientName={client.name} section="guide">
      <PageHeader title={t("guide.title")} intro={t("guide.intro")} />
      <ol className="grid gap-3 sm:grid-cols-2">
        {ITEMS.map((it, i) => (
          <li key={it.title} className="flex gap-3 rounded-2xl border border-line bg-surface p-5">
            <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-small font-bold tabular-nums text-brand-700 ring-1 ring-brand-200">
              {i + 1}
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="text-body font-bold">{t(it.title)}</h2>
              <p className="text-small leading-relaxed text-muted">{t(it.text)}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="max-w-[720px] text-meta text-muted">{t("guide.note")}</p>
      <div>
        <LinkButton href="/home">{t("guide.start")}</LinkButton>
      </div>
    </UserShell>
  );
}
