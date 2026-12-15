import { useMemo, useRef, useState, useEffect, useLayoutEffect } from 'react';
import { dateToStr, parseDate } from '../../lib/format.js';
import { getReadableTextColor } from '../../lib/accountStatus.js';
import { apiFetch } from '../../lib/apiClient.js';
import { onRealtime } from '../../lib/realtime.js';
import {
  SCHEDULE_TIMESLOTS,
  getScheduleStartMinutes,
} from '../../lib/scheduleHelpers.js';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Admin spreadsheet view (legacy renderAdminScheduleTeacherCards): one table per
// teacher — rows = timeslots, columns = days of the month, cells = student name.
export default function AdminScheduleView({
  year,
  month,
  teachers,
  schedules,
  reports,
  onAddCell,
  onEditCell,
  selectedIds, // null = all (lifted to SchedulePage so the sticky toolbar shares it)
  setSelectedIds,
}) {
  const gridRef = useRef(null);
  const scrollPosRef = useRef({}); // teacherId -> horizontal scrollLeft

  // Capacity markers keyed by schedule id: `lastavail` = a student's boundary "last
  // available" class (blue), `over` = booked beyond their remaining classes (red). From
  // /schedule-limits; refreshed when balances / schedules / reports change elsewhere.
  const [limits, setLimits] = useState({ lastavail: new Set(), over: new Set() });
  useEffect(() => {
    let alive = true;
    let request = 0;
    const load = () => {
      const current = ++request;
      apiFetch('/schedule-limits')
        .then((d) => {
          if (!alive || current !== request) return;
          setLimits({
            lastavail: new Set(Array.isArray(d && d.lastavail) ? d.lastavail : []),
            over: new Set(Array.isArray(d && d.over) ? d.over : []),
          });
        })
        .catch(() => {});
    };
    load();
    const off = onRealtime('sync', (msg) => {
      if (msg && (msg.resource === 'transactions' || msg.resource === 'schedules' || msg.resource === 'reports')) load();
    });
    return () => {
      alive = false;
      if (off) off();
    };
  }, [schedules, reports]);

  // Remember each teacher table's horizontal scroll so creating/deleting a
  // schedule doesn't snap the view back to day 1 (legacy renderAdminSchedule).
  // useLayoutEffect restores before paint, so there's no visible jump.
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    grid.querySelectorAll('.admin-schedule-table-wrap[data-teacher-id]').forEach((wrap) => {
      const left = scrollPosRef.current[wrap.dataset.teacherId];
      if (left) wrap.scrollLeft = left;
    });
  });

  // Row + column hover highlight (legacy setupAdminScheduleHover): hovering a
  // cell lights up its whole column — including the day name + date headers at
  // the top — and the time label on its row. Optimized for big grids: skip when
  // the column is unchanged, coalesce DOM writes into a rAF, and suppress the
  // whole thing while scrolling (that's when the mouseover storm caused jank).
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const tables = grid.querySelectorAll('.admin-schedule-table');
    const cleanups = [];

    let scrolling = false;
    let scrollTimer = null;
    const onScroll = () => {
      scrolling = true;
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        scrolling = false;
      }, 120);
    };
    // .main (vertical) + each table-wrap (horizontal) scroll — capture catches
    // both without one listener per wrap.
    const scrollEl = grid.closest('.main');
    if (scrollEl) scrollEl.addEventListener('scroll', onScroll, { passive: true, capture: true });

    tables.forEach((table) => {
      let hl = [];
      let lastIdx = -1;
      let raf = 0;
      const clear = () => {
        hl.forEach((c) => c.classList.remove('hl-time', 'hl-col'));
        hl = [];
        lastIdx = -1;
      };
      const apply = (cell, idx) => {
        clear();
        const timeCell = cell.parentElement.children[0];
        if (timeCell) {
          timeCell.classList.add('hl-time');
          hl.push(timeCell);
        }
        const rows = table.rows;
        for (let r = 0; r < rows.length; r++) {
          const c = rows[r].children[idx];
          if (c) {
            c.classList.add('hl-col');
            hl.push(c);
          }
        }
        lastIdx = idx;
      };
      const onOver = (e) => {
        if (scrolling) return;
        const cell = e.target.closest('td.sched-cell');
        if (!cell) return;
        const idx = cell.cellIndex;
        if (idx === lastIdx) return; // already highlighting this column
        if (raf) cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => apply(cell, idx));
      };
      table.addEventListener('mouseover', onOver);
      table.addEventListener('mouseleave', clear);
      cleanups.push(() => {
        if (raf) cancelAnimationFrame(raf);
        clear();
        table.removeEventListener('mouseover', onOver);
        table.removeEventListener('mouseleave', clear);
      });
    });
    return () => {
      clearTimeout(scrollTimer);
      if (scrollEl) scrollEl.removeEventListener('scroll', onScroll, { capture: true });
      cleanups.forEach((fn) => fn());
    };
  }, [schedules, reports, year, month, selectedIds, teachers]);

  const isSelected = (id) => selectedIds === null || selectedIds.has(String(id));
  const selectedTeachers = teachers.filter((t) => isSelected(t.id));

  const toggle = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(
        prev === null ? teachers.map((t) => String(t.id)) : prev,
      );
      const key = String(id);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const selectAll = () => setSelectedIds(null);
  const clearAll = () => setSelectedIds(new Set());

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  // teacherId -> { "day|timeslot": schedule }
  const teacherScheduleMap = useMemo(() => {
    const map = {};
    schedules.forEach((s) => {
      const sd = parseDate(s.date);
      if (sd.getMonth() !== month || sd.getFullYear() !== year) return;
      const tid = String(s.teacher_id);
      if (!map[tid]) map[tid] = {};
      map[tid][sd.getDate() + '|' + s.timeslot] = s;
    });
    return map;
  }, [schedules, year, month]);

  // How many schedules share each teacher/day/timeslot cell — >1 means overlapping
  // schedules stacked in one slot (the grid can only render one, so we flag the clash).
  const slotCount = useMemo(() => {
    const count = {};
    schedules.forEach((s) => {
      const sd = parseDate(s.date);
      if (sd.getMonth() !== month || sd.getFullYear() !== year) return;
      const key = s.teacher_id + '|' + sd.getDate() + '|' + s.timeslot;
      count[key] = (count[key] || 0) + 1;
    });
    return count;
  }, [schedules, year, month]);

  const reportFor = (schedId) => reports.find((r) => r.schedule_id == schedId);

  const sortedTeachers = selectedTeachers.slice().sort((a, b) => {
    const aHas = teacherScheduleMap[String(a.id)] && Object.keys(teacherScheduleMap[String(a.id)]).length > 0;
    const bHas = teacherScheduleMap[String(b.id)] && Object.keys(teacherScheduleMap[String(b.id)]).length > 0;
    if (aHas !== bHas) return aHas ? -1 : 1;
    return String(a.fullname || '').localeCompare(String(b.fullname || ''));
  });

  const monthLabel = new Date(year, month).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
  const today = new Date();
  const isCurrentMonth = today.getMonth() === month && today.getFullYear() === year;
  const todayDate = today.getDate();

  return (
    <div id="admin-schedule-spreadsheet-view" style={{ display: 'block' }}>
      <div className="card admin-schedule-filter-card" style={{ marginBottom: 20 }}>
        <div className="form-group">
          <label>Teachers to Display</label>
          <div className="admin-schedule-filter-actions">
            <button className="btn btn-secondary btn-sm" onClick={selectAll}>
              All Teachers
            </button>
            <button className="btn btn-secondary btn-sm" onClick={clearAll}>
              Clear
            </button>
          </div>
          <div className="teacher-check-list six-columns">
            {teachers.map((t) => (
              <label className="teacher-check-item" key={t.id}>
                <input
                  type="checkbox"
                  checked={isSelected(t.id)}
                  onChange={() => toggle(t.id)}
                />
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
      </div>

      <div className="admin-schedule-legend" aria-label="Schedule colour guide">
        <span className="asl-item">
          <span className="asl-swatch asl-pending"></span>No report yet
        </span>
        <span className="asl-item">
          <span className="asl-swatch asl-absent"></span>Absent
        </span>
        <span className="asl-item">
          <span className="asl-swatch asl-present"></span>Present
        </span>
        <span className="asl-item">
          <span className="asl-swatch asl-cancelled"></span>Cancelled class
        </span>
        <span className="asl-item">
          <span className="asl-swatch asl-conflict"></span>Overlapping schedules (same slot)
        </span>
        <span className="asl-item">
          <span className="asl-trial-text">Aa</span>Trial class (red text)
        </span>
        <span className="asl-item">
          <span className="asl-lastavail">Aa</span>Last available class
        </span>
        <span className="asl-item">
          <span className="asl-over">Aa</span>Over limit
        </span>
      </div>

      {!sortedTeachers.length ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-icon">
              <i className="fa-solid fa-chalkboard-user" aria-hidden="true"></i>
            </div>
            <p>Select at least one teacher to display.</p>
          </div>
        </div>
      ) : (
        <div className="lesson-tracker-teacher-grid" ref={gridRef}>
          {sortedTeachers.map((teacher) => {
            const tid = String(teacher.id);
            const color = teacher.color || '#2563eb';
            const textColor = getReadableTextColor(color);
            const teacherData = teacherScheduleMap[tid] || {};
            const slotSet = new Set(SCHEDULE_TIMESLOTS);
            Object.keys(teacherData).forEach((k) => slotSet.add(k.split('|')[1]));
            const allSlots = [...slotSet].sort(
              (a, b) =>
                getScheduleStartMinutes(a) - getScheduleStartMinutes(b) ||
                String(a).localeCompare(String(b)),
            );
            return (
              <div className="card lesson-tracker-teacher-card" key={tid}>
                <div
                  className="lesson-tracker-teacher-card-header"
                  style={{ background: color, color: textColor }}
                >
                  {teacher.fullname}
                </div>
                <div className="lesson-tracker-teacher-card-body">
                  <div className="admin-schedule-month-label" style={{ marginBottom: 10 }}>
                    {monthLabel}
                  </div>
                  <div
                    className="admin-schedule-table-wrap"
                    data-teacher-id={tid}
                    onScroll={(e) => {
                      scrollPosRef.current[tid] = e.currentTarget.scrollLeft;
                    }}
                  >
                    <table className="admin-schedule-table">
                      <thead>
                        <tr>
                          <th className="time-col-header">Time</th>
                          {days.map((day) => {
                            const dn = DAY_NAMES[new Date(year, month, day).getDay()];
                            const isToday = isCurrentMonth && day === todayDate;
                            return (
                              <th className={'day-header' + (isToday ? ' today-col' : '')} key={day}>
                                {dn}
                              </th>
                            );
                          })}
                        </tr>
                        <tr>
                          <th className="time-col-header"></th>
                          {days.map((day) => {
                            const isToday = isCurrentMonth && day === todayDate;
                            return (
                              <th className={'date-header' + (isToday ? ' today-col' : '')} key={day}>
                                {day}
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {allSlots.map((slot) => (
                          <tr key={slot}>
                            <td className="time-col">{slot}</td>
                            {days.map((day) => {
                              const sched = teacherData[day + '|' + slot] || null;
                              const dateStr = dateToStr(new Date(year, month, day));
                              const isToday = isCurrentMonth && day === todayDate;
                              const todayClass = isToday ? ' today-col' : '';
                              if (sched) {
                                const r = reportFor(sched.id);
                                // Cancelled counts as reported — purple, ahead of report status.
                                let statusCls = sched.cancelled
                                  ? ' sched-bg-cancelled'
                                  : r && r.absent
                                  ? ' sched-bg-absent'
                                  : r
                                  ? ' sched-bg-present'
                                  : ' sched-bg-pending';
                                if (sched.trial) statusCls += ' sched-text-red';
                                // Capacity markers (blue boundary / red over-limit). Backend
                                // only flags pending, non-trial, non-cancelled reservations.
                                const isOver = limits.over.has(sched.id);
                                const isLastAvail = !isOver && limits.lastavail.has(sched.id);
                                if (isOver) statusCls += ' sched-text-over';
                                else if (isLastAvail) statusCls += ' sched-text-lastavail';
                                // Overlapping schedules stacked in this same teacher/day/slot
                                // (the grid can only show one) → orange background warning.
                                const overlap = slotCount[teacher.id + '|' + day + '|' + slot] || 0;
                                const isConflict = overlap > 1;
                                if (isConflict) statusCls += ' sched-bg-conflict';
                                const name = sched.student || '';
                                const display = name.length > 9 ? name.slice(0, 9) + '...' : name;
                                const cellTitle = isConflict
                                  ? `⚠ ${overlap} schedules overlapping in this time slot — showing "${name}". Open and remove the duplicate(s).`
                                  : sched.cancelled
                                  ? `${name} - Cancelled`
                                  : sched.trial
                                  ? `${name} - Trial Class`
                                  : isOver
                                  ? `${name} — over limit · booked beyond remaining classes (add classes or cancel some)`
                                  : isLastAvail
                                  ? `${name} — last available class · no remaining classes left (add classes or cancel one to book more)`
                                  : name;
                                return (
                                  <td
                                    key={day}
                                    className={'sched-cell has-student' + todayClass + statusCls}
                                    title={cellTitle}
                                    onClick={() => onEditCell(sched)}
                                  >
                                    {display}
                                  </td>
                                );
                              }
                              return (
                                <td
                                  key={day}
                                  className={'sched-cell empty-cell' + todayClass}
                                  title={`${dateStr} ${slot}`}
                                  onClick={() => onAddCell(tid, dateStr, slot)}
                                >
                                  +
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
