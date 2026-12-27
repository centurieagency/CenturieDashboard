CREATE TABLE "instagram_audits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text NOT NULL,
	"ip_hash" text NOT NULL,
	"score" integer,
	"result" jsonb,
	"cached" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"book_clicked_at" timestamp with time zone
);
