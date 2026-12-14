-- Triggers d'immutabilité (append-only) sur les journaux d'audit et de stock (§6.3)
-- Garantit l'interdiction d'UPDATE et DELETE même sous le rôle propriétaire en dev/Neon.

CREATE OR REPLACE FUNCTION commerce.forbid_append_only_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table %.% en ajout seul : % interdit', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint

CREATE TRIGGER stock_movements_append_only_trg
BEFORE UPDATE OR DELETE ON commerce.stock_movements
FOR EACH ROW EXECUTE FUNCTION commerce.forbid_append_only_mutation();
--> statement-breakpoint

CREATE TRIGGER order_events_append_only_trg
BEFORE UPDATE OR DELETE ON commerce.order_events
FOR EACH ROW EXECUTE FUNCTION commerce.forbid_append_only_mutation();
--> statement-breakpoint

CREATE TRIGGER consent_records_append_only_trg
BEFORE UPDATE OR DELETE ON commerce.consent_records
FOR EACH ROW EXECUTE FUNCTION commerce.forbid_append_only_mutation();
--> statement-breakpoint

CREATE TRIGGER audit_log_append_only_trg
BEFORE UPDATE OR DELETE ON commerce.audit_log
FOR EACH ROW EXECUTE FUNCTION commerce.forbid_append_only_mutation();
