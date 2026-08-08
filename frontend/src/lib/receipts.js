import { apiFetch, queryPath } from './apiClient.js';

// Receipt helpers — ported from legacy app.js (Remaining Classes).

// Strict receipt format: [year]-[count], e.g. 2026-001.
export function isValidReceiptNo(no) {
  return /^\d{4}-\d{3,}$/.test((no || '').trim());
}

export async function isReceiptTaken(no) {
  const n = (no || '').trim();
  if (!n) return false;
  try {
    const d = await apiFetch(queryPath('/receipts/check', { no: n }));
    return !!(d && d.taken);
  } catch (e) {
    return false;
  }
}

export async function getNextReceiptNo() {
  try {
    const d = await apiFetch(queryPath('/receipts/next', { year: new Date().getFullYear() }));
    return d && d.receipt_no ? d.receipt_no : '';
  } catch (e) {
    return '';
  }
}

// Unique receipt numbers a student already has, newest first.
export async function getStudentReceipts(studentId) {
  try {
    const txns = await apiFetch('/class-transactions?student_id=' + studentId);
    if (!Array.isArray(txns)) return [];
    txns.sort((a, b) => b.id - a.id);
    const seen = [];
    for (const t of txns) {
      const r = (t.receipt_no || '').trim();
      if (r && !seen.includes(r)) seen.push(r);
    }
    return seen;
  } catch (e) {
    return [];
  }
}

// The receipt a bonus/transfer credit should attach to: the latest receipt that
// still has remaining classes, else a fresh one.
export async function resolveAttachReceipt(studentId) {
  try {
    const txns = await apiFetch('/class-transactions?student_id=' + studentId);
    if (Array.isArray(txns) && txns.length) {
      const groups = {};
      for (const t of txns) {
        const r = (t.receipt_no || '').trim();
        if (!r) continue;
        if (!groups[r]) groups[r] = { remaining: 0, maxId: 0 };
        if (t.type !== 'monthly-fee') groups[r].remaining += t.remaining_classes || 0;
        groups[r].maxId = Math.max(groups[r].maxId, t.id);
      }
      const withRemaining = Object.keys(groups)
        .filter((r) => groups[r].remaining > 0)
        .sort((a, b) => groups[b].maxId - groups[a].maxId);
      if (withRemaining.length) return withRemaining[0];
    }
  } catch (e) {
    /* fall through */
  }
  return getNextReceiptNo();
}
