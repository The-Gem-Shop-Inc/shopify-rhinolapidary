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
function check(name, condition) { assert.ok(condition, `B08B-2 validation failed: ${name}`); checks.push(name); }

const ajv = new Ajv2020({ allErrors: true, strict: false });
const decision = json('data/epic-l-policy2-b08b1-transport-decision.json');
check('B08B-1 decision passes schema', ajv.compile(json('schemas/epic-l-policy2-b08b1-transport-decision.schema.json'))(decision) === true);
check('Forms transport is rejected in favor of dedicated intake', decision.disposition === 'FORMS_TRANSPORT_REJECTED' && decision.selectedSuccessor === 'DEDICATED_PRIVATE_WORKER_D1_TURNSTILE_INTAKE');
check('observed Forms and both handoff failures are explicit', ['formsOwnedRecordVisibility', 'appOwnedFlowHandoff', 'merchantOwnedFlowHandoff'].every((key) => decision.observed[key] === 'FAILED'));
check('successful direct API control is distinguished from failed handoffs', decision.observed.directApiControl === 'SUCCEEDED');
check('unperformed deletion and reliability proof remain unresolved', decision.notPerformed.length >= 3 && decision.productOwnerConfirmation.syntheticSubmissionCustomerDeletion === 'UNCONFIRMED');
check('Product Owner disabled the synthetic form and workflow', decision.productOwnerConfirmation.syntheticFormDisabled && decision.productOwnerConfirmation.flowWorkflowDisabled);

const progress = json('data/epic-l-policy2-b08b2-progress.json');
check('B08B-2 progress passes schema', ajv.compile(json('schemas/epic-l-policy2-b08b2-progress.schema.json'))(progress) === true);
check('all eight readiness blockers remain exact', JSON.stringify(progress.readinessBlockers) === JSON.stringify(READINESS_BLOCKERS));
check('R3-006 remains in progress and historical backlog is untouched', progress.r3WorkItem.status === 'IN_PROGRESS_DEDICATED_INTAKE_LOCAL_PROOF' && progress.r3WorkItem.historicalBacklogModified === false);
check('related PBIs distinguish local engineering from activation', Object.values(progress.pbiStatus).every((status) => /NOT_ACTIVE|NOT_OPERATIONAL|NOT_DEPLOYED|BLOCKED/.test(status)));
check('all production activation evidence is zero', Object.values(progress.activationEvidence).every((value) => value === 0));
check('executed acceptance counts are recorded', progress.testEvidence.positiveAssertions === 15 && progress.testEvidence.negativeOperationRejections === 23 && progress.testEvidence.browserTests === 6);

const migration = read('migrations/epic-l-policy2-intake/0001_private_intake.sql');
check('migration covers receipts attempts commands and domain records', ['intake_receipts', 'processing_attempts', 'domain_commands', 'private_registrations', 'private_support_cases'].every((name) => migration.includes(`CREATE TABLE ${name}`)));
check('contact and private payload are separated', migration.includes('CREATE TABLE private_contact_values') && migration.includes('CREATE TABLE private_submission_payloads'));
check('private audit history is append only', migration.includes('private_events_no_update') && migration.includes('private_events_no_delete'));
check('database enforces idempotency and command uniqueness', /idempotency_key TEXT NOT NULL UNIQUE/.test(migration) && /command_id TEXT NOT NULL UNIQUE/.test(migration));
check('database cannot represent production or customer activation authority', /production_authority INTEGER NOT NULL DEFAULT 0 CHECK \(production_authority = 0\)/.test(migration) && /customer_activation_permitted INTEGER NOT NULL DEFAULT 0 CHECK \(customer_activation_permitted = 0\)/.test(migration));

