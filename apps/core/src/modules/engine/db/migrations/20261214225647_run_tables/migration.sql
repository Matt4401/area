CREATE TABLE "node_results" (
	"run_id" uuid,
	"attempt" integer,
	"node_id" text,
	"status" text NOT NULL,
	"input" jsonb,
	"output" jsonb,
	"decision" jsonb,
	"error" jsonb,
	"dead_lettered" boolean DEFAULT false NOT NULL,
	"skipped_by" text,
	"logs" jsonb,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "node_results_pkey" PRIMARY KEY("run_id","attempt","node_id"),
	CONSTRAINT "node_results_status_known" CHECK ("status" IN ('pending', 'running', 'succeeded', 'failed', 'skipped', 'canceled'))
);
--> statement-breakpoint
CREATE TABLE "node_tries" (
	"run_id" uuid,
	"attempt" integer,
	"node_id" text,
	"try" integer,
	"started_at" timestamp with time zone NOT NULL,
	"duration_ms" integer NOT NULL,
	"error_code" text,
	"delay_ms" integer,
	CONSTRAINT "node_tries_pkey" PRIMARY KEY("run_id","attempt","node_id","try")
);
--> statement-breakpoint
CREATE TABLE "run_attempts" (
	"run_id" uuid,
	"attempt" integer,
	"status" text DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "run_attempts_pkey" PRIMARY KEY("run_id","attempt"),
	CONSTRAINT "run_attempts_status_known" CHECK ("status" IN ('running', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"workflow_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"event_key" text NOT NULL,
	"trigger" jsonb,
	"status" text DEFAULT 'running' NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "runs_event_key_unique" UNIQUE("workflow_id","event_key"),
	CONSTRAINT "runs_status_known" CHECK ("status" IN ('running', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "workflow_versions" (
	"workflow_id" uuid,
	"version" integer,
	"graph" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workflow_versions_pkey" PRIMARY KEY("workflow_id","version")
);
--> statement-breakpoint
CREATE INDEX "runs_user_started_idx" ON "runs" ("user_id","started_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "node_results" ADD CONSTRAINT "node_results_run_id_attempt_run_attempts_run_id_attempt_fkey" FOREIGN KEY ("run_id","attempt") REFERENCES "run_attempts"("run_id","attempt") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "node_tries" ADD CONSTRAINT "node_tries_pKEjGFSHoVm6_fkey" FOREIGN KEY ("run_id","attempt","node_id") REFERENCES "node_results"("run_id","attempt","node_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "run_attempts" ADD CONSTRAINT "run_attempts_run_id_runs_id_fkey" FOREIGN KEY ("run_id") REFERENCES "runs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_gjKNJOLnQ7jo_fkey" FOREIGN KEY ("workflow_id","version") REFERENCES "workflow_versions"("workflow_id","version");