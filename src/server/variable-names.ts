import "server-only";
import { db } from "@/server/db";

/**
 * The variable names the client wrote in the Excel upload, by request number.
 * A request keeps only each variable's type and length; the names stay in the upload's own rows
 * (`request_imports`), so they are matched here by the row each request was created from.
 * A request entered by hand has no names.
 */
export async function importedVariableNames(clientIds: string[]): Promise<Map<number, string[]>> {
  const names = new Map<number, string[]>();
  if (!clientIds.length) return names;
  const ids = clientIds.join(",");
  // Only the needed parts of the JSON, not the whole uploaded rows with their texts
  const [created, rows] = await Promise.all([
    db.$queryRaw<{ id: string; row: string; ref: number }[]>`
      SELECT i.id::text AS id, o->>'row' AS row, (o->>'referenceNo')::int AS ref
      FROM request_imports i
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(i.result) = 'array' THEN i.result ELSE '[]'::jsonb END) o
      WHERE i.client_id = ANY(string_to_array(${ids}, ',')::uuid[]) AND o->>'referenceNo' IS NOT NULL`,
    db.$queryRaw<{ id: string; row: string; names: unknown }[]>`
      SELECT i.id::text AS id, r->'input'->>'row' AS row, r->'data'->'varNames' AS names
      FROM request_imports i
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(i.rows) = 'array' THEN i.rows ELSE '[]'::jsonb END) r
      WHERE i.client_id = ANY(string_to_array(${ids}, ',')::uuid[]) AND jsonb_typeof(i.result) = 'array' AND jsonb_typeof(r->'data'->'varNames') = 'array'`,
  ]);
  const byRow = new Map(rows.map((r) => [`${r.id}:${r.row}`, r.names]));
  for (const c of created) {
    const list = byRow.get(`${c.id}:${c.row}`);
    if (Array.isArray(list)) names.set(c.ref, list.map((n) => (typeof n === "string" ? n.trim() : "")));
  }
  return names;
}
