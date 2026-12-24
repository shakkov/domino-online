-- При обновлении прежний сервер ещё работает рядом и знает только user_backgrounds.
-- Каждый полученный фон сразу попадает в обе таблицы, поэтому второй раз за него не заплатить ни там, ни тут.
-- Уходит вместе с user_backgrounds.
CREATE FUNCTION "background_to_items"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "user_items" ("user_id", "kind", "item_id", "source", "price", "created_at")
	VALUES (NEW."user_id", 'background', NEW."background_id", 'purchase', NEW."price", NEW."created_at")
	ON CONFLICT DO NOTHING;
	RETURN NULL;
END $$;--> statement-breakpoint
CREATE FUNCTION "item_to_backgrounds"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "user_backgrounds" ("user_id", "background_id", "price", "created_at")
	VALUES (NEW."user_id", NEW."item_id", NEW."price", NEW."created_at")
	ON CONFLICT DO NOTHING;
	RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER "user_backgrounds_sync" AFTER INSERT ON "user_backgrounds"
FOR EACH ROW EXECUTE FUNCTION "background_to_items"();--> statement-breakpoint
CREATE TRIGGER "user_items_sync" AFTER INSERT ON "user_items"
FOR EACH ROW WHEN (NEW."kind" = 'background') EXECUTE FUNCTION "item_to_backgrounds"();--> statement-breakpoint
-- Купленное между первым копированием и появлением триггеров.
INSERT INTO "user_items" ("user_id", "kind", "item_id", "source", "price", "created_at")
SELECT "user_id", 'background', "background_id", 'purchase', "price", "created_at" FROM "user_backgrounds"
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "user_backgrounds" ("user_id", "background_id", "price", "created_at")
SELECT "user_id", "item_id", "price", "created_at" FROM "user_items" WHERE "kind" = 'background'
ON CONFLICT DO NOTHING;
