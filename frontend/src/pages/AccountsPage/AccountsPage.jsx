import { useState, useEffect, useMemo, useCallback } from 'react';
import { useParams, useNavigate } from '../../lib/router.jsx';
import StudentsPage from '../StudentsPage/StudentsPage.jsx';
import { apiFetch } from '../../lib/apiClient.js';
import { onRealtime } from '../../lib/realtime.js';
import { useToast } from '../../context/ToastProvider.jsx';
import { useConfirm } from '../../context/ConfirmProvider.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useData } from '../../context/DataContext.jsx';
import {
  normalizeAccountStatus,
  compareAccountsForList,
  accountStatusActionLabel,
} from '../../lib/accountStatus.js';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import AccountActionsMenu from '../../components/ui/AccountActionsMenu.jsx';
import { SkeletonTableRows } from '../../components/ui/Skeleton.jsx';
import TeacherModal from './TeacherModal.jsx';
import AdminModal from './AdminModal.jsx';

function accountMatchesSearch(account, query) {
  if (!query) return true;
  const status = normalizeAccountStatus(account?.status);
  return [account?.fullname, account?.username, status].some((v) =>
    String(v || '').toLowerCase().includes(query),
  );
}

const codeStyle = {
  background: 'var(--surface2)',
  padding: '3px 8px',
  borderRadius: 5,
  fontSize: 13,
};

