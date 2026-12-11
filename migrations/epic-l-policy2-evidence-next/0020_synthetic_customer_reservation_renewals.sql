-- B11F4B: append-only, bounded renewal of exact customer quarantine custody.
CREATE TABLE b11f4_renewals (
 group_ref TEXT NOT NULL REFERENCES b11f4_groups(reference),
 ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 1 AND 2),
 renewed_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at > renewed_at AND expires_at <= renewed_at + 600000),
 PRIMARY KEY(group_ref,ordinal)
);
CREATE TRIGGER b11f4_renewal_no_update BEFORE UPDATE ON b11f4_renewals BEGIN SELECT RAISE(ABORT,'CUSTOMER_RENEWAL_IMMUTABLE'); END;
CREATE TRIGGER b11f4_renewal_no_delete BEFORE DELETE ON b11f4_renewals BEGIN SELECT RAISE(ABORT,'CUSTOMER_RENEWAL_IMMUTABLE'); END;
