import { useState, useEffect } from 'react';
import { useToast } from '../../context/ToastProvider.jsx';
import { getNextReceiptNo, getStudentReceipts } from '../../lib/receipts.js';
import { normalizeStudentId } from '../../lib/studentIdentity.js';

// Receipt number field (legacy renderReceiptPicker). Type-able input + a body:
//   mode 'new'  (Class Package): auto-generate a fresh no. + "Generate New No."
//   mode 'pick' (Manual / Monthly Fee): quick-pick chips of the student's own
//                receipts + "New Receipt".
export default function ReceiptPicker({ studentId, value, onChange, mode = 'pick', onTransactions }) {
  const toast = useToast();
  const [receipts, setReceipts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const sid = normalizeStudentId(studentId);

  useEffect(() => {
    let alive = true;
    if (!sid) {
      setReceipts([]);
      return;
    }
    if (mode === 'new') {
      // Auto-generate once if empty; admin can still type/regenerate.
      if (!value) {
        getNextReceiptNo().then((n) => {
          if (alive && n) onChange(n);
        });
      }
      return;
    }
    setLoading(true);
    setFailed(false);
    getStudentReceipts(sid)
      .then(({ numbers, transactions }) => {
        if (!alive) return;
        setReceipts(numbers);
        onTransactions?.(transactions);
      })
      .catch(() => { if (alive) setFailed(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid, mode, retry, onTransactions]);

  const generateNew = async () => {
    const next = await getNextReceiptNo();
    if (!next) {
      toast('Could not generate a receipt number.');
      return;
    }
    onChange(next);
  };

  return (
    <div className="receipt-picker">
      <input
        type="text"
        className="form-control receipt-input"
        placeholder="Type or pick a receipt no. (e.g. 2026-001)"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="receipt-picker-body">
        {!sid ? (
          <span className="receipt-picker-hint">Pick a student first to choose, type, or create a receipt.</span>
        ) : mode === 'new' ? (
          <>
            <button type="button" className="btn btn-sm btn-secondary receipt-new-btn" style={{ marginLeft: 0 }} onClick={generateNew}>
              <i className="fa-solid fa-rotate"></i> Generate New No.
            </button>
            <span className="receipt-picker-note" style={{ marginLeft: 8 }}>
              You can also type a custom receipt no. above.
            </span>
          </>
        ) : loading ? (
          <span className="receipt-picker-hint">Loading…</span>
        ) : failed ? (
          <>
            <span className="receipt-picker-hint">Unable to load receipts.</span>
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => setRetry((n) => n + 1)}>Retry</button>
          </>
        ) : (
          <>
            <div className="receipt-chip-row">
              {receipts.length ? (
                receipts.map((r) => (
                  <button
                    type="button"
                    key={r}
                    className={'receipt-chip' + (r === value ? ' active' : '')}
                    onClick={() => onChange(r)}
                  >
                    {r}
                  </button>
                ))
              ) : (
                <span className="receipt-picker-hint">No receipts yet — type one or create new.</span>
              )}
            </div>
            <button type="button" className="btn btn-sm btn-secondary receipt-new-btn" onClick={generateNew}>
              <i className="fa-solid fa-plus"></i> New Receipt
            </button>
          </>
        )}
      </div>
    </div>
  );
}
