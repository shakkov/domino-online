CREATE TABLE "server_lease" (
	"id" smallint PRIMARY KEY NOT NULL,
	"holder" uuid NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "server_lease_single" CHECK ("server_lease"."id" = 1)
);
