'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Ajv2020 = require('ajv/dist/2020');
const { READINESS_BLOCKERS } = require('./lib/epic-l-policy2/foundation');

const ROOT = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const json = (relative) => JSON.parse(read(relative));
const checks = [];
function check(name, condition) { assert.ok(condition, `B08B-3 validation failed: ${name}`); checks.push(name); }

const ajv = new Ajv2020({ allErrors: true, strict: false });
const progress = json('data/epic-l-policy2-b08b3-progress.json');
check('B08B-3 progress passes schema', ajv.compile(json('schemas/epic-l-policy2-b08b3-progress.schema.json'))(progress) === true);
check('R3-006 remains operationally blocked without rewriting history', progress.r3WorkItem.itemId === 'R3-006' && /BLOCKED/.test(progress.r3WorkItem.status) && progress.r3WorkItem.historicalBacklogModified === false);
check('all eight readiness blockers remain exact', JSON.stringify(progress.readinessBlockers) === JSON.stringify(READINESS_BLOCKERS));
check('proof resources are distinct and exact', progress.resources.workerName === 'rhino-policy2-intake-proof' && progress.resources.d1Name === 'rhino-policy2-intake-proof' && progress.resources.d1Id === 'b9b9865d-d573-471e-9f6f-7a0ef3c57386');
check('one authenticated tester is recorded without committing identity credentials', progress.resources.authorizedTesterCount === 1 && !read('data/epic-l-policy2-b08b3-progress.json').includes('@'));

const config = json('server/epic-l-policy2-intake/wrangler.jsonc');
const proof = config.env.proof;
check('production configuration remains inactive and nonpublic', config.vars.SERVICE_ENABLED === 'false' && config.workers_dev === false && config.preview_urls === false && config.d1_databases[0].database_id.startsWith('REPLACE_WITH_'));
check('local mode remains isolated synthetic', config.env.local.vars.EXECUTION_MODE === 'isolated-synthetic' && config.env.local.vars.TURNSTILE_MODE === 'synthetic' && config.env.local.workers_dev === false);
check('hosted proof has a distinct execution mode and exact environment guard', proof.vars.EXECUTION_MODE === 'hosted-synthetic-acceptance' && proof.vars.ENVIRONMENT_ID === 'epic-l-policy2-intake-hosted-proof');
check('hosted proof uses only its exact Worker and D1 identities', proof.name === 'rhino-policy2-intake-proof' && proof.d1_databases[0].database_id === 'b9b9865d-d573-471e-9f6f-7a0ef3c57386');
check('hosted proof uses the exact hostname and origin', proof.vars.EXPECTED_HOSTNAME === progress.resources.workerHostname && proof.vars.ALLOWED_ORIGINS === `https://${progress.resources.workerHostname}`);
check('preview URLs remain disabled', proof.preview_urls === false);
check('static assets run through the Worker authorization boundary', proof.assets.run_worker_first === true);
check('single-receipt recovery uses one bounded five-minute trigger', proof.triggers.crons.length === 1 && proof.triggers.crons[0] === '*/5 * * * *' && proof.vars.RECOVERY_CRON === '*/5 * * * *' && proof.vars.RECOVERY_BATCH_SIZE === '1' && proof.vars.MAX_RECOVERY_ATTEMPTS === '5');
check('hosted Turnstile uses remote verification and exact hostname', proof.vars.TURNSTILE_MODE === 'remote' && proof.vars.TURNSTILE_SITE_KEY === progress.resources.turnstileSiteKey && proof.vars.TURNSTILE_EXPECTED_HOSTNAMES === progress.resources.workerHostname);
check('hosted Access uses the supplied team domain and audience', proof.vars.ACCESS_TEAM_DOMAIN === progress.resources.accessTeamDomain && proof.vars.ACCESS_AUD === progress.resources.accessAudience);
check('tester identity and runtime secrets are not plaintext vars', !Object.hasOwn(proof.vars, 'AUTHORIZED_TESTER_EMAIL') && !Object.hasOwn(proof.vars, 'TURNSTILE_SECRET') && !Object.hasOwn(proof.vars, 'RECEIPT_SIGNING_SECRET'));
check('hosted proof permits only controlled synthetic contact identities', proof.vars.SYNTHETIC_EMAIL_ALLOWLIST.split(',').every((value) => value.endsWith('.invalid')));
check('attachments remain disabled in every configuration', config.vars.ATTACHMENTS_ENABLED === 'false' && config.env.local.vars.ATTACHMENTS_ENABLED === 'false' && proof.vars.ATTACHMENTS_ENABLED === 'false');

