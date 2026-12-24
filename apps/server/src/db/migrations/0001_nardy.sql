-- Вторая игра. Рейтинг и статистика домино переезжают из profiles в player_stats.
-- Удаление столбцов назад не откатывается: перед обновлением сделайте pg_dump.
CREATE TABLE "player_stats" (
	"user_id" uuid NOT NULL,
	"game" text NOT NULL,
	"rating" integer DEFAULT 1500 NOT NULL,
	"games" integer DEFAULT 0 NOT NULL,
	"wins" integer DEFAULT 0 NOT NULL,
	"losses" integer DEFAULT 0 NOT NULL,
	"draws" integer DEFAULT 0 NOT NULL,
	"streak" integer DEFAULT 0 NOT NULL,
	"best_streak" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "player_stats_user_id_game_pk" PRIMARY KEY("user_id","game"),
	CONSTRAINT "player_stats_game" CHECK ("player_stats"."game" in ('domino', 'nardy'))
);
--> statement-breakpoint
INSERT INTO "player_stats" ("user_id", "game", "rating", "games", "wins", "losses", "draws", "streak", "best_streak")
SELECT "user_id", 'domino', "rating", "games", "wins", "losses", "draws", "streak", "best_streak" FROM "profiles";--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "game" text DEFAULT 'domino' NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ALTER COLUMN "game" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "game" text DEFAULT 'domino' NOT NULL;--> statement-breakpoint
ALTER TABLE "rooms" ALTER COLUMN "game" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "player_stats" ADD CONSTRAINT "player_stats_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" DROP COLUMN "rating";--> statement-breakpoint
ALTER TABLE "profiles" DROP COLUMN "games";--> statement-breakpoint
ALTER TABLE "profiles" DROP COLUMN "wins";--> statement-breakpoint
ALTER TABLE "profiles" DROP COLUMN "losses";--> statement-breakpoint
ALTER TABLE "profiles" DROP COLUMN "draws";--> statement-breakpoint
ALTER TABLE "profiles" DROP COLUMN "streak";--> statement-breakpoint
ALTER TABLE "profiles" DROP COLUMN "best_streak";--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_game" CHECK ("matches"."game" in ('domino', 'nardy'));--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_game" CHECK ("rooms"."game" in ('domino', 'nardy'));
