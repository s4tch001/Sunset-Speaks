import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkerHarness } from './worker-harness.mjs';

test('manual picker and Worker enforce the selected receipt even with another funded receipt', async (t) => {
  const { database, success, request } = await createWorkerHarness(t);
  database.exec(`
    INSERT INTO class_transactions
      (id, student_id, receipt_no, type, total_classes, remaining_classes)
    VALUES
      (1, 1, '2026-010', 'purchase', 8, 6),
      (2, 1, '2026-010', 'manual', -3, -3),
      (3, 1, '2026-020', 'purchase', 20, 20);
    INSERT INTO schedules (id, teacher_id, student_id, student, date, timeslot)
      VALUES (1, 1, 1, 'Test Student', '2026-05-01', '14:00 - 14:25');
    INSERT INTO class_usage (transaction_id, schedule_id, date, time, charged)
      VALUES (3, 1, '2026-05-01', '14:00 - 14:25', 0);
  `);
  const previousWindow = globalThis.window;
  globalThis.window = { location: { search: '', hostname: 'localhost' } };
  t.after(() => { globalThis.window = previousWindow; });
  const { getStudentReceipts } = await import('../frontend/src/lib/receipts.js');
  const { buildCardModel, manualDeductionError } = await import('../frontend/src/lib/receiptCard.js');
  t.mock.method(globalThis, 'fetch', async (url) => {
    const { pathname, search } = new URL(url);
    return Response.json(await success('GET', pathname + search));
  });
  const { numbers, transactions } = await getStudentReceipts(1);
  assert.deepEqual(numbers, ['2026-020', '2026-010']);
  const selected = buildCardModel(transactions, '2026-010', 'Test Student', []);
  const other = buildCardModel(transactions, '2026-020', 'Test Student', []);
  assert.equal(selected.remainingDisplay, 3);
  assert.equal(other.remainingDisplay, 20);
  assert.equal(manualDeductionError(other, 19), '');
  assert.ok(manualDeductionError(other, 20));
  assert.ok(manualDeductionError(null, 1));
  assert.ok(manualDeductionError(buildCardModel(transactions, '2026-999', '', []), 1));
  assert.ok(manualDeductionError(selected, 4));
  assert.equal(manualDeductionError(selected, 3), '');

  const debit = { type: 'manual', student_id: 1, receipt_no: '2026-010', total_classes: -3 };
  const path = '/class-transactions';
  assert.equal((await request('POST', path, { ...debit, total_classes: -4 })).status, 409);
  await success('POST', path, debit);
  assert.equal((await request('POST', path, { ...debit, total_classes: -1 })).status, 409);
  const refreshed = (await getStudentReceipts(1)).transactions;
  const exhausted = buildCardModel(refreshed, '2026-010', '', []);
  assert.equal(exhausted.remainingDisplay, 0);
  assert.ok(manualDeductionError(exhausted, 1));
  assert.equal(buildCardModel(refreshed, '2026-020', '', []).remainingDisplay, 20);
});

test('receipt reads preserve signed history and flag exhausted legacy receipts', async (t) => {
  const { database, success } = await createWorkerHarness(t);
  database.exec(`
    INSERT INTO class_transactions
      (id, student_id, receipt_no, type, total_classes, remaining_classes, date)
    VALUES
      (1, 1, '2026-030', 'purchase', 16, 0, '2026-04-28'),
      (2, 1, '2026-030', 'manual', -3, -3, ''),
      (3, 1, '2026-110', 'purchase', 10, 10, '2026-07-22'),
      (4, 1, '2026-002', 'purchase', 1, 0, '2026-01-01');
  `);
  const txns = await success('GET', '/class-transactions?student_id=1&with_remaining=1');
  assert.equal(txns.length, 3);
  const debit = txns.find((item) => item.id === 2);
  assert.equal(debit.remaining_classes, -3);
  assert.equal(debit.receipt_needs_review, 1);
  assert.equal(debit.receipt_reserved, 0);
  assert.equal(debit.receipt_available, 0);
  const renewal = txns.find((item) => item.id === 3);
  assert.equal(renewal.receipt_available, 7);
  const receipts = await success('GET', '/receipts?year=2026');
  const legacy = receipts.find((item) => item.receipt_no === '2026-030');
  assert.equal(legacy.remaining, -3);
  assert.equal(legacy.needs_review, 1);
  assert.equal(legacy.available, 0);
  const page = await success('GET', '/receipts?year=2026&limit=2');
  assert.equal(page.hasMore, true);
  assert.equal(page.receipts[0].available, 7);
  assert.equal(page.receipts[1].needs_review, 1);
});

test('receipt card rows retain actual usage and cap the number of removable slots', async (t) => {
  const previousWindow = globalThis.window;
  globalThis.window = { location: { search: '', hostname: 'localhost' } };
  t.after(() => { globalThis.window = previousWindow; });
  const { fetchReceiptCard } = await import('../frontend/src/lib/receiptCard.js');
  const txns = [
    { id: 1, student_id: 1, receipt_no: '2026-030', type: 'purchase',
      total_classes: 2, remaining_classes: 1, receipt_available: 0, receipt_needs_review: 1 },
    { id: 2, student_id: 1, receipt_no: '2026-030', type: 'manual',
      total_classes: -2, remaining_classes: -2, notes: 'Adjustment' },
  ];
  const usages = [
    { id: 1, charged: 1, schedule_id: 1, report_id: 1, date: '2026-05-01' },
    { id: 2, charged: 0, schedule_id: 2, date: '2026-05-02' },
    { id: 3, charged: 0, schedule_id: 3, date: '2026-05-03' },
  ];
  t.mock.method(globalThis, 'fetch', async (url) =>
    Response.json(new URL(url).pathname === '/class-transactions' ? txns : usages));
  const { model, usageRows } = await fetchReceiptCard(1, '2026-030', 'Test Student', []);
  assert.equal(model.remainingDisplay, -1);
  assert.equal(model.needsReview, true);
  assert.equal(model.summaryItems.filter((item) => item.type === 'manual').length, 1);
  assert.deepEqual(usageRows
    .map((row) => row.cells[4].text).filter((value) => /^2026-05-0\d$/.test(value)),
  ['2026-05-01', '2026-05-02', '2026-05-03']);
  assert.equal(usageRows.filter((row) => row.removable).length, 0);

  txns[0].total_classes = 10;
  txns[0].remaining_classes = 9;
  txns[0].receipt_available = 3;
  const available = await fetchReceiptCard(1, '2026-030', 'Test Student', []);
  assert.equal(available.usageRows.filter((row) => row.removable).length, 3);
});
