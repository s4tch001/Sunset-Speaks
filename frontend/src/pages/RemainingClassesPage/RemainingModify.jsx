import { useState, useEffect } from 'react';
import { apiFetch } from '../../lib/apiClient.js';
import { useData } from '../../context/DataContext.jsx';
import { useToast } from '../../context/ToastProvider.jsx';
import StudentField from '../../components/ui/StudentField.jsx';
import MultiStudentField from '../../components/ui/MultiStudentField.jsx';
import ReceiptPicker from '../../components/ui/ReceiptPicker.jsx';
import { buildCardModel, manualDeductionError } from '../../lib/receiptCard.js';
import { useReceiptModal } from './ReceiptModalContext.jsx';
import {
  isValidReceiptNo,
  isReceiptTaken,
  resolveAttachReceipt,
} from '../../lib/receipts.js';

const TYPE_OPTIONS = [
  ['cancel-monthly-fee', 'Cancel Monthly Fee'],
  ['purchase', 'Class Package'],
  ['compensation', 'Compensation'],
  ['manual', 'Manual'],
  ['monthly-fee', 'Monthly Fee'],
  ['promo', 'Promo'],
  ['recommendation', 'Recommendation'],
  ['refund', 'Refund'],
  ['transfer', 'Transfer'],
];

// Exact icon/colour/title/sub per form, pulled verbatim from the v15 index.html
// #remaining-form-* blocks (the remaining-form-icon backgrounds + page-sub copy).
const FORM_HEADS = {
  'cancel-monthly-fee': {
    color: '#dc2626',
    icon: 'fa-ban',
    title: 'Cancel Monthly Fee',
    sub: 'Stop the monthly fee. The student will no longer have unlimited classes.',
  },
  purchase: {
    color: '#2563eb',
    icon: 'fa-cart-shopping',
    title: 'Class Package',
    sub: 'Student buys a class package. Pick an existing receipt or create a new one.',
  },
  'monthly-fee': {
    color: '#059669',
    icon: 'fa-infinity',
    title: 'Monthly Fee',
    sub: 'Unlimited classes for a monthly fee — the student keeps unlimited sessions while the monthly fee is active.',
  },
  manual: {
    color: '#0891b2',
    icon: 'fa-sliders',
    title: 'Manual Adjustment',
    sub: 'Manually add or subtract classes on a specific receipt.',
  },
  compensation: {
    color: '#7c3aed',
    icon: 'fa-hand-holding-heart',
    title: 'Compensation',
    sub: "Free classes for a teacher issue (no-show, internet loss, etc.). Auto-attached to the student's latest receipt.",
  },
  promo: {
    color: '#ea580c',
    icon: 'fa-gift',
    title: 'Promo',
    sub: "Free classes from a current promotion or offer. Auto-attached to the student's latest receipt.",
  },
  recommendation: {
    color: '#be185d',
    icon: 'fa-user-plus',
    title: 'Recommendation',
    sub: 'Free classes when a student refers someone who signs up. Auto-attached to the latest receipt.',
  },
  refund: {
    color: '#d97706',
    icon: 'fa-rotate-left',
    title: 'Refund',
    sub: 'Student stopped studying — reduce their remaining balance. Recorded on the latest receipt.',
  },
  transfer: {
    color: '#0d9488',
    icon: 'fa-right-left',
    title: 'Transfer',
    sub: "Move remaining classes from one student to another. Deducted from the source, added to the receiver's latest receipt.",
  },
};

const today = () => new Date().toISOString().slice(0, 10);
const EMPTY = {
  student: '', studentId: 0, receipt: '', date: '', pkg: '', teacher: '', status: '', amount: '',
  transaction: '', remarks: '', classes: '', note: '', direction: 'add',
  fromStudent: '', fromStudentId: 0, toStudent: '', toStudentId: 0, info: '', studentList: [],
};

