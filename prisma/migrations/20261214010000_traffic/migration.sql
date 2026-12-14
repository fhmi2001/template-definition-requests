-- Traffic: monthly SMS volume per sender and client, uploaded from the Clients section.

CREATE TABLE "traffic_imports" (
    "id" UUID NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "file_sha256" CHAR(64) NOT NULL,
    "uploaded_by_id" UUID,
    "months" DATE[],
    "rows" INTEGER NOT NULL,
    "matched_rows" INTEGER NOT NULL,
    "unmatched" JSONB NOT NULL,
    "issues" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "traffic_imports_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "traffic_imports_created_at_idx" ON "traffic_imports"("created_at");
ALTER TABLE "traffic_imports" ADD CONSTRAINT "traffic_imports_uploaded_by_id_fkey"
    FOREIGN KEY ("uploaded_by_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "traffic_records" (
    "id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "sender_name" VARCHAR(100) NOT NULL,
    "sender_key" VARCHAR(100) NOT NULL,
    "client_name" VARCHAR(255) NOT NULL,
    "client_id" UUID,
    "sms_count" BIGINT NOT NULL,
    "revenue" DECIMAL(18,4) NOT NULL,
    "import_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "traffic_records_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "traffic_records_month_sender_key_client_name_key" ON "traffic_records"("month", "sender_key", "client_name");
CREATE INDEX "traffic_records_month_client_id_idx" ON "traffic_records"("month", "client_id");
ALTER TABLE "traffic_records" ADD CONSTRAINT "traffic_records_client_id_fkey"
    FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "traffic_records" ADD CONSTRAINT "traffic_records_import_id_fkey"
    FOREIGN KEY ("import_id") REFERENCES "traffic_imports"("id") ON DELETE CASCADE ON UPDATE CASCADE;
