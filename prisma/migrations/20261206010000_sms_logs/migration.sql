-- سجل رسائل SMS (رمز الدخول): للتقرير الشامل. لا يُخزَّن الرمز ولا نص الرسالة.
CREATE TABLE "sms_logs" (
  "id" UUID NOT NULL,
  "purpose" VARCHAR(20) NOT NULL,
  "email" VARCHAR(254),
  "mobile_masked" VARCHAR(12) NOT NULL,
  "status" VARCHAR(10) NOT NULL,
  "provider_message_id" VARCHAR(80),
  "reply_code" INTEGER,
  "error" VARCHAR(300),
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "request_ip" VARCHAR(45),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sms_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sms_logs_created_at_idx" ON "sms_logs"("created_at" DESC);
CREATE INDEX "sms_logs_email_created_at_idx" ON "sms_logs"("email", "created_at" DESC);
