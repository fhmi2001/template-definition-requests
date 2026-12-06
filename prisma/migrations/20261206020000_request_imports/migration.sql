-- رفع طلبات القوالب عبر إكسل (معاينة ثم تقديم)
CREATE TYPE "RequestImportStatus" AS ENUM ('PREVIEW', 'APPLIED', 'CANCELLED');

CREATE TABLE "request_imports" (
  "id" UUID NOT NULL,
  "client_id" UUID NOT NULL,
  "user_id" UUID,
  "file_name" VARCHAR(255) NOT NULL,
  "file_sha256" CHAR(64) NOT NULL,
  "status" "RequestImportStatus" NOT NULL DEFAULT 'PREVIEW',
  "rows" JSONB NOT NULL,
  "pledge_name" VARCHAR(255),
  "pledge_sha256" CHAR(64),
  "pledge_data" BYTEA,
  "result" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finished_at" TIMESTAMP(3),
  CONSTRAINT "request_imports_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "request_imports_client_id_created_at_idx" ON "request_imports"("client_id", "created_at" DESC);
ALTER TABLE "request_imports" ADD CONSTRAINT "request_imports_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "request_imports" ADD CONSTRAINT "request_imports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
