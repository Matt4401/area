CREATE TABLE "job_results" (
	"run_id" uuid,
	"attempt" integer,
	"node_id" text,
	"try" integer,
	"status" text DEFAULT 'running' NOT NULL,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_results_pkey" PRIMARY KEY("run_id","attempt","node_id","try")
);
--> statement-breakpoint
CREATE INDEX "job_results_created_at_idx" ON "job_results" ("created_at");