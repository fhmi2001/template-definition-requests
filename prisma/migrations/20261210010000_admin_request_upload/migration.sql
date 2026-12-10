-- رفع الطلبات من الإدارة نيابةً عن العميل (يدوياً أو عبر إكسل)
ALTER TABLE "template_requests" ADD COLUMN "notify_email" VARCHAR(254);
ALTER TABLE "template_requests" ADD COLUMN "created_by_admin_id" UUID;
ALTER TABLE "template_requests" ADD CONSTRAINT "template_requests_created_by_admin_id_fkey" FOREIGN KEY ("created_by_admin_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "request_imports" ADD COLUMN "admin_id" UUID;
ALTER TABLE "request_imports" ADD COLUMN "notify_email" VARCHAR(254);
ALTER TABLE "request_imports" ADD COLUMN "send_email" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "request_imports" ADD COLUMN "locale" VARCHAR(5);
ALTER TABLE "request_imports" ADD CONSTRAINT "request_imports_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;
