import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkerHarness } from './worker-harness.mjs';

const lesson = {
  teacher_id: 1,
  student_id: 1,
  date: '2026-04-01',
  timeslot: '14:00 - 14:25',
};

function addPackage(harness, size, options = {}) {
  return harness.success('POST', '/class-transactions', {
    student_id: 1,
    receipt_no: '2026-001',
    type: 'purchase',
    total_classes: size,
    date: '2026-01-01',
    ...options,
  });
}

function schedule(harness, options = {}) {
  return harness.success('POST', '/schedules', { ...lesson, ...options });
}

function usages(harness, id) {
  return harness.success('GET', `/class-usage?schedule_id=${id}`);
}

function report(harness, id, date) {
  return harness.success('POST', '/reports', {
    schedule_id: id,
    teacher_id: 1,
    date,
    content: 'Test lesson completed.',
    images: ['reports/start.webp', 'reports/end.webp'],
    image_groups: ['start', 'end'],
  });
}

function bulk(harness, source_dates, dest_dates, move = false) {
  return harness.success('POST', '/schedules/bulk-copy', { source_dates, dest_dates, move });
}

async function studentBalance(harness) {
  const [student] = await harness.success('GET', '/class-balances?student_id=1');
  return student.balance;
}

test('bulk copy funds the first three destination slots and saves over-limit copies unreserved', async (t) => {
  const harness = await createWorkerHarness(t);
  const sourceDates = Array.from({ length: 5 }, (_, i) => `2026-02-0${i + 1}`);
  const destinationDates = Array.from({ length: 5 }, (_, i) => `2026-04-0${i + 1}`);
  const { id: receipt } = await addPackage(harness, 8);
  for (const date of sourceDates) {
    const { id } = await schedule(harness, { date });
    await report(harness, id, date);
  }
  assert.equal(await studentBalance(harness), 3);

  // Map source dates backwards so destination order cannot follow source query order.
  const result = await bulk(harness, sourceDates, destinationDates.toReversed());
  assert.equal(result.inserted, 5);
  assert.equal(result.over_limit, 2);
  const rows = await harness.success('GET', '/schedules');
  const copies = rows.filter(({ date }) => destinationDates.includes(date));
  assert.deepEqual(copies.map(({ date }) => date), destinationDates);
  for (const { id } of copies.slice(0, 3)) {
    const [usage] = await usages(harness, id);
    assert.equal(usage.transaction_id, receipt);
    assert.equal(usage.charged, 0);
  }
  for (const { id } of copies.slice(3)) assert.deepEqual(await usages(harness, id), []);
  assert.deepEqual(await harness.success('GET', '/schedule-limits'), {
    lastavail: [copies[2].id],
    over: copies.slice(3).map(({ id }) => id),
  });

  const noCapacity = await bulk(harness, [sourceDates[0]], ['2026-04-06']);
  assert.equal(noCapacity.inserted, 1);
  assert.equal(noCapacity.over_limit, 1);
  const rejection = await harness.request('POST', '/schedules', { ...lesson, date: '2026-04-07' });
  assert.ok(rejection.status >= 400 && rejection.status < 500, JSON.stringify(rejection));
  assert.equal((await harness.success('GET', '/schedules')).some(({ date }) => date === '2026-04-07'), false);
});

test('schedule limits flag a legacy linked hold after a debit reduces receipt capacity', async (t) => {
  const harness = await createWorkerHarness(t);
  await addPackage(harness, 2);
  const earlier = await schedule(harness);
  const later = await schedule(harness, { date: '2026-04-02' });

  harness.database.exec(`
    INSERT INTO class_transactions (student_id, receipt_no, type, total_classes, remaining_classes)
    VALUES (1, '2026-001', 'manual', -1, -1)
  `);

  assert.deepEqual(await harness.success('GET', '/schedule-limits'), {
    lastavail: [earlier.id],
    over: [later.id],
  });
  assert.equal((await usages(harness, earlier.id)).length, 1);
  assert.equal((await usages(harness, later.id)).length, 1);
});

