'use strict';

const { profiles, STAFF } = require('./authorization');
const { individuals } = require('./responsibilities');

const LOCAL_MODE = 'b09b-loopback-synthetic';
const LOCAL_ISSUER = 'https://b09b-local-fixtures.cloudflareaccess.com';
const LOCAL_AUDIENCE = 'b09b-local-staff-application';
const ADMIN = 'staff_syn_ad91f520aa';
const PENDING = 'staff_syn_69610fecde';
const UNBOUND = 'staff_syn_67178bcd09';
const SERVICE = 'staff_syn_svc49b2f10';
const ALGORITHM = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const KEY_ID = 'b09b-local-ephemeral';
const fixtures = Object.freeze([
  ...profiles.map((profile) => ({ ...profile, state: profile.revoked ? 'REVOKED' : 'ACTIVE', type: 'human' })),
  { id: ADMIN, label: 'Identity administrator', scope: 'all', grants: ['identity-admin'], state: 'ACTIVE', type: 'human' },
  { id: PENDING, label: 'Pending employee', scope: 'assigned', grants: ['case', 'note', 'transition'], state: 'PENDING', type: 'human' },
  { id: SERVICE, label: 'Service principal fixture', scope: 'all', grants: [], state: 'PENDING', type: 'service' },
  { id: UNBOUND, label: 'Authenticated without a binding', grants: [], state: 'UNBOUND', type: 'human' },
]);
const C1 = Object.freeze({
  avery: 'staff_syn_c100000001', veronica: 'staff_syn_c100000002', stephanie: 'staff_syn_c100000003',
  sarah: 'staff_syn_c100000004', kevin: 'staff_syn_c100000005', warehouse_employee: 'staff_syn_c100000006',
  warehouse_second: 'staff_syn_c100000007', warehouse_shared: 'staff_syn_c100000008', vejdi: 'staff_syn_c100000009',
  pending: 'staff_syn_c100000010',
});
const warehouse = individuals.find(({ id }) => id === 'warehouse_employee');
const responsibilityFixtures = Object.freeze([
  ...individuals.map((role) => ({
    id: C1[role.id], role: role.id, label: role.label, type: 'human', department: role.department,
    grants: role.grants, automatic: true, state: role.administrative ? 'PENDING' : 'ACTIVE',
  })),
  { id: C1.warehouse_second, role: warehouse.id, label: 'Warehouse employee · second individual', type: 'human',
    department: warehouse.department, grants: warehouse.grants, state: 'ACTIVE' },
  { id: C1.pending, role: warehouse.id, label: 'Warehouse employee · awaiting approval', type: 'human',
    department: warehouse.department, grants: warehouse.grants, state: 'PENDING' },
  { id: C1.warehouse_shared, label: 'Warehouse mailbox', type: 'human', notificationOnly: true, state: 'UNBOUND' },
  { id: C1.vejdi, label: 'Vejdi', type: 'human', external: true, state: 'UNBOUND' },
]);

function signingInput(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

async function signFixture(privateJwk, id, claims = {}) {
  const entry = [...fixtures, ...responsibilityFixtures].find((candidate) => candidate.id === id);
  if (!entry) throw new Error('Unknown synthetic subject');
  const now = Math.floor(Date.now() / 1000);
  const base = { iss: LOCAL_ISSUER, aud: [LOCAL_AUDIENCE], type: 'app', iat: now, exp: now + 3600 };
  const identity = entry.type === 'service' ? { sub: '', common_name: entry.id } : { sub: entry.id, email: 'fixture@example.invalid' };
  const pending = `${signingInput({ alg: 'RS256', kid: KEY_ID })}.${signingInput({ ...base, ...identity, ...claims })}`;
  const key = await crypto.subtle.importKey('jwk', privateJwk, ALGORITHM, false, ['sign']);
  const signature = await crypto.subtle.sign(ALGORITHM.name, key, new TextEncoder().encode(pending));
  return `${pending}.${Buffer.from(signature).toString('base64url')}`;
}

module.exports = { ADMIN, PENDING, UNBOUND, SERVICE, LOCAL_MODE, LOCAL_ISSUER, LOCAL_AUDIENCE, KEY_ID, ALGORITHM,
  fixtures, signFixture, STAFF, C1, responsibilityFixtures };
