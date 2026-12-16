ALTER TABLE "run_attempts" ADD COLUMN "mode" text DEFAULT 'initial' NOT NULL;--> statement-breakpoint
-- Existing attempts ran their run's version: fill it in, then require it.
ALTER TABLE "run_attempts" ADD COLUMN "version" integer;--> statement-breakpoint
UPDATE "run_attempts" a SET "version" = r."version" FROM "runs" r WHERE r."id" = a."run_id";--> statement-breakpoint
ALTER TABLE "run_attempts" ALTER COLUMN "version" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "run_attempts" ADD COLUMN "debug" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "run_attempts" ADD CONSTRAINT "run_attempts_mode_known" CHECK ("mode" IN ('initial', 'all', 'failed'));
