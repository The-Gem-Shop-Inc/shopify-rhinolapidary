# B11F4B ? Customer evidence purpose and bounded reservation recovery

Local synthetic only. B11F4A commit 2fee37c contains the initial B11F4B implementation; migration 0020 was not included in that commit and is reconciled here. No hosted mutations or customer activation.

Customer purpose is checked against B11B policy and exact target. Ordinary support allows MACHINE_PHOTO only, not TECHNICAL. CORRESPONDENCE is policy-permitted but remains outside the existing 0019 custody schema and is not exposed. Machine photographs require image media. Safety stays exclusive for a hazard case.

The immutable original group survives expiration. Exact manifest replay under the original session, receipt, target version and permitted purpose may append at most two renewal records, each bounded by 600 seconds and session/receipt expiry. No duplicate objects, new target or authority resurrection. Cross-session, changed manifest, revoked receipt, expired session, and update of a renewal are denied. Restart recovery remains F5.

Migration 0020 introduces the append-only b11f4_renewals ledger (group_ref, ordinal, renewed_at, expires_at). Restricted attachment correlation and audit only. It is not recovery authority; historical archive continues to fail closed. Inspection and lifecycle remain separate gates.

Validation: node --test scripts/test-epic-l-policy2-b11f4.mjs; node scripts/validate-epic-l-policy2-b11f4a.mjs. Actual local scanner probe was clean (ClamAV 1.5.5, database revision 28208, 2026-12-11T06:28:04Z); this is availability evidence only, not a customer file inspection.
