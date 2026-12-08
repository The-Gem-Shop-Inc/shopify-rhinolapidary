-- A one-time operator approval for one hosted synthetic read-only proof.
CREATE TABLE staff_single_identity_proof (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  staff_ref TEXT NOT NULL UNIQUE,
  address_digest TEXT NOT NULL CHECK (length(address_digest) = 64),
  case_reference TEXT NOT NULL REFERENCES private_support_cases(case_reference),
  approval_evidence TEXT NOT NULL UNIQUE CHECK (length(approval_evidence) >= 12),
  approved_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TRIGGER staff_single_identity_proof_insert_guard BEFORE INSERT ON staff_single_identity_proof
WHEN NEW.expires_at <= unixepoch() OR NEW.expires_at > unixepoch() + 86400
  OR NOT EXISTS (SELECT 1 FROM staff_workspace_guard WHERE singleton = 1 AND purpose = 'HOSTED_SYNTHETIC'
    AND policy_revision = 'EPIC-L-POLICY2-B09C-1-STAFF-RESPONSIBILITIES'
    AND authorization_revision = 'EPIC-L-POLICY2-B09C-2-STAFF-AUTHORIZATION')
  OR NOT EXISTS (SELECT 1 FROM private_support_cases WHERE case_reference = NEW.case_reference
    AND COALESCE(json_extract(record_json,'$.data.safetyHoldActive'),0) = 0)
  OR EXISTS (SELECT 1 FROM staff_bindings)
  OR EXISTS (SELECT 1 FROM staff_proof_enrollment_slots)
BEGIN SELECT RAISE(ABORT,'SINGLE_IDENTITY_PROOF_DENIED'); END;
CREATE TRIGGER staff_single_identity_proof_no_update BEFORE UPDATE ON staff_single_identity_proof
BEGIN SELECT RAISE(ABORT,'SINGLE_IDENTITY_PROOF_APPEND_ONLY'); END;
CREATE TRIGGER staff_single_identity_proof_no_delete BEFORE DELETE ON staff_single_identity_proof
BEGIN SELECT RAISE(ABORT,'SINGLE_IDENTITY_PROOF_APPEND_ONLY'); END;
CREATE TRIGGER staff_single_identity_proof_no_staff_role BEFORE INSERT ON staff_individual_accounts
WHEN EXISTS (SELECT 1 FROM staff_single_identity_proof WHERE staff_ref = NEW.staff_ref)
BEGIN SELECT RAISE(ABORT,'SINGLE_IDENTITY_PROOF_READ_ONLY'); END;

CREATE TABLE staff_single_identity_proof_revocation (
  singleton INTEGER PRIMARY KEY REFERENCES staff_single_identity_proof(singleton),
  evidence TEXT NOT NULL UNIQUE CHECK (length(evidence) >= 12),
  revoked_at TEXT NOT NULL
);
CREATE TRIGGER staff_single_identity_proof_revoke AFTER INSERT ON staff_single_identity_proof_revocation
BEGIN
  UPDATE staff_bindings SET state = 'REVOKED',version = version + 1
  WHERE staff_ref = (SELECT staff_ref FROM staff_single_identity_proof WHERE singleton = NEW.singleton)
    AND state <> 'REVOKED';
END;
CREATE TRIGGER staff_single_identity_proof_revoke_no_update BEFORE UPDATE ON staff_single_identity_proof_revocation
BEGIN SELECT RAISE(ABORT,'SINGLE_IDENTITY_PROOF_APPEND_ONLY'); END;
CREATE TRIGGER staff_single_identity_proof_revoke_no_delete BEFORE DELETE ON staff_single_identity_proof_revocation
BEGIN SELECT RAISE(ABORT,'SINGLE_IDENTITY_PROOF_APPEND_ONLY'); END;
