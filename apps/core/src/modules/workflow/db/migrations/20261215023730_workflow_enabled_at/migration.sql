ALTER TABLE "workflows" ADD COLUMN "enabled_at" timestamp with time zone;--> statement-breakpoint
-- Workflows enabled before this migration start polling from now: nothing older fires (ADR-0025).
UPDATE "workflows" SET "enabled_at" = now() WHERE "enabled";--> statement-breakpoint
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_enabled_at_when_enabled" CHECK (("enabled") = ("enabled_at" IS NOT NULL));
