import { useState, useEffect, useMemo, useCallback } from 'react';
import { apiFetch } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useData } from '../../context/DataContext.jsx';
import { useToast } from '../../context/ToastProvider.jsx';
import { useConfirm } from '../../context/ConfirmProvider.jsx';
import {
  isActiveAccount,
  normalizeAccountStatus,
} from '../../lib/accountStatus.js';
import AdminScheduleView from './AdminScheduleView.jsx';
import TeacherCalendarView, { CalLegend } from './TeacherCalendarView.jsx';
import ScheduleModal from './ScheduleModal.jsx';
import CancelClassModal from './CancelClassModal.jsx';
import CopyMoveModal from './CopyMoveModal.jsx';
import ReportFilingModal from '../ReportsPage/ReportFilingModal.jsx';
import ExportModal from '../../components/ui/ExportModal.jsx';
import StickyToolbar from '../../components/Layout/StickyToolbar.jsx';
import { SkeletonCalendar, SkeletonCards, SkeletonFilterCard } from '../../components/ui/Skeleton.jsx';
import { buildTeacherScheduleReportsFile, getDateRange } from '../../lib/exporters/xlsx.js';
import { runExport, ensureRangeLoaded } from '../../lib/exporters/run.js';
import { dateToStr, formatDateNice } from '../../lib/format.js';

