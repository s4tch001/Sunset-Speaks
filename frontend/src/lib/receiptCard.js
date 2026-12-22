// Shared receipt-card data model. Extracted from ReceiptModalContext so the
// on-screen card, the snapshot download, and the XLSX export all build from the
// exact same logic. Pure helpers + an async fetch that returns { model, usageRows }.
import { apiFetch } from './apiClient.js';
import { getReportAbsentLabel } from './reportHelpers.js';

export const TYPE_LABELS = {
  purchase: 'Class Package',
  'monthly-fee': 'Monthly Fee',
  recommendation: 'Recommendation',
  compensation: 'Compensation',
  transfer: 'Transfer',
  promo: 'Promo',
  manual: 'Manual',
};
export const typeLabel = (t) => TYPE_LABELS[t] || (t ? t.charAt(0).toUpperCase() + t.slice(1) : '');

// Ordinal label: 1 → "1st", 2 → "2nd", 3 → "3rd", 4 → "4th"… (used for the
// recurring monthly-fee payment lines: 1st payment, 2nd payment, …).
export function ordinal(n) {
  const v = Number(n) || 0;
  const s = ['th', 'st', 'nd', 'rd'];
  const m = v % 100;
  return v + (s[(m - 20) % 10] || s[m] || s[0]);
}

// Ordered ledger of a student's monthly-fee activity: the enrollment (type
// 'monthly-fee') first, then each recurring payment ('monthly-fee-payment'),
// sorted by date then id. Feeds the receipt banner and the Annual Report
// "view details" modal so both render identical payment lines.
export function buildMonthlyLedger(txns) {
  return (Array.isArray(txns) ? txns : [])
    .filter((t) => t.type === 'monthly-fee' || t.type === 'monthly-fee-payment')
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id - b.id);
}

// One payment's detail line: "[date] · Transaction No: [no] · Amount (RMB): [amt] · Remarks: [notes]".
export function monthlyPaymentLine(t) {
  return (
    (t.date || '—') +
    ' · Transaction No: ' + ((t.transaction_no || '').trim() || '—') +
    ' · Amount (RMB): ' + ((t.amount || '').trim() || '—') +
    ' · Remarks: ' + ((t.notes || '').trim() || '—')
  );
}

// Column headers for the receipt usage table (kept in one place so the card UI
// and the XLSX sheet stay in lock-step).
export const RECEIPT_TABLE_HEADERS = ['No.', 'Type', 'Materials', 'Page/s', 'Date', 'Time', 'Duration', 'Teacher', 'Remarks'];

// Full right-side text for a credit/debit summary line.
export function sumLineText(it) {
  const isIn = (it.total_classes || 0) > 0;
  const note = (it.notes || '').trim();
  const date = (it.date || '').trim();
  const amount = (it.amount || '').trim();
  if (it.type === 'refund') {
    // Refunded · date · Note: note · Amount (RMB): amount (skip the auto-default "Refund" note).
    const parts = ['Refunded'];
    if (date) parts.push(date);
    if (note && note.toLowerCase() !== 'refund') parts.push('Note: ' + note);
    if (amount) parts.push('Amount (RMB): ' + amount);
    return parts.join(' · ');
  }
  let label;
  if (it.type === 'manual') label = note ? 'Manual: ' + note : (isIn ? 'Manual addition' : 'Manual deduction');
  else if (it.type === 'transfer') label = note || (isIn ? 'Transferred in' : 'Transferred out');
  else if (it.type === 'recommendation') label = note ? 'Referred ' + note : 'Referral';
  else if (it.type === 'promo') label = note ? 'From Promo: ' + note : 'From Promo';
  else if (it.type === 'compensation') label = note ? 'Compensation: ' + note : 'Compensation';
  else label = note;
  return label + (date ? ' · ' + date : '');
}

// The Worker checks this limit again atomically when it writes the debit.
export function manualDeductionError(receipt, count) {
  if (!receipt) return 'Wait for the receipt balance to load before deducting classes.';
  if (receipt.notFound) return 'Select an existing receipt for this student to deduct classes.';
  if (!Number.isSafeInteger(receipt.available)) return 'Reload the receipt to check the available classes.';
  if (receipt.available <= 0) return 'This receipt has no classes available to deduct.';
  if (count > receipt.available) return `You can deduct at most ${receipt.available} class(es) from this receipt.`;
  return '';
}

