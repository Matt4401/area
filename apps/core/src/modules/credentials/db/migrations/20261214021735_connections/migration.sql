CREATE TABLE "connections" (
	"user_id" uuid,
	"service" text,
	"status" text DEFAULT 'connected' NOT NULL,
	"access_token" bytea NOT NULL,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token" bytea,
	"refresh_token_expires_at" timestamp with time zone,
	"scopes" text[] DEFAULT '{}'::text[] NOT NULL,
	"key_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connections_pkey" PRIMARY KEY("user_id","service"),
	CONSTRAINT "connections_status" CHECK ("status" in ('connected', 'revoked'))
);
