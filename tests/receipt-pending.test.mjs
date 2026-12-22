import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker.js';
import { createWorkerHarness } from './worker-harness.mjs';

const receipt = '2026-001';
const getReports = (harness) => harness.success('GET', '/reports');
const getDrafts = (harness) => harness.success('GET', '/report-drafts');
const getUsage = (harness, id) => harness.success('GET', `/class-usage?schedule_id=${id}`);

test('opening a monthly enrollment preserves an earlier funded package reservation', async (t) => {
  const harness = await createWorkerHarness(t);
  const { id: funding } = await credit(harness, 2);
  const date = '2026-04-02';
  const { id } = await harness.success('POST', '/schedules', {
    teacher_id: 1, student_id: 1, date, timeslot: '14:00 - 14:25',
  });
  const [reserved] = await getUsage(harness, id);
  assert.equal(reserved.transaction_id, funding);
  await credit(harness, 0, { type: 'monthly-fee', receipt_no: '2026-002', status: 'active' });
  await report(harness, { id, date });
  const [charged] = await getUsage(harness, id);
  assert.equal(charged.id, reserved.id);
  assert.equal(charged.transaction_id, funding);
  assert.equal(charged.charged, 1);
  assert.equal((await capacity(harness)).balance, 1);
  assert.equal((await capacity(harness)).pending_charges, 0);
});

function record(harness, id) {
  return harness.database.prepare('SELECT * FROM pending_class_charges WHERE schedule_id = ?').get(id);
}

function reportBody({ id, date }) {
  return { schedule_id: id, date, teacher_id: 1, content: 'Test lesson complete.',
    images: ['reports/start.webp', 'reports/end.webp'], image_groups: ['start', 'end'] };
}

function report(harness, lesson) {
  return harness.success('POST', '/reports', reportBody(lesson));
}

function unreserved({ database }, date) {
  const { lastInsertRowid: id } = database.prepare(`
    INSERT INTO schedules (teacher_id, student_id, student, date, timeslot)
    VALUES (1, 1, 'Test Student', ?, '14:00 - 14:25')
  `).run(date);
  return { id, date };
}

function credit(harness, total_classes, options = {}) {
  return harness.success('POST', '/class-transactions', {
    type: 'purchase', student_id: 1, receipt_no: receipt, date: '2026-04-01', total_classes, ...options,
  });
}

async function capacity(harness) {
  const [student] = await harness.success('GET', '/class-balances?student_id=1');
  const { balance, reserved, available, pending_charges } = student;
  return { balance, reserved, available, pending_charges };
}

test('two unfunded reports settle against a later ten-class purchase without duplicate charges', async (t) => {
  const harness = await createWorkerHarness(t);
  const lessons = ['2026-03-02', '2026-03-01'].map((date) => unreserved(harness, date));
  const firstReport = await report(harness, lessons[0]);
  assert.equal(firstReport.pending, true);
  assert.equal((await report(harness, lessons[0])).id, firstReport.id);
  assert.equal((await report(harness, lessons[1])).pending, true);
  assert.equal(record(harness, lessons[0].id).status, 'pending');
  assert.equal((await getReports(harness)).length, 2);
  assert.deepEqual(await capacity(harness), { balance: 0, reserved: 0, available: 0, pending_charges: 2 });

  const purchase = await credit(harness, 10);
  for (const { id } of lessons) {
    const pending = record(harness, id);
    assert.equal(pending.status, 'settled');
    assert.equal(pending.settled_transaction_id, purchase.id);
    const usage = await getUsage(harness, id);
    assert.equal(usage.length, 1);
    assert.equal(usage[0].transaction_id, purchase.id);
    assert.equal(usage[0].charged, 1);
  }
  assert.equal((await report(harness, lessons[0])).id, firstReport.id);
  await harness.success('PUT', `/reports/${firstReport.id}`, { ...reportBody(lessons[0]), content: 'Updated report.' });
  assert.equal((await getReports(harness)).length, 2);
  assert.deepEqual(await capacity(harness), { balance: 8, reserved: 0, available: 8, pending_charges: 0 });
});

