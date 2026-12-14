"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit } from "@/server/audit";
import { requireAdmin } from "@/server/auth/dal";
import { requestMeta } from "@/server/http-meta";
import { runLogged } from "@/server/app-log";
import { TrafficFileError, readTrafficFile } from "@/server/traffic/read";
import { matchTrafficRows, saveTraffic } from "@/server/traffic/apply";
import type { ActionState } from "@/lib/action-state";
import { MAX_TRAFFIC_FILE_BYTES } from "@/lib/import-limits";
import { getT } from "@/i18n/server";

const BASE = "/admin/clients/traffic";

/** رفع ملف Traffic: يُقرأ ويُربط بالعملاء ويُحفظ مباشرة، ويستبدل أسطر الأشهر الموجودة فيه. */
async function uploadTrafficFileActionImpl(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { admin } = await requireAdmin();
  const { t } = await getT();

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: t("upload.chooseFile") };
  if (!/\.xlsx$/i.test(file.name)) return { error: t("upload.xlsxOnly") };
  if (file.size > MAX_TRAFFIC_FILE_BYTES) return { error: t("upload.tooBig", { mb: 10 }) };

  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) return { error: t("upload.notExcel") };

  let parsed;
  try {
    parsed = await readTrafficFile(buffer);
  } catch (err) {
    if (err instanceof TrafficFileError) return { error: t(err.key, err.params) };
    console.error("[traffic] تعذّرت قراءة الملف", err);
    return { error: t("upload.unreadable") };
  }

  const { clientIds, unmatched, matched } = await matchTrafficRows(parsed.rows);
  const fileName = file.name.replace(/[\\/]/g, "_").slice(0, 255);
  const saved = await saveTraffic({
    rows: parsed.rows,
    clientIds,
    months: parsed.months,
    importData: {
      fileName,
      fileSha256: createHash("sha256").update(buffer).digest("hex"),
      uploadedById: admin.id,
      matchedRows: matched,
      unmatched: unmatched.slice(0, 300),
      issues: { count: parsed.issueCount, sample: parsed.issues },
    },
  });

  await audit({
    adminId: admin.id,
    action: "traffic.upload",
    entityType: "traffic_import",
    entityId: saved.importId,
    metadata: { fileName, rows: parsed.rows.length, months: parsed.months, matched, unmatchedClients: unmatched.length, replaced: saved.replaced, skipped: parsed.issueCount },
    ip: (await requestMeta()).ip,
  });
  revalidatePath(BASE);
  revalidatePath("/admin/dashboard");
  redirect(`${BASE}?import=${saved.importId}`);
}

export async function uploadTrafficFileAction(...args: Parameters<typeof uploadTrafficFileActionImpl>): Promise<Awaited<ReturnType<typeof uploadTrafficFileActionImpl>>> {
  return runLogged("traffic.upload", args, () => uploadTrafficFileActionImpl(...args));
}
