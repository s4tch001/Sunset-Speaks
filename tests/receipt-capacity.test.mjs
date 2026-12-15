import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkerHarness } from './worker-harness.mjs';

const oldReceipt = '2026-001';
const newReceipt = '2026-002';

function seedLine({ database }, receiptNo, type, total, remaining, date = '2026-01-01') {
  const result = database.prepare(`
    INSERT INTO class_transactions
      (student_id, receipt_no, type, total_classes, remaining_classes, date)
    VALUES (1, ?, ?, ?, ?, ?)
  `).run(receiptNo, type, total, remaining, date);
  return result.lastInsertRowid;
}

function seedUsage({ database }, transactionId, day, charged) {
  const date = `2026-02-${String(day).padStart(2, '0')}`;
  const { lastInsertRowid: scheduleId } = database.prepare(`
    INSERT INTO schedules (teacher_id, student_id, student, date, timeslot)
    VALUES (1, 1, 'Test Student', ?, '14:00 - 14:25')
  `).run(date);
  database.prepare(`
    INSERT INTO class_usage (transaction_id, schedule_id, date, time, charged)
    VALUES (?, ?, ?, '14:00 - 14:25', ?)
  `).run(transactionId, scheduleId, date, charged);
  if (charged) {
    database.prepare(`
      INSERT INTO reports (teacher_id, schedule_id, date) VALUES (1, ?, ?)
    `).run(scheduleId, date);
  }
  return scheduleId;
}

async function book(harness, day) {
  const { id } = await harness.success('POST', '/schedules', {
    teacher_id: 1,
    student_id: 1,
    date: `2026-04-${String(day).padStart(2, '0')}`,
    timeslot: '14:00 - 14:25',
  });
  const usages = await harness.success('GET', `/class-usage?schedule_id=${id}`);
  assert.equal(usages.length, 1);
  return usages[0];
}

async function receiptBalances(harness) {
  const lines = await harness.success('GET', '/class-transactions?student_id=1');
  const balances = {};
  for (const line of lines) {
    balances[line.receipt_no] = (balances[line.receipt_no] ?? 0) + line.remaining_classes;
  }
  return balances;
}

test('the Worker harness exercises authentication and rolls back a failed D1 batch', async (t) => {
  const harness = await createWorkerHarness(t);
  assert.equal(
    (await harness.request('GET', '/class-transactions', undefined, { authenticated: false })).status,
    401,
  );
  const { DB } = harness.env;
  await assert.rejects(DB.batch([
    DB.prepare("INSERT INTO students (id, name) VALUES (2, 'Batch Student')"),
    DB.prepare("INSERT INTO students (id, name) VALUES (2, 'Duplicate ID')"),
  ]), /UNIQUE constraint failed/);
  assert.equal(await DB.prepare('SELECT id FROM students WHERE id = 2').first(), null);
});

test('booking uses a later receipt after 16 charges and a signed 3-class debit on the old receipt', async (t) => {
  const harness = await createWorkerHarness(t);
  const original = seedLine(harness, oldReceipt, 'purchase', 16, 0);
  seedLine(harness, oldReceipt, 'manual', -3, -3);
  const renewal = seedLine(harness, newReceipt, 'purchase', 10, 10, '2026-03-01');
  for (let day = 1; day <= 16; day += 1) seedUsage(harness, original, day, 1);
  const before = await harness.success('GET', `/class-usage?transaction_id=${original}`);

  assert.equal((await book(harness, 1)).transaction_id, renewal);
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: -3, [newReceipt]: 10 });
  assert.deepEqual(
    await harness.success('GET', `/class-usage?transaction_id=${original}`),
    before,
  );
});

test('booking uses only seven FIFO slots on a 10-class receipt with a 3-class debit', {
  todo: 'Reservations currently ignore the signed receipt balance when choosing a transaction',
}, async (t) => {
  const harness = await createWorkerHarness(t);
  const original = seedLine(harness, oldReceipt, 'purchase', 10, 10);
  seedLine(harness, oldReceipt, 'manual', -3, -3);
  const renewal = seedLine(harness, newReceipt, 'purchase', 10, 10, '2026-03-01');

  for (let day = 1; day <= 7; day += 1) {
    assert.equal((await book(harness, day)).transaction_id, original);
  }
  assert.equal((await book(harness, 8)).transaction_id, renewal);
});

test('booking preserves existing excess reservations and uses another receipt', {
  todo: 'Reservations currently ignore the signed receipt balance when choosing a transaction',
}, async (t) => {
  const harness = await createWorkerHarness(t);
  const original = seedLine(harness, oldReceipt, 'purchase', 10, 10);
  seedLine(harness, oldReceipt, 'manual', -3, -3);
  const renewal = seedLine(harness, newReceipt, 'purchase', 10, 10, '2026-03-01');
  for (let day = 1; day <= 8; day += 1) seedUsage(harness, original, day, 0);
  const before = await harness.success('GET', `/class-usage?transaction_id=${original}`);

  assert.equal((await book(harness, 1)).transaction_id, renewal);
  assert.deepEqual(
    await harness.success('GET', `/class-usage?transaction_id=${original}`),
    before,
  );
});

test('remove-slot removes a free slot and preserves existing charges and holds', async (t) => {
  const harness = await createWorkerHarness(t);
  const original = seedLine(harness, oldReceipt, 'purchase', 10, 9);
  seedLine(harness, oldReceipt, 'manual', -3, -3);
  seedUsage(harness, original, 1, 1);
  for (let day = 2; day <= 6; day += 1) seedUsage(harness, original, day, 0);
  const before = await harness.success('GET', `/class-usage?transaction_id=${original}`);

  await harness.success('POST', `/class-transactions/${original}/remove-slot`);
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: 5 });
  assert.deepEqual(
    await harness.success('GET', `/class-usage?transaction_id=${original}`),
    before,
  );
});

test('remove-slot rejects a receipt with zero free capacity after debits and holds', {
  todo: 'Trash currently checks only the positive transaction line',
}, async (t) => {
  const harness = await createWorkerHarness(t);
  const original = seedLine(harness, oldReceipt, 'purchase', 10, 9);
  seedLine(harness, oldReceipt, 'manual', -3, -3);
  seedUsage(harness, original, 1, 1);
  for (let day = 2; day <= 7; day += 1) seedUsage(harness, original, day, 0);
  const before = await harness.success('GET', `/class-usage?transaction_id=${original}`);

  const result = await harness.request('POST', `/class-transactions/${original}/remove-slot`);
  assert.ok(result.status >= 400 && result.status < 500, JSON.stringify(result));
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: 6 });
  assert.deepEqual(
    await harness.success('GET', `/class-usage?transaction_id=${original}`),
    before,
  );
});
