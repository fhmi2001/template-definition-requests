-- تقرير الإيميلات المرسلة (الإعدادات ← تقرير الإيميلات)
CREATE TABLE "email_logs" (
  "id" BIGSERIAL NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "kind" VARCHAR(20) NOT NULL,
  "to_email" VARCHAR(254) NOT NULL,
  "client_id" UUID,
  "subject" VARCHAR(300) NOT NULL,
  "status" "EmailStatus" NOT NULL,
  "error" VARCHAR(500),
  "template_count" INTEGER NOT NULL DEFAULT 0,
  "approved_count" INTEGER NOT NULL DEFAULT 0,
  "rejected_count" INTEGER NOT NULL DEFAULT 0,
  "refs" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
  CONSTRAINT "email_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "email_logs_created_at_idx" ON "email_logs"("created_at" DESC);
CREATE INDEX "email_logs_kind_created_at_idx" ON "email_logs"("kind", "created_at" DESC);
CREATE INDEX "email_logs_client_id_created_at_idx" ON "email_logs"("client_id", "created_at" DESC);
CREATE INDEX "email_logs_to_email_idx" ON "email_logs"("to_email");
