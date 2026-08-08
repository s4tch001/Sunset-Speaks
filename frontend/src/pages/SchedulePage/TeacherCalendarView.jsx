import { useState } from 'react';
import Modal from '../../components/ui/Modal.jsx';
import { dateToStr, parseDate } from '../../lib/format.js';
import { sortSchedulesByTime } from '../../lib/scheduleHelpers.js';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Teacher calendar grid (legacy renderCalendar teacher branch). Day cells show
// event chips; clicking a day opens a read-only detail of that day's classes.
export default function TeacherCalendarView({ year, month, schedules, reports, onSessionClick }) {
  const [dayDetail, setDayDetail] = useState(null); // { label, sessions }
  const [cancelledInfo, setCancelledInfo] = useState(null); // cancelled schedule
  const [noteInfo, setNoteInfo] = useState(null); // schedule whose admin note is shown

  const statusClass = (sched) => {
    if (sched.cancelled) return 'cancelled'; // counts as reported
    const r = reports.find((x) => x.schedule_id == sched.id);
    if (r && r.absent) return 'absent';
    if (r) return 'present';
    return 'no-report';
  };

  const monthSchedules = schedules.filter((s) => {
    const sd = parseDate(s.date);
    return sd.getMonth() === month && sd.getFullYear() === year;
  });
  const dayMap = {};
  monthSchedules.forEach((s) => {
    const day = parseDate(s.date).getDate();
    (dayMap[day] = dayMap[day] || []).push(s);
  });

  const startDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = new Date();

  const chip = (s) => {
    const isTrial = !!s.trial;
    const isCancelled = !!s.cancelled;
    const hasNote = !!String(s.note || '').trim();
    const title = isCancelled
      ? `${s.timeslot || ''} · ${s.student || 'Student'} · Cancelled`
      : isTrial
      ? `${s.timeslot || ''} · ${s.student || 'Student'} · Trial Class`
      : `${s.timeslot || ''} · ${s.student || 'Student'}`;
    return (
      <div
        key={s.id}
        className={
          'cal-event ' +
          statusClass(s) +
          ' teacher-schedule-event' +
          (isTrial ? ' trial-class' : '') +
          (hasNote ? ' has-note' : '')
        }
        role="button"
        tabIndex={0}
        title={title}
        onClick={(e) => {
          e.stopPropagation();
          setDayDetail(null);
          // A cancelled class counts as reported — no report to file; show its info.
          if (isCancelled) {
            setCancelledInfo(s);
            return;
          }
          if (onSessionClick) onSessionClick(s);
        }}
      >
        <span className="cal-event-time">{s.timeslot || ''}</span>
        <span
          className="cal-event-title"
          style={isTrial ? { color: '#2563eb', fontWeight: 700 } : undefined}
        >
          {(s.student || 'Student') + (isCancelled ? ' · Cancelled' : isTrial ? ' · Trial' : '')}
        </span>
        {hasNote && (
          <button
            type="button"
            className="cal-event-note-btn"
            title="View note"
            aria-label={`View note for ${s.student || 'student'}`}
            onClick={(e) => {
              e.stopPropagation();
              setNoteInfo(s);
            }}
          >
            <i className="fa-solid fa-note-sticky" aria-hidden="true"></i>
          </button>
        )}
      </div>
    );
  };

  const cells = [];
  for (let i = 0; i < startDow; i++) {
    cells.push(<div className="cal-day empty" key={'e' + i} />);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const isToday =
      today.getDate() === day && today.getMonth() === month && today.getFullYear() === year;
    const sessions = sortSchedulesByTime(dayMap[day] || []);
    const visible = sessions.slice(0, 3);
    const hidden = sessions.length - visible.length;
    const dayLabel = new Date(year, month, day).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
    cells.push(
      <div
        className={'cal-day' + (isToday ? ' today' : '')}
        key={day}
        onClick={() => setDayDetail({ label: dayLabel, sessions })}
      >
        <div className="cal-day-num">{day}</div>
        <div className="cal-events">
          {visible.map(chip)}
          {hidden > 0 && (
            <button
              type="button"
              className="cal-more-btn"
              onClick={(e) => {
                e.stopPropagation();
                setDayDetail({ label: dayLabel, sessions });
              }}
            >
              +{hidden} more
            </button>
          )}
        </div>
      </div>,
    );
  }

  return (
    <>
      <div className="cal-grid">
        {DOW.map((d) => (
          <div className="cal-dow" key={d}>
            {d}
          </div>
        ))}
      </div>
      <div className="cal-grid" id="cal-days-grid" style={{ marginTop: 6 }}>
        {cells}
      </div>
      <div className="cal-legend">
        <span className="cal-legend-item">
          <span className="cal-dot green"></span>Present
        </span>
        <span className="cal-legend-item">
          <span className="cal-dot red"></span>Absent
        </span>
        <span className="cal-legend-item">
          <span className="cal-dot"></span>No report yet
        </span>
        <span className="cal-legend-item">
          <span className="cal-dot purple"></span>Cancelled
        </span>
      </div>

      <Modal
        open={!!dayDetail}
        onClose={() => setDayDetail(null)}
        title={dayDetail ? `Classes on ${dayDetail.label}` : ''}
      >
        <div className="modal-body">
          {dayDetail && dayDetail.sessions.length ? (
            dayDetail.sessions.map(chip)
          ) : (
            <div style={{ color: 'var(--text3)', fontSize: 13, padding: '8px 2px' }}>
              No classes scheduled.
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={!!cancelledInfo}
        onClose={() => setCancelledInfo(null)}
        title="Cancelled Class"
        className="confirm-modal"
      >
        {cancelledInfo && (
          <div className="modal-body">
            <div className="cancelled-class-banner">
              <div className="cancelled-class-banner-title">
                <i className="fa-solid fa-ban" aria-hidden="true"></i> This class was cancelled
              </div>
              <div className="cancelled-class-banner-reason">
                <span className="cancelled-class-banner-label">Reason:</span>{' '}
                {cancelledInfo.cancel_reason ? cancelledInfo.cancel_reason : 'No reason provided.'}
              </div>
            </div>
            <div className="confirm-dialog-lines">
              <div className="confirm-dialog-line">
                <span className="confirm-dialog-label">Student:</span>{' '}
                <span>{cancelledInfo.student || '-'}</span>
              </div>
              <div className="confirm-dialog-line">
                <span className="confirm-dialog-label">Date:</span>{' '}
                <span>
                  {cancelledInfo.date
                    ? parseDate(cancelledInfo.date).toLocaleDateString('en-US', {
                        weekday: 'long',
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric',
                      })
                    : '-'}
                </span>
              </div>
              <div className="confirm-dialog-line">
                <span className="confirm-dialog-label">Time:</span>{' '}
                <span>{cancelledInfo.timeslot || '-'}</span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={!!noteInfo}
        onClose={() => setNoteInfo(null)}
        className="schedule-note-modal"
        title={
          noteInfo && (
            <span className="schedule-note-title">
              <span className="schedule-note-title-chip schedule-note-time">
                {noteInfo.timeslot || ''}
              </span>
              <span className="schedule-note-title-chip schedule-note-student">
                {noteInfo.student || 'Student'}
              </span>
              <span className="schedule-note-title-chip schedule-note-date">
                {noteInfo.date
                  ? parseDate(noteInfo.date).toLocaleDateString('en-US', {
                      weekday: 'long',
                      month: 'long',
                      day: 'numeric',
                      year: 'numeric',
                    })
                  : ''}
              </span>
            </span>
          )
        }
      >
        {noteInfo && (
          <div className="modal-body">
            <div className="schedule-note-label">Note:</div>
            <div className="schedule-note-content">{noteInfo.note}</div>
          </div>
        )}
      </Modal>
    </>
  );
}