const worker = read('server/epic-l-policy2-intake/worker.mjs');
const access = read('server/epic-l-policy2-intake/access-auth.js');
const requestBody = read('server/epic-l-policy2-intake/request-body.js');
const store = read('server/epic-l-policy2-intake/d1-store.js');
const adapter = read('server/epic-l-policy2-intake/domain-adapter.js');
const migration = read('migrations/epic-l-policy2-intake/0002_hosted_recovery.sql');
const browser = read('server/epic-l-policy2-intake/public/intake.js');
check('Access JWT is cryptographically verified against remote JWKS', access.includes('/cdn-cgi/access/certs') && access.includes("header.alg !== 'RS256'") && access.includes('crypto.subtle.verify'));
check('Access validates issuer audience time and exact tester', ['claims.iss', 'audienceIncludes', 'claims.exp', 'claims.nbf', 'AUTHORIZED_TESTER_EMAIL'].every((term) => access.includes(term)));
check('Worker authorizes before every route and static asset', /verifyAccessRequest\(request, env\)[\s\S]*route\(request, env\)/.test(worker));
check('unknown execution modes fail closed', worker.includes('ENVIRONMENT_CONFIGURATION_INVALID') && worker.includes("throw new IntakeValidationError('SERVICE_INACTIVE'"));
check('hosted synthetic values are enforced server side', worker.includes('requireSyntheticHostedPayload') && worker.includes('SYNTHETIC_DATA_REQUIRED'));
check('bounded reader does not use unbounded request json or text', requestBody.includes('request.body.getReader()') && requestBody.includes('total > maximumBytes') && !/request\.(json|text)\(\)/.test(requestBody));
check('content type is exact and announced oversize is rejected', requestBody.includes('CONTENT_TYPE_REQUIRED') && requestBody.includes('REQUEST_TOO_LARGE'));
check('hosted network identity uses Cloudflare platform metadata only', worker.includes("request.headers.get('CF-Connecting-IP')") && !/X-Forwarded-For|X-Real-IP/i.test(worker));
check('network evidence is hashed and expired rows are cleaned in the bounded recovery batch', store.includes('sha256(rateKey)') && store.includes("DELETE FROM intake_rate_windows WHERE expires_at < ?") && /listRecoverable[\s\S]*this\.db\.batch/.test(store));
check('deployment guard binds execution mode to exact D1 purpose', migration.includes('deployment_guards') && store.includes('verifyDeploymentGuard') && store.includes('EPIC_L_POLICY2_PRIVATE_INTAKE_PROOF'));
check('receipt capabilities expire revoke and version', ['receipt_token_version', 'receipt_token_expires_at', 'receipt_token_revoked_at'].every((term) => migration.includes(term) && store.includes(term)));
check('receipt tokens never appear in URL routing', worker.includes("request.headers.get('Authorization')") && !/searchParams.*receipt|receiptToken.*pathname/.test(worker));
check('recovery is scheduled without a hosted HTTP authority', worker.includes('async scheduled') && worker.includes('controller.cron') && !worker.includes("'/v1/recovery'"));
check('recovery isolates per-record failures', /for \(const row of listed.results \|\| \[\]\)[\s\S]*try[\s\S]*catch/.test(worker));
check('recovery uses leases bounded retries and staff attention', ['PROCESSING_LEASE_EXPIRED', 'MAX_RECOVERY_ATTEMPTS', 'attention_required', 'retry_after_epoch'].every((term) => `${worker}${store}${migration}`.includes(term)));
check('stale finalization remains transaction guarded', store.includes('processing_commit_guards') && read('migrations/epic-l-policy2-intake/0001_private_intake.sql').includes('processing_commit_guard_current_attempt'));
check('machine versions remain unknown until clarified', adapter.includes("productVersion: 'UNKNOWN_REQUIRES_CLARIFICATION'") && adapter.includes("machineVersion: null"));
check('machine limit is governed and supports continuation', worker.includes('MAX_MACHINES_PER_SUBMISSION') && read('server/epic-l-policy2-intake/validation.js').includes('Additional machines can be sent in another registration'));
check('browser uses explicit retry after expiry error and timeout, and resets after submission', ["retry: 'never'", "'refresh-expired': 'never'", "'refresh-timeout': 'never'", 'expired-callback', 'error-callback', 'timeout-callback', 'finally', 'resetTurnstile(form)'].every((term) => browser.includes(term)));
check('hosted and theme intake share the same browser verification behavior', browser === read('assets/rhino-policy2-private-intake.js'));
check('browser preserves retry idempotency for unchanged content', browser.includes('submissionFingerprint') && /if \(form\.dataset\.submissionFingerprint !== fingerprint\)/.test(browser));
check('hosted interface visibly prohibits real information', read('server/epic-l-policy2-intake/public/index.html').includes('Do not enter real customer or machine information'));
check('operational routes remain denied', worker.includes("url.pathname === '/v1/activate'") && worker.includes("url.pathname.startsWith('/v1/private/')") && worker.includes('ATTACHMENTS_DISABLED'));
check('synthetic failure headers remain local only', worker.includes("env.EXECUTION_MODE === 'isolated-synthetic' ? request.headers.get('X-B08B2-Failure') : null"));
check('package exposes B08B-3 unit browser and aggregate gates', ['test:epic-l-policy2-b08b3', 'test:epic-l-policy2-b08b3-ui', 'validate:epic-l-policy2-b08b3'].every((name) => json('package.json').scripts[name]));
check('architecture distinguishes hosted proof from production', /hosted synthetic acceptance/.test(read('docs/architecture/epic-l-policy2-hosted-private-intake-b08b3.md')) && /not production/.test(read('docs/architecture/epic-l-policy2-hosted-private-intake-b08b3.md')));
check('implementation record retains operational block', /R3-006 remains operationally blocked/.test(read('docs/project/implementation-records/epic-l-policy2-b08b3.md')));

const preserved = json('data/epic-l-policy2-b06-preserved-paths.json');
check('all 39 protected paths retain exact SHA-256 hashes', preserved.paths.length === 39 && preserved.paths.every((item) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, item.path))).digest('hex').toUpperCase() === item.sha256));

console.log(`Epic L Policy 2.0 B08B-3 artifact checks passed: ${checks.length}/${checks.length}`);
console.log('Production activations: 0; Shopify mutations: 0; notifications: 0; customer decisions: 0; resource publications: 0.');
