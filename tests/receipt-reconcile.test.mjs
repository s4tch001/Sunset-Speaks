import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { audit, applyPlan, rollbackPlan } from '../scripts/receipt-reconcile.mjs';
import { createWorkerHarness } from './worker-harness.mjs';

function seedLegacy(db, renewalDate = '2026-02-01') {
  db.prepare(`
    INSERT INTO class_transactions
      (id, student_id, receipt_no, type, total_classes, remaining_classes, date, created_at)
    VALUES
      (1, 1, '2026-001', 'purchase', 5, 0, '2026-01-01', '2026-01-01 09:00:00'),
      (2, 1, '2026-001', 'manual', -2, -2, '', '2026-01-15 09:00:00'),
      (3, 1, '2026-002', 'purchase', 8, 8, ?, ?)
  `).run(renewalDate, renewalDate + ' 09:00:00');
  for (let day = 1; day <= 6; day++) {
    const id = day + 100;
    const date = `2026-03-0${day}`;
    const charge = day < 6 ? 1 : 0;
    db.prepare(`INSERT INTO schedules (id, teacher_id, student_id, student, date, timeslot)
      VALUES (?, 1, 1, 'Fixture', ?, '14:00 - 14:25')`).run(id, date);
    db.prepare(`INSERT INTO class_usage (id, transaction_id, schedule_id, date, charged)
      VALUES (?, ?, ?, ?, ?)`).run(id, charge ? 1 : 3, id, date, charge);
    if (charge) db.prepare(`INSERT INTO reports (id, schedule_id, teacher_id, date, content)
      VALUES (?, ?, 1, ?, 'Legacy report')`).run(id, id, date);
  }
}

function snapshot(db) {
  return {
    transactions: db.prepare('SELECT * FROM class_transactions ORDER BY id').all(),
    usage: db.prepare('SELECT * FROM class_usage ORDER BY id').all(),
    reports: db.prepare('SELECT * FROM reports ORDER BY id').all(),
  };
}

test('reconciliation moves only excess usage and rolls back from a verified local plan', async (t) => {
  const { database } = await createWorkerHarness(t);
  seedLegacy(database);
  const folder = await mkdtemp(join(tmpdir(), 'receipt-reconcile-test-'));
  let local;
  t.after(async () => {
    local?.close();
    await rm(folder, { recursive: true, force: true });
  });
  const filename = join(folder, 'local.sqlite');
  const backup = join(folder, 'before.sqlite');
  database.prepare('VACUUM INTO ?').run(filename);

  const original = snapshot(database);
  const [plan] = audit(database, 1);
  assert.equal(plan.status, 'ready');
  assert.deepEqual(plan.moves.map(({ usage_id }) => usage_id), [104, 105]);
  assert.deepEqual(snapshot(database), original);

  {
    const editor = new DatabaseSync(filename);
    try {
      editor.exec("UPDATE class_transactions SET notes='Edited since audit' WHERE id=1");
      await assert.rejects(applyPlan(filename, plan, backup), /stale/i);
      editor.exec("UPDATE class_transactions SET notes='' WHERE id=1");
    } finally {
      editor.close();
    }
  }
  const rollback = await applyPlan(filename, plan, backup);
  local = new DatabaseSync(filename);
  const repaired = snapshot(local);
  assert.deepEqual(repaired.transactions.map(({ remaining_classes }) => remaining_classes), [2, -2, 6]);
  assert.deepEqual(repaired.usage.map(({ transaction_id }) => transaction_id), [1, 1, 1, 3, 3, 3]);
  assert.deepEqual(repaired.reports, original.reports);
  assert.equal(audit(local, 1)[0].status, 'clean');
  await assert.rejects(applyPlan(filename, plan, join(folder, 'repeated.sqlite')));

  const safetyCopy = new DatabaseSync(backup, { readOnly: true });
  try {
    assert.deepEqual(snapshot(safetyCopy), original);
  } finally {
    safetyCopy.close();
  }
  await rollbackPlan(filename, rollback);
  assert.deepEqual(snapshot(local), original);
});

test('reconciliation leaves questionable legacy chronology and arithmetic for review', async (t) => {
  const { database } = await createWorkerHarness(t);
  seedLegacy(database, '2026-04-01');
  assert.equal(audit(database, 1)[0].status, 'review');
  database.exec("UPDATE class_transactions SET created_at='2026-02-01',date='2026-02-01' WHERE id=3");
  database.exec('UPDATE class_transactions SET remaining_classes=7 WHERE id=3');
  assert.equal(audit(database, 1)[0].status, 'review');
});

const decemberSnapshot = process.env.SUNSET_RECEIPT_SNAPSHOT;
test('December 15 snapshot preserves Ava\'s complete ledger through apply and rollback', {
  skip: decemberSnapshot ? false : 'Set SUNSET_RECEIPT_SNAPSHOT to the December 15 SQL dump',
}, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'receipt-snapshot-test-'));
  const filename = join(folder, 'copy.sqlite');
  let database = new DatabaseSync(':memory:');
  t.after(async () => {
    database?.close();
    await rm(folder, { recursive: true, force: true });
  });
  database.exec(await readFile(decemberSnapshot, 'utf8'));
  const cases = audit(database);
  assert.equal(cases.filter(({ status }) => status === 'ready').length, 10);
  assert.equal(cases.filter(({ status }) => status === 'review').length, 2);
  const plan = cases.find(({ student_id }) => student_id === 26);
  assert.equal(plan.status, 'ready');
  assert.equal(plan.moves.length, 7);
  database.prepare('VACUUM INTO ?').run(filename);
  database.close();
  database = new DatabaseSync(filename);

  const receipts = () => database.prepare(`
    SELECT sum(remaining_classes) AS balance FROM class_transactions
    WHERE student_id=26 GROUP BY receipt_no ORDER BY receipt_no
  `).all().map(({ balance }) => balance);
  const usage = () => database.prepare(`
    SELECT count(*) AS classes, sum(u.charged) AS charged
    FROM class_usage u JOIN class_transactions t ON t.id=u.transaction_id
    WHERE t.student_id=26
  `).get();
  const originalUsage = usage();
  assert.deepEqual(receipts(), [-3, 2, 33]);
  assert.deepEqual({ ...originalUsage }, { classes: 47, charged: 43 });
  const rollback = await applyPlan(filename, plan, join(folder, 'before.sqlite'));
  assert.deepEqual(receipts(), [0, 0, 32]);
  assert.deepEqual(usage(), originalUsage);
  rollbackPlan(filename, rollback);
  assert.deepEqual(receipts(), [-3, 2, 33]);
  assert.deepEqual(usage(), originalUsage);
});
