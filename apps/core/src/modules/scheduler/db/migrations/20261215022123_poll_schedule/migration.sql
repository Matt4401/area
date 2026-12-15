CREATE TABLE "poll_schedule" (
	"trigger_id" uuid PRIMARY KEY,
	"enabled_at" timestamp with time zone NOT NULL,
	"next_poll_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "poll_schedule_next_poll_at_idx" ON "poll_schedule" ("next_poll_at");