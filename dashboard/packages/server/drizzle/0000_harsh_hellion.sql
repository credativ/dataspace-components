CREATE TABLE IF NOT EXISTS "app_settings" (
	"id" text PRIMARY KEY DEFAULT 'singleton' NOT NULL,
	"basyx_server_url" text DEFAULT '' NOT NULL,
	"basyx_auth_url" text DEFAULT '' NOT NULL,
	"basyx_client_id" text DEFAULT '' NOT NULL,
	"basyx_client_secret_key_name" text DEFAULT '' NOT NULL,
	"participant_domain" text DEFAULT '' NOT NULL,
	"participant_edc_domain" text DEFAULT '' NOT NULL,
	"participant_did" text DEFAULT '' NOT NULL,
	"issuer_did" text DEFAULT '' NOT NULL,
	"participant_key" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "contract_agreements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agreement_id" text NOT NULL,
	"transfer_type" text NOT NULL,
	"asset_id" text NOT NULL,
	"contract_agreement_id" text NOT NULL,
	"counter_party_address" text NOT NULL,
	"connector_id" text NOT NULL,
	"state" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "credential_request_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"content" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credential_request_templates_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
