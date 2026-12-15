import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkerHarness } from './worker-harness.mjs';

const oldReceipt = '2026-001';
const newReceipt = '2026-002';

function seedLine({ database }, receiptNo, type, total, remaining, date = '2026-01-01', studentId = 1) {
  const result = database.prepare(`
    INSERT INTO class_transactions
      (student_id, receipt_no, type, total_classes, remaining_classes, date)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(studentId, receiptNo, type, total, remaining, date);
  return result.lastInsertRowid;
}

function seedUsage({ database }, transactionId, day, charged, { reported = Boolean(charged) } = {}) {
  const date = `2026-02-${String(day).padStart(2, '0')}`;
  const { lastInsertRowid: scheduleId } = database.prepare(`
    INSERT INTO schedules (teacher_id, student_id, student, date, timeslot)
    VALUES (1, 1, 'Test Student', ?, '14:00 - 14:25')
  `).run(date);
  database.prepare(`
    INSERT INTO class_usage (transaction_id, schedule_id, date, time, charged)
    VALUES (?, ?, ?, '14:00 - 14:25', ?)
  `).run(transactionId, scheduleId, date, charged);
  if (reported) {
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

async function receiptBalances(harness, studentId = 1) {
  const lines = await harness.success('GET', `/class-transactions?student_id=${studentId}`);
  const balances = {};
  for (const line of lines) {
    balances[line.receipt_no] = (balances[line.receipt_no] ?? 0) + line.remaining_classes;
  }
  return balances;
}

async function studentCapacity(harness) {
  const rows = await harness.success('GET', '/class-balances?student_id=1');
  assert.equal(rows.length, 1);
  const { balance, reserved, available, needs_review, has_monthly_fee } = rows[0];
  return { balance, reserved, available, needs_review, has_monthly_fee };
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

  assert.deepEqual(await studentCapacity(harness), {
    balance: 7, reserved: 0, available: 7, needs_review: 1, has_monthly_fee: 0,
  });
  assert.equal((await book(harness, 1)).transaction_id, renewal);
  assert.deepEqual(await studentCapacity(harness), {
    balance: 7, reserved: 1, available: 6, needs_review: 1, has_monthly_fee: 0,
  });
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: -3, [newReceipt]: 10 });
  assert.deepEqual(
    await harness.success('GET', `/class-usage?transaction_id=${original}`),
    before,
  );
});

test('booking uses only seven FIFO slots on a 10-class receipt with a 3-class debit', async (t) => {
  const harness = await createWorkerHarness(t);
  const original = seedLine(harness, oldReceipt, 'purchase', 10, 10);
  seedLine(harness, oldReceipt, 'manual', -3, -3);
  const renewal = seedLine(harness, newReceipt, 'purchase', 10, 10, '2026-03-01');

  for (let day = 1; day <= 7; day += 1) {
    assert.equal((await book(harness, day)).transaction_id, original);
  }
  assert.deepEqual(await studentCapacity(harness), {
    balance: 17, reserved: 7, available: 10, needs_review: 0, has_monthly_fee: 0,
  });
  assert.equal((await book(harness, 8)).transaction_id, renewal);
});

test('booking preserves existing excess reservations and uses another receipt', async (t) => {
  const harness = await createWorkerHarness(t);
  const original = seedLine(harness, oldReceipt, 'purchase', 10, 10);
  seedLine(harness, oldReceipt, 'manual', -3, -3);
  const renewal = seedLine(harness, newReceipt, 'purchase', 10, 10, '2026-03-01');
  for (let day = 1; day <= 8; day += 1) seedUsage(harness, original, day, 0);
  const before = await harness.success('GET', `/class-usage?transaction_id=${original}`);

  assert.deepEqual(await studentCapacity(harness), {
    balance: 17, reserved: 8, available: 9, needs_review: 1, has_monthly_fee: 0,
  });
  assert.equal((await book(harness, 1)).transaction_id, renewal);
  assert.deepEqual(
    await harness.success('GET', `/class-usage?transaction_id=${original}`),
    before,
  );
});

test('charged usage without a report does not consume an additional reservation', async (t) => {
  const harness = await createWorkerHarness(t);
  const line = seedLine(harness, oldReceipt, 'purchase', 2, 1);
  seedUsage(harness, line, 1, 1, { reported: false });

  assert.deepEqual(await studentCapacity(harness), {
    balance: 1, reserved: 0, available: 1, needs_review: 0, has_monthly_fee: 0,
  });
  assert.equal((await book(harness, 1)).transaction_id, line);
  assert.deepEqual(await studentCapacity(harness), {
    balance: 1, reserved: 1, available: 0, needs_review: 0, has_monthly_fee: 0,
  });
});

test('active monthly fee permits booking without consuming numeric package capacity', async (t) => {
  const harness = await createWorkerHarness(t);
  const monthlyReceipt = '2026-003';
  const monthly = seedLine(harness, monthlyReceipt, 'monthly-fee', 0, 0);
  harness.database.prepare("UPDATE class_transactions SET status = 'active' WHERE id = ?").run(monthly);

  assert.equal((await book(harness, 1)).transaction_id, monthly);
  assert.deepEqual(await studentCapacity(harness), {
    balance: 0, reserved: 0, available: 0, needs_review: 0, has_monthly_fee: 1,
  });

  seedLine(harness, oldReceipt, 'purchase', 4, 4);
  assert.equal((await book(harness, 2)).transaction_id, monthly);
  assert.deepEqual(await studentCapacity(harness), {
    balance: 4, reserved: 0, available: 4, needs_review: 0, has_monthly_fee: 1,
  });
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

test('remove-slot rejects a receipt with zero free capacity after debits and holds', async (t) => {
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

function seedSecondStudent({ database }) {
  database.exec("INSERT INTO students (id, name) VALUES (2, 'Second Test Student')");
}

function debitBody(type, amount, extra = {}) {
  return { student_id: 1, type, total_classes: amount, receipt_no: oldReceipt, ...extra };
}

function assertRejected(result) {
  assert.ok(result.status >= 400 && result.status < 500, JSON.stringify(result));
}

test('manual debits require an owned receipt, whole classes, and unreserved capacity', async (t) => {
  const harness = await createWorkerHarness(t);
  seedSecondStudent(harness);
  seedLine(harness, newReceipt, 'purchase', 10, 10, '2026-02-01', 2);
  const source = seedLine(harness, oldReceipt, 'purchase', 5, 5);
  seedUsage(harness, source, 1, 0);
  seedUsage(harness, source, 2, 0);

  for (const invalid of [
    debitBody('manual', -4),
    debitBody('manual', -1.5),
    debitBody('manual', 0),
    debitBody('manual', -1, { receipt_no: newReceipt }),
  ]) {
    assertRejected(await harness.request('POST', '/class-transactions', invalid));
  }
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: 5 });
  await harness.success('POST', '/class-transactions', debitBody('manual', -3));
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: 2 });
  assert.deepEqual(await studentCapacity(harness), {
    balance: 2, reserved: 2, available: 0, needs_review: 0, has_monthly_fee: 0,
  });
});

test('refund honors an owned receipt first, then takes the FIFO remainder without touching holds', async (t) => {
  const harness = await createWorkerHarness(t);
  const source = seedLine(harness, oldReceipt, 'purchase', 4, 4);
  seedLine(harness, newReceipt, 'purchase', 2, 2, '2026-02-01');
  seedUsage(harness, source, 1, 0);

  const refund = (amount) => debitBody('refund', amount, { receipt_no: newReceipt });
  assertRejected(await harness.request('POST', '/class-transactions', refund(-6)));
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: 4, [newReceipt]: 2 });
  await harness.success('POST', '/class-transactions', refund(-3));
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: 3, [newReceipt]: 0 });
});

test('concurrent debits cannot both spend the same unreserved capacity', async (t) => {
  const harness = await createWorkerHarness(t);
  const source = seedLine(harness, oldReceipt, 'purchase', 4, 4);
  seedUsage(harness, source, 1, 0);
  const results = await Promise.all([
    harness.request('POST', '/class-transactions', debitBody('manual', -2)),
    harness.request('POST', '/class-transactions', debitBody('manual', -2)),
  ]);

  assert.equal(results.filter(({ status }) => status >= 200 && status < 300).length, 1);
  assert.equal(results.filter(({ status }) => status >= 400 && status < 500).length, 1);
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: 2 });
});

test('transaction edits apply a delta, while receipt rename preserves the entire group and usage', async (t) => {
  const harness = await createWorkerHarness(t);
  const source = seedLine(harness, oldReceipt, 'purchase', 10, 8);
  seedLine(harness, oldReceipt, 'manual', -2, -2);
  seedUsage(harness, source, 1, 1);
  seedUsage(harness, source, 2, 1);
  seedUsage(harness, source, 3, 0);
  const usagePath = `/class-usage?transaction_id=${source}`;
  const before = await harness.success('GET', usagePath);
  const edit = `/class-transactions/${source}`;

  assertRejected(await harness.request('PUT', edit, { total_classes: 4 }));
  assertRejected(await harness.request('PUT', edit, { receipt_no: newReceipt }));
  await harness.success('PUT', edit, { total_classes: 9 });
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: 5 });
  await harness.success('POST', '/receipts/edit', {
    student_id: 1,
    old_receipt_no: oldReceipt,
    new_receipt_no: newReceipt,
    head_id: source,
    date: '2026-01-01',
    transaction_no: '',
    remarks: 'Updated receipt header',
  });
  assert.deepEqual(await receiptBalances(harness), { [newReceipt]: 5 });
  assert.deepEqual(await harness.success('GET', usagePath), before);
});

test('receipt delete deletes a whole unused group and leaves a group with any usage intact', async (t) => {
  const harness = await createWorkerHarness(t);
  const source = seedLine(harness, oldReceipt, 'purchase', 5, 5);
  seedLine(harness, oldReceipt, 'manual', -2, -2);
  seedLine(harness, newReceipt, 'purchase', 5, 5);
  seedLine(harness, newReceipt, 'manual', -2, -2);
  seedUsage(harness, source, 1, 0);

  assert.equal((await harness.request('DELETE', `/class-transactions/${source}`)).status, 409);
  const remove = (receipt_no) => harness.request('POST', '/receipts/delete', { student_id: 1, receipt_no });
  assert.equal((await remove(oldReceipt)).status, 409);
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: 3, [newReceipt]: 3 });
  assert.equal((await remove(newReceipt)).status, 200);
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: 3 });
});

test('a paired transfer settles FIFO debits and the matching receiving credit in one batch', async (t) => {
  const harness = await createWorkerHarness(t);
  seedSecondStudent(harness);
  const source = seedLine(harness, oldReceipt, 'purchase', 4, 4);
  seedLine(harness, newReceipt, 'purchase', 5, 5, '2026-02-01');
  const destination = '2026-003';
  seedLine(harness, destination, 'purchase', 3, 3, '2026-03-01', 2);
  seedUsage(harness, source, 1, 0);
  const transfer = debitBody('transfer', -5, {
    // A transfer honors FIFO even if the client sends a preferred source.
    receipt_no: newReceipt,
    to_student_id: 2,
    to_receipt_no: destination,
    to_notes: 'Test transfer received',
  });

  harness.database.exec(`
    CREATE TRIGGER reject_test_credit BEFORE INSERT ON class_transactions
    WHEN NEW.student_id = 2 AND NEW.type = 'transfer'
    BEGIN SELECT RAISE(ABORT, 'Test target credit rejected'); END;
  `);
  const loggedError = t.mock.method(console, 'error', () => {});
  const failed = await harness.request('POST', '/class-transactions', transfer);
  loggedError.mock.restore();
  assert.ok(failed.status >= 400, JSON.stringify(failed));
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: 4, [newReceipt]: 5 });
  assert.deepEqual(await receiptBalances(harness, 2), { [destination]: 3 });
  harness.database.exec('DROP TRIGGER reject_test_credit');

  await harness.success('POST', '/class-transactions', transfer);
  assert.deepEqual(await receiptBalances(harness), { [oldReceipt]: 1, [newReceipt]: 3 });
  assert.deepEqual(await receiptBalances(harness, 2), { [destination]: 8 });
  const rows = await harness.success('GET', '/class-transactions?student_id=2');
  const credit = rows.find(({ type }) => type === 'transfer');
  assert.equal(credit.total_classes, 5);
  assert.equal(credit.notes, 'Test transfer received');
});
