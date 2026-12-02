export const RECOVERY_QUEUE = 'rhino-policy2-intake-recovery-proof';
const DISPATCH_LEASE_MS = 300_000;
const RETRY_DELAY_SECONDS = 30;

export function requireQueueProof(env) {
  if (env.EXECUTION_MODE !== 'hosted-synthetic-acceptance'
      || env.ENVIRONMENT_ID !== 'epic-l-policy2-intake-hosted-proof'
      || env.EXPECTED_HOSTNAME !== 'rhino-policy2-intake-proof.mayhemmojomeister.workers.dev'
      || env.SERVICE_ENABLED !== 'true' || env.RECOVERY_MODE !== 'queue'
      || typeof env.INTAKE_RECOVERY_QUEUE?.sendBatch !== 'function') {
    throw new Error('QUEUE_ENVIRONMENT_NOT_AUTHORIZED');
  }
}

export async function dispatchRecovery(store, queue, limit, receiptId = null) {
  const started = store.epoch();
  const leaseUntil = started + DISPATCH_LEASE_MS;
  const { results, meta = {} } = await store.leaseRecoveryDispatch(started, leaseUntil, limit, receiptId);
  const evidence = { leased: results.length, sent: 0, recorded: 0, rowsRead: meta.rows_read, rowsWritten: meta.rows_written };
  if (!results.length) return { ...evidence, durationMs: store.epoch() - started };
  try {
    await queue.sendBatch(results.map(({ receipt_id }) => ({
      body: { version: 1, receiptReference: receipt_id, dispatchEpoch: started },
      contentType: 'json',
    })));
    evidence.sent = results.length;
  } catch {
    // A failed or ambiguous send leaves the leases to expire. D1 will offer the receipts again.
    return { ...evidence, durationMs: store.epoch() - started };
  }
  try {
    const persisted = await store.recordRecoveryDispatch(results.map(({ receipt_id }) => receipt_id), leaseUntil);
    evidence.recorded = persisted.meta.changes;
    evidence.rowsRead += persisted.meta.rows_read;
    evidence.rowsWritten += persisted.meta.rows_written;
  } catch {
    // The message can be delivered even after the acknowledgement write fails.
  }
  return { ...evidence, durationMs: store.epoch() - started };
}

function validMessage(body) {
  return body && typeof body === 'object' && Object.keys(body).length === 3
    && body.version === 1 && typeof body.receiptReference === 'string'
    && /^rcpt_[a-z0-9_]{16,80}$/.test(body.receiptReference)
    && Number.isSafeInteger(body.dispatchEpoch) && body.dispatchEpoch > 0;
}

function disposition(row, now) {
  if (!row) return null;
  if (row.state === 'COMPLETED' || row.state === 'REJECTED') return row.state;
  if (row.attention_required === 1) return 'STAFF_ATTENTION';
  if (row.state === 'PROCESSING' && row.lease_expires_at > now) return 'PROCESSING_LEASE';
  if (row.state === 'RETRY_REQUIRED' && row.retry_after_epoch > now) return 'DURABLE_RETRY';
  return null;
}

export async function consumeRecovery(message, store, process, maximumAttempts) {
  if (!validMessage(message.body)) {
    message.ack();
    return { outcome: 'INVALID_MESSAGE' };
  }
  const started = store.epoch();
  const { receiptReference, dispatchEpoch } = message.body;
  let row = await store.getReceiptRow(receiptReference);
  let outcome = disposition(row, started);
  if (row && !outcome) {
    if (row.attempt_count >= maximumAttempts) {
      await store.exhaustRecoveryAttempts(row, started);
    } else {
      try {
        await process({
          row,
          payload: await store.getPayload(receiptReference),
          receipt: {
            receiptId: receiptReference,
            commandId: row.command_id,
            customerReference: row.customer_reference,
            notificationDestinationReference: row.notification_destination_reference,
          },
        });
      } catch {
        // A processing exception can either persist an authoritative retry or leave a live lease.
      }
    }
    row = await store.getReceiptRow(receiptReference);
    outcome = disposition(row, store.epoch());
  }
  if (outcome) message.ack();
  else message.retry({ delaySeconds: RETRY_DELAY_SECONDS });
  return {
    outcome: outcome || 'QUEUE_RETRY',
    receiptReference,
    kind: row?.submission_kind,
    domainAttempts: row?.attempt_count,
    queueAttempts: message.attempts,
    deliveryMs: Math.max(0, started - (message.timestamp?.getTime() ?? dispatchEpoch)),
    dispatchToStartMs: Math.max(0, started - dispatchEpoch),
    recoveryAgeMs: row ? store.epoch() - Date.parse(row.received_at) : undefined,
    durationMs: store.epoch() - started,
  };
}
