import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { apiFetch, queryPath } from '../../lib/apiClient.js';
import { onRealtime } from '../../lib/realtime.js';
import { useToast } from '../../context/ToastProvider.jsx';
import { useConfirm } from '../../context/ConfirmProvider.jsx';
import { useData } from '../../context/DataContext.jsx';
import { normalizeAccountStatus } from '../../lib/accountStatus.js';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import AccountActionsMenu from '../../components/ui/AccountActionsMenu.jsx';
import { SkeletonTableRows } from '../../components/ui/Skeleton.jsx';
import StudentModal from './StudentModal.jsx';

export default function StudentsPage({ embedded = false, openAddSignal = 0 }) {
  const toast = useToast();
  const showConfirm = useConfirm();
  const data = useData();

  const [students, setStudents] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [query, setQuery] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const searchTimer = useRef(null);
  const lastOpenAddSignal = useRef(openAddSignal);

  useEffect(() => {
    if (openAddSignal === lastOpenAddSignal.current) return;
    lastOpenAddSignal.current = openAddSignal;
    setEditing(null);
    setModalOpen(true);
  }, [openAddSignal]);

  const fetchStudents = useCallback(async (q) => {
    try {
      const list = await apiFetch(queryPath('/students', { search: q, limit: 100000 }));
      if (Array.isArray(list)) setStudents(list);
    } catch (e) {
      /* keep existing */
    } finally {
      setLoaded(true);
    }
  }, []);

  // Initial load: teachers (for handler dropdown + badge) + students.
  useEffect(() => {
    apiFetch('/teachers')
      .then((list) => setTeachers(Array.isArray(list) ? list : []))
      .catch(() => {});
    fetchStudents('');
  }, [fetchStudents]);

  // Debounced server search (legacy queueStudentSearchLoad, 250ms).
  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => fetchStudents(query.trim()), 250);
    return () => clearTimeout(searchTimer.current);
  }, [query, fetchStudents]);

  // Live: another admin added/edited/removed a student → refresh this (server-
  // filtered) list using the current search. Teacher changes refresh handler names.
  const queryRef = useRef('');
  queryRef.current = query;
  useEffect(
    () =>
      onRealtime('sync', (msg) => {
        if (!msg) return;
        if (msg.resource === 'students') fetchStudents(queryRef.current.trim());
        else if (msg.resource === 'teachers') {
          apiFetch('/teachers').then((l) => Array.isArray(l) && setTeachers(l)).catch(() => {});
        }
      }),
    [fetchStudents],
  );

  // Client-side filter + sort (Active first, alphabetical) — legacy renderStudentsTable.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchStudent = (s) => {
      if (!q) return true;
      const handler = s.teacher_id ? teachers.find((t) => t.id == s.teacher_id) : null;
      return [s.name, s.notes, normalizeAccountStatus(s.status), handler?.fullname].some(
        (v) => String(v || '').toLowerCase().includes(q),
      );
    };
    return students
      .filter(matchStudent)
      .slice()
      .sort((a, b) => {
        const ai = normalizeAccountStatus(a.status) === 'Inactive' ? 1 : 0;
        const bi = normalizeAccountStatus(b.status) === 'Inactive' ? 1 : 0;
        if (ai !== bi) return ai - bi;
        return String(a.name || '').localeCompare(String(b.name || ''));
      });
  }, [students, teachers, query]);

  const totalLabel = useMemo(() => {
    const q = query.trim();
    if (q) {
      const shown = filtered.length;
      return `Showing ${shown} matching student${shown === 1 ? '' : 's'}`;
    }
    const total = students.length;
    return `Showing ${total} student${total === 1 ? '' : 's'}`;
  }, [filtered.length, students.length, query]);

  const openAdd = () => {
    setEditing(null);
    setModalOpen(true);
  };
  const openEdit = (s) => {
    setEditing(s);
    setModalOpen(true);
  };

  const saveStudent = useCallback(
    async ({ name, notes, teacher_id }) => {
      try {
        if (editing) {
          const status = normalizeAccountStatus(editing.status);
          await apiFetch(`/students/${editing.id}`, 'PUT', { name, notes, teacher_id, status });
          setStudents((prev) =>
            prev.map((s) =>
              s.id == editing.id ? { ...s, name, notes, teacher_id, status } : s,
            ),
          );
          data.upsertStudent({ id: editing.id, name, notes, teacher_id, status });
          toast('Student updated!');
        } else {
          const res = await apiFetch('/students', 'POST', { name, notes, teacher_id, status: 'Active' });
          const row = { id: res.id, name, notes, teacher_id, status: 'Active' };
          setStudents((prev) => [...prev, row]);
          data.upsertStudent(row);
          toast('Student added!');
        }
        setModalOpen(false);
      } catch (e) {
        toast('Error: ' + (e.message || 'Could not save student'));
      }
    },
    [editing, toast, data],
  );

  const deleteStudent = useCallback(
    async (s) => {
      const ok = await showConfirm({
        title: 'Delete this student?',
        lines: [{ label: 'Name', value: s.name || 'No name' }],
        okText: 'Delete',
        danger: true,
      });
      if (!ok) return;
      try {
        await apiFetch(`/students/${s.id}`, 'DELETE');
        setStudents((prev) => prev.filter((x) => x.id != s.id));
        data.removeStudent(s.id);
        toast('Student deleted');
      } catch (e) {
        toast('Error deleting student');
      }
    },
    [showConfirm, toast, data],
  );

  const setStudentStatus = useCallback(
    async (s, status) => {
      const safeStatus = ['Inactive', 'End of Contract'].includes(status) ? status : 'Active';
      try {
        await apiFetch(`/students/${s.id}`, 'PUT', {
          name: s.name,
          notes: s.notes || '',
          teacher_id: s.teacher_id || 0,
          status: safeStatus,
          // Explicit admin action pins the status so the 3-month auto rule won't flip it.
          status_source: 'manual',
        });
        setStudents((prev) =>
          prev.map((x) => (x.id == s.id ? { ...x, status: safeStatus } : x)),
        );
        data.upsertStudent({ id: s.id, status: safeStatus });
      } catch (e) {
        toast('Error updating status');
      }
    },
    [toast, data],
  );

  return (
    <section className="page active" id="page-students">
      {!embedded && <div className="page-header">
        <div>
          <div className="page-title">Students</div>
          <div className="page-sub">Manage student list</div>
        </div>
        <button className="btn btn-primary" onClick={openAdd}>
          + Add Student
        </button>
      </div>}
      <div className="filter-bar">
        <span className="filter-label">{totalLabel}</span>
        <input
          type="search"
          className="form-control"
          placeholder="Search students..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ maxWidth: 320 }}
        />
      </div>
      <div className="card">
        <div className="table-wrap">
          <table className="stack-cards">
            <thead>
              <tr>
                <th>Student Name</th>
                <th>Notes</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {!loaded ? (
                <SkeletonTableRows columns={4} rows={6} />
              ) : students.length === 0 ? (
                <tr>
                  <td colSpan="4">
                    <div className="empty-state">
                      <div className="empty-icon">
                        <i className="fa-solid fa-user-graduate" aria-hidden="true"></i>
                      </div>
                      <p>No students added yet</p>
                    </div>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan="4">
                    <div className="empty-state">
                      <div className="empty-icon">
                        <i className="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                      </div>
                      <p>No students match your search</p>
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((s) => {
                  const handler = s.teacher_id
                    ? teachers.find((t) => t.id == s.teacher_id)
                    : null;
                  const status = normalizeAccountStatus(s.status);
                  // Action menu: Edit + status actions + Delete. End of Contract is an
                  // explicit "officially left" state that can be reactivated via Set Active.
                  const statusActions =
                    status === 'End of Contract'
                      ? [{ label: 'Set Active', onClick: () => setStudentStatus(s, 'Active') }]
                      : [
                          {
                            label: status === 'Active' ? 'Set Inactive' : 'Set Active',
                            onClick: () =>
                              setStudentStatus(s, status === 'Active' ? 'Inactive' : 'Active'),
                          },
                          {
                            label: 'Set End of Contract',
                            onClick: () => setStudentStatus(s, 'End of Contract'),
                          },
                        ];
                  return (
                    <tr key={s.id}>
                      <td className="account-name-cell">
                        <span style={{ fontWeight: 600, wordBreak: 'break-word' }}>
                          {s.name}
                        </span>
                        {handler && (
                          <div style={{ marginTop: 4 }}>
                            <span
                              className="teacher-color-badge"
                              style={{ background: handler.color || '#2563eb' }}
                            >
                              {handler.fullname}
                            </span>
                          </div>
                        )}
                      </td>
                      <td data-label="Notes" style={{ color: 'var(--text2)', fontSize: 14 }}>
                        {s.notes || '-'}
                      </td>
                      <td data-label="Status">
                        <StatusBadge account={s} />
                      </td>
                      <td className="account-actions-cell">
                        <AccountActionsMenu
                          ariaLabel="Student actions"
                          actions={[
                            { label: 'Edit', onClick: () => openEdit(s) },
                            ...statusActions,
                            { label: 'Delete', danger: true, onClick: () => deleteStudent(s) },
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <StudentModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        student={editing}
        teachers={teachers}
        onSave={saveStudent}
      />
    </section>
  );
}
