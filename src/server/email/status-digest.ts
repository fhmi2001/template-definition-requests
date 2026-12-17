import "server-only";
import { db } from "@/server/db";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { messageSignature } from "@/lib/template-rules";
import { DIGESTS, DIGEST_CLAIM, DIGEST_SINCE, DIGEST_SUPERSEDED, type DigestKind } from "@/lib/email-digest";
import { referenceText } from "@/server/requests";
import { requestRecipient } from "@/server/request-review";
import { sendEmail } from "./send";
import { renderDigest } from "./digest-render";
import type { TemplateCard } from "./template-cards";
const GAP_MS = 600;

/**
 * Sends one email per client recipient with every queued status change of this kind.
 * A change is queued when its emailStatus is still null (silent changes are SKIPPED from the start).
 */
export async function sendStatusDigest(kind: DigestKind) {
  const statuses = [...DIGESTS[kind].statuses];
  // Claim the queue first so an overlapping run cannot send the same change twice
  await db.requestStatusChange.updateMany({
    where: { emailStatus: null, emailError: null, toStatus: { in: statuses }, createdAt: { gte: DIGEST_SINCE } },
    data: { emailError: DIGEST_CLAIM },
  });
  const changes = await db.requestStatusChange.findMany({
    where: { emailStatus: null, emailError: DIGEST_CLAIM, toStatus: { in: statuses } },
    orderBy: { createdAt: "asc" },
    include: {
      request: {
        include: {
          client: { select: { name: true } },
          user: { select: { email: true, isActive: true } },
        },
      },
    },
  });

  // Only the latest change per request counts, and only while the request still has that status
  const latest = new Map<string, (typeof changes)[number]>();
  const superseded: string[] = [];
  for (const c of changes) {
    const prev = latest.get(c.requestId);
    if (prev) superseded.push(prev.id);
    latest.set(c.requestId, c);
  }
  for (const [id, c] of latest) {
    if (c.request.reviewStatus !== c.toStatus || c.request.status !== "SUBMITTED") {
      superseded.push(c.id);
      latest.delete(id);
    }
  }
  if (superseded.length) {
    await db.requestStatusChange.updateMany({ where: { id: { in: superseded } }, data: { emailStatus: "SKIPPED", emailError: DIGEST_SUPERSEDED } });
  }

  // One email per recipient
  const groups = new Map<string, { locale: Locale; items: (typeof changes)[number][] }>();
  const noEmail: string[] = [];
  for (const c of latest.values()) {
    const to = await requestRecipient(c.request);
    if (!to) {
      noEmail.push(c.id);
      continue;
    }
    const key = to.toLowerCase();
    const g = groups.get(key) ?? { locale: isLocale(c.request.locale) ? c.request.locale : DEFAULT_LOCALE, items: [] as (typeof changes)[number][] };
    g.items.push(c);
    groups.set(key, g);
  }
  if (noEmail.length) {
    await db.requestStatusChange.updateMany({ where: { id: { in: noEmail } }, data: { emailStatus: "SKIPPED", emailError: "no client email" } });
  }

  let sent = 0;
  let failed = 0;
  let i = 0;
  for (const [to, g] of groups) {
    if (i++ > 0) await new Promise((r) => setTimeout(r, GAP_MS));
    const ids = g.items.map((c) => c.id);
    try {
      g.items.sort((a, b) => (a.request.referenceNo ?? 0) - (b.request.referenceNo ?? 0));
      const mail = renderDigest(kind, g.locale, g.items.map(toCard));
      const result = await sendEmail(
        { to, ...mail },
        {
          kind: kind === "sent" ? "digest_sent" : "digest_decided",
          clientId: g.items[0].request.clientId,
          refs: g.items.map((c) => c.request.referenceNo),
          approved: g.items.filter((c) => c.toStatus === "APPROVED").length,
          rejected: g.items.filter((c) => c.toStatus === "REJECTED").length,
        },
      );
      await db.requestStatusChange.updateMany({
        where: { id: { in: ids } },
        data: { emailTo: to, emailStatus: result.status, emailError: result.error ?? null },
      });
      if (result.status === "FAILED") failed++;
      else sent++;
    } catch (err) {
      failed++;
      console.error("[status-digest] تعذّر إرسال البريد المجمّع", kind, err);
      await db.requestStatusChange
        .updateMany({ where: { id: { in: ids } }, data: { emailTo: to, emailStatus: "FAILED", emailError: String(err).slice(0, 480) } })
        .catch(() => {});
    }
  }
  return { kind, changes: latest.size, emails: groups.size, sent, failed, superseded: superseded.length, noEmail: noEmail.length };
}

type Change = Awaited<ReturnType<typeof db.requestStatusChange.findMany<{ include: { request: true } }>>>[number];

function toCard(c: Change): TemplateCard {
  const r = c.request;
  return {
    ref: referenceText(r.referenceNo),
    authorityRef: r.authorityRef,
    status: c.toStatus,
    reason: c.reason,
    senderName: r.senderName,
    senderType: r.senderType,
    templateName: r.templateName,
    templateDescription: r.templateDescription,
    content: r.content,
    signature: messageSignature(r.senderType, r.awarenessClientName),
  };
}
