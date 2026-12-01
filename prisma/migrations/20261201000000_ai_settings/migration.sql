CREATE TABLE "app_settings" (
    "key" VARCHAR(60) NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" UUID,
    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "ai_checks" (
    "id" UUID NOT NULL,
    "request_id" UUID,
    "kind" VARCHAR(10) NOT NULL,
    "model" VARCHAR(60) NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DECIMAL(10,6) NOT NULL DEFAULT 0,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "error" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_checks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ai_checks_created_at_idx" ON "ai_checks"("created_at" DESC);
CREATE INDEX "ai_checks_request_id_idx" ON "ai_checks"("request_id");
