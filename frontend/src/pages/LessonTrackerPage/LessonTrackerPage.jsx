import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useData } from '../../context/DataContext.jsx';
import { dateToStr, parseDate, formatDateNice } from '../../lib/format.js';
import { getReadableTextColor, isActiveAccount } from '../../lib/accountStatus.js';
import {
  LESSON_TRACKER_HEADERS,
  buildLessonTrackerRows,
  dateRangeArray,
} from '../../lib/lessonTracker.js';
import { buildLessonTrackerFile, getDateRange, filenameDate } from '../../lib/exporters/xlsx.js';
import { runExportZip, ensureRangeLoaded } from '../../lib/exporters/run.js';
import { useToast } from '../../context/ToastProvider.jsx';
import ExportModal from '../../components/ui/ExportModal.jsx';
import LessonTrackerEditor from './LessonTrackerEditor.jsx';
import StickyToolbar from '../../components/Layout/StickyToolbar.jsx';
import { SkeletonCards } from '../../components/ui/Skeleton.jsx';

function TrackerTable({ rows }) {
  if (!rows.length) {
    return (
      <div className="card">
        <div className="empty-state">
          <div className="empty-icon">
            <i className="fa-solid fa-table-list" aria-hidden="true"></i>
          </div>
          <p>No data found for this date range.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="card" style={{ maxWidth: '100%' }}>
      <div className="lesson-tracker-table-wrap">
        <table className="lesson-tracker-table">
          <colgroup>
            <col className="lesson-tracker-col-timestamp" />
            <col className="lesson-tracker-col-student" />
            <col className="lesson-tracker-col-material" />
            <col className="lesson-tracker-col-pages" />
            <col className="lesson-tracker-col-date" />
            <col className="lesson-tracker-col-time" />
            <col className="lesson-tracker-col-duration" />
            <col className="lesson-tracker-col-status" />
            <col className="lesson-tracker-col-remarks" />
          </colgroup>
          <thead>
            <tr>
              {LESSON_TRACKER_HEADERS.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.reportId}>
                <td>{row.timestamp}</td>
                <td>{row.student}</td>
                <td>{row.book}</td>
                <td>{row.pages}</td>
                <td>{row.dateLabel}</td>
                <td>{row.time}</td>
                <td>{row.classDuration}</td>
                <td>{row.studentStatus}</td>
                <td>{row.remarks}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function LessonTrackerPage() {
  const { user, isAdmin } = useAuth();
  const data = useData();
  const toast = useToast();
  const [exportModal, setExportModal] = useState({ open: false, mode: 'download' });

  const now = new Date();
  const firstOfMonth = dateToStr(new Date(now.getFullYear(), now.getMonth(), 1));
  const todayStr = dateToStr(now);
  const [start, setStart] = useState(firstOfMonth);
  const [end, setEnd] = useState(todayStr);
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState(null); // null = all (admin)
  const [editorOpen, setEditorOpen] = useState(false);
  const [ltFilterOpen, setLtFilterOpen] = useState(false); // sticky-toolbar teacher checklist

  useEffect(() => {
    data.ensureTeachers();
  }, [data]);

  // Ensure every month spanned by [start, end] is loaded.
  const [firstLoad, setFirstLoad] = useState(true);
  useEffect(() => {
    const s = parseDate(start);
    const e = parseDate(end);
    if (isNaN(s) || isNaN(e) || s > e) return;
    const seen = new Set();
    const tasks = [];
    const cur = new Date(s.getFullYear(), s.getMonth(), 1);
    while (cur <= e) {
      const key = cur.getFullYear() + '-' + cur.getMonth();
      if (!seen.has(key)) {
        seen.add(key);
        tasks.push(data.ensureMonth(cur.getFullYear(), cur.getMonth()));
      }
      cur.setMonth(cur.getMonth() + 1);
    }
    let alive = true;
    Promise.all(tasks).finally(() => {
      if (alive) setFirstLoad(false);
    });
    return () => {
      alive = false;
    };
  }, [data, start, end]);

  const activeTeachers = useMemo(() => data.teachers.filter(isActiveAccount), [data.teachers]);
  const isSelected = (id) => selectedIds === null || selectedIds.has(String(id));

  const dateRange = useMemo(() => dateRangeArray(start, end), [start, end]);

  const filterBySearch = (rows) => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => String(r.student || '').toLowerCase().includes(q));
  };

  // Teacher: own rows. Admin: rows per selected teacher.
  const teacherRows = useMemo(() => {
    if (isAdmin) return [];
    return filterBySearch(
      buildLessonTrackerRows(data.reports, data.schedules, data.teachers, user.id, dateRange),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, data.reports, data.schedules, data.teachers, user.id, dateRange, studentSearch]);

  const adminTeacherCards = useMemo(() => {
    if (!isAdmin) return [];
    const selected = activeTeachers.filter((t) => isSelected(t.id));
    return selected
      .map((teacher) => ({
        teacher,
        rows: filterBySearch(
          buildLessonTrackerRows(data.reports, data.schedules, data.teachers, teacher.id, dateRange),
        ),
      }))
      .sort((a, b) => {
        if (!!a.rows.length !== !!b.rows.length) return a.rows.length ? -1 : 1;
        return String(a.teacher.fullname || '').localeCompare(String(b.teacher.fullname || ''));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, activeTeachers, selectedIds, data.reports, data.schedules, data.teachers, dateRange, studentSearch]);

  const allCurrentRows = useMemo(
    () => (isAdmin ? adminTeacherCards.flatMap((c) => c.rows) : teacherRows),
    [isAdmin, adminTeacherCards, teacherRows],
  );

  const toggleTeacher = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev === null ? activeTeachers.map((t) => String(t.id)) : prev);
      const k = String(id);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const summary = isAdmin
    ? `${adminTeacherCards.length} teacher${adminTeacherCards.length === 1 ? '' : 's'} selected. ${allCurrentRows.length} report${allCurrentRows.length === 1 ? '' : 's'} from ${formatDateNice(start)} to ${formatDateNice(end)}.`
    : `${teacherRows.length} report${teacherRows.length === 1 ? '' : 's'} from ${formatDateNice(start)} to ${formatDateNice(end)}.`;

  // Both admin and teacher go through the same v15 lesson-tracker download modal
  // (teacher checklist — for a teacher that's just themselves). Always bundle per
  // the SPA: one XLSX per selected teacher inside a ZIP.
  const handleExport = async (s, e, pickedIds) => {
    const mode = exportModal.mode;
    if (!getDateRange(s, e).length) return toast('Please select a valid date range.');
    if (!pickedIds || !pickedIds.length) return toast('Please select at least one teacher.');
    await ensureRangeLoaded(data, s, e);
    const range = dateRangeArray(s, e);
    const exportTeachers = activeTeachers.filter((t) => pickedIds.includes(String(t.id)));
    const files = [];
    for (const t of exportTeachers) {
      const rows = buildLessonTrackerRows(data.reports, data.schedules, data.teachers, t.id, range);
      files.push(await buildLessonTrackerFile(t, rows, s, e));
    }
    await runExportZip(files, `${filenameDate(s, e)}-lesson_tracker`, mode, toast);
    setExportModal({ open: false, mode });
  };

  // Legacy lesson-download-summary text (same for admin + teacher).
  const lessonSummary = (s, e, ids) => {
    const dates = s && e ? getDateRange(s, e) : [];
    const dateLabel = dates.length ? `${formatDateNice(s)} to ${formatDateNice(e)}` : 'Select a valid date range';
    const exportLabel =
      exportModal.mode === 'drive'
        ? 'XLSX file(s) will be saved inside a Google Drive folder.'
        : 'One XLSX file will be created per teacher inside the ZIP.';
    return `${ids.length} teacher${ids.length === 1 ? '' : 's'} selected. ${dateLabel}. ${exportLabel}`;
  };

  return (
    <section className="page active" id="page-lesson-tracker">
      {isAdmin && (
        <StickyToolbar triggerIcon="fa-clipboard-list" triggerLabel="Lesson Tracker Tools">
          {({ collapse }) => (
            <>
              <div className="toolbar-flex-row">
                <div className="toolbar-date-group">
                  <input
                    type="date"
                    className="form-control"
                    style={{ width: 140, fontSize: 13 }}
                    value={start}
                    onChange={(e) => setStart(e.target.value)}
                  />
                  <span style={{ color: 'var(--text3)' }}>to</span>
                  <input
                    type="date"
                    className="form-control"
                    style={{ width: 140, fontSize: 13 }}
                    value={end}
                    onChange={(e) => setEnd(e.target.value)}
                  />
                  <button className="btn btn-primary btn-sm">
                    <i className="fa-solid fa-eye"></i> View
                  </button>
                </div>
                <span className="toolbar-sep"></span>
                <button className="btn btn-secondary btn-sm" onClick={() => setSelectedIds(null)}>
                  All
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setSelectedIds(new Set())}>
                  Clear
                </button>
                <input
                  type="search"
                  className="form-control"
                  placeholder="Student name"
                  style={{ width: 140, fontSize: 13 }}
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                />
                <span className="toolbar-sep"></span>
                <button className="btn btn-secondary btn-sm" onClick={() => setEditorOpen(true)}>
                  <i className="fa-solid fa-pen-to-square"></i> Edit
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setExportModal({ open: true, mode: 'download' })}>
                  <i className="fa-solid fa-download"></i> Download
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setExportModal({ open: true, mode: 'drive' })}>
                  <i className="fa-solid fa-cloud-arrow-up"></i> Drive
                </button>
                <button
                  className="btn btn-secondary btn-sm toolbar-toggle-filter"
                  onClick={() => setLtFilterOpen((o) => !o)}
                  title="Toggle teacher filter"
                >
                  <i className="fa-solid fa-filter"></i>
                </button>
                <span className="toolbar-sep"></span>
                <button className="btn btn-secondary btn-sm" onClick={collapse} title="Hide toolbar">
                  <i className="fa-solid fa-chevron-up"></i> Hide
                </button>
              </div>
              {ltFilterOpen && (
                <div className="toolbar-filter-collapse" style={{ display: 'block' }}>
                  <div className="teacher-check-list six-columns">
                    {activeTeachers.map((t) => (
                      <label className="teacher-check-item" key={t.id}>
                        <input type="checkbox" checked={isSelected(t.id)} onChange={() => toggleTeacher(t.id)} />
                        <div
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: 6,
                            background: t.color || '#2563eb',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#fff',
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        >
                          {(t.fullname || '').charAt(0)}
                        </div>
                        <span style={{ fontSize: 14, fontWeight: 500 }}>{t.fullname}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </StickyToolbar>
      )}

      <div className="report-month-header">
        <div>
          <div className="page-title">Lesson Tracker</div>
          <div className="page-sub">
            {isAdmin
              ? 'Every filed lesson per teacher, with Excel/Drive export'
              : 'A running log of all your filed lessons'}
          </div>
        </div>
        <div className="lesson-tracker-header-actions" style={{ marginLeft: 'auto' }}>
          <button className="btn btn-secondary btn-sm" onClick={() => setExportModal({ open: true, mode: 'download' })}>
            <i className="fa-solid fa-download" aria-hidden="true"></i> Download Lesson Tracker
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => setExportModal({ open: true, mode: 'drive' })}>
            <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i> Save to Google Drive
          </button>
        </div>
      </div>

      <div className="card lesson-tracker-filter-card" style={{ marginBottom: 16 }}>
        <div className="lesson-tracker-date-row">
          <div className="form-group">
            <label>Class Date From</label>
            <input type="date" className="form-control" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="form-group">
            <label>Class Date To</label>
            <input type="date" className="form-control" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>

        {isAdmin && (
          <div className="form-group">
            <label>Teachers to Display</label>
            <div className="lesson-tracker-filter-actions">
              <button className="btn btn-secondary btn-sm" onClick={() => setSelectedIds(null)}>
                All Teachers
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => setSelectedIds(new Set())}>
                Clear
              </button>
            </div>
            <div className="teacher-check-list six-columns">
              {activeTeachers.map((t) => (
                <label className="teacher-check-item" key={t.id}>
                  <input type="checkbox" checked={isSelected(t.id)} onChange={() => toggleTeacher(t.id)} />
                  <div
                    style={{
                      width: 24, height: 24, borderRadius: 6, background: t.color || '#2563eb',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: '#fff', fontSize: 12, fontWeight: 700,
                    }}
                  >
                    {(t.fullname || '').charAt(0)}
                  </div>
                  <span style={{ fontSize: 14, fontWeight: 500 }}>{t.fullname}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="page-sub">{summary}</div>

        <div className="lesson-tracker-search-actions-row">
          <div className="form-group lesson-tracker-search-group">
            <label>Search Student</label>
            <input
              type="search"
              className="form-control"
              placeholder="Student name"
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
            />
          </div>
          {isAdmin && (
            <div className="lesson-tracker-actions">
              <button
                className="btn btn-secondary"
                onClick={() => {
                  if (!allCurrentRows.length) return;
                  setEditorOpen(true);
                }}
              >
                <i className="fa-solid fa-pen-to-square" aria-hidden="true"></i> Edit
              </button>
            </div>
          )}
        </div>
      </div>

      <div>
        {firstLoad ? (
          <SkeletonCards count={isAdmin ? 2 : 1} />
        ) : isAdmin ? (
          adminTeacherCards.length === 0 ? (
            <div className="card">
              <div className="empty-state">
                <div className="empty-icon">
                  <i className="fa-solid fa-chalkboard-user" aria-hidden="true"></i>
                </div>
                <p>Select at least one teacher.</p>
              </div>
            </div>
          ) : (
            <div className="lesson-tracker-teacher-grid">
              {adminTeacherCards.map(({ teacher, rows }) => {
                const color = teacher.color || '#2563eb';
                return (
                  <div className="card lesson-tracker-teacher-card" key={teacher.id}>
                    <div
                      className="lesson-tracker-teacher-card-header"
                      style={{ background: color, color: getReadableTextColor(color) }}
                    >
                      {teacher.fullname}
                    </div>
                    <div className="lesson-tracker-teacher-card-body">
                      {rows.length ? (
                        <TrackerTable rows={rows} />
                      ) : (
                        <div className="empty-state" style={{ padding: '28px 16px' }}>
                          <div className="empty-icon">
                            <i className="fa-solid fa-table-list" aria-hidden="true"></i>
                          </div>
                          <p>No data found for this teacher in the selected class date range.</p>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <TrackerTable rows={teacherRows} />
        )}
      </div>

      {isAdmin && (
        <LessonTrackerEditor
          open={editorOpen}
          onClose={() => setEditorOpen(false)}
          rows={allCurrentRows}
          teachers={data.teachers}
        />
      )}

      <ExportModal
        open={exportModal.open}
        onClose={() => setExportModal((m) => ({ ...m, open: false }))}
        title={exportModal.mode === 'drive' ? 'Save Lesson Tracker to Google Drive' : 'Download Lesson Tracker'}
        confirmLabel={
          exportModal.mode === 'drive' ? (
            <><i className="fa-solid fa-cloud-arrow-up"></i> Save to Google Drive</>
          ) : (
            <><i className="fa-solid fa-download"></i> Download</>
          )
        }
        defaultStart={start}
        defaultEnd={end}
        teachers={activeTeachers}
        initialSelectedIds={isAdmin && selectedIds !== null ? [...selectedIds] : null}
        onConfirm={handleExport}
        buildSummary={lessonSummary}
      />
    </section>
  );
}
