import { useState, useRef, useEffect } from 'react';
import StudentPickerModal from './StudentPickerModal.jsx';
import { unschedulableStatus } from '../../lib/accountStatus.js';
import { makeStudentSelection, normalizeStudentId } from '../../lib/studentIdentity.js';

// Multi-select student field (promo / compensation): pick several students at
// once via the side button's picker, or type to add from the suggestions. Each
// selected student is a removable chip. `value` carries {id,name} objects while
// the UI still renders only the familiar names.
export default function MultiStudentField({ value, onChange, students, placeholder = 'Type or pick students' }) {
  const [text, setText] = useState('');
  const [showSug, setShowSug] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!showSug) return;
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setShowSug(false);
    };
    document.addEventListener('click', onDoc);
    return () => document.removeEventListener('click', onDoc);
  }, [showSug]);

  const selections = (value || []).map((student) => makeStudentSelection(student));
  const selectedIds = new Set(selections.map((student) => student.id).filter(Boolean));

  const add = (student) => {
    const selected = makeStudentSelection(student);
    if (selected.id && !selectedIds.has(selected.id)) onChange([...selections, selected]);
    setText('');
    setShowSug(false);
  };
  const remove = (studentId) => onChange(selections.filter((student) => student.id !== studentId));

  const matches =
    text.length >= 1
      ? students
          .filter((s) => String(s.name || '').toLowerCase().includes(text.toLowerCase()) && !selectedIds.has(normalizeStudentId(s.id)))
          .slice(0, 30)
      : [];

  return (
    <div ref={wrapRef}>
      {selections.length > 0 && (
        <div className="multi-student-chips">
          {selections.map((student) => (
            <span className="multi-student-chip" key={student.id}>
              {student.name}
              <button type="button" aria-label={'Remove ' + student.name} onClick={() => remove(student.id)}>
                <i className="fa-solid fa-xmark" aria-hidden="true"></i>
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="student-input-wrap">
        <input
          type="text"
          className="form-control"
          placeholder={placeholder}
          autoComplete="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setShowSug(true);
          }}
          onFocus={() => {
            if (text) setShowSug(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (matches[0]) add(matches[0]);
            }
          }}
        />
        <button
          type="button"
          className="btn btn-secondary student-pick-btn"
          title="Pick students"
          aria-label="Pick students"
          onClick={() => setPickerOpen(true)}
        >
          <i className="fa-solid fa-users" aria-hidden="true"></i>
        </button>
        {showSug && matches.length > 0 && (
          <div className="student-suggestions" style={{ display: 'block' }}>
            {matches.map((s) => {
              const blocked = unschedulableStatus(s.status);
              return (
                <div
                  key={s.id}
                  className="student-suggestion-item"
                  onMouseDown={() => add(s)}
                >
                  {s.name}
                  {blocked ? <span className="bal-badge badge-empty" style={{ marginLeft: 6 }}>{blocked}</span> : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <StudentPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        students={students}
        title="Select Students"
        multiple
        preselectedIds={[...selectedIds]}
        onPickMany={(pickedStudents) => {
          const merged = new Map(selections.map((student) => [student.id, student]));
          pickedStudents.map(makeStudentSelection).forEach((student) => merged.set(student.id, student));
          onChange([...merged.values()]);
        }}
      />
    </div>
  );
}
