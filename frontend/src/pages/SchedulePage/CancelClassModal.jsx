import { useState, useEffect } from 'react';
import Modal from '../../components/ui/Modal.jsx';
import { useToast } from '../../context/ToastProvider.jsx';

// Confirm a class cancellation and capture WHY it was cancelled. The reason is
// stored on the schedule and shown later when the cancelled cell is opened.
export default function CancelClassModal({ open, onClose, schedule, teacherName, onConfirm }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [reasonError, setReasonError] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setBusy(false);
      setReasonError(false);
    }
  }, [open]);

  if (!schedule) return null;

  const submit = async () => {
    const r = reason.trim();
    if (!r) {
      // Surface WHY the button didn't proceed: highlight the field + tell the user.
      setReasonError(true);
      toast('Please enter a reason for cancelling before you can cancel this class.');
      return;
    }
    setReasonError(false);
    setBusy(true);
    try {
      await onConfirm(r);
    } catch (e) {
      // parent surfaces the error via toast; keep the modal open to retry
    } finally {
      setBusy(false);
    }
  };

  const lines = [
    { label: 'Teacher', value: teacherName || 'Unknown teacher' },
    { label: 'Student', value: schedule.student || '-' },
    { label: 'Date', value: schedule.date || '-' },
    { label: 'Time', value: schedule.timeslot || '-' },
  ];

  return (
    <Modal open={open} onClose={onClose} title="Cancel this class?" className="confirm-modal">
      <div className="modal-body">
        <div className="confirm-dialog-message">
          The class will be marked as cancelled (counts as reported). The student's
          remaining classes will not be deducted.
        </div>
        <div className="confirm-dialog-lines">
          {lines.map((l, i) => (
            <div className="confirm-dialog-line" key={i}>
              <span className="confirm-dialog-label">{l.label}:</span>{' '}
              <span>{l.value}</span>
            </div>
          ))}
        </div>
        <div className="form-group" style={{ marginTop: 14 }}>
          <label>Reason for cancelling</label>
          <textarea
            className={'form-control' + (reasonError ? ' required-error' : '')}
            placeholder="Why is this class being cancelled? (e.g. teacher unavailable, student requested reschedule)"
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (reasonError && e.target.value.trim()) setReasonError(false);
            }}
            rows={3}
            autoFocus
          />
        </div>
      </div>
      <div className="modal-footer">
        <button className="btn btn-secondary" onClick={onClose}>
          Keep Class
        </button>
        <button className="btn btn-warning" onClick={submit} disabled={busy}>
          <i className="fa-solid fa-ban" aria-hidden="true"></i>{' '}
          {busy ? 'Cancelling...' : 'Cancel Class'}
        </button>
      </div>
    </Modal>
  );
}
