-- سجل التشغيل التفصيلي (الإجراءات والأخطاء) لتتبّع شكاوى العملاء
CREATE TABLE "app_logs" (
  "id" BIGSERIAL NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "level" VARCHAR(10) NOT NULL,
  "source" VARCHAR(12) NOT NULL,
  "action" VARCHAR(80) NOT NULL,
  "outcome" VARCHAR(12) NOT NULL,
  "actor" VARCHAR(10) NOT NULL,
  "email" VARCHAR(254),
  "user_id" UUID,
  "client_id" UUID,
  "admin_id" UUID,
  "path" VARCHAR(300),
  "message" VARCHAR(1000),
  "digest" VARCHAR(64),
  "stack" VARCHAR(4000),
  "duration_ms" INTEGER,
  "ip_address" VARCHAR(45),
  "user_agent" VARCHAR(300),
  "metadata" JSONB,
  CONSTRAINT "app_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "app_logs_created_at_idx" ON "app_logs"("created_at" DESC);
CREATE INDEX "app_logs_level_created_at_idx" ON "app_logs"("level", "created_at" DESC);
CREATE INDEX "app_logs_email_created_at_idx" ON "app_logs"("email", "created_at" DESC);
CREATE INDEX "app_logs_digest_idx" ON "app_logs"("digest");
