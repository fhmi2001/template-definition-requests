import { NextResponse, type NextRequest } from "next/server";
import { isDigestKind } from "@/lib/email-digest";
import { sendStatusDigest } from "@/server/email/status-digest";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Twice-daily status digests, called by Vercel Cron (vercel.json).
 * Vercel sends "Authorization: Bearer <CRON_SECRET>" when the CRON_SECRET env var is set; without it nothing runs.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const kind = request.nextUrl.searchParams.get("kind");
  if (!isDigestKind(kind)) return NextResponse.json({ error: "kind must be sent or decided" }, { status: 400 });
  const result = await sendStatusDigest(kind);
  console.info("[status-digest]", JSON.stringify(result));
  return NextResponse.json(result);
}
