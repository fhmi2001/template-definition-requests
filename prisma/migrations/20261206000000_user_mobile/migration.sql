-- جوال المستخدم (سعودي: 966 + 9 أرقام تبدأ بـ 5) لإرسال رمز الدخول عبر SMS
ALTER TABLE "users" ADD COLUMN "mobile" VARCHAR(12);
ALTER TABLE "users" ADD CONSTRAINT "users_mobile_format" CHECK ("mobile" IS NULL OR "mobile" ~ '^9665[0-9]{8}$');
CREATE INDEX "users_mobile_idx" ON "users"("mobile");
