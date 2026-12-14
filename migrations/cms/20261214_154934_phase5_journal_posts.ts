import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "cms"."enum_journal_posts_category" AS ENUM('ingredients', 'rituels', 'atelier');
  CREATE TYPE "cms"."enum_journal_posts_status" AS ENUM('draft', 'published');
  CREATE TABLE "cms"."journal_posts" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"slug" varchar NOT NULL,
  	"category" "cms"."enum_journal_posts_category" DEFAULT 'ingredients' NOT NULL,
  	"reading_minutes" numeric DEFAULT 3 NOT NULL,
  	"cover_image_id" uuid,
  	"status" "cms"."enum_journal_posts_status" DEFAULT 'draft' NOT NULL,
  	"published_at" timestamp(3) with time zone,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."journal_posts_locales" (
  	"title" varchar NOT NULL,
  	"excerpt" varchar NOT NULL,
  	"body" varchar NOT NULL,
  	"seo_title" varchar,
  	"seo_description" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "cms"."_locales" NOT NULL,
  	"_parent_id" uuid NOT NULL
  );
  
  CREATE TABLE "cms"."journal_posts_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" uuid NOT NULL,
  	"path" varchar NOT NULL,
  	"products_id" uuid
  );
  
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD COLUMN "journal_posts_id" uuid;
  ALTER TABLE "cms"."journal_posts" ADD CONSTRAINT "journal_posts_cover_image_id_media_id_fk" FOREIGN KEY ("cover_image_id") REFERENCES "cms"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "cms"."journal_posts_locales" ADD CONSTRAINT "journal_posts_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."journal_posts"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."journal_posts_rels" ADD CONSTRAINT "journal_posts_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "cms"."journal_posts"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."journal_posts_rels" ADD CONSTRAINT "journal_posts_rels_products_fk" FOREIGN KEY ("products_id") REFERENCES "cms"."products"("id") ON DELETE cascade ON UPDATE no action;
  CREATE UNIQUE INDEX "journal_posts_slug_idx" ON "cms"."journal_posts" USING btree ("slug");
  CREATE INDEX "journal_posts_cover_image_idx" ON "cms"."journal_posts" USING btree ("cover_image_id");
  CREATE INDEX "journal_posts_updated_at_idx" ON "cms"."journal_posts" USING btree ("updated_at");
  CREATE INDEX "journal_posts_created_at_idx" ON "cms"."journal_posts" USING btree ("created_at");
  CREATE UNIQUE INDEX "journal_posts_locales_locale_parent_id_unique" ON "cms"."journal_posts_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "journal_posts_locales_parent_id_idx" ON "cms"."journal_posts_locales" USING btree ("_parent_id");
  CREATE INDEX "journal_posts_rels_order_idx" ON "cms"."journal_posts_rels" USING btree ("order");
  CREATE INDEX "journal_posts_rels_parent_idx" ON "cms"."journal_posts_rels" USING btree ("parent_id");
  CREATE INDEX "journal_posts_rels_path_idx" ON "cms"."journal_posts_rels" USING btree ("path");
  CREATE INDEX "journal_posts_rels_products_id_idx" ON "cms"."journal_posts_rels" USING btree ("products_id");
  ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_journal_posts_fk" FOREIGN KEY ("journal_posts_id") REFERENCES "cms"."journal_posts"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_journal_posts_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("journal_posts_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "cms"."journal_posts" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "cms"."journal_posts_locales" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "cms"."journal_posts_rels" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "cms"."journal_posts" CASCADE;
  DROP TABLE "cms"."journal_posts_locales" CASCADE;
  DROP TABLE "cms"."journal_posts_rels" CASCADE;
  ALTER TABLE "cms"."payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_journal_posts_fk";
  
  DROP INDEX "cms"."payload_locked_documents_rels_journal_posts_id_idx";
  ALTER TABLE "cms"."payload_locked_documents_rels" DROP COLUMN "journal_posts_id";
  DROP TYPE "cms"."enum_journal_posts_category";
  DROP TYPE "cms"."enum_journal_posts_status";`)
}
