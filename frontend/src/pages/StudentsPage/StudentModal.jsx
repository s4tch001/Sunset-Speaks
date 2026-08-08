import { useState, useEffect } from 'react';
import Modal from '../../components/ui/Modal.jsx';
import { useToast } from '../../context/ToastProvider.jsx';

const hintStyle = {
  fontWeight: 400,
  textTransform: 'none',
  color: 'var(--text3)',
};

// Add/Edit student modal (legacy modal-student + saveStudent).
export default function StudentModal({ open, onClose, student, teachers, onSave }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [teacherId, setTeacherId] = useState(0);
  const [busy, setBusy] = useState(false);
  const [nameError, setNameError] = useState(false);

  useEffect(() => {
    if (open) {
      setName(student?.name || '');
      setNotes(student?.notes || '');
      setTeacherId(student?.teacher_id || 0);
      setBusy(false);
      setNameError(false);
    }
  }, [open, student]);

  const save = async () => {
    if (!name.trim()) {
      setNameError(true);
      toast('Please complete the highlighted required field.');
      return;
    }
    setBusy(true);
    try {
      await onSave({
        name: name.trim(),
        notes: notes.trim(),
        teacher_id: Number(teacherId) || 0,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={student ? 'Edit Student' : 'Add Student'}>
      <div className="modal-body">
        <div className="form-group">
          <label>Student Name</label>
          <input
            type="text"
            className={'form-control' + (nameError ? ' required-error' : '')}
            placeholder="e.g. Maria Santos"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError && e.target.value.trim()) setNameError(false);
            }}
          />
        </div>
        <div className="form-group">
          <label>
            Handling Teacher <span style={hintStyle}>(optional · gets the low-balance alert)</span>
          </label>
          <select
            className="form-control"
            value={teacherId}
            onChange={(e) => setTeacherId(e.target.value)}
          >
            <option value="0">— No handler —</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.fullname}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label>
            Notes <span style={hintStyle}>(optional)</span>
          </label>
          <textarea
            className="form-control"
            placeholder="Any notes about this student..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </div>
      <div className="modal-footer">
        <button className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={save} disabled={busy}>
          {busy ? 'Saving...' : 'Save Student'}
        </button>
      </div>
    </Modal>
  );
}
