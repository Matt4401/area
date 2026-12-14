CREATE TABLE "workflows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"graph" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "workflows_enabled_needs_valid" CHECK ("status" = 'valid' OR NOT "enabled"),
	CONSTRAINT "workflows_status_known" CHECK ("status" IN ('draft', 'valid'))
);
--> statement-breakpoint
CREATE INDEX "workflows_user_id_idx" ON "workflows" ("user_id") WHERE "deleted_at" IS NULL;