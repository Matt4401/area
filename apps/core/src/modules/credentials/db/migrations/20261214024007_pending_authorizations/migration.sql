CREATE TABLE "pending_authorizations" (
	"state" text PRIMARY KEY,
	"user_id" uuid NOT NULL,
	"service" text NOT NULL,
	"code_verifier" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