export default function RemainingModify() {
  const data = useData();
  const toast = useToast();
  const { refresh, notifyChanged } = useReceiptModal();
  const [type, setType] = useState('');
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [manualTransactions, setManualTransactions] = useState(null);
  const [manualRevision, setManualRevision] = useState(0);
  const manualReceipt = type === 'manual' && f.studentId && f.receipt.trim() && manualTransactions
    ? buildCardModel(manualTransactions, f.receipt, f.student, data.teachers)
    : null;
  const deducting = type === 'manual' && f.direction === 'subtract';
  const deductionError = deducting && f.studentId && f.receipt.trim()
    ? manualDeductionError(manualReceipt, Number(f.classes))
    : '';
  // The student's active monthly fee (if any) while the Monthly Fee form is open.
  // When set, the form records a recurring payment instead of a new enrollment.
  const [activeMf, setActiveMf] = useState(null);

  useEffect(() => {
    data.ensureTeachers();
    data.ensureStudents();
  }, [data]);

  // Monthly Fee form: detect whether the typed student already has an active
  // monthly fee. Resolve the id locally from the loaded list, then fetch their
  // transactions. Drives the receipt-no vs "already active" branch in the form.
  useEffect(() => {
    if (type !== 'monthly-fee') {
      setActiveMf(null);
      return undefined;
    }
    if (!f.studentId) {
      setActiveMf(null);
      return undefined;
    }
    let alive = true;
    apiFetch('/class-transactions?student_id=' + f.studentId)
      .then((txns) => {
        if (!alive) return;
        const mf = Array.isArray(txns) ? txns.find((t) => t.type === 'monthly-fee' && t.status === 'active') : null;
        setActiveMf(mf || null);
      })
      .catch(() => alive && setActiveMf(null));
    return () => {
      alive = false;
    };
  }, [type, f.studentId]);

  const set = (k, v) => setF((prev) => ({ ...prev, [k]: v }));
  const clearForm = () => setF({ ...EMPTY, direction: 'add' });
  // Mirror legacy renderRemainingView() + refreshOpenReceiptModal() after a save.
  const afterSuccess = () => {
    notifyChanged();
    refresh();
  };

  const onTypeChange = (val) => {
    setManualTransactions(null);
    setType(val);
    // Default any date field to today (legacy toggleRemainingForm).
    setF({ ...EMPTY, direction: 'add', date: today() });
  };

  // Faithful port of submitRemainingForm.
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      let payload = { type };
      if (type === 'monthly-fee') {
        if (!f.studentId) return toast('Please select a student.');
        if (!f.date) return toast('Please enter a date.');
        const sid = f.studentId;
        // Authoritative re-check at submit time (state may be stale mid-typing).
        const existing = await apiFetch('/class-transactions?student_id=' + sid);
        const active = Array.isArray(existing) ? existing.find((t) => t.type === 'monthly-fee' && t.status === 'active') : null;
        if (active) {
          // Recurring payment — attach to the active monthly fee's receipt (no new receipt no).
          payload = { ...payload, type: 'monthly-fee-payment', student_id: sid, receipt_no: active.receipt_no || '', date: f.date, amount: f.amount.trim(), transaction_no: f.transaction.trim(), notes: f.remarks.trim() };
        } else {
          // New enrollment — needs its own receipt number.
          if (!f.receipt.trim()) return toast('Please choose or create a receipt number.');
          if (!isValidReceiptNo(f.receipt)) return toast('Receipt no. must be in the format YYYY-### (e.g. 2026-001).');
          if (await isReceiptTaken(f.receipt)) return toast('Receipt no. is already used. Generate or type a new one.');
          payload = { ...payload, student_id: sid, receipt_no: f.receipt.trim(), date: f.date, teacher_id: 0, amount: f.amount.trim(), transaction_no: f.transaction.trim(), notes: f.remarks.trim(), status: 'active' };
        }
      } else if (type === 'cancel-monthly-fee') {
        if (!f.studentId) return toast('Please select a student.');
        const sid = f.studentId;
        const mf = await apiFetch('/class-transactions?student_id=' + sid);
        const activeMf = Array.isArray(mf) ? mf.find((t) => t.type === 'monthly-fee' && t.status === 'active') : null;
        if (activeMf) {
          await apiFetch('/class-transactions', 'POST', { student_id: sid, type: 'cancel-monthly-fee', receipt_no: activeMf.receipt_no || '', date: today(), notes: f.info.trim() || 'Cancelled' });
          await apiFetch('/class-transactions/' + activeMf.id, 'PUT', { ...activeMf, status: 'inactive' });
          toast('Monthly fee cancelled for ' + f.student);
          clearForm();
          afterSuccess();
        } else {
          toast('No active monthly fee found for this student.');
        }
        return;
      } else if (type === 'manual') {
        const classes = Number(f.classes);
        if (!f.studentId) return toast('Please select a student.');
        if (!Number.isSafeInteger(classes) || classes < 1) return toast('Number of classes must be a positive whole number.');
        if (deductionError) return toast(deductionError);
        if (!f.receipt.trim()) return toast('Please choose or create a receipt number.');
        if (!isValidReceiptNo(f.receipt)) return toast('Receipt no. must be in the format YYYY-### (e.g. 2026-001).');
        const sid = f.studentId;
        const signed = f.direction === 'subtract' ? -classes : classes;
        payload = { ...payload, student_id: sid, total_classes: signed, receipt_no: f.receipt.trim(), notes: f.note.trim() || (f.direction === 'subtract' ? 'Manual deduction' : '') };
      } else if (type === 'compensation' || type === 'promo') {
        // Multiple students can each receive the same free classes (one txn each).
        const classes = Number(f.classes);
        const list = (f.studentList || []).filter((s) => Number(s?.id) > 0 && String(s?.name || '').trim());
        if (!list.length) return toast('Please select at least one student.');
        if (!Number.isSafeInteger(classes) || classes < 1) return toast('Additional classes must be a positive whole number.');
        let ok = 0;
        for (const student of list) {
          const sid = Number(student.id);
          const name = student.name;
          const receiptNo = await resolveAttachReceipt(sid);
          await apiFetch('/class-transactions', 'POST', {
            type,
            student_id: sid,
            total_classes: classes,
            receipt_no: receiptNo,
            notes: f.note.trim(),
          });
          ok++;
        }
        if (ok) {
          toast(`${classes} class(es) added to ${ok} student${ok === 1 ? '' : 's'}.`);
          clearForm();
          afterSuccess();
        }
        return;
      } else if (type === 'recommendation') {
        const classes = Number(f.classes);
        if (!f.studentId) return toast('Please select a student.');
        if (!Number.isSafeInteger(classes) || classes < 1) return toast('Additional classes must be a positive whole number.');
        const sid = f.studentId;
        const receiptNo = await resolveAttachReceipt(sid);
        payload = { ...payload, student_id: sid, total_classes: classes, receipt_no: receiptNo, notes: f.note.trim() };
      } else if (type === 'purchase') {
        const pkg = Number(f.pkg);
        if (!f.studentId) return toast('Please select a student.');
        if (!f.receipt.trim()) return toast('Please choose or create a receipt number.');
        if (!isValidReceiptNo(f.receipt)) return toast('Receipt no. must be in the format YYYY-### (e.g. 2026-001).');
        if (await isReceiptTaken(f.receipt)) return toast('Receipt no. is already used. Generate or type a new one.');
        if (!Number.isSafeInteger(pkg) || pkg < 1) return toast('Package must be a positive whole number.');
        if (!f.date) return toast('Please enter a date.');
        const sid = f.studentId;
        payload = { ...payload, student_id: sid, receipt_no: f.receipt.trim(), total_classes: pkg, teacher_id: 0, status: f.status, amount: f.amount.trim(), transaction_no: f.transaction.trim(), date: f.date, notes: f.remarks.trim() };
      } else if (type === 'refund') {
        const classes = Number(f.classes);
        if (!f.studentId) return toast('Please select a student.');
        if (!Number.isSafeInteger(classes) || classes < 1) return toast('Classes to refund must be a positive whole number.');
        if (!f.date) return toast('Please enter a date.');
        const sid = f.studentId;
        const receiptNo = await resolveAttachReceipt(sid);
        payload = { ...payload, student_id: sid, total_classes: -classes, receipt_no: receiptNo, date: f.date, amount: f.amount.trim(), notes: f.note.trim() || 'Refund' };
      } else if (type === 'transfer') {
        const classes = Number(f.classes);
        if (!f.fromStudentId) return toast('Please select the source student.');
        if (!f.toStudentId) return toast('Please select the destination student.');
        if (f.fromStudentId === f.toStudentId) return toast('Source and destination must be different.');
        if (!Number.isSafeInteger(classes) || classes < 1) return toast('Classes to transfer must be a positive whole number.');
        const fromId = f.fromStudentId;
        const toId = f.toStudentId;
        const bal = await apiFetch('/class-balances?student_id=' + fromId);
        const fromBal = Array.isArray(bal) ? bal.find((b) => Number(b.id) === Number(fromId)) : null;
        if (!(fromBal && fromBal.has_monthly_fee)) {
          const available = fromBal ? fromBal.balance || 0 : 0;
          if (classes > available) return toast(`Insufficient balance. "${f.fromStudent}" only has ${available} class(es).`);
        }
        const fromReceipt = await resolveAttachReceipt(fromId);
        const toReceipt = await resolveAttachReceipt(toId);
        const d = today();
        await apiFetch('/class-transactions', 'POST', { student_id: fromId, type: 'transfer', total_classes: -classes, receipt_no: fromReceipt, date: d, notes: 'Transferred to ' + f.toStudent, to_student_id: toId, to_receipt_no: toReceipt, to_notes: 'Transferred from ' + f.fromStudent });
        toast(`Transferred ${classes} class(es) from "${f.fromStudent}" to "${f.toStudent}".`);
        clearForm();
        afterSuccess();
        return;
      }
      await apiFetch('/class-transactions', 'POST', payload);
      toast('Transaction saved successfully.');
      clearForm();
      afterSuccess();
    } catch (e) {
      // Another admin may have spent or reserved classes after this form loaded.
      if (deducting && e.status === 409) {
        setManualTransactions(null);
        setManualRevision((n) => n + 1);
      }
      toast('Error: ' + (e.message || String(e)));
    } finally {
      setBusy(false);
    }
  };

  const students = data.students;

  const FormHead = ({ color, icon, title, sub }) => (
    <div className="remaining-form-head">
      <span className="remaining-form-icon" style={{ background: color }}>
        <i className={'fa-solid ' + icon}></i>
      </span>
      <div>
        <div className="page-title">{title}</div>
        <p className="page-sub">{sub}</p>
      </div>
    </div>
  );

  const submitBtn = (label, disabled = false) => (
    <button className="btn btn-primary" onClick={submit} disabled={busy || disabled}>
      {busy ? 'Saving…' : label}
    </button>
  );

  return (
    <>
      <div className="card">
        <div className="form-group">
          <label>Select Type</label>
          <select className="form-control" value={type} onChange={(e) => onTypeChange(e.target.value)}>
            <option value="">-- Select --</option>
            {TYPE_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
      </div>

      {type === 'cancel-monthly-fee' && (
        <div className="card remaining-form">
          <FormHead {...FORM_HEADS['cancel-monthly-fee']} />
          <div className="form-group">
            <label>Student</label>
            <StudentField value={f.student} onChange={(name, id) => setF((prev) => ({ ...prev, student: name, studentId: id }))} students={students} />
          </div>
          <div className="form-group">
            <label>Info / Reason</label>
            <textarea className="form-control" placeholder="Optional note" value={f.info} onChange={(e) => set('info', e.target.value)} />
          </div>
          {submitBtn('Cancel Monthly Fee')}
        </div>
      )}

      {type === 'purchase' && (
        <div className="card remaining-form">
          <FormHead {...FORM_HEADS.purchase} />
          <div className="form-group">
            <label>Student Name</label>
            <StudentField value={f.student} onChange={(name, id) => setF((prev) => ({ ...prev, student: name, studentId: id }))} students={students} />
          </div>
          <div className="form-group">
            <label>Receipt No.</label>
            <ReceiptPicker studentId={f.studentId} value={f.receipt} onChange={(v) => set('receipt', v)} mode="new" />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Package (Number of Classes)</label>
              <input type="number" className="form-control" min="1" step="1" placeholder="Number of classes purchased" value={f.pkg} onChange={(e) => set('pkg', e.target.value)} />
            </div>
            <div className="form-group">
              <label>Date <span style={{ color: 'var(--red)' }} title="Required">*</span></label>
              <input type="date" className="form-control" value={f.date} onChange={(e) => set('date', e.target.value)} />
            </div>
          </div>
          <div className="form-group">
            <label>Status</label>
            <select className="form-control" value={f.status} onChange={(e) => set('status', e.target.value)}>
              <option value="">-- Select --</option>
              <option value="new">New</option>
              <option value="renew">Renew</option>
            </select>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Amount (RMB)</label>
              <input type="text" className="form-control" placeholder="Amount" value={f.amount} onChange={(e) => set('amount', e.target.value)} />
            </div>
            <div className="form-group">
              <label>Transaction Number</label>
              <input type="text" className="form-control" placeholder="Transaction number" value={f.transaction} onChange={(e) => set('transaction', e.target.value)} />
            </div>
          </div>
          <div className="form-group">
            <label>Remarks</label>
            <textarea className="form-control" placeholder="Enter remarks" value={f.remarks} onChange={(e) => set('remarks', e.target.value)} />
          </div>
          {submitBtn('Submit Class Package')}
        </div>
      )}

      {type === 'monthly-fee' && (
        <div className="card remaining-form">
          <FormHead {...FORM_HEADS['monthly-fee']} />
          <div className="form-group">
            <label>Student</label>
            <StudentField value={f.student} onChange={(name, id) => setF((prev) => ({ ...prev, student: name, studentId: id }))} students={students} />
          </div>
          {activeMf ? (
            <>
              <div className="remaining-active-mf">
                <i className="fa-solid fa-circle-check"></i>
                <span>This student has an <strong>active monthly fee</strong>. This payment will be recorded on their existing receipt below.</span>
              </div>
              <div className="form-group">
                <label>
                  Receipt No.{' '}
                  <span style={{ color: 'var(--text3)', fontWeight: 500, fontSize: 12 }}>(active monthly fee)</span>
                </label>
                <input type="text" className="form-control" value={activeMf.receipt_no || '—'} readOnly disabled />
              </div>
            </>
          ) : (
            <div className="form-group">
              <label>Receipt No.</label>
              <ReceiptPicker studentId={f.studentId} value={f.receipt} onChange={(v) => set('receipt', v)} mode="pick" />
            </div>
          )}
          <div className="form-group">
            <label>Date <span style={{ color: 'var(--red)' }} title="Required">*</span></label>
            <input type="date" className="form-control" value={f.date} onChange={(e) => set('date', e.target.value)} />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Amount (RMB)</label>
              <input type="text" className="form-control" placeholder="Amount" value={f.amount} onChange={(e) => set('amount', e.target.value)} />
            </div>
            <div className="form-group">
              <label>Transaction Number</label>
              <input type="text" className="form-control" placeholder="Transaction number" value={f.transaction} onChange={(e) => set('transaction', e.target.value)} />
            </div>
          </div>
          <div className="form-group">
            <label>Remarks</label>
            <textarea className="form-control" placeholder="Enter remarks" value={f.remarks} onChange={(e) => set('remarks', e.target.value)} />
          </div>
          {submitBtn(activeMf ? 'Submit Payment' : 'Submit Monthly Fee')}
        </div>
      )}

      {type === 'manual' && (
        <div className="card remaining-form">
          <FormHead {...FORM_HEADS.manual} />
          <div className="form-group">
            <label>Student</label>
            <StudentField value={f.student} students={students} onChange={(name, id) => {
              if (id !== f.studentId) setManualTransactions(null);
              setF((prev) => ({ ...prev, student: name, studentId: id, receipt: id === prev.studentId ? prev.receipt : '' }));
            }} />
          </div>
          <div className="form-group">
            <label>Receipt No.</label>
            <ReceiptPicker key={f.studentId + ':' + manualRevision} studentId={f.studentId} value={f.receipt} onChange={(v) => set('receipt', v)}
              onTransactions={setManualTransactions} mode="pick" />
            {manualReceipt && !manualReceipt.notFound && (
              <div className="manual-receipt-balance" role="status">
                <span>Remaining classes: <strong>{manualReceipt.remainingDisplay}</strong></span>
                <span>Available to deduct: <strong>{manualReceipt.available ?? '—'}</strong></span>
              </div>
            )}
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Direction</label>
              <div className="seg-toggle">
                <button type="button" data-dir="add" className={'seg' + (f.direction === 'add' ? ' active' : '')} onClick={() => set('direction', 'add')}>
                  <i className="fa-solid fa-plus"></i> Add
                </button>
                <button type="button" data-dir="subtract" className={'seg' + (f.direction === 'subtract' ? ' active' : '')} onClick={() => set('direction', 'subtract')}>
                  <i className="fa-solid fa-minus"></i> Subtract
                </button>
              </div>
            </div>
            <div className="form-group">
              <label>Number of Classes</label>
              <input type="number" className="form-control" min="1" step="1" max={deducting ? manualReceipt?.available : undefined}
                placeholder="e.g. 2" value={f.classes} onChange={(e) => set('classes', e.target.value)}
                aria-describedby={deductionError ? 'manual-deduction-error' : undefined} />
              {deductionError && (
                <div id="manual-deduction-error" role="status" style={{ color: 'var(--red)', fontSize: 13, marginTop: 6 }}>
                  {deductionError}
                </div>
              )}
            </div>
          </div>
          <div className="form-group">
            <label>Note</label>
            <textarea className="form-control" placeholder="Enter note" value={f.note} onChange={(e) => set('note', e.target.value)} />
          </div>
          {submitBtn('Submit Adjustment', !!deductionError)}
        </div>
      )}

      {(type === 'compensation' || type === 'promo' || type === 'recommendation') && (
        <div className="card remaining-form">
          <FormHead {...FORM_HEADS[type]} />
          <div className="form-group">
            <label>{type === 'recommendation' ? 'Student' : 'Students'}</label>
            {type === 'recommendation' ? (
              <StudentField value={f.student} onChange={(name, id) => setF((prev) => ({ ...prev, student: name, studentId: id }))} students={students} />
            ) : (
              <MultiStudentField value={f.studentList} onChange={(list) => set('studentList', list)} students={students} />
            )}
          </div>
          <div className="form-group">
            <label>Additional Classes</label>
            <input type="number" className="form-control" min="1" step="1" placeholder="e.g. 1" value={f.classes} onChange={(e) => set('classes', e.target.value)} />
          </div>
          <div className="form-group">
            <label>{type === 'recommendation' ? 'Name of the referred student' : 'Note'}</label>
            <textarea className="form-control" placeholder="Enter note" value={f.note} onChange={(e) => set('note', e.target.value)} />
          </div>
          {submitBtn('Submit')}
        </div>
      )}

      {type === 'refund' && (
        <div className="card remaining-form">
          <FormHead {...FORM_HEADS.refund} />
          <div className="form-group">
            <label>Student</label>
            <StudentField value={f.student} onChange={(name, id) => setF((prev) => ({ ...prev, student: name, studentId: id }))} students={students} />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Classes to Refund</label>
              <input type="number" className="form-control" min="1" step="1" placeholder="e.g. 1" value={f.classes} onChange={(e) => set('classes', e.target.value)} />
            </div>
            <div className="form-group">
              <label>Date <span style={{ color: 'var(--red)' }} title="Required">*</span></label>
              <input type="date" className="form-control" value={f.date} onChange={(e) => set('date', e.target.value)} />
            </div>
          </div>
          <div className="form-group">
            <label>Amount (RMB)</label>
            <input type="text" className="form-control" placeholder="Amount refunded" value={f.amount} onChange={(e) => set('amount', e.target.value)} />
          </div>
          <div className="form-group">
            <label>Note</label>
            <textarea className="form-control" placeholder="Enter note" value={f.note} onChange={(e) => set('note', e.target.value)} />
          </div>
          {submitBtn('Submit Refund')}
        </div>
      )}

      {type === 'transfer' && (
        <div className="card remaining-form">
          <FormHead {...FORM_HEADS.transfer} />
          <div className="form-group">
            <label>From Student</label>
            <StudentField value={f.fromStudent} onChange={(name, id) => setF((prev) => ({ ...prev, fromStudent: name, fromStudentId: id }))} students={students} pickerTitle="Select Source Student" />
          </div>
          <div className="form-group">
            <label>To Student</label>
            <StudentField value={f.toStudent} onChange={(name, id) => setF((prev) => ({ ...prev, toStudent: name, toStudentId: id }))} students={students} pickerTitle="Select Destination Student" />
          </div>
          <div className="form-group">
            <label>Classes to Transfer</label>
            <input type="number" className="form-control" min="1" step="1" placeholder="e.g. 1" value={f.classes} onChange={(e) => set('classes', e.target.value)} />
          </div>
          {submitBtn('Submit Transfer')}
        </div>
      )}
    </>
  );
}
