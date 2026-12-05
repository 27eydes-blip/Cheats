-- Caller dashboard upgrade: pre-call prep, call-time warnings, booking, practice recap.
-- Additive only (new nullable columns). Not applied anywhere yet: see docs/MORNING-CHECKLIST.md.

-- Two-letter US state of the business, used to warn about local calling hours.
ALTER TABLE leads ADD COLUMN state TEXT;
-- YYYY-MM-DD the booked audit takes place, when the outcome is audit_booked.
ALTER TABLE leads ADD COLUMN booked_for TEXT;
-- The caller's own scheduling link (https only), offered in booking email drafts.
ALTER TABLE callers ADD COLUMN booking_url TEXT;
-- Practice recap: the single most useful thing to fix next time (at most 200 characters).
ALTER TABLE practice_scores ADD COLUMN fix TEXT;

CREATE INDEX IF NOT EXISTS idx_leads_stage ON leads(outcome) WHERE archived_at IS NULL;
