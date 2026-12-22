-- حقول المرسل المعدّلة يدوياً: رفع ملف إكسل جديد لا يغيّرها
CREATE TABLE "sender_overrides" (
  "sender_id" UUID NOT NULL,
  "field" VARCHAR(40) NOT NULL,
  "updated_by_id" UUID,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sender_overrides_pkey" PRIMARY KEY ("sender_id", "field")
);
ALTER TABLE "sender_overrides" ADD CONSTRAINT "sender_overrides_sender_id_fkey"
  FOREIGN KEY ("sender_id") REFERENCES "senders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