test('partial settlement uses the oldest report class and preserves established holds', async (t) => {
  const harness = await createWorkerHarness(t);
  const { id: heldReceipt } = await credit(harness, 1);
  const held = await harness.success('POST', '/schedules', {
    teacher_id: 1, student_id: 1, date: '2026-04-09', timeslot: '14:00 - 14:25',
  });
  const futureHold = await getUsage(harness, held.id);
  assert.equal(futureHold[0].transaction_id, heldReceipt);
  const open = unreserved(harness, '2026-03-01');
  const newer = unreserved(harness, '2026-03-03');
  const older = unreserved(harness, '2026-03-02');
  await report(harness, newer);
  await report(harness, older);

  await credit(harness, 1, { type: 'manual' });
  assert.equal(record(harness, older.id).status, 'settled');
  assert.equal(record(harness, newer.id).status, 'pending');
  assert.deepEqual(await getUsage(harness, open.id), []);
  assert.deepEqual(await getUsage(harness, held.id), futureHold);
  assert.deepEqual(await capacity(harness), { balance: 1, reserved: 1, available: 0, pending_charges: 1 });

  await credit(harness, 2, { type: 'manual' });
  assert.equal(record(harness, newer.id).status, 'settled');
  assert.equal((await getUsage(harness, open.id))[0].charged, 0);
  assert.deepEqual(await getUsage(harness, held.id), futureHold);
  assert.deepEqual(await capacity(harness), { balance: 2, reserved: 2, available: 0, pending_charges: 0 });
});

test('package credit types and paired transfer-in settle pending charges without overdraw', async (t) => {
  for (const type of ['promo', 'compensation', 'recommendation', 'manual', 'transfer']) {
    await t.test(type, async (t) => {
      const harness = await createWorkerHarness(t);
      const lesson = unreserved(harness, '2026-03-01');
      await report(harness, lesson);
      await credit(harness, 2, { type });
      assert.equal(record(harness, lesson.id).status, 'settled');
      assert.deepEqual(await capacity(harness), { balance: 1, reserved: 0, available: 1, pending_charges: 0 });
    });
  }
  await t.test('paired transfer', async (t) => {
    const harness = await createWorkerHarness(t);
    harness.database.exec("INSERT INTO students (id, name) VALUES (2, 'Test Transfer Sender')");
    const lesson = unreserved(harness, '2026-03-01');
    await report(harness, lesson);
    await credit(harness, 5, { student_id: 2, receipt_no: '2026-002' });
    await credit(harness, -2, {
      type: 'transfer', student_id: 2, receipt_no: '2026-002', to_student_id: 1, to_receipt_no: receipt,
    });
    assert.equal(record(harness, lesson.id).status, 'settled');
    assert.deepEqual(await capacity(harness), { balance: 1, reserved: 0, available: 1, pending_charges: 0 });
    const [sender] = await harness.success('GET', '/class-balances?student_id=2');
    assert.equal(sender.balance, 3);
  });
  await t.test('positive edit delta', async (t) => {
    const harness = await createWorkerHarness(t);
    const { id } = await credit(harness, 1);
    const held = await harness.success('POST', '/schedules', {
      teacher_id: 1, student_id: 1, date: '2026-03-02', timeslot: '14:00 - 14:25',
    });
    const before = await getUsage(harness, held.id);
    const lesson = unreserved(harness, '2026-03-01');
    await report(harness, lesson);
    await harness.success('PUT', `/class-transactions/${id}`, { total_classes: 3 });
    assert.equal(record(harness, lesson.id).settled_transaction_id, id);
    assert.equal(record(harness, lesson.id).status, 'settled');
    assert.deepEqual(await getUsage(harness, held.id), before);
    assert.deepEqual(await capacity(harness), { balance: 2, reserved: 1, available: 1, pending_charges: 0 });
  });
});

test('trial, monthly, and historical usage-free reports create no pending package debt', async (t) => {
  const harness = await createWorkerHarness(t);
  const date = '2026-03-01';
  const old = unreserved(harness, date);
  const { lastInsertRowid: oldReport } = harness.database.prepare(`
    INSERT INTO reports (schedule_id, teacher_id, date) VALUES (?, 1, ?)
  `).run(old.id, date);
  await harness.success('PUT', `/reports/${oldReport}`, { ...reportBody({}), content: 'Legacy correction.' });
  assert.equal((await report(harness, old)).id, oldReport);
  assert.equal(record(harness, old.id), undefined);

  const trial = await harness.success('POST', '/schedules', {
    teacher_id: 1, student_id: 1, trial: true, date, timeslot: '15:00 - 15:25',
  });
  await report(harness, { ...trial, date });
  assert.equal(record(harness, trial.id), undefined);
  assert.deepEqual(await getUsage(harness, trial.id), []);

  await credit(harness, 0, { type: 'monthly-fee', status: 'active' });
  const monthly = await harness.success('POST', '/schedules', {
    teacher_id: 1, student_id: 1, date, timeslot: '16:00 - 16:25',
  });
  await report(harness, { ...monthly, date });
  assert.equal(record(harness, monthly.id), undefined);
  await credit(harness, 2, { receipt_no: '2026-002' });
  assert.deepEqual(await getUsage(harness, old.id), []);
  assert.deepEqual(await capacity(harness), { balance: 2, reserved: 0, available: 2, pending_charges: 0 });
});

