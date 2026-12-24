CREATE TABLE "coin_adjustments" (
	"provider" text NOT NULL,
	"adjustment_id" text NOT NULL,
	"purchase_id" uuid NOT NULL,
	"type" text NOT NULL,
	"amount_minor" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coin_adjustments_provider_adjustment_id_type_pk" PRIMARY KEY("provider","adjustment_id","type")
);
--> statement-breakpoint
CREATE TABLE "coin_purchases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid,
	"checkout_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"transaction_id" text NOT NULL,
	"pack_id" text NOT NULL,
	"coins" integer NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"status" text NOT NULL,
	"coins_revoked" integer DEFAULT 0 NOT NULL,
	"paid_at" timestamp with time zone,
	"refund_asked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coin_purchases_revoked" CHECK ("coin_purchases"."coins_revoked" between 0 and "coin_purchases"."coins")
);
--> statement-breakpoint
ALTER TABLE "billing_checkouts" ALTER COLUMN "plan" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_checkouts" ADD COLUMN "kind" text DEFAULT 'plus' NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_checkouts" ADD COLUMN "pack_id" text;--> statement-breakpoint
ALTER TABLE "billing_checkouts" ADD COLUMN "coins" integer;--> statement-breakpoint
ALTER TABLE "billing_checkouts" ADD COLUMN "amount_minor" integer;--> statement-breakpoint
ALTER TABLE "billing_checkouts" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "wallets" ADD COLUMN "coin_debt" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "wallets" ADD COLUMN "coins_blocked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "coin_adjustments" ADD CONSTRAINT "coin_adjustments_purchase_id_coin_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."coin_purchases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coin_purchases" ADD CONSTRAINT "coin_purchases_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coin_purchases" ADD CONSTRAINT "coin_purchases_checkout_id_billing_checkouts_id_fk" FOREIGN KEY ("checkout_id") REFERENCES "public"."billing_checkouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coin_adjustments_purchase" ON "coin_adjustments" USING btree ("purchase_id");--> statement-breakpoint
CREATE UNIQUE INDEX "coin_purchases_transaction" ON "coin_purchases" USING btree ("provider","transaction_id");--> statement-breakpoint
CREATE INDEX "coin_purchases_user" ON "coin_purchases" USING btree ("user_id","id");--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_coin_debt" CHECK ("wallets"."coin_debt" >= 0);