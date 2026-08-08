import { useState, useEffect } from 'react';
import Modal from '../../components/ui/Modal.jsx';
import { apiFetch } from '../../lib/apiClient.js';
import { useData } from '../../context/DataContext.jsx';
import { useToast } from '../../context/ToastProvider.jsx';
import { LESSON_TRACKER_HEADERS, parseTrackerStatus } from '../../lib/lessonTracker.js';

const STATUS_OPTIONS = ['Present', 'Absent: Late Notice', 'Absent: No Notice', 'Absent: Other'];

function initialStatus(report) {
  return report.absent ? `Absent: ${report.absent_reason || 'Other'}` : 'Present';
}

// Admin lesson-tracker editor (legacy modal-lesson-tracker-editor + saveLessonTrackerEditor).
// Editable fields per report: book, pages, class_duration, status, absent_other, remarks.
export default function LessonTrackerEditor({ open, onClose, rows, teachers }) {
  const data = useData();
  const toast = useToast();
  const [edits, setEdits] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const map = {};
    rows.forEach((row) => {
      map[row.reportId] = {
        book: row.report.book || '',
        pages: row.report.pages || '',
        class_duration: row.report.class_duration || '',
        status: initialStatus(row.report),
        absent_other: row.report.absent_reason === 'Other' ? row.report.absent_other || '' : '',
        tracker_remarks: row.report.tracker_remarks || '',
      };
    });
    setEdits(map);
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = (id, field, value) =>
    setEdits((prev) => ({ ...prev, [id]: { ...prev[id], [field]: value } }));

  const teacherName = (row) => {
    const t = teachers.find((x) => x.id == row.sched?.teacher_id);
    return t ? t.fullname : '';
  };

  const save = async () => {
    setBusy(true);
    let failed = 0;
    for (const row of rows) {
      const e = edits[row.reportId];
      if (!e) continue;
      const parsed = parseTrackerStatus(e.status);
      const payload = {
        book: e.book.trim(),
        pages: e.pages.trim(),
        class_duration: e.class_duration.trim(),
        ...parsed,
        absent_other: parsed.absent_reason === 'Other' ? (e.absent_other || '').trim() : '',
        tracker_remarks: e.tracker_remarks.trim(),
      };
      try {
        await apiFetch(`/lesson-tracker/${row.reportId}`, 'PUT', payload);
        data.upsertReport({ ...row.report, ...payload });
      } catch (err) {
        failed++;
      }
    }
    setBusy(false);
    if (failed) {
      toast(`Failed to save ${failed} row(s).`);
    } else {
      toast('Lesson tracker saved.');
      onClose();
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Edit Lesson Tracker" maxWidth="900px" closeOnOverlay={false}>
      <div className="modal-body">
        <div className="lesson-tracker-table-wrap">
          <table className="lesson-editor-table">
            <thead>
              <tr>
                <th>Teacher</th>
                {LESSON_TRACKER_HEADERS.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const e = edits[row.reportId] || {};
                return (
                  <tr key={row.reportId}>
                    <td className="readonly-cell">{teacherName(row)}</td>
                    <td className="readonly-cell">{row.timestamp}</td>
                    <td className="readonly-cell">{row.student}</td>
                    <td>
                      <input value={e.book || ''} onChange={(ev) => set(row.reportId, 'book', ev.target.value)} />
                    </td>
                    <td>
                      <input value={e.pages || ''} onChange={(ev) => set(row.reportId, 'pages', ev.target.value)} />
                    </td>
                    <td className="readonly-cell">{row.dateLabel}</td>
                    <td className="readonly-cell">{row.time}</td>
                    <td>
                      <input
                        value={e.class_duration || ''}
                        onChange={(ev) => set(row.reportId, 'class_duration', ev.target.value)}
                      />
                    </td>
                    <td>
                      <select value={e.status || 'Present'} onChange={(ev) => set(row.reportId, 'status', ev.target.value)}>
                        {STATUS_OPTIONS.map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                      {e.status === 'Absent: Other' && (
                        <input
                          className="lesson-editor-other"
                          placeholder="Other reason"
                          value={e.absent_other || ''}
                          onChange={(ev) => set(row.reportId, 'absent_other', ev.target.value)}
                          style={{ marginTop: 4 }}
                        />
                      )}
                    </td>
                    <td>
                      <input
                        value={e.tracker_remarks || ''}
                        onChange={(ev) => set(row.reportId, 'tracker_remarks', ev.target.value)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="modal-footer">
        <button className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={save} disabled={busy}>
          {busy ? 'Saving...' : 'Save'}
        </button>
      </div>
    </Modal>
  );
}
