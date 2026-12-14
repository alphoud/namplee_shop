CREATE SCHEMA IF NOT EXISTS "auth";
--> statement-breakpoint
CREATE SCHEMA IF NOT EXISTS "commerce";
--> statement-breakpoint
CREATE TABLE "auth"."account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth"."session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "auth"."user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"phone_number" text NOT NULL,
	"phone_number_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email"),
	CONSTRAINT "user_phone_number_unique" UNIQUE("phone_number")
);
--> statement-breakpoint
CREATE TABLE "auth"."verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commerce"."cart_items" (
	"cart_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"added_via" text DEFAULT 'ui' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cart_items_cart_id_variant_id_pk" PRIMARY KEY("cart_id","variant_id"),
	CONSTRAINT "cart_items_qty_chk" CHECK ("commerce"."cart_items"."quantity" BETWEEN 1 AND 100),
	CONSTRAINT "cart_items_added_via_chk" CHECK ("commerce"."cart_items"."added_via" IN ('ui','assistant'))
);
--> statement-breakpoint
CREATE TABLE "commerce"."carts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" text,
	"customer_user_id" text,
	"locale" text DEFAULT 'fr' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"converted_order_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "carts_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "carts_status_chk" CHECK ("commerce"."carts"."status" IN ('active','converted','abandoned')),
	CONSTRAINT "carts_owner_chk" CHECK ("commerce"."carts"."token_hash" IS NOT NULL OR "commerce"."carts"."customer_user_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "commerce"."contact_reputation" (
	"phone_e164" text PRIMARY KEY NOT NULL,
	"orders_count" integer DEFAULT 0 NOT NULL,
	"delivered_count" integer DEFAULT 0 NOT NULL,
	"unconfirmed_expired_count" integer DEFAULT 0 NOT NULL,
	"failed_delivery_count" integer DEFAULT 0 NOT NULL,
	"require_prepayment" boolean DEFAULT false NOT NULL,
	"blocked" boolean DEFAULT false NOT NULL,
	"blocked_reason" text,
	"override_by_admin_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commerce"."document_sequences" (
	"doc_type" text NOT NULL,
	"year" integer NOT NULL,
	"last_value" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "document_sequences_doc_type_year_pk" PRIMARY KEY("doc_type","year"),
	CONSTRAINT "doc_seq_type_chk" CHECK ("commerce"."document_sequences"."doc_type" IN ('order','receipt','invoice','credit_note'))
);
--> statement-breakpoint
CREATE TABLE "commerce"."order_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"type" text NOT NULL,
	"from_status" text,
	"to_status" text,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_events_type_chk" CHECK ("commerce"."order_events"."type" IN ('status_changed','buyer_confirmed','recipient_confirmed','contact_attempt','payment_recorded','shipment_updated','notification_sent','note_added','risk_flagged')),
	CONSTRAINT "order_events_actor_type_chk" CHECK ("commerce"."order_events"."actor_type" IN ('admin','customer','system'))
);
--> statement-breakpoint
CREATE TABLE "commerce"."order_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"product_name" text NOT NULL,
	"format_label" text NOT NULL,
	"unit_price_xof" integer NOT NULL,
	"quantity" integer NOT NULL,
	"line_total_xof" integer NOT NULL,
	CONSTRAINT "order_items_order_variant_uq" UNIQUE("order_id","variant_id"),
	CONSTRAINT "order_items_unit_price_chk" CHECK ("commerce"."order_items"."unit_price_xof" > 0),
	CONSTRAINT "order_items_qty_chk" CHECK ("commerce"."order_items"."quantity" BETWEEN 1 AND 100),
	CONSTRAINT "order_items_line_total_chk" CHECK ("commerce"."order_items"."line_total_xof" = "commerce"."order_items"."unit_price_xof" * "commerce"."order_items"."quantity")
);
--> statement-breakpoint
CREATE TABLE "commerce"."orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_number" text NOT NULL,
	"channel" text NOT NULL,
	"customer_user_id" text,
	"locale" text DEFAULT 'fr' NOT NULL,
	"status" text NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"buyer_name" text NOT NULL,
	"buyer_phone_e164" text NOT NULL,
	"buyer_email" text,
	"buyer_country_code" char(2) NOT NULL,
	"buyer_whatsapp" boolean DEFAULT true NOT NULL,
	"is_for_someone_else" boolean NOT NULL,
	"is_surprise" boolean DEFAULT false NOT NULL,
	"recipient_name" text NOT NULL,
	"recipient_phone_e164" text NOT NULL,
	"recipient_alt_phone_e164" text,
	"delivery_zone_id" text NOT NULL,
	"delivery_zone_name" text NOT NULL,
	"delivery_commune" text NOT NULL,
	"delivery_neighborhood" text NOT NULL,
	"delivery_landmark" text NOT NULL,
	"delivery_address_line" text,
	"delivery_lat" numeric(9, 6),
	"delivery_lng" numeric(9, 6),
	"delivery_instructions" text,
	"preferred_delivery_slot" text DEFAULT 'anytime' NOT NULL,
	"gift_message" text,
	"hide_prices_on_slip" boolean DEFAULT false NOT NULL,
	"buyer_confirmed_at" timestamp with time zone,
	"buyer_confirmation_method" text,
	"recipient_confirmed_at" timestamp with time zone,
	"recipient_confirmation_method" text,
	"confirmation_expires_at" timestamp with time zone NOT NULL,
	"confirmation_token_hash" text,
	"confirmation_code_hash" text,
	"payer" text NOT NULL,
	"payment_method" text NOT NULL,
	"payment_timing" text NOT NULL,
	"payment_status" text DEFAULT 'unpaid' NOT NULL,
	"currency" char(3) DEFAULT 'XOF' NOT NULL,
	"subtotal_xof" integer NOT NULL,
	"discount_xof" integer DEFAULT 0 NOT NULL,
	"shipping_fee_xof" integer NOT NULL,
	"tax_included_xof" integer DEFAULT 0 NOT NULL,
	"total_xof" integer NOT NULL,
	"pricing_snapshot" jsonb NOT NULL,
	"terms_version" text NOT NULL,
	"privacy_version" text NOT NULL,
	"accepted_terms_at" timestamp with time zone NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"request_fingerprint" text NOT NULL,
	"client_ip_hash" text,
	"risk_flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"cancel_reason" text,
	"cancel_note" text,
	"internal_notes" text,
	"placed_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"dispatched_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_order_number_unique" UNIQUE("order_number"),
	CONSTRAINT "orders_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "orders_channel_chk" CHECK ("commerce"."orders"."channel" IN ('web','assistant','whatsapp','phone','admin')),
	CONSTRAINT "orders_status_chk" CHECK ("commerce"."orders"."status" IN ('pending_confirmation','confirmed','preparing','ready_for_dispatch','out_for_delivery','delivered','delivery_failed','cancelled','returned')),
	CONSTRAINT "orders_recipient_phone_sn_chk" CHECK ("commerce"."orders"."recipient_phone_e164" LIKE '+221%'),
	CONSTRAINT "orders_delivery_instructions_len_chk" CHECK ("commerce"."orders"."delivery_instructions" IS NULL OR length("commerce"."orders"."delivery_instructions") <= 500),
	CONSTRAINT "orders_slot_chk" CHECK ("commerce"."orders"."preferred_delivery_slot" IN ('morning','afternoon','evening','anytime')),
	CONSTRAINT "orders_gift_message_len_chk" CHECK ("commerce"."orders"."gift_message" IS NULL OR length("commerce"."orders"."gift_message") <= 280),
	CONSTRAINT "orders_buyer_conf_method_chk" CHECK ("commerce"."orders"."buyer_confirmation_method" IS NULL OR "commerce"."orders"."buyer_confirmation_method" IN ('link','whatsapp','phone_call','in_person','admin_created')),
	CONSTRAINT "orders_recipient_conf_method_chk" CHECK ("commerce"."orders"."recipient_confirmation_method" IS NULL OR "commerce"."orders"."recipient_confirmation_method" IN ('phone_call','whatsapp','same_as_buyer')),
	CONSTRAINT "orders_payer_chk" CHECK ("commerce"."orders"."payer" IN ('buyer','recipient')),
	CONSTRAINT "orders_payment_method_chk" CHECK ("commerce"."orders"."payment_method" IN ('cash_on_delivery','mobile_money_manual','bank_transfer_manual','wave','orange_money','card_aggregator')),
	CONSTRAINT "orders_payment_timing_chk" CHECK ("commerce"."orders"."payment_timing" IN ('on_delivery','before_dispatch')),
	CONSTRAINT "orders_payment_status_chk" CHECK ("commerce"."orders"."payment_status" IN ('unpaid','pending_verification','paid','partially_refunded','refunded','voided')),
	CONSTRAINT "orders_payer_timing_chk" CHECK ("commerce"."orders"."payer" = 'buyer' OR "commerce"."orders"."payment_timing" = 'on_delivery'),
	CONSTRAINT "orders_currency_chk" CHECK ("commerce"."orders"."currency" = 'XOF'),
	CONSTRAINT "orders_subtotal_chk" CHECK ("commerce"."orders"."subtotal_xof" >= 0),
	CONSTRAINT "orders_discount_chk" CHECK ("commerce"."orders"."discount_xof" >= 0),
	CONSTRAINT "orders_shipping_fee_chk" CHECK ("commerce"."orders"."shipping_fee_xof" >= 0),
	CONSTRAINT "orders_tax_included_chk" CHECK ("commerce"."orders"."tax_included_xof" >= 0),
	CONSTRAINT "orders_total_formula_chk" CHECK ("commerce"."orders"."total_xof" = "commerce"."orders"."subtotal_xof" - "commerce"."orders"."discount_xof" + "commerce"."orders"."shipping_fee_xof"),
	CONSTRAINT "orders_cancel_reason_chk" CHECK ("commerce"."orders"."cancel_reason" IS NULL OR "commerce"."orders"."cancel_reason" IN ('buyer_request','unconfirmed_timeout','unreachable','out_of_stock','fraud_suspected','admin_other')),
	CONSTRAINT "orders_guard_buyer_confirmed_chk" CHECK ("commerce"."orders"."status" IN ('pending_confirmation','cancelled') OR "commerce"."orders"."buyer_confirmed_at" IS NOT NULL),
	CONSTRAINT "orders_guard_recipient_confirmed_chk" CHECK ("commerce"."orders"."status" NOT IN ('out_for_delivery','delivered') OR "commerce"."orders"."recipient_confirmed_at" IS NOT NULL),
	CONSTRAINT "orders_guard_prepaid_chk" CHECK (NOT ("commerce"."orders"."payment_timing" = 'before_dispatch' AND "commerce"."orders"."status" IN ('out_for_delivery','delivered') AND "commerce"."orders"."payment_status" <> 'paid')),
	CONSTRAINT "orders_guard_delivered_paid_chk" CHECK ("commerce"."orders"."status" <> 'delivered' OR "commerce"."orders"."payment_status" IN ('paid','partially_refunded','refunded')),
	CONSTRAINT "orders_guard_cancelled_reason_chk" CHECK ("commerce"."orders"."status" <> 'cancelled' OR "commerce"."orders"."cancel_reason" IS NOT NULL),
	CONSTRAINT "orders_guard_self_recipient_method_chk" CHECK ("commerce"."orders"."is_for_someone_else" OR "commerce"."orders"."recipient_confirmation_method" IS NULL OR "commerce"."orders"."recipient_confirmation_method" = 'same_as_buyer')
);
--> statement-breakpoint
CREATE TABLE "commerce"."payment_webhook_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"provider_event_id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"signature_valid" boolean NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"processed_at" timestamp with time zone,
	"processing_error" text,
	CONSTRAINT "payment_webhook_events_provider_event_uq" UNIQUE("provider","provider_event_id")
);
--> statement-breakpoint
CREATE TABLE "commerce"."payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"method" text NOT NULL,
	"direction" text DEFAULT 'payment' NOT NULL,
	"amount_xof" integer NOT NULL,
	"currency" char(3) DEFAULT 'XOF' NOT NULL,
	"status" text NOT NULL,
	"payer_name" text,
	"payer_phone_e164" text,
	"manual_reference" text,
	"proof_media_key" text,
	"recorded_by_admin_id" text,
	"shipment_id" uuid,
	"provider_reference" text,
	"provider_checkout_url" text,
	"provider_payload" jsonb,
	"idempotency_key" uuid NOT NULL,
	"succeeded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "payments_provider_chk" CHECK ("commerce"."payments"."provider" IN ('manual','wave','orange_money','paydunya','cinetpay')),
	CONSTRAINT "payments_method_chk" CHECK ("commerce"."payments"."method" IN ('cash','wave_transfer','orange_money_transfer','bank_transfer','other','wave_checkout','orange_money_api','card')),
	CONSTRAINT "payments_direction_chk" CHECK ("commerce"."payments"."direction" IN ('payment','refund')),
	CONSTRAINT "payments_amount_chk" CHECK ("commerce"."payments"."amount_xof" > 0),
	CONSTRAINT "payments_status_chk" CHECK ("commerce"."payments"."status" IN ('pending','succeeded','failed','cancelled')),
	CONSTRAINT "payments_manual_admin_chk" CHECK ("commerce"."payments"."provider" <> 'manual' OR "commerce"."payments"."recorded_by_admin_id" IS NOT NULL),
	CONSTRAINT "payments_succeeded_at_chk" CHECK ("commerce"."payments"."status" <> 'succeeded' OR "commerce"."payments"."succeeded_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "commerce"."shipments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"attempt_no" smallint DEFAULT 1 NOT NULL,
	"method" text NOT NULL,
	"courier_id" text,
	"courier_name" text,
	"courier_phone_e164" text,
	"provider_code" text,
	"provider_reference" text,
	"provider_tracking_url" text,
	"status" text NOT NULL,
	"failure_reason" text,
	"cost_xof" integer,
	"cash_to_collect_xof" integer DEFAULT 0 NOT NULL,
	"cash_collected_xof" integer,
	"cash_collected_at" timestamp with time zone,
	"cash_remitted_at" timestamp with time zone,
	"cash_remitted_to_admin_id" text,
	"assigned_at" timestamp with time zone,
	"picked_up_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"proof_note" text,
	"proof_media_key" text,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shipments_order_attempt_uq" UNIQUE("order_id","attempt_no"),
	CONSTRAINT "shipments_method_chk" CHECK ("commerce"."shipments"."method" IN ('internal_courier','external_provider','pickup')),
	CONSTRAINT "shipments_status_chk" CHECK ("commerce"."shipments"."status" IN ('pending_assignment','assigned','picked_up','delivered','failed','cancelled')),
	CONSTRAINT "shipments_failure_reason_chk" CHECK ("commerce"."shipments"."failure_reason" IS NULL OR "commerce"."shipments"."failure_reason" IN ('recipient_unreachable','address_not_found','refused','recipient_absent','rescheduled','other')),
	CONSTRAINT "shipments_cost_chk" CHECK ("commerce"."shipments"."cost_xof" IS NULL OR "commerce"."shipments"."cost_xof" >= 0),
	CONSTRAINT "shipments_cash_to_collect_chk" CHECK ("commerce"."shipments"."cash_to_collect_xof" >= 0),
	CONSTRAINT "shipments_cash_collected_chk" CHECK ("commerce"."shipments"."cash_collected_xof" IS NULL OR "commerce"."shipments"."cash_collected_xof" >= 0),
	CONSTRAINT "shipments_internal_courier_chk" CHECK ("commerce"."shipments"."method" <> 'internal_courier' OR "commerce"."shipments"."status" = 'pending_assignment' OR "commerce"."shipments"."courier_id" IS NOT NULL),
	CONSTRAINT "shipments_external_provider_chk" CHECK ("commerce"."shipments"."method" <> 'external_provider' OR "commerce"."shipments"."status" = 'pending_assignment' OR "commerce"."shipments"."provider_code" IS NOT NULL),
	CONSTRAINT "shipments_failed_reason_req_chk" CHECK ("commerce"."shipments"."status" <> 'failed' OR "commerce"."shipments"."failure_reason" IS NOT NULL),
	CONSTRAINT "shipments_remitted_after_collected_chk" CHECK ("commerce"."shipments"."cash_remitted_at" IS NULL OR "commerce"."shipments"."cash_collected_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "commerce"."assistant_usage_daily" (
	"day" date PRIMARY KEY NOT NULL,
	"tokens_in" bigint DEFAULT 0 NOT NULL,
	"tokens_out" bigint DEFAULT 0 NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"fallbacks" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commerce"."audit_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"diff" jsonb,
	"ip_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commerce"."back_in_stock_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"variant_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"contact" text NOT NULL,
	"locale" text DEFAULT 'fr' NOT NULL,
	"consent_at" timestamp with time zone NOT NULL,
	"consent_text_version" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"notified_at" timestamp with time zone,
	"unsubscribe_token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "back_in_stock_channel_chk" CHECK ("commerce"."back_in_stock_requests"."channel" IN ('email','whatsapp')),
	CONSTRAINT "back_in_stock_status_chk" CHECK ("commerce"."back_in_stock_requests"."status" IN ('waiting','notified','cancelled'))
);
--> statement-breakpoint
CREATE TABLE "commerce"."chat_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"role" text NOT NULL,
	"content_redacted" text NOT NULL,
	"intent" text,
	"tool_calls" jsonb,
	"validator_result" text,
	"latency_ms" integer,
	"tokens_in" integer,
	"tokens_out" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_messages_role_chk" CHECK ("commerce"."chat_messages"."role" IN ('user','assistant','tool')),
	CONSTRAINT "chat_messages_validator_chk" CHECK ("commerce"."chat_messages"."validator_result" IS NULL OR "commerce"."chat_messages"."validator_result" IN ('pass','repaired','fallback'))
);
--> statement-breakpoint
CREATE TABLE "commerce"."chat_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"customer_user_id" text,
	"cart_id" uuid,
	"locale" text NOT NULL,
	"ip_hash" text NOT NULL,
	"turnstile_verified_at" timestamp with time zone NOT NULL,
	"message_count" integer DEFAULT 0 NOT NULL,
	"tokens_in" integer DEFAULT 0 NOT NULL,
	"tokens_out" integer DEFAULT 0 NOT NULL,
	"flagged" boolean DEFAULT false NOT NULL,
	"flagged_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_activity_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commerce"."commercial_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"type" text NOT NULL,
	"number" text,
	"issued_at" timestamp with time zone NOT NULL,
	"seller_snapshot" jsonb NOT NULL,
	"buyer_snapshot" jsonb NOT NULL,
	"lines_snapshot" jsonb NOT NULL,
	"totals_snapshot" jsonb NOT NULL,
	"legal_mentions" text NOT NULL,
	"storage_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commercial_documents_number_unique" UNIQUE("number"),
	CONSTRAINT "commercial_docs_type_chk" CHECK ("commerce"."commercial_documents"."type" IN ('order_receipt','invoice','credit_note','delivery_slip')),
	CONSTRAINT "commercial_docs_invoice_ninea_chk" CHECK ("commerce"."commercial_documents"."type" <> 'invoice' OR ("commerce"."commercial_documents"."seller_snapshot" ? 'ninea' AND "commerce"."commercial_documents"."seller_snapshot" ->> 'ninea' <> ''))
);
--> statement-breakpoint
CREATE TABLE "commerce"."consent_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"subject_type" text NOT NULL,
	"subject_ref" text NOT NULL,
	"purpose" text NOT NULL,
	"granted" boolean NOT NULL,
	"document_version" text,
	"source" text NOT NULL,
	"ip_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consent_subject_type_chk" CHECK ("commerce"."consent_records"."subject_type" IN ('user','order_buyer','contact')),
	CONSTRAINT "consent_purpose_chk" CHECK ("commerce"."consent_records"."purpose" IN ('terms','privacy','marketing_email','marketing_whatsapp','back_in_stock')),
	CONSTRAINT "consent_source_chk" CHECK ("commerce"."consent_records"."source" IN ('checkout','account','back_in_stock_form','admin'))
);
--> statement-breakpoint
CREATE TABLE "commerce"."customer_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"preferred_locale" text DEFAULT 'fr' NOT NULL,
	"marketing_email_opt_in" boolean DEFAULT false NOT NULL,
	"marketing_whatsapp_opt_in" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"anonymized_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "commerce"."inventory_levels" (
	"variant_id" uuid PRIMARY KEY NOT NULL,
	"sku" text NOT NULL,
	"on_hand" integer DEFAULT 0 NOT NULL,
	"reserved" integer DEFAULT 0 NOT NULL,
	"low_stock_threshold" integer,
	"version" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_levels_sku_unique" UNIQUE("sku"),
	CONSTRAINT "inventory_on_hand_nonneg_chk" CHECK ("commerce"."inventory_levels"."on_hand" >= 0),
	CONSTRAINT "inventory_reserved_nonneg_chk" CHECK ("commerce"."inventory_levels"."reserved" >= 0),
	CONSTRAINT "inventory_reserved_lte_on_hand_chk" CHECK ("commerce"."inventory_levels"."reserved" <= "commerce"."inventory_levels"."on_hand"),
	CONSTRAINT "inventory_low_threshold_chk" CHECK ("commerce"."inventory_levels"."low_stock_threshold" IS NULL OR "commerce"."inventory_levels"."low_stock_threshold" >= 0)
);
--> statement-breakpoint
CREATE TABLE "commerce"."notifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"channel" text NOT NULL,
	"template_key" text NOT NULL,
	"locale" text NOT NULL,
	"recipient" text NOT NULL,
	"order_id" uuid,
	"status" text NOT NULL,
	"provider" text NOT NULL,
	"provider_message_id" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "notifications_channel_chk" CHECK ("commerce"."notifications"."channel" IN ('email','whatsapp','sms')),
	CONSTRAINT "notifications_status_chk" CHECK ("commerce"."notifications"."status" IN ('queued','sent','failed','skipped'))
);
--> statement-breakpoint
CREATE TABLE "commerce"."outbox_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"event_type" text NOT NULL,
	"aggregate_type" text NOT NULL,
	"aggregate_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_until" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "outbox_status_chk" CHECK ("commerce"."outbox_events"."status" IN ('pending','processing','done','dead'))
);
--> statement-breakpoint
CREATE TABLE "commerce"."production_batches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"variant_id" uuid NOT NULL,
	"lot_code" text NOT NULL,
	"quantity" integer NOT NULL,
	"produced_on" date NOT NULL,
	"best_before" date,
	"pao_months" smallint,
	"notes" text,
	"created_by_admin_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "production_batches_lot_code_unique" UNIQUE("lot_code"),
	CONSTRAINT "production_batches_qty_chk" CHECK ("commerce"."production_batches"."quantity" > 0),
	CONSTRAINT "production_batches_pao_chk" CHECK ("commerce"."production_batches"."pao_months" IS NULL OR "commerce"."production_batches"."pao_months" > 0)
);
--> statement-breakpoint
CREATE TABLE "commerce"."rate_limit_buckets" (
	"key" text PRIMARY KEY NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commerce"."saved_recipients" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"label" text NOT NULL,
	"recipient_name" text NOT NULL,
	"recipient_phone_e164" text NOT NULL,
	"zone_id" text NOT NULL,
	"commune" text NOT NULL,
	"neighborhood" text NOT NULL,
	"landmark" text NOT NULL,
	"address_line" text,
	"lat" numeric(9, 6),
	"lng" numeric(9, 6),
	"instructions" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_recipients_phone_sn_chk" CHECK ("commerce"."saved_recipients"."recipient_phone_e164" LIKE '+221%')
);
--> statement-breakpoint
CREATE TABLE "commerce"."scheduled_job_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"job_name" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"status" text NOT NULL,
	"details" jsonb,
	CONSTRAINT "scheduled_job_runs_status_chk" CHECK ("commerce"."scheduled_job_runs"."status" IN ('running','ok','error'))
);
--> statement-breakpoint
CREATE TABLE "commerce"."stock_movements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"variant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"on_hand_delta" integer NOT NULL,
	"reserved_delta" integer NOT NULL,
	"order_id" uuid,
	"batch_id" uuid,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_movements_kind_chk" CHECK ("commerce"."stock_movements"."kind" IN ('production','reservation','reservation_release','dispatch','return_restock','adjustment','loss')),
	CONSTRAINT "stock_movements_nonzero_delta_chk" CHECK ("commerce"."stock_movements"."on_hand_delta" <> 0 OR "commerce"."stock_movements"."reserved_delta" <> 0),
	CONSTRAINT "stock_movements_actor_type_chk" CHECK ("commerce"."stock_movements"."actor_type" IN ('admin','customer','system')),
	CONSTRAINT "stock_movements_reason_req_chk" CHECK ("commerce"."stock_movements"."kind" NOT IN ('adjustment','loss') OR "commerce"."stock_movements"."reason" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "auth"."account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth"."session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."cart_items" ADD CONSTRAINT "cart_items_cart_id_carts_id_fk" FOREIGN KEY ("cart_id") REFERENCES "commerce"."carts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."order_events" ADD CONSTRAINT "order_events_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "commerce"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "commerce"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."payments" ADD CONSTRAINT "payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "commerce"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."payments" ADD CONSTRAINT "payments_shipment_id_shipments_id_fk" FOREIGN KEY ("shipment_id") REFERENCES "commerce"."shipments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."shipments" ADD CONSTRAINT "shipments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "commerce"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."chat_messages" ADD CONSTRAINT "chat_messages_session_id_chat_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "commerce"."chat_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."commercial_documents" ADD CONSTRAINT "commercial_documents_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "commerce"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."production_batches" ADD CONSTRAINT "production_batches_variant_id_inventory_levels_variant_id_fk" FOREIGN KEY ("variant_id") REFERENCES "commerce"."inventory_levels"("variant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."stock_movements" ADD CONSTRAINT "stock_movements_variant_id_inventory_levels_variant_id_fk" FOREIGN KEY ("variant_id") REFERENCES "commerce"."inventory_levels"("variant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."stock_movements" ADD CONSTRAINT "stock_movements_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "commerce"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commerce"."stock_movements" ADD CONSTRAINT "stock_movements_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "commerce"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "carts_active_customer_uidx" ON "commerce"."carts" USING btree ("customer_user_id") WHERE "commerce"."carts"."status" = 'active';--> statement-breakpoint
CREATE INDEX "order_events_order_created_idx" ON "commerce"."order_events" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_status_created_idx" ON "commerce"."orders" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "orders_buyer_phone_idx" ON "commerce"."orders" USING btree ("buyer_phone_e164");--> statement-breakpoint
CREATE INDEX "orders_recipient_phone_idx" ON "commerce"."orders" USING btree ("recipient_phone_e164");--> statement-breakpoint
CREATE INDEX "orders_customer_user_idx" ON "commerce"."orders" USING btree ("customer_user_id");--> statement-breakpoint
CREATE INDEX "orders_pending_conf_expires_idx" ON "commerce"."orders" USING btree ("confirmation_expires_at") WHERE "commerce"."orders"."status" = 'pending_confirmation';--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_ref_uidx" ON "commerce"."payments" USING btree ("provider","provider_reference") WHERE "commerce"."payments"."provider_reference" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "shipments_active_order_uidx" ON "commerce"."shipments" USING btree ("order_id") WHERE "commerce"."shipments"."status" IN ('pending_assignment','assigned','picked_up');--> statement-breakpoint
CREATE UNIQUE INDEX "back_in_stock_waiting_uidx" ON "commerce"."back_in_stock_requests" USING btree ("variant_id","contact") WHERE "commerce"."back_in_stock_requests"."status" = 'waiting';--> statement-breakpoint
CREATE INDEX "outbox_status_next_attempt_idx" ON "commerce"."outbox_events" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "stock_movements_variant_created_idx" ON "commerce"."stock_movements" USING btree ("variant_id","created_at");--> statement-breakpoint
CREATE INDEX "stock_movements_order_idx" ON "commerce"."stock_movements" USING btree ("order_id");