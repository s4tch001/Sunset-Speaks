import { useState, useEffect } from 'react';
import Modal from '../../components/ui/Modal.jsx';
import StudentField from '../../components/ui/StudentField.jsx';
import Lightbox from '../../components/ui/Lightbox.jsx';
import ClassReportContent from '../ReportsPage/ClassReportContent.jsx';
import { useToast } from '../../context/ToastProvider.jsx';
import { SCHEDULE_TIMESLOTS } from '../../lib/scheduleHelpers.js';
import { parseDate } from '../../lib/format.js';
import { normalizeStudentId } from '../../lib/studentIdentity.js';

// Add / Edit / View schedule modal (legacy modal-schedule + saveSchedule).
// `locked` = the schedule already has a report → view-only (no save, delete only).
export default function ScheduleModal({
  open,
  onClose,
  editing, // schedule object when editing, null when adding
  locked,
  teacherOptions, // [{id, fullname}]
  students, // student objects for the suggestions + picker
  defaults, // { teacherId, date, timeslot } for prefilled add
  onSave, // async ({teacher_id,date,timeslot,student,note,trial}, editId) => void
  onDelete, // (id) => void
  onCancelClass, // (id) => void — call off the class (no report, balance refunded)
  report, // the schedule's report (when locked) for the View Class Report modal
  teachers, // teacher list to resolve the report's teacher name
}) {
  const toast = useToast();
  const [reportOpen, setReportOpen] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const [teacherId, setTeacherId] = useState('');
  const [date, setDate] = useState('');
  const [timeslot, setTimeslot] = useState(SCHEDULE_TIMESLOTS[0]);
  const [customTime, setCustomTime] = useState('');
  const [student, setStudent] = useState('');
  const [studentId, setStudentId] = useState(0);
  const [note, setNote] = useState('');
  const [trial, setTrial] = useState(false);
  const [invalid, setInvalid] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setInvalid({});
    setBusy(false);
    setReportOpen(false);
    setLightbox(null);
    if (editing) {
      setTeacherId(String(editing.teacher_id));
      setDate(editing.date || '');
      if (SCHEDULE_TIMESLOTS.includes(editing.timeslot)) {
        setTimeslot(editing.timeslot);
        setCustomTime('');
      } else {
        setTimeslot('custom');
        setCustomTime(editing.timeslot || '');
      }
      setStudent(editing.student || '');
      setStudentId(normalizeStudentId(editing.student_id));
      setNote(editing.note || '');
      setTrial(!!editing.trial);
    } else {
      setTeacherId(defaults?.teacherId ? String(defaults.teacherId) : teacherOptions[0] ? String(teacherOptions[0].id) : '');
      setDate(defaults?.date || '');
      const ts = defaults?.timeslot;
      if (ts && SCHEDULE_TIMESLOTS.includes(ts)) {
        setTimeslot(ts);
        setCustomTime('');
      } else if (ts) {
        setTimeslot('custom');
        setCustomTime(ts);
      } else {
        setTimeslot(SCHEDULE_TIMESLOTS[0]);
        setCustomTime('');
      }
      setStudent('');
      setStudentId(0);
      setNote('');
      setTrial(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing]);

  const cls = (k) => 'form-control' + (invalid[k] ? ' required-error' : '');
  const clearMark = (k) => setInvalid((p) => ({ ...p, [k]: false }));

  const save = async () => {
    const effTimeslot = timeslot === 'custom' ? customTime.trim() : timeslot;
    const inv = {};
    if (!teacherId) inv.teacher = true;
    if (!date) inv.date = true;
    if (timeslot === 'custom' && !customTime.trim()) inv.customTime = true;
    if (!student.trim()) inv.student = true;
    if (!trial && !studentId) inv.student = true;
    setInvalid(inv);
    if (Object.keys(inv).length) {
      toast('Please complete the highlighted required fields.');
      return;
    }
    setBusy(true);
    try {
      await onSave(
        {
          teacher_id: parseInt(teacherId, 10),
          date,
          timeslot: effTimeslot,
          student: student.trim(),
          student_id: studentId,
          note: note.trim(),
          trial,
        },
        editing ? editing.id : '',
      );
    } catch (e) {
      // Parent (handleSave) already surfaced the message via toast; keep the
      // modal open so the user can correct and retry.
    } finally {
      setBusy(false);
    }
  };

  const isCancelled = !!(editing && editing.cancelled);
  const title = isCancelled
    ? 'Cancelled Class'
    : locked
    ? 'View Schedule'
    : editing
    ? 'Edit Schedule'
    : 'Add Schedule';

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="modal-body">
        {isCancelled && (
          <div className="cancelled-class-banner">
            <div className="cancelled-class-banner-title">
              <i className="fa-solid fa-ban" aria-hidden="true"></i> This class was cancelled
            </div>
            <div className="cancelled-class-banner-reason">
              <span className="cancelled-class-banner-label">Reason:</span>{' '}
              {editing.cancel_reason ? editing.cancel_reason : 'No reason provided.'}
            </div>
          </div>
        )}
        <div className="form-group">
          <label>Teacher</label>
          <select
            className={cls('teacher')}
            value={teacherId}
            onChange={(e) => {
              setTeacherId(e.target.value);
              clearMark('teacher');
            }}
            disabled={locked}
          >
            {teacherOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.fullname}
              </option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label>Date</label>
            <input
              type="date"
              className={cls('date')}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                clearMark('date');
              }}
              disabled={locked}
            />
          </div>
          <div className="form-group">
            <label>Time Slot</label>
            <select
              className="form-control"
              value={timeslot}
              onChange={(e) => setTimeslot(e.target.value)}
              disabled={locked}
            >
              {SCHEDULE_TIMESLOTS.map((ts) => (
                <option key={ts} value={ts}>
                  {ts}
                </option>
              ))}
              <option value="custom">Custom…</option>
            </select>
          </div>
        </div>
        {timeslot === 'custom' && (
          <div className="form-group">
            <label>Custom Time</label>
            <input
              type="text"
              className={cls('customTime')}
              placeholder="e.g. 09:00 - 09:25"
              value={customTime}
              onChange={(e) => {
                setCustomTime(e.target.value);
                clearMark('customTime');
              }}
              disabled={locked}
            />
          </div>
        )}
        <div className="form-group">
          <label>Student</label>
          <StudentField
            value={student}
            onChange={(name, id) => {
              setStudent(name);
              setStudentId(normalizeStudentId(id));
              clearMark('student');
            }}
            students={students}
            disabled={locked}
            schedMode
            invalid={!!invalid.student}
            placeholder="Type or pick student"
          />
        </div>
        <div className="form-group">
          <label
            className="trial-check-row"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'pointer',
              textTransform: 'none',
              fontWeight: 600,
            }}
          >
            <input
              type="checkbox"
              checked={trial}
              onChange={(e) => setTrial(e.target.checked)}
              disabled={locked}
              style={{ width: 18, height: 18 }}
            />
            <span>
              Mark as a Trial Class{' '}
              <span style={{ fontWeight: 400, color: 'var(--text3)' }}>
                (No balance required; the student does not need to be on the list)
              </span>
            </span>
          </label>
        </div>
        <div className="form-group">
          <label>Note (optional)</label>
          <textarea
            className="form-control"
            placeholder="Add a note about this class…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={locked}
          />
        </div>
      </div>
      <div className="modal-footer">
        {locked && report && (
          <button className="btn btn-secondary" onClick={() => setReportOpen(true)}>
            <i className="fa-solid fa-file-lines" aria-hidden="true"></i> View Class Report
          </button>
        )}
        {editing && (
          <button
            className="btn btn-danger-confirm"
            onClick={() => onDelete(editing.id)}
            style={locked ? undefined : { marginRight: 'auto' }}
          >
            Delete
          </button>
        )}
        {editing && !locked && onCancelClass && (
          <button
            className="btn btn-warning"
            onClick={() => onCancelClass(editing.id)}
          >
            <i className="fa-solid fa-ban" aria-hidden="true"></i> Cancel Class
          </button>
        )}
        {!locked && (
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
        )}
        {!locked && (
          <button className="btn btn-primary" onClick={save} disabled={busy}>
            {busy ? 'Saving...' : 'Save Schedule'}
          </button>
        )}
      </div>

      {/* Class Report viewer — opens on top of the still-open schedule modal. */}
      {reportOpen && report && editing && (
        <Modal
          open={reportOpen}
          onClose={() => setReportOpen(false)}
          title={`${editing.student || 'Student'} — Class Report`}
          maxWidth="720px"
        >
          <div className="modal-body">
            <ClassReportContent
              schedule={editing}
              report={report}
              teacherName={
                (teachers || []).find((t) => t.id == editing.teacher_id)?.fullname || 'Unknown'
              }
              dateLabel={
                editing.date
                  ? parseDate(editing.date).toLocaleDateString('en-US', {
                      weekday: 'long',
                      month: 'long',
                      day: 'numeric',
                      year: 'numeric',
                    })
                  : ''
              }
              onImageClick={setLightbox}
            />
          </div>
        </Modal>
      )}
      <Lightbox src={lightbox} onClose={() => setLightbox(null)} />
    </Modal>
  );
}
