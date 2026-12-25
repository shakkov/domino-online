-- Опыт, задания, достижения, предметы. Прежние user_backgrounds и profiles.background_id остаются до следующего обновления.
-- Прежний сервер ещё работает. Таблицы берём в том порядке, в котором их берёт он, иначе они заблокируют друг друга.
LOCK TABLE "user_backgrounds", "matches", "match_players", "topups", "wallet_entries";--> statement-breakpoint
CREATE TABLE "match_rewards" (
	"match_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"opponent_id" uuid,
	"day" date NOT NULL,
	"xp" integer NOT NULL,
	"reason" text,
	"facts" jsonb,
	CONSTRAINT "match_rewards_match_id_user_id_pk" PRIMARY KEY("match_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "player_achievements" (
	"user_id" uuid NOT NULL,
	"series" text NOT NULL,
	"tier" smallint NOT NULL,
	"done_at" timestamp with time zone NOT NULL,
	"rewarded" boolean NOT NULL,
	CONSTRAINT "player_achievements_user_id_series_tier_pk" PRIMARY KEY("user_id","series","tier")
);
--> statement-breakpoint
CREATE TABLE "player_counters" (
	"user_id" uuid NOT NULL,
	"metric" text NOT NULL,
	"value" integer NOT NULL,
	CONSTRAINT "player_counters_user_id_metric_pk" PRIMARY KEY("user_id","metric")
);
--> statement-breakpoint
CREATE TABLE "player_days" (
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"games" integer NOT NULL,
	"domino" integer NOT NULL,
	"nardy" integer NOT NULL,
	"wins" integer NOT NULL,
	CONSTRAINT "player_days_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
CREATE TABLE "player_opponents" (
	"user_id" uuid NOT NULL,
	"opponent_id" uuid NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	CONSTRAINT "player_opponents_user_id_opponent_id_pk" PRIMARY KEY("user_id","opponent_id")
);
--> statement-breakpoint
CREATE TABLE "player_progress" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"xp" integer DEFAULT 0 NOT NULL,
	"level" smallint DEFAULT 1 NOT NULL,
	"bonus_step" integer DEFAULT 0 NOT NULL,
	"bonus_day" date,
	"goal_kind" text,
	"goal_item" text
);
--> statement-breakpoint
CREATE TABLE "player_quests" (
	"user_id" uuid NOT NULL,
	"period" text NOT NULL,
	"starts_on" date NOT NULL,
	"slot" smallint NOT NULL,
	"quest_id" text NOT NULL,
	"bracket" smallint NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"target" integer NOT NULL,
	"replaced" boolean DEFAULT false NOT NULL,
	"done_at" timestamp with time zone,
	CONSTRAINT "player_quests_user_id_period_starts_on_slot_pk" PRIMARY KEY("user_id","period","starts_on","slot")
);
--> statement-breakpoint
CREATE TABLE "user_equipped" (
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"item_id" text NOT NULL,
	CONSTRAINT "user_equipped_user_id_kind_pk" PRIMARY KEY("user_id","kind")
);
--> statement-breakpoint
CREATE TABLE "user_items" (
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"item_id" text NOT NULL,
	"source" text NOT NULL,
	"price" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_items_user_id_kind_item_id_pk" PRIMARY KEY("user_id","kind","item_id")
);
--> statement-breakpoint
ALTER TABLE "match_players" ADD COLUMN "look" jsonb;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "rewarded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "topups" ADD COLUMN "cleared_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wallet_entries" ADD COLUMN "item" text;--> statement-breakpoint
ALTER TABLE "match_rewards" ADD CONSTRAINT "match_rewards_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_rewards" ADD CONSTRAINT "match_rewards_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_rewards" ADD CONSTRAINT "match_rewards_opponent_id_user_id_fk" FOREIGN KEY ("opponent_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_achievements" ADD CONSTRAINT "player_achievements_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_counters" ADD CONSTRAINT "player_counters_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_days" ADD CONSTRAINT "player_days_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_opponents" ADD CONSTRAINT "player_opponents_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_opponents" ADD CONSTRAINT "player_opponents_opponent_id_user_id_fk" FOREIGN KEY ("opponent_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_progress" ADD CONSTRAINT "player_progress_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_quests" ADD CONSTRAINT "player_quests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_equipped" ADD CONSTRAINT "user_equipped_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_items" ADD CONSTRAINT "user_items_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "match_rewards_day" ON "match_rewards" USING btree ("user_id","day");--> statement-breakpoint
CREATE INDEX "match_rewards_opponent" ON "match_rewards" USING btree ("opponent_id");--> statement-breakpoint
CREATE INDEX "match_rewards_unread" ON "match_rewards" USING btree ("match_id") WHERE "match_rewards"."facts" is null;--> statement-breakpoint
CREATE INDEX "player_opponents_opponent" ON "player_opponents" USING btree ("opponent_id");--> statement-breakpoint
CREATE INDEX "matches_unrewarded" ON "matches" USING btree ("finished_at") WHERE "matches"."status" = 'finished' and "matches"."rewarded_at" is null;--> statement-breakpoint
UPDATE "matches" SET "rewarded_at" = "finished_at" WHERE "status" = 'finished';--> statement-breakpoint
-- Прежние партии: опыта не дают, а что в них было, сервер посчитает для достижений при запуске.
INSERT INTO "match_rewards" ("match_id", "user_id", "opponent_id", "day", "xp")
SELECT m."id", p."user_id", rp."user_id", (m."finished_at" AT TIME ZONE 'UTC')::date, 0
FROM "matches" m
JOIN "match_players" p ON p."match_id" = m."id"
JOIN "profiles" pp ON pp."user_id" = p."user_id" AND pp."deleted_at" IS NULL
JOIN "match_players" r ON r."match_id" = m."id" AND r."seat" <> p."seat"
LEFT JOIN "profiles" rp ON rp."user_id" = r."user_id" AND rp."deleted_at" IS NULL
WHERE m."status" = 'finished' AND m."finished_at" IS NOT NULL;--> statement-breakpoint
INSERT INTO "user_items" ("user_id", "kind", "item_id", "source", "price", "created_at")
SELECT "user_id", 'background', "background_id", 'purchase', "price", "created_at" FROM "user_backgrounds";--> statement-breakpoint
INSERT INTO "user_equipped" ("user_id", "kind", "item_id")
SELECT "user_id", 'background', "background_id" FROM "profiles" WHERE "background_id" <> 'dusk';--> statement-breakpoint
-- Опыт прежним игрокам: 20 за партию с человеком и ещё 10 за победу, не выше 10-го уровня (11-й начинается с 1130).
-- До уровня n нужно 50(n - 1) + 7(n - 1)(n - 2) опыта.
INSERT INTO "player_progress" ("user_id", "xp", "level")
SELECT "user_id", "xp", (
	SELECT max(n) FROM generate_series(1, 10) n WHERE 50 * (n - 1) + 7 * (n - 1) * (n - 2) <= "xp"
)
FROM (
	SELECT s."user_id", least(sum(s."games" * 20 + s."wins" * 10), 1129)::int "xp"
	FROM "player_stats" s JOIN "profiles" p USING ("user_id")
	WHERE p."deleted_at" IS NULL AND s."games" > 0 GROUP BY s."user_id"
) old;