const worker = read('server/epic-l-policy2-intake/worker.mjs');
const store = read('server/epic-l-policy2-intake/d1-store.js');
const adapter = read('server/epic-l-policy2-intake/domain-adapter.js');
const validation = read('server/epic-l-policy2-intake/validation.js');
const turnstile = read('server/epic-l-policy2-intake/turnstile.js');
const requestBody = read('server/epic-l-policy2-intake/request-body.js');
const config = read('server/epic-l-policy2-intake/wrangler.jsonc');
check('Worker exposes only registration support catalog receipt and health routes', ['/v1/intake/registration', '/v1/intake/support', '/v1/catalog', '/v1/receipts/', '/health'].every((route) => worker.includes(route)));
check('private records and activation are independently denied server side', worker.includes("url.pathname.startsWith('/v1/private/')") && worker.includes("url.pathname === '/v1/activate'"));
check('attachment endpoint remains disabled', worker.includes('ATTACHMENTS_DISABLED') && config.includes('"ATTACHMENTS_ENABLED": "false"'));
check('requests require JSON size limits and explicit origins', requestBody.includes('CONTENT_TYPE_REQUIRED') && requestBody.includes('REQUEST_TOO_LARGE') && worker.includes('ORIGIN_NOT_ALLOWED') && worker.includes('readBoundedJson'));
check('public diagnostics do not expose private payloads', !/payload_json|private_contact_values|record_json/.test(worker) && /productionAuthority: false/.test(worker));
check('strict validation rejects unknown fields and limits machine count', validation.includes('rejectUnknownKeys') && validation.includes('body.machines.length > 5'));
check('machine identities are resolved from accepted catalog server side', adapter.includes('epic-l-policy2-shopify-product-snapshot-2026-11-23.json') && adapter.includes('ExactProductVariantCatalog'));
check('draft catalog products cannot be selected', adapter.includes("lifecycleStatus === 'ACTIVE'"));
check('B08A normalization registration support and safety services are reused', ['SubmissionIngestionService', 'MachineRegistrationService', 'GovernedSupportIntakeService', 'SupportSafetyService'].every((name) => adapter.includes(name)));
check('production bundle adapter has no filesystem or fixture dependency', !/node:fs|submission-ingestion-fixture|syntheticAuthentication/.test(adapter));
check('raw support narrative remains in private payload not older synthetic service', adapter.includes('SYNTHETIC_PRIVATE_INTAKE_NARRATIVE_RECORDED') && !/issueSummary: payload\.summary/.test(adapter));
check('durable receipt batch precedes governed processing', store.includes('DURABLE_RECEIPT_COMMITTED') && /createOrRecoverReceipt\(payload\)[\s\S]*processReceipt\(store, opened/.test(worker));
check('final domain projection and receipt state use one D1 batch', /async finalize[\s\S]*await this\.db\.batch\(statements\)/.test(store));
check('optimistic claim and processing lease guard concurrent work', store.includes('WHERE receipt_id = ? AND version = ?') && store.includes('lease_expires_at'));
check('stale finalization is rejected by a database commit guard', migration.includes('processing_commit_guard_current_attempt') && store.includes('INSERT INTO processing_commit_guards'));
check('idempotency conflict compares canonical payload digest', store.includes('existing.payload_digest !== payloadDigest') && store.includes('IDEMPOTENCY_CONFLICT'));
check('Turnstile validation uses canonical Siteverify and checks action hostname', turnstile.includes('https://challenges.cloudflare.com/turnstile/v0/siteverify') && turnstile.includes('TURNSTILE_ACTION_MISMATCH') && turnstile.includes('TURNSTILE_HOSTNAME_MISMATCH'));
check('synthetic Turnstile is isolated from normal execution', turnstile.includes("env.EXECUTION_MODE !== 'isolated-synthetic'") && turnstile.includes('SYNTHETIC_TURNSTILE_FORBIDDEN'));
check('Turnstile replay evidence is durable', migration.includes('CREATE TABLE turnstile_redemptions') && store.includes('TURNSTILE_TOKEN_REPLAYED'));
check('rate limiting is stored and bounded', migration.includes('CREATE TABLE intake_rate_windows') && worker.includes('applyRateLimit'));
check('normal Worker configuration is inactive and nonpublic', config.includes('"SERVICE_ENABLED": "false"') && config.includes('"workers_dev": false') && config.includes('"preview_urls": false'));
check('configuration contains no provisioned D1 identity', config.includes('REPLACE_WITH_SEPARATELY_AUTHORIZED_D1_DATABASE_ID'));

const section = read('sections/rhino-policy2-private-intake.liquid');
check('native section defaults inactive', section.includes('"id": "enable_private_intake"') && section.includes('"default": false'));
check('native section requires enablement endpoint and Turnstile key', /enable_private_intake and section\.settings\.service_url != blank and section\.settings\.turnstile_site_key != blank/.test(section));
check('native section includes registration support and repeatable machines', section.includes('data-intake-form="REGISTRATION"') && section.includes('data-intake-form="SUPPORT"') && section.includes('data-add-machine'));
check('browser code sends no GIDs roles or domain status', !/productGid|variantGid|staffRole|SAFETY_HOLD|IDENTITY_VERIFICATION_REQUIRED/.test(read('assets/rhino-policy2-private-intake.js')));
check('local and theme scripts are the same reusable component', read('assets/rhino-policy2-private-intake.js').trimEnd() === read('server/epic-l-policy2-intake/public/intake.js').trimEnd());
check('local and theme styles are the same reusable component', read('assets/rhino-policy2-private-intake.css').trimEnd() === read('server/epic-l-policy2-intake/public/intake.css').trimEnd());

const pkg = json('package.json');
check('package exposes demo test browser and aggregate gates', ['demo:epic-l-policy2-b08b2', 'test:epic-l-policy2-b08b2', 'test:epic-l-policy2-b08b2-ui', 'validate:epic-l-policy2-b08b2'].every((name) => pkg.scripts[name]));
check('architecture records free limits deployment prerequisites and R2 deferral', /100,000 requests\/day/.test(read('docs/architecture/epic-l-policy2-dedicated-private-intake-b08b2.md')) && /R2 Standard/.test(read('docs/architecture/epic-l-policy2-dedicated-private-intake-b08b2.md')) && /Future deployment requires separate authorization/.test(read('docs/architecture/epic-l-policy2-dedicated-private-intake-b08b2.md')));

const preserved = json('data/epic-l-policy2-b06-preserved-paths.json');
check('all 39 protected paths retain exact SHA-256 hashes', preserved.paths.length === 39 && preserved.paths.every((item) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, item.path))).digest('hex').toUpperCase() === item.sha256));

assert.equal(checks.length, 48);
console.log(`Epic L Policy 2.0 B08B-2 artifact checks passed: ${checks.length}/${checks.length}`);
console.log('External provider calls: 0; Cloudflare provisions: 0; deployments: 0; Shopify mutations: 0; activations: 0.');