export default function AccountsPage() {
  const toast = useToast();
  const showConfirm = useConfirm();
  const { user } = useAuth();
  const data = useData();

  const [teachers, setTeachers] = useState([]);
  const [admins, setAdmins] = useState([]);
  const params = useParams();
  const navigate = useNavigate();
  const tabId = params['*'];
  const tab = ['admins', 'teachers', 'students'].includes(tabId) ? tabId : 'admins';
  const setTab = (next) => navigate('/accounts/' + next, { replace: true });
  const [studentsAddTick, setStudentsAddTick] = useState(0);
  const [teacherQuery, setTeacherQuery] = useState('');
  const [adminQuery, setAdminQuery] = useState('');
  const [teacherModal, setTeacherModal] = useState({ open: false, editing: null });
  const [adminModal, setAdminModal] = useState({ open: false, editing: null });
  const [loaded, setLoaded] = useState(false);

  const loadAccounts = useCallback(() => {
    return Promise.all([apiFetch('/teachers'), apiFetch('/admins')])
      .then(([t, a]) => {
        if (Array.isArray(t)) setTeachers(t);
        if (Array.isArray(a)) setAdmins(a);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  // Live: another admin added/edited/removed a teacher or admin account → refresh.
  useEffect(
    () =>
      onRealtime('sync', (msg) => {
        if (msg && (msg.resource === 'teachers' || msg.resource === 'admins')) loadAccounts();
      }),
    [loadAccounts],
  );

  const usernameTaken = useCallback(
    (role, username, editId) => {
      const normalized = String(username || '').trim().toLowerCase();
      if (!normalized) return false;
      const idValue = String(editId || '');
      const teacherHit = teachers.some(
        (t) =>
          String(t.username || '').trim().toLowerCase() === normalized &&
          (role !== 'teacher' || String(t.id) !== idValue),
      );
      const adminHit = admins.some(
        (a) =>
          String(a.username || '').trim().toLowerCase() === normalized &&
          (role !== 'admin' || String(a.id) !== idValue),
      );
      return teacherHit || adminHit;
    },
    [teachers, admins],
  );

  const filteredTeachers = useMemo(() => {
    const q = teacherQuery.trim().toLowerCase();
    return (q ? teachers.filter((t) => accountMatchesSearch(t, q)) : teachers)
      .slice()
      .sort(compareAccountsForList);
  }, [teachers, teacherQuery]);

  // The master admin (devpau) is never shown in the Accounts list (it can't be
  // managed here). Filtered at display only, so the username-uniqueness check
  // above still sees it.
  const visibleAdmins = useMemo(
    () => admins.filter((a) => !(a.is_master === true || Number(a.is_master) === 1)),
    [admins],
  );

  const filteredAdmins = useMemo(() => {
    const q = adminQuery.trim().toLowerCase();
    return (q ? visibleAdmins.filter((a) => accountMatchesSearch(a, q)) : visibleAdmins)
      .slice()
      .sort(compareAccountsForList);
  }, [visibleAdmins, adminQuery]);

  // ---- Teacher mutations ----
  const saveTeacher = useCallback(
    async (payload, isEdit) => {
      if (isEdit) {
        const id = teacherModal.editing.id;
        await apiFetch(`/teachers/${id}`, 'PUT', payload);
        setTeachers((prev) =>
          prev.map((t) => (t.id == id ? { ...t, ...payload, id } : t)),
        );
        data.upsertTeacher({ ...payload, id });
        toast('Teacher updated!');
      } else {
        const res = await apiFetch('/teachers', 'POST', payload);
        const row = { ...payload, id: res && res.id ? res.id : Date.now() };
        setTeachers((prev) => [...prev, row]);
        data.upsertTeacher(row);
        toast('Teacher added!');
      }
      setTeacherModal({ open: false, editing: null });
    },
    [teacherModal.editing, toast, data],
  );

  const setTeacherStatus = useCallback(
    async (t, status) => {
      const previousStatus = normalizeAccountStatus(t.status);
      const safeStatus = normalizeAccountStatus(status);
      try {
        await apiFetch(`/teachers/${t.id}`, 'PUT', {
          username: t.username,
          fullname: t.fullname,
          color: t.color || '#2563eb',
          status: safeStatus,
        });
        setTeachers((prev) => prev.map((x) => (x.id == t.id ? { ...x, status: safeStatus } : x)));
        data.upsertTeacher({ id: t.id, status: safeStatus });
        toast(
          previousStatus === 'Login Blocked' && safeStatus === 'Active'
            ? 'Teacher account unblocked.'
            : `Teacher marked ${safeStatus}.`,
        );
      } catch (e) {
        toast('Error updating teacher status');
      }
    },
    [toast, data],
  );

  const deleteTeacher = useCallback(
    async (t) => {
      const ok = await showConfirm({
        title: 'Delete this teacher account?',
        lines: [
          { label: 'Username', value: t.username || 'No username' },
          { label: 'Name', value: t.fullname || 'No name' },
        ],
        okText: 'Delete',
        danger: true,
      });
      if (!ok) return;
      try {
        await apiFetch(`/teachers/${t.id}`, 'DELETE');
        setTeachers((prev) => prev.filter((x) => x.id !== t.id));
        data.removeTeacher(t.id);
        toast('Teacher deleted');
      } catch (e) {
        toast('Error deleting teacher');
      }
    },
    [showConfirm, toast, data],
  );

  // ---- Admin mutations ----
  const saveAdmin = useCallback(
    async (payload, isEdit) => {
      if (isEdit) {
        const id = adminModal.editing.id;
        await apiFetch(`/admins/${id}`, 'PUT', payload);
        setAdmins((prev) =>
          prev.map((a) =>
            a.id == id
              ? { ...a, fullname: payload.fullname, username: payload.username, status: payload.status }
              : a,
          ),
        );
        toast('Admin updated!');
      } else {
        const res = await apiFetch('/admins', 'POST', { ...payload, status: 'Active' });
        setAdmins((prev) => [
          ...prev,
          { id: res.id, username: payload.username, fullname: payload.fullname, status: 'Active' },
        ]);
        toast('Admin added!');
      }
      setAdminModal({ open: false, editing: null });
    },
    [adminModal.editing, toast],
  );

  const setAdminStatus = useCallback(
    async (a, status) => {
      const previousStatus = normalizeAccountStatus(a.status);
      const safeStatus = normalizeAccountStatus(status);
      try {
        await apiFetch(`/admins/${a.id}`, 'PUT', {
          username: a.username,
          fullname: a.fullname,
          status: safeStatus,
        });
        setAdmins((prev) => prev.map((x) => (x.id == a.id ? { ...x, status: safeStatus } : x)));
        toast(
          previousStatus === 'Login Blocked' && safeStatus === 'Active'
            ? 'Admin account unblocked.'
            : `Admin marked ${safeStatus}.`,
        );
      } catch (e) {
        toast('Error updating admin status');
      }
    },
    [toast],
  );

  const deleteAdmin = useCallback(
    async (a) => {
      if (user.id == a.id) {
        toast('Cannot delete your own account');
        return;
      }
      const ok = await showConfirm({
        title: 'Delete this admin account?',
        lines: [
          { label: 'Username', value: a.username || 'No username' },
          { label: 'Name', value: a.fullname || 'No name' },
        ],
        okText: 'Delete',
        danger: true,
      });
      if (!ok) return;
      try {
        await apiFetch(`/admins/${a.id}`, 'DELETE');
        setAdmins((prev) => prev.filter((x) => x.id != a.id));
        toast('Admin deleted');
      } catch (e) {
        toast('Error deleting admin');
      }
    },
    [user.id, showConfirm, toast],
  );

  const renderTeacherRows = () => {
    if (!loaded) return <SkeletonTableRows columns={4} rows={6} />;
    if (!teachers.length)
      return emptyRow('fa-users', 'No teachers added yet');
    if (!filteredTeachers.length)
      return emptyRow('fa-magnifying-glass', 'No teachers match your search');
    return filteredTeachers.map((t) => {
      const status = normalizeAccountStatus(t.status);
      const nextStatus = status === 'Active' ? 'Inactive' : 'Active';
      return (
        <tr key={t.id}>
          <td className="account-name-cell">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  background: t.color || '#2563eb',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 14,
                  flexShrink: 0,
                }}
              >
                {(t.fullname || '').charAt(0)}
              </div>
              <span style={{ fontWeight: 600, wordBreak: 'break-word' }}>{t.fullname}</span>
            </div>
          </td>
          <td className="account-username-cell" data-label="Username">
            <code className="account-username-code" style={codeStyle}>
              {t.username}
            </code>
          </td>
          <td data-label="Status">
            <StatusBadge account={t} />
          </td>
          <td className="account-actions-cell">
            <AccountActionsMenu
              ariaLabel="Teacher account actions"
              actions={[
                { label: 'Edit', onClick: () => setTeacherModal({ open: true, editing: t }) },
                {
                  label: accountStatusActionLabel(status, nextStatus),
                  onClick: () => setTeacherStatus(t, nextStatus),
                },
                { label: 'Delete', danger: true, onClick: () => deleteTeacher(t) },
              ]}
            />
          </td>
        </tr>
      );
    });
  };

  const renderAdminRows = () => {
    if (!loaded) return <SkeletonTableRows columns={4} rows={6} />;
    if (!visibleAdmins.length) return emptyRow('fa-lock', 'No admins yet');
    if (!filteredAdmins.length)
      return emptyRow('fa-magnifying-glass', 'No admins match your search');
    return filteredAdmins.map((a) => {
      const status = normalizeAccountStatus(a.status);
      const nextStatus = status === 'Active' ? 'Inactive' : 'Active';
      const canDelete = user.id != a.id;
      return (
        <tr key={a.id}>
          <td className="account-name-cell">
            <span style={{ fontWeight: 600, wordBreak: 'break-word' }}>{a.fullname}</span>
          </td>
          <td className="account-username-cell" data-label="Username">
            <code className="account-username-code" style={codeStyle}>
              {a.username}
            </code>
          </td>
          <td data-label="Status">
            <StatusBadge account={a} />
          </td>
          <td className="account-actions-cell">
            <AccountActionsMenu
              ariaLabel="Admin account actions"
              actions={[
                { label: 'Edit', onClick: () => setAdminModal({ open: true, editing: a }) },
                {
                  label: accountStatusActionLabel(status, nextStatus),
                  onClick: () => setAdminStatus(a, nextStatus),
                },
                {
                  label: 'Delete',
                  danger: true,
                  disabled: !canDelete,
                  onClick: () => deleteAdmin(a),
                },
              ]}
            />
          </td>
        </tr>
      );
    });
  };

  return (
    <section className="page active" id="page-accounts">
      <div className="page-header">
        <div>
          <div className="page-title">Accounts</div>
          <div className="page-sub">Manage admin, teacher, and student records</div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary"
            onClick={() => {
              if (tab === 'admins') setAdminModal({ open: true, editing: null });
              else if (tab === 'teachers') setTeacherModal({ open: true, editing: null });
              else setStudentsAddTick((n) => n + 1);
            }}
          >
            + Add {tab === 'admins' ? 'Admin' : tab === 'teachers' ? 'Teacher' : 'Student'}
          </button>
        </div>
      </div>
      <div className="tab-bar">
        {[
          ['admins', 'fa-user-shield', 'Admins'],
          ['teachers', 'fa-chalkboard-user', 'Teachers'],
          ['students', 'fa-user-graduate', 'Students'],
        ].map(([id, icon, label]) => (
          <button
            key={id}
            className={'tab-btn' + (tab === id ? ' active' : '')}
            onClick={() => setTab(id)}
          >
            <i className={'fa-solid ' + icon} aria-hidden="true"></i>
            <span className="tab-label">{label}</span>
          </button>
        ))}
      </div>

      <div className={'tab-pane' + (tab === 'teachers' ? ' active' : '')} id="tab-teachers">
        <div className="filter-bar">
          <span className="filter-label">Search Teachers:</span>
          <input
            type="search"
            className="form-control"
            placeholder="Search teachers..."
            value={teacherQuery}
            onChange={(e) => setTeacherQuery(e.target.value)}
            style={{ maxWidth: 320 }}
          />
        </div>
        <div className="card">
          <div className="table-wrap">
            <table className="accounts-table stack-cards">
              <colgroup>
                <col className="account-col-name" />
                <col className="account-col-username" />
                <col className="account-col-status" />
                <col className="account-col-actions" />
              </colgroup>
              <thead>
                <tr>
                  <th>Full Name</th>
                  <th>Username</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>{renderTeacherRows()}</tbody>
            </table>
          </div>
        </div>
      </div>

      <div className={'tab-pane' + (tab === 'admins' ? ' active' : '')} id="tab-admins">
        <div className="filter-bar">
          <span className="filter-label">Search Admins:</span>
          <input
            type="search"
            className="form-control"
            placeholder="Search admins..."
            value={adminQuery}
            onChange={(e) => setAdminQuery(e.target.value)}
            style={{ maxWidth: 320 }}
          />
        </div>
        <div className="card">
          <div className="table-wrap">
            <table className="accounts-table stack-cards">
              <colgroup>
                <col className="account-col-name" />
                <col className="account-col-username" />
                <col className="account-col-status" />
                <col className="account-col-actions" />
              </colgroup>
              <thead>
                <tr>
                  <th>Full Name</th>
                  <th>Username</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>{renderAdminRows()}</tbody>
            </table>
          </div>
        </div>
      </div>

      <div className={'tab-pane' + (tab === 'students' ? ' active' : '')} id="tab-students">
        {tab === 'students' && <StudentsPage embedded openAddSignal={studentsAddTick} />}
      </div>

      <TeacherModal
        open={teacherModal.open}
        onClose={() => setTeacherModal({ open: false, editing: null })}
        teacher={teacherModal.editing}
        isUsernameTaken={(u, id) => usernameTaken('teacher', u, id)}
        onSave={saveTeacher}
      />
      <AdminModal
        open={adminModal.open}
        onClose={() => setAdminModal({ open: false, editing: null })}
        admin={adminModal.editing}
        isUsernameTaken={(u, id) => usernameTaken('admin', u, id)}
        onSave={saveAdmin}
      />
    </section>
  );
}

function emptyRow(icon, text) {
  return (
    <tr>
      <td colSpan="4">
        <div className="empty-state">
          <div className="empty-icon">
            <i className={'fa-solid ' + icon} aria-hidden="true"></i>
          </div>
          <p>{text}</p>
        </div>
      </td>
    </tr>
  );
}