// Faithful port of showReceiptCard's data assembly (no DOM).
export function buildCardModel(txns, receiptNo, studentName, teachers) {
  receiptNo = (receiptNo || '').trim();
  let items = txns.filter((t) => (t.receipt_no || '').trim() === receiptNo && t.type !== 'cancel-monthly-fee');
  if (!items.length) return { notFound: true };

  const order = { purchase: 0, manual: 1, transfer: 2, recommendation: 3, compensation: 4, promo: 5, refund: 6, 'monthly-fee': 7 };
  items.sort((a, b) => (order[a.type] ?? 99) - (order[b.type] ?? 99) || a.id - b.id);

  const additions = items.filter((t) => t.type !== 'monthly-fee' && (t.total_classes || 0) > 0);
  const transferOuts = items.filter((t) => t.type === 'transfer' && (t.total_classes || 0) < 0);
  const transferIns = items.filter((t) => t.type === 'transfer' && (t.total_classes || 0) > 0);
  const refunds = items.filter((t) => t.type === 'refund' && (t.total_classes || 0) < 0);
  const manualDeductions = items.filter((t) => t.type === 'manual' && (t.total_classes || 0) < 0);
  const creditExtras = additions.filter((t) => ['recommendation', 'promo', 'compensation', 'manual'].includes(t.type));
  const consumedTxns = [...transferOuts, ...refunds];
  const monthlyItem = items.find((t) => t.type === 'monthly-fee');
  const monthlyActive = items.some((t) => t.type === 'monthly-fee' && t.status === 'active');
  // Recurring monthly payments recorded after enrollment (2nd, 3rd, … payment).
  const monthlyPayments = items
    .filter((t) => t.type === 'monthly-fee-payment')
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id - b.id);
  const cancelItem = txns.find((t) => t.type === 'cancel-monthly-fee' && (t.receipt_no || '').trim() === receiptNo);
  const remaining = items.reduce((s, it) => s + (it.type === 'monthly-fee' ? 0 : it.remaining_classes || 0), 0);
  const head = additions.find((t) => t.type === 'purchase') || additions[0] || items[0];
  const dateStr = head ? head.date || '' : '';
  // Representative txn for the header (class package = purchase/first addition; monthly-only = the monthly item).
  const transactionNo = head ? (head.transaction_no || '').trim() : '';
  const remarks = head ? (head.notes || '').trim() : '';
  const summaryItems = [...creditExtras, ...transferIns, ...transferOuts, ...refunds, ...manualDeductions];
  const isUnlimited = !!monthlyActive;
  const tableSources = monthlyItem ? [...additions, monthlyItem] : additions;
  const remainingDisplay = monthlyActive ? 'Unlimited' : remaining;
  // Identity used by the inline editor: the header fields (date/transaction_no/notes) live on the
  // head txn; receipt_no lives on every row in the group (keyed by student_id + receipt_no).
  const studentId = head ? head.student_id : items[0] ? items[0].student_id : 0;
  const headId = head ? head.id : 0;

  return {
    receiptNo,
    oldReceiptNo: receiptNo,
    studentId,
    headId,
    stName: studentName,
    dateStr,
    transactionNo,
    remarks,
    additions,
    consumedTxns,
    monthlyItem,
    monthlyActive,
    monthlyPayments,
    cancelItem,
    remaining,
    available: head?.receipt_available,
    needsReview: remaining < 0 || items.some((t) => Number(t.receipt_needs_review) > 0),
    summaryItems,
    isUnlimited,
    tableSources,
    remainingDisplay,
    notFound: false,
  };
}

