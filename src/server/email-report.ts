import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { EMAIL_KINDS, type EmailKind } from "@/server/email/email-log";

export const EMAIL_RETENTION_DAYS = 180;
export const EMAIL_PAGE_SIZE = 50;
export const EMAIL_PERIODS = { "24h": 86_400_000, "7d": 7 * 86_400_000, "30d": 30 * 86_400_000, "90d": 90 * 86_400_000, "180d": 180 * 86_400_000 } as const;
export type EmailPeriod = keyof typeof EMAIL_PERIODS;
export const EMAIL_RESULTS = ["SENT", "FAILED", "SKIPPED"] as const;

export type EmailFilters = { period: EmailPeriod; kind: EmailKind | ""; status: (typeof EMAIL_RESULTS)[number] | ""; client: string; q: string; page: number };

const one = (v: string | string[] | null | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export function parseEmailFilters(get: (k: string) => string | string[] | null | undefined): EmailFilters {
  const period = one(get("period"));
  const kind = one(get("kind"));
  const status = one(get("status"));
  const client = one(get("client"));
  return {
    period: period in EMAIL_PERIODS ? (period as EmailPeriod) : "7d",
    kind: (EMAIL_KINDS as readonly string[]).includes(kind) ? (kind as EmailKind) : "",
    status: (EMAIL_RESULTS as readonly string[]).includes(status) ? (status as EmailFilters["status"]) : "",
    client: /^[0-9a-f-]{36}$/i.test(client) ? client : "",
    q: one(get("q")).trim().slice(0, 120),
    page: Math.max(1, Math.min(1000, Number(one(get("page"))) || 1)),
  };
}

export const emailSince = (f: EmailFilters) => new Date(Date.now() - EMAIL_PERIODS[f.period]);

/** Period only: the base of the summary tiles and the client list. */
export function emailPeriodWhere(f: EmailFilters): Prisma.EmailLogWhereInput {
  return { createdAt: { gte: emailSince(f) } };
}

export function emailWhere(f: EmailFilters): Prisma.EmailLogWhereInput {
  const ref = f.q.match(/^(?:tdr[-\s]?)?0*(\d{1,9})$/i);
  return {
    ...emailPeriodWhere(f),
    ...(f.kind ? { kind: f.kind } : {}),
    ...(f.status ? { status: f.status } : {}),
    ...(f.client ? { clientId: f.client } : {}),
    ...(f.q
      ? {
          OR: [
            { toEmail: { contains: f.q.toLowerCase(), mode: "insensitive" } },
            { subject: { contains: f.q, mode: "insensitive" } },
            ...(ref ? [{ refs: { has: Number(ref[1]) } }] : []),
          ],
        }
      : {}),
  };
}

/** Rows older than the retention period are removed whenever the report is opened. */
export const pruneEmailLogs = () => db.emailLog.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - EMAIL_RETENTION_DAYS * 86_400_000) } } });

export async function clientNames(ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const rows = unique.length ? await db.client.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } }) : [];
  return new Map<string, string>(rows.map((c): [string, string] => [c.id, c.name]));
}

/** Riyadh date and time, the same in the page and the Excel file. */
export const riyadhStamp = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
