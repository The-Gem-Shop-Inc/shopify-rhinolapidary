-- Read-only projection for the exact B10E proof database.
SELECT s.purpose, g.purpose AS workspace_purpose, s.policy_revision, g.authorization_revision,
       s.config_revision, s.config_digest, s.dispatch_expires, s.suspended,
       (SELECT count(*) FROM staff_bindings) AS staff_bindings,
       (SELECT count(*) FROM private_support_cases) AS case_count,
       (SELECT count(*) FROM b10d_warning_evidence) AS warning_evidence_count,
       (SELECT count(*) FROM notification_history h WHERE h.action='CLAIM') AS claimed_count,
       (SELECT count(*) FROM b10c_staff_receipts) AS discord_receipt_count,
       (SELECT count(*) FROM b10c_email_provider_links) AS resend_message_count
FROM b10d_processor_scope s CROSS JOIN staff_workspace_guard g
WHERE s.singleton=1 AND g.singleton=1;

SELECT p.permit_channel, p.test_outcome, n.notification_id, n.event_id, n.case_reference, c.state AS case_state,
       n.state AS notification_state, n.attempt_count, h.attempt_id, h.occurred_at AS reserved_at,
       d.message_id AS discord_message_id, d.channel_id AS discord_channel_id, d.responsibility AS discord_role_reference,
       r.provider_id AS resend_message_id, r.observed_via AS resend_link_source
FROM b10d_send_permits p JOIN notification_ledger n USING(notification_id)
JOIN private_support_cases c USING(case_reference)
LEFT JOIN notification_history h ON h.notification_id=n.notification_id AND h.action='CLAIM'
LEFT JOIN b10c_staff_receipts d ON d.notification_id=n.notification_id AND d.attempt_id=h.attempt_id
LEFT JOIN b10c_email_provider_links r ON r.notification_id=n.notification_id
ORDER BY p.permit_channel, p.test_outcome;

SELECT e.notification_id, e.attempt_id, e.kind, e.occurred_epoch, e.received_epoch
FROM b10c_email_events e JOIN b10d_send_permits p USING(notification_id)
WHERE p.permit_channel='RESEND'
ORDER BY e.received_epoch, e.event_id;

SELECT n.notification_id, n.case_reference, n.message_class, n.state, n.attempt_count, c.state AS case_state
FROM notification_ledger n JOIN private_support_cases c USING(case_reference)
WHERE n.message_class='STATIC_APPROVED_STOP_USE_WARNING_REQUIRED';
