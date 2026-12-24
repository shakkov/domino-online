-- Сезоны, лиги и сундуки за уровни.
CREATE TABLE "chests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"level" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opened_at" timestamp with time zone,
	"result" jsonb
);
--> statement-breakpoint
CREATE TABLE "player_season" (
	"season_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"points" integer NOT NULL,
	"step" smallint DEFAULT 0 NOT NULL,
	"seen_at" timestamp with time zone,
	CONSTRAINT "player_season_season_id_user_id_pk" PRIMARY KEY("season_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "season_ratings" (
	"season_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"game" text NOT NULL,
	"games" integer NOT NULL,
	"rating" integer NOT NULL,
	"last_match_at" timestamp with time zone NOT NULL,
	"league" text,
	"place" integer,
	CONSTRAINT "season_ratings_season_id_user_id_game_pk" PRIMARY KEY("season_id","user_id","game")
);
--> statement-breakpoint
CREATE TABLE "seasons" (
	"id" text PRIMARY KEY NOT NULL,
	"number" smallint NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "chests" ADD CONSTRAINT "chests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_season" ADD CONSTRAINT "player_season_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_season" ADD CONSTRAINT "player_season_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "season_ratings" ADD CONSTRAINT "season_ratings_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "season_ratings" ADD CONSTRAINT "season_ratings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chests_level" ON "chests" USING btree ("user_id","level");--> statement-breakpoint
CREATE INDEX "player_season_user" ON "player_season" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "season_ratings_table" ON "season_ratings" USING btree ("season_id","game","rating");--> statement-breakpoint
CREATE INDEX "season_ratings_user" ON "season_ratings" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "seasons_number" ON "seasons" USING btree ("number");--> statement-breakpoint
ALTER TABLE "seasons" ADD CONSTRAINT "seasons_apart" EXCLUDE USING gist (tstzrange("starts_at", "ends_at") WITH &&);--> statement-breakpoint
-- Сундуки за уровни, набранные до сезонов. Уровни, пересчитанные из прежних партий, записей в кошельке не имеют.
INSERT INTO "chests" ("id", "user_id", "level", "created_at")
SELECT gen_random_uuid(), e."user_id", e."item"::int, e."created_at"
FROM "wallet_entries" e JOIN "profiles" p ON p."user_id" = e."user_id" AND p."deleted_at" IS NULL
WHERE e."kind" = 'level' AND e."item"::int <= 200;
