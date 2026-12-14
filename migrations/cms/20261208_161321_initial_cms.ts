import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "cms"."_locales" AS ENUM('fr', 'wo');
  CREATE TYPE "cms"."enum_admins_role" AS ENUM('owner', 'manager', 'atelier');
  CREATE TYPE "cms"."enum_products_for_whom" AS ENUM('corps', 'cheveux', 'mains_pieds', 'toute_la_famille');
  CREATE TYPE "cms"."enum_products_needs" AS ENUM('hydratation', 'nutrition', 'peaux_rugueuses', 'imperfections', 'parfum', 'cheveux_secs');
  CREATE TYPE "cms"."enum_products_status" AS ENUM('draft', 'active', 'archived');
  CREATE TYPE "cms"."enum_product_variants_packaging" AS ENUM('pot_plastique', 'bocal_verre', 'autre');
  CREATE TYPE "cms"."enum_product_variants_unit" AS ENUM('g', 'ml');
  CREATE TYPE "cms"."enum_product_variants_status" AS ENUM('active', 'archived');
  CREATE TYPE "cms"."enum_legal_documents_type" AS ENUM('cgv', 'confidentialite', 'mentions_legales', 'livraison_retours');
  CREATE TYPE "cms"."enum_kb_articles_key" AS ENUM('livraison', 'zones', 'paiement', 'retours', 'confirmation', 'horaires', 'contact', 'conservation');
  CREATE TYPE "cms"."enum_kb_articles_status" AS ENUM('draft', 'active');
  CREATE TYPE "cms"."enum_message_templates_channel" AS ENUM('email', 'whatsapp');
  CREATE TYPE "cms"."enum_message_templates_locale" AS ENUM('fr', 'wo');
  CREATE TYPE "cms"."enum_message_templates_approval_status" AS ENUM('not_required', 'pending', 'approved', 'rejected');
  CREATE TYPE "cms"."enum_couriers_type" AS ENUM('internal', 'freelance');
  CREATE TYPE "cms"."enum_delivery_providers_code" AS ENUM('yango', 'other');
  CREATE TYPE "cms"."enum_delivery_providers_mode" AS ENUM('manual', 'api');
  CREATE TYPE "cms"."enum_business_profile_legal_status" AS ENUM('individual_unregistered', 'entreprise_individuelle', 'suarl', 'sarl', 'sas', 'gie');
  CREATE TYPE "cms"."enum_business_profile_tax_regime" AS ENUM('none', 'cgu', 'reel_simplifie', 'reel_normal');
  CREATE TABLE "cms"."admins_sessions" (
  	"_order" integer NOT NULL,
  	"_parent_id" uuid NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"created_at" timestamp(3) with time zone,
  	"expires_at" timestamp(3) with time zone NOT NULL
  );
  
  CREATE TABLE "cms"."admins" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"name" varchar NOT NULL,
  	"phone_e164" varchar,
  	"role" "cms"."enum_admins_role" DEFAULT 'atelier' NOT NULL,
  	"active" boolean DEFAULT true NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"email" varchar NOT NULL,
  	"reset_password_token" varchar,
  	"reset_password_expiration" timestamp(3) with time zone,
  	"salt" varchar,
  	"hash" varchar,
  	"reset_password_requested_at" timestamp(3) with time zone,
  	"login_attempts" numeric DEFAULT 0,
  	"lock_until" timestamp(3) with time zone
  );
  
  CREATE TABLE "cms"."products_for_whom" (
  	"order" integer NOT NULL,
  	"parent_id" uuid NOT NULL,
  	"value" "cms"."enum_products_for_whom",
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL
  );
  
  CREATE TABLE "cms"."products_needs" (
  	"order" integer NOT NULL,
  	"parent_id" uuid NOT NULL,
  	"value" "cms"."enum_products_needs",
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL
  );
  
  CREATE TABLE "cms"."products_benefits" (
  	"_order" integer NOT NULL,
  	"_parent_id" uuid NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar NOT NULL
  );
  
  CREATE TABLE "cms"."products_faq" (
  	"_order" integer NOT NULL,
  	"_parent_id" uuid NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"question" varchar NOT NULL,
  	"answer" varchar NOT NULL
  );
  
  CREATE TABLE "cms"."products" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"code" varchar,
  	"slug" varchar NOT NULL,
  	"status" "cms"."enum_products_status" DEFAULT 'draft' NOT NULL,
  	"composition_complete" boolean DEFAULT false NOT NULL,
  	"is_new" boolean DEFAULT false,
  	"merch_position" numeric DEFAULT 100,
  	"seo_og_image_id" uuid,
  	"made_in" varchar DEFAULT 'Fait à la main à Dakar',
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."products_locales" (
  	"name" varchar NOT NULL,
  	"tagline" varchar,
  	"short_description" varchar,
  	"description" varchar,
  	"usage" varchar,
  	"precautions" varchar,
  	"storage_advice" varchar,
  	"scent" varchar,
  	"texture" varchar,
  	"seo_title" varchar,
  	"seo_description" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"_parent_id" uuid NOT NULL
  );
  
  CREATE TABLE "cms"."products_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" uuid NOT NULL,
  	"path" varchar NOT NULL,
  	"ingredients_id" uuid,
  	"media_id" uuid,
  	"categories_id" uuid,
  	"products_id" uuid
  );
  
  CREATE TABLE "cms"."product_variants" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"product_id" uuid NOT NULL,
  	"sku" varchar NOT NULL,
  	"packaging" "cms"."enum_product_variants_packaging" DEFAULT 'pot_plastique' NOT NULL,
  	"net_quantity" numeric,
  	"unit" "cms"."enum_product_variants_unit" DEFAULT 'g',
  	"price_xof" numeric NOT NULL,
  	"compare_at_price_xof" numeric,
  	"weight_g" numeric,
  	"is_default" boolean DEFAULT false,
  	"position" numeric DEFAULT 0,
  	"status" "cms"."enum_product_variants_status" DEFAULT 'active' NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."product_variants_locales" (
  	"format_label" varchar NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"_parent_id" uuid NOT NULL
  );
  
  CREATE TABLE "cms"."ingredients" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"inci_name" varchar NOT NULL,
  	"local_names" varchar,
  	"origin" varchar,
  	"organic_certified" boolean DEFAULT false NOT NULL,
  	"certificate_id" uuid,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."ingredients_locales" (
  	"common_name" varchar NOT NULL,
  	"role" varchar,
  	"allergen_note" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"_parent_id" uuid NOT NULL
  );
  
  CREATE TABLE "cms"."categories" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"slug" varchar NOT NULL,
  	"position" numeric DEFAULT 0 NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."categories_locales" (
  	"name" varchar NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"_parent_id" uuid NOT NULL
  );
  
  CREATE TABLE "cms"."media" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"_objectkey" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"url" varchar,
  	"thumbnail_u_r_l" varchar,
  	"filename" varchar,
  	"mime_type" varchar,
  	"filesize" numeric,
  	"width" numeric,
  	"height" numeric,
  	"focal_x" numeric,
  	"focal_y" numeric,
  	"sizes_card_sm_url" varchar,
  	"sizes_card_sm_width" numeric,
  	"sizes_card_sm_height" numeric,
  	"sizes_card_sm_mime_type" varchar,
  	"sizes_card_sm_filesize" numeric,
  	"sizes_card_sm_filename" varchar,
  	"sizes_card_md_url" varchar,
  	"sizes_card_md_width" numeric,
  	"sizes_card_md_height" numeric,
  	"sizes_card_md_mime_type" varchar,
  	"sizes_card_md_filesize" numeric,
  	"sizes_card_md_filename" varchar,
  	"sizes_card_lg_url" varchar,
  	"sizes_card_lg_width" numeric,
  	"sizes_card_lg_height" numeric,
  	"sizes_card_lg_mime_type" varchar,
  	"sizes_card_lg_filesize" numeric,
  	"sizes_card_lg_filename" varchar,
  	"sizes_thumb_sm_url" varchar,
  	"sizes_thumb_sm_width" numeric,
  	"sizes_thumb_sm_height" numeric,
  	"sizes_thumb_sm_mime_type" varchar,
  	"sizes_thumb_sm_filesize" numeric,
  	"sizes_thumb_sm_filename" varchar,
  	"sizes_thumb_md_url" varchar,
  	"sizes_thumb_md_width" numeric,
  	"sizes_thumb_md_height" numeric,
  	"sizes_thumb_md_mime_type" varchar,
  	"sizes_thumb_md_filesize" numeric,
  	"sizes_thumb_md_filename" varchar,
  	"sizes_og_url" varchar,
  	"sizes_og_width" numeric,
  	"sizes_og_height" numeric,
  	"sizes_og_mime_type" varchar,
  	"sizes_og_filesize" numeric,
  	"sizes_og_filename" varchar
  );
  
  CREATE TABLE "cms"."media_locales" (
  	"alt" varchar NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"_parent_id" uuid NOT NULL
  );
  
  CREATE TABLE "cms"."pages" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"slug" varchar NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."pages_locales" (
  	"title" varchar NOT NULL,
  	"content" varchar,
  	"seo_title" varchar,
  	"seo_description" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"_parent_id" uuid NOT NULL
  );
  
  CREATE TABLE "cms"."legal_documents" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"type" "cms"."enum_legal_documents_type" NOT NULL,
  	"version" varchar NOT NULL,
  	"published_at" timestamp(3) with time zone,
  	"is_current" boolean DEFAULT false,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."legal_documents_locales" (
  	"content" varchar NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"_parent_id" uuid NOT NULL
  );
  
  CREATE TABLE "cms"."kb_articles" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"key" "cms"."enum_kb_articles_key" NOT NULL,
  	"status" "cms"."enum_kb_articles_status" DEFAULT 'active' NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."kb_articles_locales" (
  	"title" varchar NOT NULL,
  	"body" varchar NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"_parent_id" uuid NOT NULL
  );
  
  CREATE TABLE "cms"."message_templates" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"key" varchar NOT NULL,
  	"channel" "cms"."enum_message_templates_channel" NOT NULL,
  	"locale" "cms"."enum_message_templates_locale" DEFAULT 'fr' NOT NULL,
  	"subject" varchar,
  	"body" varchar NOT NULL,
  	"meta_template_name" varchar,
  	"approval_status" "cms"."enum_message_templates_approval_status" DEFAULT 'not_required' NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."delivery_zones_communes" (
  	"_order" integer NOT NULL,
  	"_parent_id" uuid NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"name" varchar NOT NULL
  );
  
  CREATE TABLE "cms"."delivery_zones" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"code" varchar NOT NULL,
  	"fee_xof" numeric,
  	"free_shipping_threshold_xof" numeric,
  	"eta_min_hours" numeric,
  	"eta_max_hours" numeric,
  	"active" boolean DEFAULT false NOT NULL,
  	"position" numeric DEFAULT 0,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."delivery_zones_locales" (
  	"name" varchar NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"_parent_id" uuid NOT NULL
  );
  
  CREATE TABLE "cms"."couriers" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"name" varchar NOT NULL,
  	"phone_e164" varchar NOT NULL,
  	"type" "cms"."enum_couriers_type" DEFAULT 'internal' NOT NULL,
  	"active" boolean DEFAULT true NOT NULL,
  	"notes" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."delivery_providers" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"code" "cms"."enum_delivery_providers_code" NOT NULL,
  	"name" varchar NOT NULL,
  	"mode" "cms"."enum_delivery_providers_mode" DEFAULT 'manual' NOT NULL,
  	"tracking_url_template" varchar,
  	"active" boolean DEFAULT true NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."payload_kv" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"key" varchar NOT NULL,
  	"data" jsonb NOT NULL
  );
  
  CREATE TABLE "cms"."payload_locked_documents" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"global_slug" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."payload_locked_documents_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" uuid NOT NULL,
  	"path" varchar NOT NULL,
  	"admins_id" uuid,
  	"products_id" uuid,
  	"product_variants_id" uuid,
  	"ingredients_id" uuid,
  	"categories_id" uuid,
  	"media_id" uuid,
  	"pages_id" uuid,
  	"legal_documents_id" uuid,
  	"kb_articles_id" uuid,
  	"message_templates_id" uuid,
  	"delivery_zones_id" uuid,
  	"couriers_id" uuid,
  	"delivery_providers_id" uuid
  );
  
  CREATE TABLE "cms"."payload_preferences" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"key" varchar,
  	"value" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."payload_preferences_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" uuid NOT NULL,
  	"path" varchar NOT NULL,
  	"admins_id" uuid
  );
  
  CREATE TABLE "cms"."payload_migrations" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"name" varchar,
  	"batch" numeric,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."business_profile_phones" (
  	"_order" integer NOT NULL,
  	"_parent_id" uuid NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"phone_e164" varchar NOT NULL
  );
  
  CREATE TABLE "cms"."business_profile" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"legal_status" "cms"."enum_business_profile_legal_status" DEFAULT 'individual_unregistered' NOT NULL,
  	"trade_name" varchar DEFAULT 'Namp''lee' NOT NULL,
  	"legal_name" varchar,
  	"responsible_person_name" varchar DEFAULT 'À confirmer' NOT NULL,
  	"address_line" varchar,
  	"city" varchar DEFAULT 'Dakar' NOT NULL,
  	"country" varchar DEFAULT 'SN' NOT NULL,
  	"contact_email" varchar,
  	"rccm" varchar,
  	"ninea" varchar,
  	"tax_regime" "cms"."enum_business_profile_tax_regime" DEFAULT 'none' NOT NULL,
  	"vat_registered" boolean DEFAULT false,
  	"vat_rate_bps" numeric DEFAULT 1800,
  	"prices_include_tax" boolean DEFAULT true,
  	"cdp_declaration_ref" varchar,
  	"arp_reference" varchar,
  	"hosting_mention" varchar DEFAULT 'Hébergement en cours de configuration (Union européenne).' NOT NULL,
  	"effective_from" timestamp(3) with time zone,
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "cms"."business_profile_locales" (
  	"receipt_footer" varchar,
  	"invoice_footer" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"_parent_id" uuid NOT NULL
  );
  
  CREATE TABLE "cms"."shop_settings_whatsapp_numbers" (
  	"_order" integer NOT NULL,
  	"_parent_id" uuid NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"e164" varchar NOT NULL,
  	"label" varchar NOT NULL,
  	"primary" boolean DEFAULT false
  );
  
  CREATE TABLE "cms"."shop_settings" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"display_name" varchar DEFAULT 'Namp''lee' NOT NULL,
  	"contact_email" varchar,
  	"confirmation_window_hours" numeric DEFAULT 24 NOT NULL,
  	"max_unconfirmed_orders_per_phone" numeric DEFAULT 2 NOT NULL,
  	"reputation_incident_threshold" numeric DEFAULT 2 NOT NULL,
  	"max_qty_per_line" numeric DEFAULT 10 NOT NULL,
  	"max_items_per_order" numeric DEFAULT 20 NOT NULL,
  	"low_stock_default_threshold" numeric DEFAULT 5 NOT NULL,
  	"order_number_prefix" varchar DEFAULT 'NMP' NOT NULL,
  	"pickup_enabled" boolean DEFAULT false,
  	"assistant_enabled" boolean DEFAULT false,
  	"assistant_persona_name" varchar DEFAULT 'Arame',
  	"ai_daily_token_budget" numeric DEFAULT 500000,
  	"back_in_stock_enabled" boolean DEFAULT true,
  	"maintenance_mode" boolean DEFAULT false,
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "cms"."shop_settings_locales" (
  	"opening_hours" varchar DEFAULT 'Lundi–samedi, 8 h–20 h',
  	"announcement_bar" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"_parent_id" uuid NOT NULL
  );
  
  ALTER TABLE "cms"."admins_sessions" ADD CONSTRAINT "admins_sessions_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."admins"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."products_for_whom" ADD CONSTRAINT "products_for_whom_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "cms"."products"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."products_needs" ADD CONSTRAINT "products_needs_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "cms"."products"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."products_benefits" ADD CONSTRAINT "products_benefits_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."products"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."products_faq" ADD CONSTRAINT "products_faq_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."products"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."products" ADD CONSTRAINT "products_seo_og_image_id_media_id_fk" FOREIGN KEY ("seo_og_image_id") REFERENCES "cms"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "cms"."products_locales" ADD CONSTRAINT "products_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."products"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."products_rels" ADD CONSTRAINT "products_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "cms"."products"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."products_rels" ADD CONSTRAINT "products_rels_ingredients_fk" FOREIGN KEY ("ingredients_id") REFERENCES "cms"."ingredients"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."products_rels" ADD CONSTRAINT "products_rels_media_fk" FOREIGN KEY ("media_id") REFERENCES "cms"."media"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."products_rels" ADD CONSTRAINT "products_rels_categories_fk" FOREIGN KEY ("categories_id") REFERENCES "cms"."categories"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."products_rels" ADD CONSTRAINT "products_rels_products_fk" FOREIGN KEY ("products_id") REFERENCES "cms"."products"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."product_variants" ADD CONSTRAINT "product_variants_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "cms"."products"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "cms"."product_variants_locales" ADD CONSTRAINT "product_variants_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."product_variants"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."ingredients" ADD CONSTRAINT "ingredients_certificate_id_media_id_fk" FOREIGN KEY ("certificate_id") REFERENCES "cms"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "cms"."ingredients_locales" ADD CONSTRAINT "ingredients_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."ingredients"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."categories_locales" ADD CONSTRAINT "categories_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."categories"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."media_locales" ADD CONSTRAINT "media_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."media"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."pages_locales" ADD CONSTRAINT "pages_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."legal_documents_locales" ADD CONSTRAINT "legal_documents_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."legal_documents"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."kb_articles_locales" ADD CONSTRAINT "kb_articles_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."kb_articles"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."delivery_zones_communes" ADD CONSTRAINT "delivery_zones_communes_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."delivery_zones"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."delivery_zones_locales" ADD CONSTRAINT "delivery_zones_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."delivery_zones"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "cms"."payload_locked_documents"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_admins_fk" FOREIGN KEY ("admins_id") REFERENCES "cms"."admins"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_products_fk" FOREIGN KEY ("products_id") REFERENCES "cms"."products"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_product_variants_fk" FOREIGN KEY ("product_variants_id") REFERENCES "cms"."product_variants"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_ingredients_fk" FOREIGN KEY ("ingredients_id") REFERENCES "cms"."ingredients"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_categories_fk" FOREIGN KEY ("categories_id") REFERENCES "cms"."categories"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_media_fk" FOREIGN KEY ("media_id") REFERENCES "cms"."media"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_pages_fk" FOREIGN KEY ("pages_id") REFERENCES "cms"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_legal_documents_fk" FOREIGN KEY ("legal_documents_id") REFERENCES "cms"."legal_documents"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_kb_articles_fk" FOREIGN KEY ("kb_articles_id") REFERENCES "cms"."kb_articles"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_message_templates_fk" FOREIGN KEY ("message_templates_id") REFERENCES "cms"."message_templates"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_delivery_zones_fk" FOREIGN KEY ("delivery_zones_id") REFERENCES "cms"."delivery_zones"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_couriers_fk" FOREIGN KEY ("couriers_id") REFERENCES "cms"."couriers"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_delivery_providers_fk" FOREIGN KEY ("delivery_providers_id") REFERENCES "cms"."delivery_providers"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "cms"."payload_preferences"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_admins_fk" FOREIGN KEY ("admins_id") REFERENCES "cms"."admins"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."business_profile_phones" ADD CONSTRAINT "business_profile_phones_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."business_profile"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."business_profile_locales" ADD CONSTRAINT "business_profile_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."business_profile"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."shop_settings_whatsapp_numbers" ADD CONSTRAINT "shop_settings_whatsapp_numbers_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."shop_settings"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."shop_settings_locales" ADD CONSTRAINT "shop_settings_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."shop_settings"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "admins_sessions_order_idx" ON "cms"."admins_sessions" USING btree ("_order");
  CREATE INDEX "admins_sessions_parent_id_idx" ON "cms"."admins_sessions" USING btree ("_parent_id");
  CREATE INDEX "admins_updated_at_idx" ON "cms"."admins" USING btree ("updated_at");
  CREATE INDEX "admins_created_at_idx" ON "cms"."admins" USING btree ("created_at");
  CREATE UNIQUE INDEX "admins_email_idx" ON "cms"."admins" USING btree ("email");
  CREATE INDEX "products_for_whom_order_idx" ON "cms"."products_for_whom" USING btree ("order");
  CREATE INDEX "products_for_whom_parent_idx" ON "cms"."products_for_whom" USING btree ("parent_id");
  CREATE INDEX "products_needs_order_idx" ON "cms"."products_needs" USING btree ("order");
  CREATE INDEX "products_needs_parent_idx" ON "cms"."products_needs" USING btree ("parent_id");
  CREATE INDEX "products_benefits_order_idx" ON "cms"."products_benefits" USING btree ("_order");
  CREATE INDEX "products_benefits_parent_id_idx" ON "cms"."products_benefits" USING btree ("_parent_id");
  CREATE INDEX "products_benefits_locale_idx" ON "cms"."products_benefits" USING btree ("_locale");
  CREATE INDEX "products_faq_order_idx" ON "cms"."products_faq" USING btree ("_order");
  CREATE INDEX "products_faq_parent_id_idx" ON "cms"."products_faq" USING btree ("_parent_id");
  CREATE INDEX "products_faq_locale_idx" ON "cms"."products_faq" USING btree ("_locale");
  CREATE UNIQUE INDEX "products_code_idx" ON "cms"."products" USING btree ("code");
  CREATE UNIQUE INDEX "products_slug_idx" ON "cms"."products" USING btree ("slug");
  CREATE INDEX "products_seo_seo_og_image_idx" ON "cms"."products" USING btree ("seo_og_image_id");
  CREATE INDEX "products_updated_at_idx" ON "cms"."products" USING btree ("updated_at");
  CREATE INDEX "products_created_at_idx" ON "cms"."products" USING btree ("created_at");
  CREATE UNIQUE INDEX "products_locales_locale_parent_id_unique" ON "cms"."products_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "products_locales_parent_id_idx" ON "cms"."products_locales" USING btree ("_parent_id");
  CREATE INDEX "products_rels_order_idx" ON "cms"."products_rels" USING btree ("order");
  CREATE INDEX "products_rels_parent_idx" ON "cms"."products_rels" USING btree ("parent_id");
  CREATE INDEX "products_rels_path_idx" ON "cms"."products_rels" USING btree ("path");
  CREATE INDEX "products_rels_ingredients_id_idx" ON "cms"."products_rels" USING btree ("ingredients_id");
  CREATE INDEX "products_rels_media_id_idx" ON "cms"."products_rels" USING btree ("media_id");
  CREATE INDEX "products_rels_categories_id_idx" ON "cms"."products_rels" USING btree ("categories_id");
  CREATE INDEX "products_rels_products_id_idx" ON "cms"."products_rels" USING btree ("products_id");
  CREATE INDEX "product_variants_product_idx" ON "cms"."product_variants" USING btree ("product_id");
  CREATE UNIQUE INDEX "product_variants_sku_idx" ON "cms"."product_variants" USING btree ("sku");
  CREATE INDEX "product_variants_updated_at_idx" ON "cms"."product_variants" USING btree ("updated_at");
  CREATE INDEX "product_variants_created_at_idx" ON "cms"."product_variants" USING btree ("created_at");
  CREATE UNIQUE INDEX "product_variants_locales_locale_parent_id_unique" ON "cms"."product_variants_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "product_variants_locales_parent_id_idx" ON "cms"."product_variants_locales" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "ingredients_inci_name_idx" ON "cms"."ingredients" USING btree ("inci_name");
  CREATE INDEX "ingredients_certificate_idx" ON "cms"."ingredients" USING btree ("certificate_id");
  CREATE INDEX "ingredients_updated_at_idx" ON "cms"."ingredients" USING btree ("updated_at");
  CREATE INDEX "ingredients_created_at_idx" ON "cms"."ingredients" USING btree ("created_at");
  CREATE UNIQUE INDEX "ingredients_locales_locale_parent_id_unique" ON "cms"."ingredients_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "ingredients_locales_parent_id_idx" ON "cms"."ingredients_locales" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "categories_slug_idx" ON "cms"."categories" USING btree ("slug");
  CREATE INDEX "categories_updated_at_idx" ON "cms"."categories" USING btree ("updated_at");
  CREATE INDEX "categories_created_at_idx" ON "cms"."categories" USING btree ("created_at");
  CREATE UNIQUE INDEX "categories_locales_locale_parent_id_unique" ON "cms"."categories_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "categories_locales_parent_id_idx" ON "cms"."categories_locales" USING btree ("_parent_id");
  CREATE INDEX "media_updated_at_idx" ON "cms"."media" USING btree ("updated_at");
  CREATE INDEX "media_created_at_idx" ON "cms"."media" USING btree ("created_at");
  CREATE UNIQUE INDEX "media_filename_idx" ON "cms"."media" USING btree ("filename");
  CREATE INDEX "media_sizes_card_sm_sizes_card_sm_filename_idx" ON "cms"."media" USING btree ("sizes_card_sm_filename");
  CREATE INDEX "media_sizes_card_md_sizes_card_md_filename_idx" ON "cms"."media" USING btree ("sizes_card_md_filename");
  CREATE INDEX "media_sizes_card_lg_sizes_card_lg_filename_idx" ON "cms"."media" USING btree ("sizes_card_lg_filename");
  CREATE INDEX "media_sizes_thumb_sm_sizes_thumb_sm_filename_idx" ON "cms"."media" USING btree ("sizes_thumb_sm_filename");
  CREATE INDEX "media_sizes_thumb_md_sizes_thumb_md_filename_idx" ON "cms"."media" USING btree ("sizes_thumb_md_filename");
  CREATE INDEX "media_sizes_og_sizes_og_filename_idx" ON "cms"."media" USING btree ("sizes_og_filename");
  CREATE UNIQUE INDEX "media_locales_locale_parent_id_unique" ON "cms"."media_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "media_locales_parent_id_idx" ON "cms"."media_locales" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "pages_slug_idx" ON "cms"."pages" USING btree ("slug");
  CREATE INDEX "pages_updated_at_idx" ON "cms"."pages" USING btree ("updated_at");
  CREATE INDEX "pages_created_at_idx" ON "cms"."pages" USING btree ("created_at");
  CREATE UNIQUE INDEX "pages_locales_locale_parent_id_unique" ON "cms"."pages_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "pages_locales_parent_id_idx" ON "cms"."pages_locales" USING btree ("_parent_id");
  CREATE INDEX "legal_documents_updated_at_idx" ON "cms"."legal_documents" USING btree ("updated_at");
  CREATE INDEX "legal_documents_created_at_idx" ON "cms"."legal_documents" USING btree ("created_at");
  CREATE UNIQUE INDEX "legal_documents_locales_locale_parent_id_unique" ON "cms"."legal_documents_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "legal_documents_locales_parent_id_idx" ON "cms"."legal_documents_locales" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "kb_articles_key_idx" ON "cms"."kb_articles" USING btree ("key");
  CREATE INDEX "kb_articles_updated_at_idx" ON "cms"."kb_articles" USING btree ("updated_at");
  CREATE INDEX "kb_articles_created_at_idx" ON "cms"."kb_articles" USING btree ("created_at");
  CREATE UNIQUE INDEX "kb_articles_locales_locale_parent_id_unique" ON "cms"."kb_articles_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "kb_articles_locales_parent_id_idx" ON "cms"."kb_articles_locales" USING btree ("_parent_id");
  CREATE INDEX "message_templates_updated_at_idx" ON "cms"."message_templates" USING btree ("updated_at");
  CREATE INDEX "message_templates_created_at_idx" ON "cms"."message_templates" USING btree ("created_at");
  CREATE INDEX "delivery_zones_communes_order_idx" ON "cms"."delivery_zones_communes" USING btree ("_order");
  CREATE INDEX "delivery_zones_communes_parent_id_idx" ON "cms"."delivery_zones_communes" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "delivery_zones_code_idx" ON "cms"."delivery_zones" USING btree ("code");
  CREATE INDEX "delivery_zones_updated_at_idx" ON "cms"."delivery_zones" USING btree ("updated_at");
  CREATE INDEX "delivery_zones_created_at_idx" ON "cms"."delivery_zones" USING btree ("created_at");
  CREATE UNIQUE INDEX "delivery_zones_locales_locale_parent_id_unique" ON "cms"."delivery_zones_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "delivery_zones_locales_parent_id_idx" ON "cms"."delivery_zones_locales" USING btree ("_parent_id");
  CREATE INDEX "couriers_updated_at_idx" ON "cms"."couriers" USING btree ("updated_at");
  CREATE INDEX "couriers_created_at_idx" ON "cms"."couriers" USING btree ("created_at");
  CREATE UNIQUE INDEX "delivery_providers_code_idx" ON "cms"."delivery_providers" USING btree ("code");
  CREATE INDEX "delivery_providers_updated_at_idx" ON "cms"."delivery_providers" USING btree ("updated_at");
  CREATE INDEX "delivery_providers_created_at_idx" ON "cms"."delivery_providers" USING btree ("created_at");
  CREATE UNIQUE INDEX "payload_kv_key_idx" ON "cms"."payload_kv" USING btree ("key");
  CREATE INDEX "payload_locked_documents_global_slug_idx" ON "cms"."payload_locked_documents" USING btree ("global_slug");
  CREATE INDEX "payload_locked_documents_updated_at_idx" ON "cms"."payload_locked_documents" USING btree ("updated_at");
  CREATE INDEX "payload_locked_documents_created_at_idx" ON "cms"."payload_locked_documents" USING btree ("created_at");
  CREATE INDEX "payload_locked_documents_rels_order_idx" ON "cms"."payload_locked_documents_rels" USING btree ("order");
  CREATE INDEX "payload_locked_documents_rels_parent_idx" ON "cms"."payload_locked_documents_rels" USING btree ("parent_id");
  CREATE INDEX "payload_locked_documents_rels_path_idx" ON "cms"."payload_locked_documents_rels" USING btree ("path");
  CREATE INDEX "payload_locked_documents_rels_admins_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("admins_id");
  CREATE INDEX "payload_locked_documents_rels_products_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("products_id");
  CREATE INDEX "payload_locked_documents_rels_product_variants_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("product_variants_id");
  CREATE INDEX "payload_locked_documents_rels_ingredients_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("ingredients_id");
  CREATE INDEX "payload_locked_documents_rels_categories_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("categories_id");
  CREATE INDEX "payload_locked_documents_rels_media_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("media_id");
  CREATE INDEX "payload_locked_documents_rels_pages_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("pages_id");
  CREATE INDEX "payload_locked_documents_rels_legal_documents_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("legal_documents_id");
  CREATE INDEX "payload_locked_documents_rels_kb_articles_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("kb_articles_id");
  CREATE INDEX "payload_locked_documents_rels_message_templates_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("message_templates_id");
  CREATE INDEX "payload_locked_documents_rels_delivery_zones_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("delivery_zones_id");
  CREATE INDEX "payload_locked_documents_rels_couriers_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("couriers_id");
  CREATE INDEX "payload_locked_documents_rels_delivery_providers_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("delivery_providers_id");
  CREATE INDEX "payload_preferences_key_idx" ON "cms"."payload_preferences" USING btree ("key");
  CREATE INDEX "payload_preferences_updated_at_idx" ON "cms"."payload_preferences" USING btree ("updated_at");
  CREATE INDEX "payload_preferences_created_at_idx" ON "cms"."payload_preferences" USING btree ("created_at");
  CREATE INDEX "payload_preferences_rels_order_idx" ON "cms"."payload_preferences_rels" USING btree ("order");
  CREATE INDEX "payload_preferences_rels_parent_idx" ON "cms"."payload_preferences_rels" USING btree ("parent_id");
  CREATE INDEX "payload_preferences_rels_path_idx" ON "cms"."payload_preferences_rels" USING btree ("path");
  CREATE INDEX "payload_preferences_rels_admins_id_idx" ON "cms"."payload_preferences_rels" USING btree ("admins_id");
  CREATE INDEX "payload_migrations_updated_at_idx" ON "cms"."payload_migrations" USING btree ("updated_at");
  CREATE INDEX "payload_migrations_created_at_idx" ON "cms"."payload_migrations" USING btree ("created_at");
  CREATE INDEX "business_profile_phones_order_idx" ON "cms"."business_profile_phones" USING btree ("_order");
  CREATE INDEX "business_profile_phones_parent_id_idx" ON "cms"."business_profile_phones" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "business_profile_locales_locale_parent_id_unique" ON "cms"."business_profile_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "business_profile_locales_parent_id_idx" ON "cms"."business_profile_locales" USING btree ("_parent_id");
  CREATE INDEX "shop_settings_whatsapp_numbers_order_idx" ON "cms"."shop_settings_whatsapp_numbers" USING btree ("_order");
  CREATE INDEX "shop_settings_whatsapp_numbers_parent_id_idx" ON "cms"."shop_settings_whatsapp_numbers" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "shop_settings_locales_locale_parent_id_unique" ON "cms"."shop_settings_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "shop_settings_locales_parent_id_idx" ON "cms"."shop_settings_locales" USING btree ("_parent_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "cms"."admins_sessions" CASCADE;
  DROP TABLE "cms"."admins" CASCADE;
  DROP TABLE "cms"."products_for_whom" CASCADE;
  DROP TABLE "cms"."products_needs" CASCADE;
  DROP TABLE "cms"."products_benefits" CASCADE;
  DROP TABLE "cms"."products_faq" CASCADE;
  DROP TABLE "cms"."products" CASCADE;
  DROP TABLE "cms"."products_locales" CASCADE;
  DROP TABLE "cms"."products_rels" CASCADE;
  DROP TABLE "cms"."product_variants" CASCADE;
  DROP TABLE "cms"."product_variants_locales" CASCADE;
  DROP TABLE "cms"."ingredients" CASCADE;
  DROP TABLE "cms"."ingredients_locales" CASCADE;
  DROP TABLE "cms"."categories" CASCADE;
  DROP TABLE "cms"."categories_locales" CASCADE;
  DROP TABLE "cms"."media" CASCADE;
  DROP TABLE "cms"."media_locales" CASCADE;
  DROP TABLE "cms"."pages" CASCADE;
  DROP TABLE "cms"."pages_locales" CASCADE;
  DROP TABLE "cms"."legal_documents" CASCADE;
  DROP TABLE "cms"."legal_documents_locales" CASCADE;
  DROP TABLE "cms"."kb_articles" CASCADE;
  DROP TABLE "cms"."kb_articles_locales" CASCADE;
  DROP TABLE "cms"."message_templates" CASCADE;
  DROP TABLE "cms"."delivery_zones_communes" CASCADE;
  DROP TABLE "cms"."delivery_zones" CASCADE;
  DROP TABLE "cms"."delivery_zones_locales" CASCADE;
  DROP TABLE "cms"."couriers" CASCADE;
  DROP TABLE "cms"."delivery_providers" CASCADE;
  DROP TABLE "cms"."payload_kv" CASCADE;
  DROP TABLE "cms"."payload_locked_documents" CASCADE;
  DROP TABLE "cms"."payload_locked_documents_rels" CASCADE;
  DROP TABLE "cms"."payload_preferences" CASCADE;
  DROP TABLE "cms"."payload_preferences_rels" CASCADE;
  DROP TABLE "cms"."payload_migrations" CASCADE;
  DROP TABLE "cms"."business_profile_phones" CASCADE;
  DROP TABLE "cms"."business_profile" CASCADE;
  DROP TABLE "cms"."business_profile_locales" CASCADE;
  DROP TABLE "cms"."shop_settings_whatsapp_numbers" CASCADE;
  DROP TABLE "cms"."shop_settings" CASCADE;
  DROP TABLE "cms"."shop_settings_locales" CASCADE;
  DROP TYPE "cms"."_locales";
  DROP TYPE "cms"."enum_admins_role";
  DROP TYPE "cms"."enum_products_for_whom";
  DROP TYPE "cms"."enum_products_needs";
  DROP TYPE "cms"."enum_products_status";
  DROP TYPE "cms"."enum_product_variants_packaging";
  DROP TYPE "cms"."enum_product_variants_unit";
  DROP TYPE "cms"."enum_product_variants_status";
  DROP TYPE "cms"."enum_legal_documents_type";
  DROP TYPE "cms"."enum_kb_articles_key";
  DROP TYPE "cms"."enum_kb_articles_status";
  DROP TYPE "cms"."enum_message_templates_channel";
  DROP TYPE "cms"."enum_message_templates_locale";
  DROP TYPE "cms"."enum_message_templates_approval_status";
  DROP TYPE "cms"."enum_couriers_type";
  DROP TYPE "cms"."enum_delivery_providers_code";
  DROP TYPE "cms"."enum_delivery_providers_mode";
  DROP TYPE "cms"."enum_business_profile_legal_status";
  DROP TYPE "cms"."enum_business_profile_tax_regime";`)
}