test('schedule create and edit reject teacher or student collisions and bulk copy skips conflicts', async (t) => {
  const harness = await createWorkerHarness(t);
  harness.database.exec(`
    INSERT INTO students (id, name) VALUES (2, 'Second Test Student');
    INSERT INTO teachers (id, username, password, fullname)
      VALUES (2, 'test-teacher-two', 'unused', 'Second Test Teacher');
  `);
  await addPackage(harness, 5);
  await addPackage(harness, 5, { student_id: 2, receipt_no: '2026-002' });
  await schedule(harness);
  const laterDate = '2026-04-02';
  const { id: laterId } = await schedule(harness, { date: laterDate, teacher_id: 2 });
  const before = await usages(harness, laterId);

  for (const fields of [{ teacher_id: 2 }, { student_id: 2 }]) {
    assert.equal((await harness.request('POST', '/schedules', { ...lesson, ...fields })).status, 409);
  }
  assert.equal((await harness.request('PUT', `/schedules/${laterId}`, {
    ...lesson, teacher_id: 2,
  })).status, 409);
  assert.deepEqual(await usages(harness, laterId), before);
  const result = await bulk(harness, [lesson.date], [laterDate]);
  assert.equal(result.inserted, 0);
  assert.equal(result.skipped, 1);
  assert.equal(result.over_limit, 0);
});

test('schedule cancel releases a hold and refunds a charged usage exactly once', async (t) => {
  const harness = await createWorkerHarness(t);
  await addPackage(harness, 2);
  const held = await schedule(harness);
  const chargedDate = '2026-04-02';
  const charged = await schedule(harness, { date: chargedDate });
  await report(harness, charged.id, chargedDate);
  assert.equal(await studentBalance(harness), 1);

  await harness.success('POST', `/schedules/${held.id}/cancel`, { reason: 'Test cancellation' });
  assert.deepEqual(await usages(harness, held.id), []);
  assert.equal(await studentBalance(harness), 1);
  await harness.success('POST', `/schedules/${charged.id}/cancel`, { reason: 'Test cancellation' });
  assert.deepEqual(await usages(harness, charged.id), []);
  assert.equal(await studentBalance(harness), 2);
  await harness.request('POST', `/schedules/${charged.id}/cancel`, { reason: 'Repeated cancellation' });
  assert.equal(await studentBalance(harness), 2);
  assert.deepEqual(await harness.success('GET', '/schedule-limits'), { lastavail: [], over: [] });
});

test('same-student edit and bulk move preserve usage identity and the existing charge', async (t) => {
  const harness = await createWorkerHarness(t);
  const { id: receipt } = await addPackage(harness, 1);
  const { id } = await schedule(harness);
  await report(harness, id, lesson.date);
  const [original] = await usages(harness, id);
  assert.equal(original.charged, 1);
  assert.equal(await studentBalance(harness), 0);

  const edited = { ...lesson, date: '2026-04-03', timeslot: '16:00 - 16:25' };
  await harness.success('PUT', `/schedules/${id}`, edited);
  const [afterEdit] = await usages(harness, id);
  assert.equal(afterEdit.id, original.id);
  assert.equal(afterEdit.charged, 1);
  assert.equal(afterEdit.date, edited.date);
  assert.equal(afterEdit.time, edited.timeslot);
  assert.equal(await studentBalance(harness), 0);

  const movedDate = '2026-04-04';
  const result = await bulk(harness, [edited.date], [movedDate], true);
  assert.equal(result.over_limit, 0);
  const rows = await harness.success('GET', '/schedules');
  assert.equal(rows.some(({ date }) => date === edited.date), false);
  const moved = rows.find(({ date }) => date === movedDate);
  assert.ok(moved);
  const [afterMove] = await usages(harness, moved.id);
  assert.equal(afterMove.id, original.id);
  assert.equal(afterMove.transaction_id, receipt);
  assert.equal(afterMove.charged, 1);
  assert.equal(afterMove.date, movedDate);
  assert.equal(await studentBalance(harness), 0);
  assert.deepEqual(await harness.success('GET', '/schedule-limits'), { lastavail: [], over: [] });
});

test('trial and monthly schedules bypass package exhaustion and are excluded from capacity flags', async (t) => {
  const harness = await createWorkerHarness(t);
  const trial = await schedule(harness, { student_id: 0, student: 'Test Trial', trial: true });
  assert.deepEqual(await usages(harness, trial.id), []);
  const monthly = await addPackage(harness, 0, { type: 'monthly-fee', status: 'active' });
  const regular = await schedule(harness, { date: '2026-04-02' });
  assert.equal((await usages(harness, regular.id))[0].transaction_id, monthly.id);

  const result = await bulk(harness, ['2026-04-01', '2026-04-02'], ['2026-04-03', '2026-04-04']);
  assert.equal(result.inserted, 2);
  assert.equal(result.over_limit, 0);
  const copies = (await harness.success('GET', '/schedules')).filter(({ date }) => date >= '2026-04-03');
  assert.deepEqual(await usages(harness, copies[0].id), []);
  assert.equal((await usages(harness, copies[1].id))[0].transaction_id, monthly.id);
  assert.equal(await studentBalance(harness), 0);
  assert.deepEqual(await harness.success('GET', '/schedule-limits'), { lastavail: [], over: [] });
});