test('cancelling and deleting schedules cancel their pending charges; moving preserves the pending identity', async (t) => {
  const harness = await createWorkerHarness(t);
  const [cancelled, deleted, moved] = ['2026-03-01', '2026-03-02', '2026-03-03'].map((date) => unreserved(harness, date));
  for (const lesson of [cancelled, deleted, moved]) await report(harness, lesson);
  const original = record(harness, moved.id);
  await harness.success('POST', `/schedules/${cancelled.id}/cancel`, { reason: 'Test cancellation' });
  await harness.success('DELETE', `/schedules/${deleted.id}`);
  const dest = '2026-03-04';
  await harness.success('POST', '/schedules/bulk-copy', {
    source_dates: [moved.date], dest_dates: [dest], move: true,
  });
  const schedules = await harness.success('GET', '/schedules');
  const destination = schedules.find(({ date }) => date === dest);
  assert.ok(destination);
  assert.equal(record(harness, destination.id).id, original.id);
  assert.equal(record(harness, destination.id).status, 'pending');
  assert.equal(record(harness, destination.id).class_date, dest);
  assert.equal(record(harness, cancelled.id).status, 'cancelled');
  assert.equal(record(harness, deleted.id).status, 'cancelled');
  assert.equal((await capacity(harness)).pending_charges, 1);

  await credit(harness, 3);
  assert.equal(record(harness, destination.id).status, 'settled');
  assert.equal((await capacity(harness)).balance, 2);
  assert.equal((await capacity(harness)).pending_charges, 0);
});

test('a failed report charge preserves its draft, and a failed settlement rolls back the entire purchase', async (t) => {
  const harness = await createWorkerHarness(t);
  const lesson = unreserved(harness, '2026-03-01');
  await capacity(harness);
  await harness.success('POST', '/report-drafts', reportBody(lesson));
  harness.database.exec(`
    CREATE TRIGGER reject_pending BEFORE INSERT ON pending_class_charges
    BEGIN SELECT RAISE(ABORT, 'Test pending insert rejected'); END;
  `);
  const loggedError = t.mock.method(console, 'error', () => {});
  const failed = await harness.request('POST', '/reports', reportBody(lesson));
  assert.ok(failed.status >= 400, JSON.stringify(failed));
  assert.equal(record(harness, lesson.id), undefined);
  assert.equal((await getReports(harness)).length, 0);
  assert.equal((await getDrafts(harness)).length, 1);
  harness.database.exec('DROP TRIGGER reject_pending');
  await report(harness, lesson);
  assert.equal((await getDrafts(harness)).length, 0);
  const later = unreserved(harness, '2026-03-02');
  await report(harness, later);
  harness.database.exec(`
    CREATE TRIGGER reject_usage BEFORE INSERT ON class_usage
    WHEN NEW.schedule_id = ${later.id}
    BEGIN SELECT RAISE(ABORT, 'Test settlement usage rejected'); END;
  `);
  const rejected = await harness.request('POST', '/class-transactions', {
    type: 'purchase', student_id: 1, receipt_no: receipt, date: '2026-04-01', total_classes: 5,
  });
  loggedError.mock.restore();
  assert.ok(rejected.status >= 400, JSON.stringify(rejected));
  assert.equal(record(harness, lesson.id).status, 'pending');
  assert.equal(record(harness, later.id).status, 'pending');
  assert.deepEqual(await getUsage(harness, lesson.id), []);
  assert.deepEqual(await getUsage(harness, later.id), []);
  assert.deepEqual(await harness.success('GET', '/class-transactions?student_id=1'), []);
  assert.equal((await getReports(harness)).length, 2);
  assert.deepEqual(await capacity(harness), { balance: 0, reserved: 0, available: 0, pending_charges: 2 });
  harness.database.exec('DROP TRIGGER reject_usage');
  await credit(harness, 5);
  assert.equal(record(harness, lesson.id).status, 'settled');
  assert.equal(record(harness, later.id).status, 'settled');
  assert.equal((await capacity(harness)).balance, 3);
});

test('a date-ranged Worker backup restores pending charges outside the schedule range', async (t) => {
  const source = await createWorkerHarness(t);
  const lesson = unreserved(source, '2026-06-30');
  await report(source, lesson);
  const { token } = source.database.prepare('SELECT token FROM sessions WHERE user_id=1').get();
  const response = await worker.fetch(new Request(
    'https://worker.test/backup/download?start=2026-07-01&end=2026-07-31',
    { headers: { Authorization: `Bearer ${token}` } },
  ), source.env);
  assert.equal(response.status, 200);
  const dump = await response.text();

  const target = await createWorkerHarness(t);
  const safetyBackups = [];
  target.env.BUCKET = { put: async (key) => safetyBackups.push(key) };
  await target.success('POST', '/backup/restore', { files: [dump] });
  assert.equal(safetyBackups.length, 1);
  const restored = record(target, lesson.id);
  assert.equal(restored.status, 'pending');
  assert.equal(restored.class_date, lesson.date);
});
