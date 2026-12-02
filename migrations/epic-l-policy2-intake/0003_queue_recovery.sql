ALTER TABLE intake_receipts ADD COLUMN dispatch_until_epoch INTEGER NOT NULL DEFAULT 0;
ALTER TABLE intake_receipts ADD COLUMN dispatched_at_epoch INTEGER;

CREATE TABLE intake_immediate_dispatch_budget (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  utc_day INTEGER NOT NULL,
  reserved INTEGER NOT NULL CHECK (reserved BETWEEN 1 AND 64)
);

CREATE INDEX intake_receipts_dispatch_idx ON intake_receipts (
  max(dispatch_until_epoch, CASE state
    WHEN 'PROCESSING' THEN lease_expires_at
    WHEN 'RETRY_REQUIRED' THEN retry_after_epoch
    ELSE unixepoch(received_at) * 1000
  END),
  received_at,
  receipt_id
) WHERE attention_required = 0 AND state IN ('RECEIVED', 'PROCESSING', 'RETRY_REQUIRED');