// Faithful port of loadMergedUsage → returns an array of row descriptors
// { cls, cells:[{text, style}] } instead of mutating the DOM.
export async function loadMergedUsage(additions, consumedTxns, teachers, opts = {}) {
  const usageByTxn = {};
  for (const it of additions) {
    const usage = await apiFetch('/class-usage?transaction_id=' + it.id);
    usageByTxn[it.id] = Array.isArray(usage)
      ? usage.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id - b.id)
      : [];
  }
  const slots = [];
  const freeSlots = [];
  for (const it of additions) {
    const usage = usageByTxn[it.id] || [];
    for (const entry of usage) {
      slots.push({ type: it.type, usage: entry, txnId: it.id });
    }
    if (it.type === 'monthly-fee' || opts.unlimited) continue;
    const free = Math.min(
      Math.max(0, Number(it.total_classes) - usage.length),
      Math.max(0, Number(it.remaining_classes) - usage.filter((entry) => !entry.charged).length),
    );
    for (let k = 0; k < free; k++) {
      freeSlots.push({ type: it.type, txnId: it.id });
    }
  }
  const reportedSlots = slots.filter(({ usage }) => usage.report_id || usage.charged);
  const reservedSlots = slots.filter(({ usage }) => !usage.report_id && !usage.charged);

  const consumedUnits = [];
  for (const t of consumedTxns || []) {
    const q = Math.abs(t.total_classes || 0);
    const label = t.type === 'refund' ? 'Refunded' : t.notes || 'Transferred out';
    const typeTxt = t.type === 'refund' ? 'Refund' : 'Transfer';
    for (let i = 0; i < q; i++) consumedUnits.push({ label, typeTxt, date: t.date || '' });
  }
  const remaining = opts.remainingCls ?? freeSlots.length - consumedUnits.length;
  const held = reservedSlots.filter(({ usage }) => Number(usage.schedule_id) > 0).length;
  const availableCount = opts.unlimited ? 0 : Math.max(0, Number(opts.available ?? remaining - held));
  // Show the newest unused slots after signed deductions reduce receipt capacity.
  const availableSlots = availableCount > 0 ? freeSlots.slice(-availableCount) : [];

  const matOf = (u) => (u.report_id ? u.report_book || u.materials || '' : u.materials || '');
  const pagesOf = (u) => (u.report_id ? u.report_pages || u.pages || '' : u.pages || '');
  const durOf = (u) => (u.report_id ? u.report_duration || u.duration || '' : u.duration || '');
  const teacherOf = (u) => {
    const id = u && u.schedule_teacher_id;
    const t = id && teachers ? teachers.find((x) => x.id == id) : null;
    return t ? t.fullname : '';
  };
  const typeCellStyle = { fontSize: 11, color: 'var(--text3)' };

  const rows = [];
  let no = 0;
  // Consumed (transferred-out / refunded) rows go at the TOP of the list.
  for (const cu of consumedUnits) {
    const rem = cu.label + (cu.date ? ' · ' + cu.date : '');
    rows.push({
      cls: 'row-consumed',
      cells: [
        { text: '' }, { text: cu.typeTxt, style: typeCellStyle }, { text: '' }, { text: '' },
        { text: '' }, { text: '' }, { text: '' }, { text: '' }, { text: rem },
      ],
    });
  }
  for (const s of reportedSlots) {
    no++;
    const u = s.usage;
    const remarks = u.report_absent
      ? getReportAbsentLabel({ absent: 1, absent_reason: u.report_absent_reason, absent_other: u.report_absent_other })
      : u.report_id ? 'Completed' : 'Charged';
    const absClass = remarks.toLowerCase().startsWith('absent') ? 'row-absent' : '';
    rows.push({
      cls: absClass,
      cells: [
        { text: no }, { text: typeLabel(s.type), style: typeCellStyle }, { text: matOf(u) },
        { text: pagesOf(u) }, { text: u.date || '' }, { text: u.time || '' }, { text: durOf(u) },
        { text: teacherOf(u) }, { text: remarks },
      ],
    });
  }
  for (const s of reservedSlots) {
    no++;
    const u = s.usage;
    rows.push({
      cls: '',
      cells: [
        { text: no }, { text: typeLabel(s.type), style: typeCellStyle }, { text: u.materials || '' },
        { text: u.pages || '' }, { text: u.date || '' }, { text: u.time || '' }, { text: u.duration || '' },
        { text: teacherOf(u) }, { text: '' },
      ],
    });
  }
  for (const s of availableSlots) {
    no++;
    rows.push({
      cls: '',
      // Available (unused) slot — the only kind the inline editor may remove. srcTxnId is the
      // addition txn whose total/remaining we decrement server-side (guarded there too).
      removable: true,
      srcTxnId: s.txnId,
      cells: [
        { text: no }, { text: typeLabel(s.type), style: typeCellStyle }, { text: '' }, { text: '' },
        { text: '' }, { text: '' }, { text: '' }, { text: '' }, { text: '' },
      ],
    });
  }
  return rows;
}

// One-shot fetch + assembly used by the XLSX exporters (the modal builds these in
// two render passes itself). Returns { model, usageRows } or { model:{notFound} }.
export async function fetchReceiptCard(studentId, receiptNo, studentName, teachers) {
  const txns = await apiFetch('/class-transactions?student_id=' + studentId);
  const list = Array.isArray(txns) ? txns : [];
  const model = buildCardModel(list, receiptNo, studentName, teachers);
  if (!model || model.notFound) return { model: { notFound: true } };
  let usageRows = [];
  if (model.tableSources.length) {
    usageRows = await loadMergedUsage(model.tableSources, model.isUnlimited ? [] : model.consumedTxns, teachers, {
      remainingCls: model.remaining,
      available: model.available,
      unlimited: model.isUnlimited,
    });
  }
  return { model, usageRows };
}