export default function SchedulePage() {
  const { user, isAdmin } = useAuth();
  const data = useData();
  const toast = useToast();
  const showConfirm = useConfirm();

  const now = new Date();
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth());
  const [modal, setModal] = useState({
    open: false,
    editing: null,
    locked: false,
    defaults: null,
  });
  const [copyMove, setCopyMove] = useState({ open: false, isMove: false });
  const [cancelModal, setCancelModal] = useState({ open: false, schedule: null });
  const [reportModal, setReportModal] = useState({ open: false, session: null });
  const [exportModal, setExportModal] = useState({ open: false, mode: 'download' });
  // Teacher-column filter — lifted here so the sticky toolbar + the filter card
  // share one source of truth (null = all teachers shown).
  const [schedSelectedIds, setSchedSelectedIds] = useState(null);
  const [schedFilterOpen, setSchedFilterOpen] = useState(false);
  const schedIsSelected = (id) => schedSelectedIds === null || schedSelectedIds.has(String(id));
  const schedSelectedCount =
    schedSelectedIds === null
      ? data.teachers.length
      : data.teachers.filter((t) => schedSelectedIds.has(String(t.id))).length;
  const schedToggle = (id) =>
    setSchedSelectedIds((prev) => {
      const n = new Set(prev === null ? data.teachers.map((t) => String(t.id)) : prev);
      const k = String(id);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const schedSelectAll = () => setSchedSelectedIds(null);
  const schedClear = () => setSchedSelectedIds(new Set());

  useEffect(() => {
    data.ensureTeachers();
    data.ensureStudents();
  }, [data]);

  const [firstLoad, setFirstLoad] = useState(true);
  useEffect(() => {
    let alive = true;
    data.ensureMonth(calYear, calMonth).finally(() => {
      if (alive) setFirstLoad(false);
    });
    return () => {
      alive = false;
    };
  }, [data, calYear, calMonth]);

  const monthLabel = new Date(calYear, calMonth).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const prevMonth = () => {
    const d = new Date(calYear, calMonth - 1, 1);
    setCalYear(d.getFullYear());
    setCalMonth(d.getMonth());
  };
  const nextMonth = () => {
    const d = new Date(calYear, calMonth + 1, 1);
    setCalYear(d.getFullYear());
    setCalMonth(d.getMonth());
  };

  // Active teachers (+ keep an inactive teacher visible if it's the one being edited).
  const activeTeachers = useMemo(
    () => data.teachers.filter(isActiveAccount),
    [data.teachers],
  );
  const teacherOptionsFor = useCallback(
    (selectedId) => {
      const opts = activeTeachers.slice();
      if (
        selectedId != null &&
        !opts.some((t) => String(t.id) === String(selectedId))
      ) {
        const sel = data.teachers.find(
          (t) => String(t.id) === String(selectedId),
        );
        if (sel) opts.push(sel);
      }
      return opts;
    },
    [activeTeachers, data.teachers],
  );

  const openAdd = useCallback(
    (teacherId, dateStr, timeslot) => {
      if (!activeTeachers.length) {
        toast('No active teachers available.');
        return;
      }
      setModal({
        open: true,
        editing: null,
        locked: false,
        defaults: { teacherId, date: dateStr, timeslot },
      });
    },
    [activeTeachers.length, toast],
  );

  const openEdit = useCallback(
    (schedule) => {
      const hasReport = !!data.reports.find(
        (r) => r.schedule_id == schedule.id,
      );
      // A cancelled class counts as reported → view-only (no edit/save).
      setModal({
        open: true,
        editing: schedule,
        locked: hasReport || !!schedule.cancelled,
        defaults: null,
      });
    },
    [data.reports],
  );

  const closeModal = () => setModal((m) => ({ ...m, open: false }));

  const handleSave = useCallback(
    async (payload, editId) => {
      const { teacher_id, date, timeslot, student, student_id, trial } = payload;
      // Teacher slot clash.
      if (
        data.schedules.find(
          (s) =>
            s.teacher_id === teacher_id &&
            s.date === date &&
            s.timeslot === timeslot &&
            (!editId || s.id != editId),
        )
      ) {
        toast(
          'Failed — that time slot is already taken for the selected teacher.',
        );
        throw new Error('clash');
      }
      // Same student double-booked.
      if (
        student_id &&
        data.schedules.find(
          (s) =>
            Number(s.student_id) === Number(student_id) &&
            s.date === date &&
            s.timeslot === timeslot &&
            (!editId || s.id != editId),
        )
      ) {
        toast(
          `Failed — "${student}" already has a class at ${timeslot} on ${date}.`,
        );
        throw new Error('clash');
      }
      // Inactive / End-of-Contract student cannot be scheduled (new only).
      if (!editId && student_id) {
        const sObj = data.students.find((s) => Number(s.id) === Number(student_id));
        const st = sObj && normalizeAccountStatus(sObj.status);
        if (st === 'Inactive' || st === 'End of Contract') {
          const label = st === 'End of Contract' ? 'has ended their contract' : 'is inactive';
          toast(`Failed — "${student}" ${label} and cannot be scheduled.`);
          throw new Error('inactive');
        }
      }
      // Non-trial classes must carry the picker-selected student primary key.
      if (!trial && !student_id) {
        toast(
          `Failed — "${student}" is not on the student list. Pick an existing student or tick Trial Class.`,
        );
        throw new Error('not-found');
      }
      const fullPayload = payload;
      try {
        if (editId) {
          await apiFetch(`/schedules/${editId}`, 'PUT', fullPayload);
          data.upsertSchedule({ ...fullPayload, id: editId });
        } else {
          const res = await apiFetch('/schedules', 'POST', fullPayload);
          data.upsertSchedule({
            ...fullPayload,
            id: res && res.id ? res.id : Date.now(),
          });
        }
      } catch (e) {
        toast('Error saving schedule: ' + (e.message || ''));
        throw e;
      }
      toast(editId ? 'Schedule updated!' : 'Schedule added!');
      // Navigate calendar to the saved date's month (legacy behavior).
      const [y, m] = date.split('-').map(Number);
      setCalYear(y);
      setCalMonth(m - 1);
      data.ensureMonth(y, m - 1, true);
      closeModal();
    },
    [data, toast],
  );

  const handleDelete = useCallback(
    async (id) => {
      const schedule = data.schedules.find((s) => s.id == id);
      if (!schedule) return;
      const teacher = data.teachers.find((t) => t.id == schedule.teacher_id);
      closeModal();
      const ok = await showConfirm({
        title: 'Delete this schedule?',
        lines: [
          { label: 'Teacher', value: teacher?.fullname || 'Unknown teacher' },
          { label: 'Student', value: schedule.student || '-' },
          { label: 'Date', value: schedule.date || '-' },
          { label: 'Time', value: schedule.timeslot || '-' },
        ],
        okText: 'Delete',
        danger: true,
      });
      if (!ok) return;
      try {
        await apiFetch(`/schedules/${id}`, 'DELETE');
        data.removeSchedule(id);
        toast('Schedule deleted');
      } catch (e) {
        toast('Error deleting schedule');
      }
    },
    [data, showConfirm, toast],
  );

  // Step 1: open the cancellation modal (captures the reason).
  const handleCancelClass = useCallback(
    (id) => {
      const schedule = data.schedules.find((s) => s.id == id);
      if (!schedule) return;
      closeModal();
      setCancelModal({ open: true, schedule });
    },
    [data.schedules],
  );

  // Step 2: confirm with a reason → call the API.
  const confirmCancelClass = useCallback(
    async (reason) => {
      const schedule = cancelModal.schedule;
      if (!schedule) return;
      try {
        await apiFetch(`/schedules/${schedule.id}/cancel`, 'POST', { reason });
        data.upsertSchedule({ id: schedule.id, cancelled: 1, cancel_reason: reason });
        toast('Class cancelled');
        setCancelModal({ open: false, schedule: null });
      } catch (e) {
        toast('Error cancelling class');
        throw e;
      }
    },
    [cancelModal.schedule, data, toast],
  );

  const handleExport = async (s, e) => {
    const mode = exportModal.mode;
    await ensureRangeLoaded(data, s, e);
    const teacherRecord =
      data.teachers.find((t) => t.id == user.id) || {
        id: user.id,
        fullname: user.fullname,
        username: user.username,
        color: user.color,
      };
    const file = await buildTeacherScheduleReportsFile(
      teacherRecord,
      data.schedules,
      data.reports,
      s,
      e,
    );
    await runExport([file], mode, toast);
    setExportModal({ open: false, mode });
  };
  // Legacy teacher-schedule-export-summary text.
  const scheduleSummary = (s, e) => {
    const dates = s && e ? getDateRange(s, e) : [];
    if (!dates.length) return 'Select a valid date range.';
    const exportLabel =
      exportModal.mode === 'drive'
        ? 'One XLSX schedule file will be saved to your selected Google Drive account.'
        : 'One XLSX schedule file will be downloaded.';
    return `${formatDateNice(s)} to ${formatDateNice(e)}. ${exportLabel}`;
  };
  const exportDefaultStart = dateToStr(new Date(calYear, calMonth, 1));
  const exportDefaultEnd = dateToStr(new Date(calYear, calMonth + 1, 0));

  return (
    <section className='page active' id='page-schedule'>
      <div className='page-header'>
        <div>
          <div className='page-title'>Schedule</div>
          <div className='page-sub'>
            {isAdmin ? 'Manage class schedules per teacher' : 'Your weekly class schedule'}
          </div>
        </div>
      </div>
      <div className='card' style={{ marginBottom: 20 }}>
        {!isAdmin && <CalLegend />}
        <div
          className='schedule-month-controls'
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            marginBottom: 8,
          }}
        >
          <button
            className='btn btn-secondary btn-sm schedule-nav-btn'
            onClick={prevMonth}
            aria-label='Previous month'
          >
            <i className='fa-solid fa-chevron-left' aria-hidden='true'></i>
          </button>
          <div
            className='cal-title'
            style={{ minWidth: 160, textAlign: 'center' }}
          >
            {monthLabel}
          </div>
          <button
            className='btn btn-secondary btn-sm schedule-nav-btn'
            onClick={nextMonth}
            aria-label='Next month'
          >
            <i className='fa-solid fa-chevron-right' aria-hidden='true'></i>
          </button>
        </div>

        <div
          className={'schedule-action-row' + (isAdmin ? '' : ' teacher-actions')}
          id='sched-action-btns'
          style={{
            display: 'flex',
            justifyContent: 'center',
            gap: 8,
            flexWrap: 'wrap',
            marginBottom: 18,
          }}
        >
          {isAdmin && (
            <>
              <button
                className='btn btn-secondary btn-sm schedule-action-btn'
                onClick={() => setCopyMove({ open: true, isMove: false })}
              >
                <i
                  className='fa-solid fa-clipboard-list'
                  aria-hidden='true'
                ></i>{' '}
                Copy Schedule
              </button>
              <button
                className='btn btn-primary btn-sm schedule-action-btn'
                onClick={() => openAdd(null, '', '')}
              >
                + Add Schedule
              </button>
              <button
                className='btn btn-secondary btn-sm schedule-action-btn'
                onClick={() => setCopyMove({ open: true, isMove: true })}
              >
                <i className='fa-solid fa-box-archive' aria-hidden='true'></i>{' '}
                Move Schedule
              </button>
            </>
          )}
          {!isAdmin && (
            <>
              <button
                className='btn btn-secondary btn-sm schedule-action-btn'
                onClick={() => setExportModal({ open: true, mode: 'download' })}
              >
                <i className='fa-solid fa-download' aria-hidden='true'></i>{' '}
                Download Schedule
              </button>
              <button
                className='btn btn-secondary btn-sm schedule-action-btn'
                onClick={() => setExportModal({ open: true, mode: 'drive' })}
              >
                <i className='fa-solid fa-cloud-arrow-up' aria-hidden='true'></i>{' '}
                Save to Google Drive
              </button>
            </>
          )}
        </div>

        {!isAdmin &&
          (firstLoad ? (
            <SkeletonCalendar />
          ) : (
            <TeacherCalendarView
              year={calYear}
              month={calMonth}
              // Server already returns only this teacher's schedules; filter again
              // client-side so teachers can never see each other's classes.
              schedules={data.schedules.filter((s) => s.teacher_id == user.id)}
              reports={data.reports}
              onSessionClick={(s) => setReportModal({ open: true, session: s })}
            />
          ))}
      </div>

      {isAdmin &&
        (firstLoad ? (
          <>
            <SkeletonFilterCard />
            <SkeletonCards count={2} />
          </>
        ) : (
          <AdminScheduleView
            year={calYear}
            month={calMonth}
            teachers={data.teachers}
            schedules={data.schedules}
            reports={data.reports}
            onAddCell={openAdd}
            onEditCell={openEdit}
            selectedIds={schedSelectedIds}
            setSelectedIds={setSchedSelectedIds}
          />
        ))}

      {isAdmin && (
        <StickyToolbar triggerIcon="fa-toolbox" triggerLabel="Schedule Tools">
          {({ collapse }) => (
            <>
              <div className="toolbar-flex-row">
                <button className="btn btn-secondary btn-sm" onClick={prevMonth} aria-label="Previous month">
                  <i className="fa-solid fa-chevron-left"></i>
                </button>
                <span className="toolbar-month-label">{monthLabel}</span>
                <button className="btn btn-secondary btn-sm" onClick={nextMonth} aria-label="Next month">
                  <i className="fa-solid fa-chevron-right"></i>
                </button>
                <span className="toolbar-sep"></span>
                <button className="btn btn-primary btn-sm" onClick={() => openAdd(null, '', '')}>
                  <i className="fa-solid fa-plus"></i> Add
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setCopyMove({ open: true, isMove: false })}>
                  <i className="fa-solid fa-clipboard-list"></i> Copy
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setCopyMove({ open: true, isMove: true })}>
                  <i className="fa-solid fa-box-archive"></i> Move
                </button>
                <span className="toolbar-sep"></span>
                <button className="btn btn-secondary btn-sm" onClick={schedSelectAll}>
                  All
                </button>
                <button className="btn btn-secondary btn-sm" onClick={schedClear}>
                  Clear
                </button>
                <span className="toolbar-teacher-count">
                  {schedSelectedCount
                    ? `${schedSelectedCount} teacher${schedSelectedCount === 1 ? '' : 's'} selected`
                    : 'No teacher selected'}
                </span>
                <button
                  className="btn btn-secondary btn-sm toolbar-toggle-filter"
                  onClick={() => setSchedFilterOpen((o) => !o)}
                  title="Toggle teacher filter"
                >
                  <i className="fa-solid fa-filter"></i>
                </button>
                <span className="toolbar-sep"></span>
                <button className="btn btn-secondary btn-sm" onClick={collapse} title="Hide toolbar">
                  <i className="fa-solid fa-chevron-up"></i> Hide
                </button>
              </div>
              {schedFilterOpen && (
                <div className="toolbar-filter-collapse" style={{ display: 'block' }}>
                  <div className="teacher-check-list six-columns">
                    {data.teachers.map((t) => (
                      <label className="teacher-check-item" key={t.id}>
                        <input type="checkbox" checked={schedIsSelected(t.id)} onChange={() => schedToggle(t.id)} />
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

      <ScheduleModal
        open={modal.open}
        onClose={closeModal}
        editing={modal.editing}
        locked={modal.locked}
        teacherOptions={teacherOptionsFor(
          modal.editing ? modal.editing.teacher_id : modal.defaults?.teacherId,
        )}
        students={data.students}
        defaults={modal.defaults}
        onSave={handleSave}
        onDelete={handleDelete}
        onCancelClass={handleCancelClass}
        teachers={data.teachers}
        report={modal.editing ? data.reports.find((r) => r.schedule_id == modal.editing.id) || null : null}
      />

      <CancelClassModal
        open={cancelModal.open}
        onClose={() => setCancelModal({ open: false, schedule: null })}
        schedule={cancelModal.schedule}
        teacherName={
          cancelModal.schedule
            ? data.teachers.find((t) => t.id == cancelModal.schedule.teacher_id)?.fullname ||
              'Unknown teacher'
            : ''
        }
        onConfirm={confirmCancelClass}
      />

      <CopyMoveModal
        open={copyMove.open}
        isMove={copyMove.isMove}
        onClose={() => setCopyMove({ open: false, isMove: copyMove.isMove })}
        teachers={data.teachers}
        schedules={data.schedules}
      />

      <ReportFilingModal
        open={reportModal.open}
        onClose={() => setReportModal((m) => ({ ...m, open: false }))}
        session={reportModal.session}
      />

      <ExportModal
        open={exportModal.open}
        onClose={() => setExportModal((m) => ({ ...m, open: false }))}
        title={exportModal.mode === 'drive' ? 'Save Schedule to Google Drive' : 'Download Schedule'}
        confirmLabel={
          exportModal.mode === 'drive' ? (
            <><i className="fa-solid fa-cloud-arrow-up"></i> Save to Google Drive</>
          ) : (
            <><i className="fa-solid fa-download"></i> Download</>
          )
        }
        defaultStart={exportDefaultStart}
        defaultEnd={exportDefaultEnd}
        buildSummary={scheduleSummary}
        onConfirm={handleExport}
      />
    </section>
  );
}
