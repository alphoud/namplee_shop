CREATE TABLE "commerce"."product_reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"customer_user_id" text,
	"author_display_name" text NOT NULL,
	"rating" smallint NOT NULL,
	"title" text,
	"comment" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"moderation_note" text,
	"moderated_by_admin_id" text,
	"moderated_at" timestamp with time zone,
	"verified_purchase" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_reviews_rating_chk" CHECK ("commerce"."product_reviews"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "product_reviews_title_len_chk" CHECK ("commerce"."product_reviews"."title" IS NULL OR length("commerce"."product_reviews"."title") <= 120),
	CONSTRAINT "product_reviews_comment_len_chk" CHECK (length("commerce"."product_reviews"."comment") BETWEEN 10 AND 800),
	CONSTRAINT "product_reviews_status_chk" CHECK ("commerce"."product_reviews"."status" IN ('pending','published','rejected')),
	CONSTRAINT "product_reviews_verified_chk" CHECK ("commerce"."product_reviews"."verified_purchase" = true)
);
--> statement-breakpoint
CREATE TABLE "commerce"."promotion_redemptions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"promotion_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"buyer_phone_e164" text NOT NULL,
	"customer_user_id" text,
	"discount_xof" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promotion_redemptions_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "promotion_redemptions_discount_pos_chk" CHECK ("commerce"."promotion_redemptions"."discount_xof" > 0)
);
--> statement-breakpoint
CREATE TABLE "commerce"."promotions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"discount_type" text NOT NULL,
	"discount_value" integer NOT NULL,
	"min_subtotal_xof" integer DEFAULT 0 NOT NULL,
	"max_discount_xof" integer,
	"usage_limit" integer,
	"usage_count" integer DEFAULT 0 NOT NULL,
	"per_customer_limit" integer DEFAULT 1 NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"created_by_admin_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promotions_code_unique" UNIQUE("code"),
	CONSTRAINT "promotions_discount_type_chk" CHECK ("commerce"."promotions"."discount_type" IN ('percentage_bps','fixed_xof')),
	CONSTRAINT "promotions_discount_value_pos_chk" CHECK ("commerce"."promotions"."discount_value" > 0),
	CONSTRAINT "promotions_percentage_max_chk" CHECK ("commerce"."promotions"."discount_type" <> 'percentage_bps' OR "commerce"."promotions"."discount_value" <= 10000),
	CONSTRAINT "promotions_min_subtotal_nonneg_chk" CHECK ("commerce"."promotions"."min_subtotal_xof" >= 0),
	CONSTRAINT "promotions_max_discount_pos_chk" CHECK ("commerce"."promotions"."max_discount_xof" IS NULL OR "commerce"."promotions"."max_discount_xof" > 0),
	CONSTRAINT "promotions_usage_limit_pos_chk" CHECK ("commerce"."promotions"."usage_limit" IS NULL OR "commerce"."promotions"."usage_limit" > 0),
	CONSTRAINT "promotions_usage_count_nonneg_chk" CHECK ("commerce"."promotions"."usage_count" >= 0),
	CONSTRAINT "promotions_usage_count_lte_limit_chk" CHECK ("commerce"."promotions"."usage_limit" IS NULL OR "commerce"."promotions"."usage_count" <= "commerce"."promotions"."usage_limit"),
	CONSTRAINT "promotions_per_customer_pos_chk" CHECK ("commerce"."promotions"."per_customer_limit" > 0)
);
--> statement-breakpoint
ALTER TABLE "commerce"."product_reviews" ADD CONSTRAINT "product_reviews_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "commerce"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."promotion_redemptions" ADD CONSTRAINT "promotion_redemptions_promotion_id_promotions_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "commerce"."promotions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."promotion_redemptions" ADD CONSTRAINT "promotion_redemptions_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "commerce"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_reviews_order_product_uidx" ON "commerce"."product_reviews" USING btree ("order_id","product_id");--> statement-breakpoint
CREATE INDEX "product_reviews_product_status_idx" ON "commerce"."product_reviews" USING btree ("product_id","status","created_at");--> statement-breakpoint
CREATE INDEX "promotion_redemptions_promo_phone_idx" ON "commerce"."promotion_redemptions" USING btree ("promotion_id","buyer_phone_e164");--> statement-breakpoint
ALTER TABLE "commerce"."commercial_documents" ADD CONSTRAINT "commercial_docs_credit_note_ninea_chk" CHECK ("commerce"."commercial_documents"."type" <> 'credit_note' OR ("commerce"."commercial_documents"."seller_snapshot" ? 'ninea' AND "commerce"."commercial_documents"."seller_snapshot" ->> 'ninea' <> ''));