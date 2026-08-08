import { useState, useEffect } from 'react';
import Modal from './Modal.jsx';
import { unschedulableStatus } from '../../lib/accountStatus.js';

// Click-to-pick student list (legacy modal-student-picker). Searchable.
// Single mode: one click selects (onPick). Multiple mode: checkboxes + an "Add"
// button that returns every checked name (onPickMany) — used by promo/compensation
// where the additional classes go to several students at once.
export default function StudentPickerModal({
  open,
  onClose,
  students,
  onPick,
  onPickMany,
  multiple = false,
  preselectedIds = [],
  title = 'Select Student',
}) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(new Set());

  useEffect(() => {
    if (open) {
      setQ('');
      setPicked(new Set(preselectedIds.map(Number)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const filtered = students
    .filter((s) => !q.trim() || String(s.name || '').toLowerCase().includes(q.trim().toLowerCase()))
    .slice()
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

  const toggle = (studentId) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const confirmMany = () => {
    onPickMany(students.filter((student) => picked.has(Number(student.id))));
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="460px">
      <div className="modal-body">
        <input
          type="search"
          className="form-control"
          placeholder="Search students..."
          autoComplete="off"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ marginBottom: 12 }}
        />
        <div className="student-picker-list">
          {filtered.length === 0 ? (
            <div className="notif-empty">No students found.</div>
          ) : (
            filtered.map((s) => {
              const inactive = unschedulableStatus(s.status);
              if (multiple) {
                const checked = picked.has(Number(s.id));
                return (
                  <label
                    className={'student-picker-item' + (checked ? ' picked' : '')}
                    key={s.id}
                    style={{ cursor: 'pointer' }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(Number(s.id))}
                      style={{ marginRight: 10, flexShrink: 0 }}
                    />
                    <span>{s.name}</span>
                    {s.has_monthly_fee ? <span className="bal-badge badge-monthly">Monthly</span> : null}
                    {inactive ? <span className="bal-badge badge-empty">{inactive}</span> : null}
                  </label>
                );
              }
              return (
                <button
                  type="button"
                  className="student-picker-item"
                  key={s.id}
                  onClick={() => {
                    onPick(s.name, Number(s.id));
                    onClose();
                  }}
                >
                  <span>{s.name}</span>
                  {s.has_monthly_fee ? <span className="bal-badge badge-monthly">Monthly</span> : null}
                  {inactive ? <span className="bal-badge badge-empty">Inactive</span> : null}
                </button>
              );
            })
          )}
        </div>
      </div>
      {multiple && (
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={confirmMany} disabled={picked.size === 0}>
            Add {picked.size || ''} student{picked.size === 1 ? '' : 's'}
          </button>
        </div>
      )}
    </Modal>
  );
}
