CREATE TABLE "trigger_cursors" (
	"trigger_id" uuid PRIMARY KEY,
	"enabled_at" timestamp with time zone NOT NULL,
	"cursor" jsonb,
	"retry_after" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trigger_events" (
	"trigger_id" uuid,
	"event_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trigger_events_pkey" PRIMARY KEY("trigger_id","event_key")
);
--> statement-breakpoint
CREATE INDEX "trigger_events_created_at_idx" ON "trigger_events" ("created_at");