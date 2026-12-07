'use strict';

const { IntakeValidationError } = require('./validation');

const encoder = new TextEncoder();

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
}

async function sha256(value) {
  const bytes = encoder.encode(typeof value === 'string' ? value : JSON.stringify(stable(value)));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomUUID().replaceAll('-', '')}`;
}

async function deriveReceiptToken(secret, receiptId, version = 1, expiresAt = 0) {
  if (!secret || secret.length < 24) throw new Error('RECEIPT_SIGNING_SECRET_REQUIRED');
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`${receiptId}:${version}:${expiresAt}`));
  const encoded = btoa(String.fromCharCode(...new Uint8Array(signature)))
    .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  return `receipt_access_${encoded}`;
}

async function secureEqual(left, right) {
  const [leftHash, rightHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(String(left || ''))),
    crypto.subtle.digest('SHA-256', encoder.encode(String(right || ''))),
  ]);
  const leftBytes = new Uint8Array(leftHash);
  const rightBytes = new Uint8Array(rightHash);
  let difference = 0;
  for (let index = 0; index < leftBytes.length; index += 1) difference |= leftBytes[index] ^ rightBytes[index];
  return difference === 0;
}

function publicReceipt(row) {
  return {
    receiptId: row.receipt_id,
    kind: row.submission_kind,
    state: row.state,
    status: row.state === 'COMPLETED' ? 'RECEIVED_FOR_PRIVATE_REVIEW' : row.state === 'REJECTED' ? 'NOT_ACCEPTED' : 'PROCESSING',
    targetCount: row.target_count === null || row.target_count === undefined ? null : Number(row.target_count),
    receivedAt: row.received_at,
    updatedAt: row.updated_at,
    customerActivationPermitted: false,
    productionAuthority: false,
  };
}

class D1IntakeStore {
  constructor(db, { clock = () => new Date().toISOString(), epoch = () => Date.now(), tokenSecret, receiptTtlSeconds = 86400 } = {}) {
    this.db = db;
    this.clock = clock;
    this.epoch = epoch;
    this.tokenSecret = tokenSecret;
    this.receiptTtlSeconds = receiptTtlSeconds;
  }

  async verifyDeploymentGuard(environmentId, executionMode) {
    const row = await this.db.prepare('SELECT * FROM deployment_guards WHERE environment_id = ?').bind(environmentId).first();
    if (!row || row.execution_mode !== executionMode || row.database_purpose !== 'EPIC_L_POLICY2_PRIVATE_INTAKE_PROOF') {
      throw new Error('D1_ENVIRONMENT_GUARD_MISMATCH');
    }
    return row;
  }

  async applyRateLimit(rateKey, limit, windowSeconds) {
    const now = this.epoch();
    const windowMs = windowSeconds * 1000;
    const windowStart = Math.floor(now / windowMs) * windowMs;
    const digest = await sha256(rateKey);
    const result = await this.db.prepare(`
      INSERT INTO intake_rate_windows (rate_key, window_start, request_count, expires_at)
      VALUES (?, ?, 1, ?)
      ON CONFLICT(rate_key, window_start) DO UPDATE SET request_count = request_count + 1
      RETURNING request_count
    `).bind(digest, windowStart, windowStart + windowMs * 2).first();
    if (!result || Number(result.request_count) > limit) {
      throw new IntakeValidationError('RATE_LIMITED', 'Please wait before trying again', 429);
    }
  }

  async redeemTurnstile(token, verification) {
    const tokenDigest = await sha256(token);
    try {
      await this.db.prepare(`
        INSERT INTO turnstile_redemptions (token_digest, action, hostname, redeemed_at)
        VALUES (?, ?, ?, ?)
      `).bind(tokenDigest, verification.action, verification.hostname, this.clock()).run();
    } catch (error) {
      if (String(error).includes('UNIQUE') || String(error).includes('constraint')) {
        throw new IntakeValidationError('TURNSTILE_TOKEN_REPLAYED', 'Verification expired; please verify again', 409);
      }
      throw error;
    }
  }

  async createOrRecoverReceipt(payload) {
    const now = this.clock();
    const sanitized = { ...payload };
    delete sanitized.turnstileToken;
    const payloadDigest = await sha256(sanitized);
    const durablePayload = { ...sanitized };
    delete durablePayload.contact;
    const receiptId = randomId('rcpt');
    const commandId = randomId('cmd');
    const correlationId = randomId('corr');
    const customerReference = randomId('cus');
    const notificationDestinationReference = randomId('dst');
    const contactReference = randomId('contact');
    const receiptTokenVersion = 1;
    const receiptTokenExpiresAt = this.epoch() + (this.receiptTtlSeconds * 1000);
    const receiptToken = await deriveReceiptToken(this.tokenSecret, receiptId, receiptTokenVersion, receiptTokenExpiresAt);
    const receiptTokenHash = await sha256(receiptToken);
    const receipt = {
      receiptId, commandId, correlationId, customerReference, notificationDestinationReference,
      contactReference, receiptToken, payloadDigest,
    };
    try {
      const committed = await this.db.batch([
        this.db.prepare(`
          INSERT INTO intake_receipts
            (receipt_id, idempotency_key, payload_digest, submission_kind, state, command_id,
             correlation_id, customer_reference, notification_destination_reference,
             contact_reference, receipt_token_hash, receipt_token_version, receipt_token_expires_at, received_at, updated_at)
          VALUES (?, ?, ?, ?, 'RECEIVED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          RETURNING *
        `).bind(receiptId, payload.idempotencyKey, payloadDigest, payload.kind, commandId,
          correlationId, customerReference, notificationDestinationReference, contactReference,
          receiptTokenHash, receiptTokenVersion, receiptTokenExpiresAt, now, now),
        this.db.prepare(`
          INSERT INTO private_contact_values
            (contact_reference, receipt_id, email, phone, verification_state, created_at)
          VALUES (?, ?, ?, ?, 'UNVERIFIED_GUEST_ASSERTION', ?)
        `).bind(contactReference, receiptId, payload.contact.email, payload.contact.phone || null, now),
        this.db.prepare(`
          INSERT INTO private_submission_payloads (receipt_id, payload_json, schema_version, created_at)
          VALUES (?, ?, ?, ?)
        `).bind(receiptId, JSON.stringify(durablePayload), payload.schemaVersion, now),
        this.db.prepare(`
          INSERT INTO private_events (event_id, receipt_id, domain_reference, event_type, occurred_at, details_json)
          VALUES (?, ?, ?, 'DURABLE_RECEIPT_COMMITTED', ?, ?)
        `).bind(randomId('evt'), receiptId, receiptId, now, JSON.stringify({ authority: 'UNVERIFIED_GUEST_INTAKE', productionAuthority: false })),
      ]);
      const committedRow = committed[0]?.results?.[0] || await this.getReceiptRow(receiptId);
      return { created: true, receipt, row: committedRow, payload: sanitized };
    } catch (error) {
      const existing = await this.db.prepare('SELECT * FROM intake_receipts WHERE idempotency_key = ?')
        .bind(payload.idempotencyKey).first();
      if (!existing) throw error;
      if (existing.payload_digest !== payloadDigest) {
        throw new IntakeValidationError('IDEMPOTENCY_CONFLICT', 'That submission key was already used for different information', 409);
      }
      const replacementToken = await deriveReceiptToken(
        this.tokenSecret, existing.receipt_id, Number(existing.receipt_token_version), Number(existing.receipt_token_expires_at),
      );
      const privatePayload = await this.getPayload(existing.receipt_id);
      return {
        created: false,
        receipt: {
          receiptId: existing.receipt_id, commandId: existing.command_id, correlationId: existing.correlation_id,
          customerReference: existing.customer_reference,
          notificationDestinationReference: existing.notification_destination_reference,
          contactReference: existing.contact_reference, receiptToken: replacementToken, payloadDigest,
        },
        row: existing,
        payload: privatePayload,
      };
    }
  }

  async getReceiptRow(receiptId) {
    return this.db.prepare('SELECT * FROM intake_receipts WHERE receipt_id = ?').bind(receiptId).first();
  }

  async getPayload(receiptId) {
    const row = await this.db.prepare('SELECT payload_json FROM private_submission_payloads WHERE receipt_id = ?').bind(receiptId).first();
    if (!row) throw new Error('DURABLE_PAYLOAD_MISSING');
    return JSON.parse(row.payload_json);
  }

  async leaseRecoveryDispatch(now, leaseUntil, limit, receiptId = null) {
    const readyAt = `max(dispatch_until_epoch, CASE state
      WHEN 'PROCESSING' THEN lease_expires_at
      WHEN 'RETRY_REQUIRED' THEN retry_after_epoch
      ELSE unixepoch(received_at) * 1000 END)`;
    const selector = receiptId ? 'AND receipt_id = ?' : '';
    const indexHint = receiptId ? '' : 'INDEXED BY intake_receipts_dispatch_idx';
    const args = receiptId ? [receiptId] : [];
    return this.db.prepare(`
      UPDATE intake_receipts SET dispatch_until_epoch = ?, dispatched_at_epoch = NULL
      WHERE receipt_id IN (
        SELECT receipt_id FROM intake_receipts ${indexHint}
        WHERE attention_required = 0 AND state IN ('RECEIVED', 'PROCESSING', 'RETRY_REQUIRED')
          AND ${readyAt} <= ? ${selector}
        ORDER BY ${readyAt}, received_at, receipt_id LIMIT ?
      )
      RETURNING receipt_id
    `).bind(leaseUntil, now, ...args, limit).all();
  }

  async reserveImmediateDispatch() {
    return this.db.prepare(`
      INSERT INTO intake_immediate_dispatch_budget (singleton, utc_day, reserved)
      VALUES (1, ?, 1)
      ON CONFLICT (singleton) DO UPDATE SET utc_day = excluded.utc_day,
        reserved = CASE WHEN excluded.utc_day > utc_day THEN 1 ELSE reserved + 1 END
      WHERE excluded.utc_day > utc_day OR (excluded.utc_day = utc_day AND reserved < 64)
      RETURNING reserved
    `).bind(Math.floor(this.epoch() / 86_400_000)).first();
  }

  async recordRecoveryDispatch(receiptIds, leaseUntil) {
    const placeholders = receiptIds.map(() => '?').join(', ');
    return this.db.prepare(`
      UPDATE intake_receipts SET dispatched_at_epoch = ?
      WHERE dispatch_until_epoch = ? AND receipt_id IN (${placeholders})
    `).bind(this.epoch(), leaseUntil, ...receiptIds).run();
  }

  async pruneExpiredRateWindows() {
    return this.db.prepare(`
      DELETE FROM intake_rate_windows WHERE rowid IN (
        SELECT rowid FROM intake_rate_windows WHERE expires_at < ? ORDER BY expires_at LIMIT 256
      )
    `).bind(this.epoch()).run();
  }

  async exhaustRecoveryAttempts(row, now) {
    const completedAt = this.clock();
    await this.db.batch([
      this.db.prepare(`
        UPDATE processing_attempts SET state = 'RETRY_REQUIRED', completed_at = ?, error_code = 'PROCESSING_LEASE_EXPIRED'
        WHERE attempt_id = ? AND state = 'STARTED'
          AND EXISTS (SELECT 1 FROM intake_receipts WHERE receipt_id = ? AND version = ? AND lease_expires_at <= ?)
      `).bind(completedAt, row.current_attempt_id, row.receipt_id, row.version, now),
      this.db.prepare(`
        UPDATE intake_receipts SET state = 'RETRY_REQUIRED', version = version + 1, attention_required = 1,
          current_attempt_id = NULL, lease_expires_at = 0, updated_at = ?, error_code = 'DOMAIN_PROCESSING_RETRY_REQUIRED'
        WHERE receipt_id = ? AND version = ? AND lease_expires_at <= ?
          AND state IN ('RECEIVED', 'PROCESSING', 'RETRY_REQUIRED')
      `).bind(completedAt, row.receipt_id, row.version, now),
    ]);
  }

  async claim(receiptId, leaseMilliseconds = 30000, knownRow = null) {
    const now = this.clock();
    const nowEpoch = this.epoch();
    const attemptId = randomId('attempt');
    const row = knownRow?.receipt_id === receiptId ? knownRow : await this.getReceiptRow(receiptId);
    if (!row) return null;
    if (row.state === 'COMPLETED' || row.state === 'REJECTED') return { row, alreadyFinal: true };
    if (row.state === 'PROCESSING' && Number(row.lease_expires_at) > nowEpoch) return { row, busy: true };
    const sequence = Number(row.attempt_count) + 1;
    const updated = await this.db.prepare(`
      UPDATE intake_receipts
      SET state = 'PROCESSING', version = version + 1, attempt_count = ?, current_attempt_id = ?,
          lease_expires_at = ?, updated_at = ?, error_code = NULL
      WHERE receipt_id = ? AND version = ? AND state NOT IN ('COMPLETED', 'REJECTED')
      RETURNING *
    `).bind(sequence, attemptId, nowEpoch + leaseMilliseconds, now, receiptId, row.version).first();
    if (!updated) return { row: await this.getReceiptRow(receiptId), busy: true };
    const attemptStatements = [];
    if (row.state === 'PROCESSING' && row.current_attempt_id) {
      attemptStatements.push(this.db.prepare(`
        UPDATE processing_attempts SET state = 'RETRY_REQUIRED', error_code = 'PROCESSING_LEASE_EXPIRED', completed_at = ?
        WHERE attempt_id = ? AND receipt_id = ? AND state = 'STARTED'
      `).bind(now, row.current_attempt_id, receiptId));
    }
    attemptStatements.push(this.db.prepare(`
      INSERT INTO processing_attempts (attempt_id, receipt_id, sequence, state, started_at)
      VALUES (?, ?, ?, 'STARTED', ?)
    `).bind(attemptId, receiptId, sequence, now));
    await this.db.batch(attemptStatements);
    return { row: updated, attemptId, sequence };
  }

  async finalize(receipt, attemptId, result, staffRoutingWrites = []) {
    const now = this.clock();
    const statements = [this.db.prepare(`
      INSERT INTO processing_commit_guards (receipt_id, attempt_id, created_at)
      VALUES (?, ?, ?)
    `).bind(receipt.receiptId, attemptId, now)];
    for (const item of result.results) {
      statements.push(this.db.prepare(`
        INSERT INTO domain_commands (command_id, receipt_id, command_type, outcome, result_reference, completed_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(item.commandId, receipt.receiptId, item.commandType, item.outcome, item.targetReference, now));
      if (result.targetType === 'REGISTRATION') {
        statements.push(this.db.prepare(`
          INSERT INTO private_registrations
            (registration_id, receipt_id, command_id, customer_reference, state, product_gid, variant_gid,
             machine_version, record_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(item.targetReference, receipt.receiptId, item.commandId, receipt.customerReference,
          item.record.state, item.productGid, item.variantGid, item.machineVersion, JSON.stringify(item.record), now));
      } else {
        statements.push(this.db.prepare(`
          INSERT INTO private_support_cases
            (case_reference, receipt_id, command_id, customer_reference, state, safety_disposition, record_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(item.targetReference, receipt.receiptId, item.commandId, receipt.customerReference,
          item.record.state, item.safetyDisposition, JSON.stringify(item.record), now));
      }
      for (const event of item.events) {
        statements.push(this.db.prepare(`
          INSERT INTO private_events (event_id, receipt_id, domain_reference, event_type, occurred_at, details_json)
          VALUES (?, ?, ?, ?, ?, ?)
        `).bind(event.eventId, receipt.receiptId, item.targetReference, event.eventType, event.occurredAt, JSON.stringify(event.details)));
      }
    }
    statements.push(...staffRoutingWrites);
    statements.push(this.db.prepare(`
      UPDATE processing_attempts SET state = 'COMPLETED', completed_at = ? WHERE attempt_id = ? AND state = 'STARTED'
    `).bind(now, attemptId));
    const finalReceiptIndex = statements.length;
    statements.push(this.db.prepare(`
      UPDATE intake_receipts
      SET state = 'COMPLETED', version = version + 1, current_attempt_id = NULL, lease_expires_at = 0,
          target_type = ?, target_count = ?, updated_at = ?
      WHERE receipt_id = ? AND current_attempt_id = ? AND state = 'PROCESSING'
      RETURNING *
    `).bind(result.targetType, result.results.length, now, receipt.receiptId, attemptId));
    statements.push(this.db.prepare(`
      INSERT INTO private_events (event_id, receipt_id, domain_reference, event_type, occurred_at, details_json)
      VALUES (?, ?, ?, 'DOMAIN_PROCESSING_COMMITTED', ?, ?)
    `).bind(randomId('evt'), receipt.receiptId, receipt.receiptId, now, JSON.stringify({ targetType: result.targetType, targetCount: result.results.length })));
    const committed = await this.db.batch(statements);
    return committed[finalReceiptIndex]?.results?.[0] || this.getReceiptRow(receipt.receiptId);
  }

  async markRetry(receiptId, attemptId, code, maximumAttempts = 5) {
    const now = this.clock();
    const receipt = await this.getReceiptRow(receiptId);
    const attempts = Number(receipt?.attempt_count || 0);
    const attentionRequired = attempts >= maximumAttempts ? 1 : 0;
    const retryDelay = Math.min(300000, 15000 * (2 ** Math.max(0, attempts - 1)));
    await this.db.batch([
      this.db.prepare(`UPDATE processing_attempts SET state = 'RETRY_REQUIRED', error_code = ?, completed_at = ? WHERE attempt_id = ? AND state = 'STARTED'`)
        .bind(code, now, attemptId),
      this.db.prepare(`UPDATE intake_receipts SET state = 'RETRY_REQUIRED', version = version + 1, current_attempt_id = NULL,
        lease_expires_at = 0, error_code = ?, retry_after_epoch = ?, attention_required = ?, updated_at = ?
        WHERE receipt_id = ? AND current_attempt_id = ?`)
        .bind(code, this.epoch() + retryDelay, attentionRequired, now, receiptId, attemptId),
    ]);
  }

  async markRejected(receiptId, attemptId, code) {
    const now = this.clock();
    await this.db.batch([
      this.db.prepare(`UPDATE processing_attempts SET state = 'REJECTED', error_code = ?, completed_at = ? WHERE attempt_id = ? AND state = 'STARTED'`)
        .bind(code, now, attemptId),
      this.db.prepare(`UPDATE intake_receipts SET state = 'REJECTED', version = version + 1, current_attempt_id = NULL,
        lease_expires_at = 0, error_code = ?, updated_at = ? WHERE receipt_id = ? AND current_attempt_id = ?`)
        .bind(code, now, receiptId, attemptId),
    ]);
  }

  async readPublicReceipt(receiptId, token) {
    const row = await this.getReceiptRow(receiptId);
    const digest = token ? await sha256(token) : '';
    const valid = row && token && !row.receipt_token_revoked_at
      && Number(row.receipt_token_expires_at) > this.epoch()
      && await secureEqual(digest, row.receipt_token_hash);
    if (!valid) {
      throw new IntakeValidationError('RECEIPT_NOT_FOUND', 'Receipt not found', 404);
    }
    return publicReceipt(row);
  }

  async listRecoverable(limit = 10) {
    const results = await this.db.batch([
      this.db.prepare('DELETE FROM intake_rate_windows WHERE expires_at < ?').bind(this.epoch()),
      this.db.prepare(`
      SELECT
        receipts.receipt_id,
        receipts.submission_kind,
        receipts.state,
        receipts.version,
        receipts.command_id,
        receipts.customer_reference,
        receipts.notification_destination_reference,
        receipts.attempt_count,
        receipts.current_attempt_id,
        receipts.lease_expires_at,
        receipts.attention_required,
        receipts.received_at,
        receipts.updated_at,
        payloads.payload_json
      FROM intake_receipts AS receipts
      JOIN private_submission_payloads AS payloads ON payloads.receipt_id = receipts.receipt_id
      WHERE receipts.attention_required = 0 AND (
        receipts.state = 'RECEIVED'
        OR (receipts.state = 'RETRY_REQUIRED' AND receipts.retry_after_epoch <= ?)
        OR (receipts.state = 'PROCESSING' AND receipts.lease_expires_at <= ?)
      )
      ORDER BY receipts.received_at LIMIT ?
      `).bind(this.epoch(), this.epoch(), limit),
    ]);
    return {
      ...results[1],
      results: (results[1].results || []).map(({ payload_json: payloadJson, ...receiptRow }) => ({
        receiptRow,
        payload: JSON.parse(payloadJson),
      })),
    };
  }

  async recordRecoveryRun({ recoveryRunId, scheduledAt, cron, examined, completed, failed, attention, durationMs }) {
    await this.db.prepare(`INSERT INTO recovery_runs
      (recovery_run_id, scheduled_at, cron, examined_count, completed_count, failed_count, attention_count, duration_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(recoveryRunId, scheduledAt, cron, examined, completed, failed, attention, durationMs).run();
  }

}

module.exports = { D1IntakeStore, deriveReceiptToken, publicReceipt, randomId, secureEqual, sha256, stable };
