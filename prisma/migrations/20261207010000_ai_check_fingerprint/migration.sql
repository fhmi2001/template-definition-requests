-- AlterTable
ALTER TABLE "ai_checks" ADD COLUMN "fingerprint" VARCHAR(64);

-- CreateIndex
CREATE INDEX "ai_checks_fingerprint_created_at_idx" ON "ai_checks"("fingerprint", "created_at" DESC);
