CREATE TABLE "events" (
	"id" serial PRIMARY KEY,
	"key" text NOT NULL UNIQUE
);
--> statement-breakpoint
CREATE TABLE "outbox" (
	"id" uuid PRIMARY KEY,
	"queue" text NOT NULL,
	"pattern" text NOT NULL,
	"message" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "processed_messages" (
	"message_id" uuid PRIMARY KEY,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "outbox_unsent_idx" ON "outbox" ("created_at") WHERE "sent_at" is null;--> statement-breakpoint
CREATE INDEX "outbox_sent_idx" ON "outbox" ("sent_at");--> statement-breakpoint
CREATE INDEX "processed_messages_processed_at_idx" ON "processed_messages" ("processed_at");