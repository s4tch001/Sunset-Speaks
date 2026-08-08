import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  PERMISSION_KEYS,
  completeLegacyPermissions,
  parseStoredPermissions,
  requiredRemainingPermissions,
} from '../worker-policy.mjs';
import {
  makeStudentSelection,
  selectedStudentById,
  sameStudent,
} from '../frontend/src/lib/studentIdentity.js';

test('master admin always receives every permission', () => {
  const perms = parseStoredPermissions('', true);
  assert.deepEqual(Object.keys(perms), PERMISSION_KEYS);
  assert.equal(Object.values(perms).every(Boolean), true);
});

test('runtime permission parsing fails closed for missing or malformed rows', () => {
  assert.equal(Object.values(parseStoredPermissions('', false)).some(Boolean), false);
  assert.equal(Object.values(parseStoredPermissions('{bad json', false)).some(Boolean), false);
});

test('legacy permission migration preserves existing admin access and completes every key', () => {
  const migrated = completeLegacyPermissions('{"view_classes":false}', false, true);
  assert.equal(migrated.view_classes, false);
  assert.equal(migrated.view_modify, true);
  assert.deepEqual(Object.keys(migrated), PERMISSION_KEYS);

  const noOldRow = completeLegacyPermissions(null, false, false);
  assert.equal(Object.values(noOldRow).every(Boolean), true);
});

test('remaining-class API policy requires the parent permission plus the exact operation permission', () => {
  assert.deepEqual(requiredRemainingPermissions('POST', '/class-transactions'), {
    all: ['view_classes', 'view_modify'],
    any: [],
  });
  assert.deepEqual(requiredRemainingPermissions('GET', '/annual-summary'), {
    all: ['view_classes', 'view_yearly'],
    any: [],
  });
  assert.deepEqual(requiredRemainingPermissions('GET', '/class-transactions'), {
    all: ['view_classes'],
    any: ['view_modify', 'view_receipts', 'view_yearly'],
  });
  assert.equal(requiredRemainingPermissions('GET', '/schedules'), null);
});

test('student identity uses IDs even when display names are duplicated', () => {
  const students = [
    { id: 11, name: 'Alex' },
    { id: 29, name: 'Alex' },
  ];
  assert.deepEqual(selectedStudentById(students, 29), students[1]);
  assert.equal(sameStudent({ id: 11, name: 'Alex' }, { id: 29, name: 'Alex' }), false);
  assert.deepEqual(makeStudentSelection(students[1]), { id: 29, name: 'Alex' });
});

test('typed display text without a selected ID never becomes an identity', () => {
  assert.deepEqual(makeStudentSelection({ id: 0, name: 'Alex' }), { id: 0, name: 'Alex' });
  assert.equal(selectedStudentById([{ id: 4, name: 'Alex' }], 0), null);
});

test('the public schema contains structure only, never restoreable application data', async () => {
  const sql = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
  assert.match(sql, /^CREATE TABLE/m);
  assert.doesNotMatch(sql, /^INSERT INTO/m);
  assert.doesNotMatch(sql, /^INSERT INTO ["`]sessions["`]/im);
});
