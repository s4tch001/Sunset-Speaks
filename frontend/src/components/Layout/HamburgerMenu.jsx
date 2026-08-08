import { useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastProvider.jsx';
import { useConfirm } from '../../context/ConfirmProvider.jsx';
import { apiFetch } from '../../lib/apiClient.js';
import ThemeToggle from './ThemeToggle.jsx';
import DataBackupModal from './DataBackupModal.jsx';
import LogsModal from './LogsModal.jsx';
import { isNotifSoundEnabled, setNotifSoundEnabled, playNotifSound } from '../../lib/notifSound.js';

// Mobile slide-out panel. User info + theme + (master-only) backup/download/
// restore + sign out. Ports backupDatabase/downloadDatabaseBackup/
// restoreDatabaseFromFile + handleRestoreDataFile from the v15 SPA.
export default function HamburgerMenu({ open, onClose }) {
  const { user, logout, canBackupDatabase, canManageDatabase, myPerm } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const fileRef = useRef(null);
  const [backup, setBackup] = useState(null); // null | 'cloud' | 'download'
  const [restoring, setRestoring] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isNotifSoundEnabled());

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setNotifSoundEnabled(next);
    if (next) playNotifSound(); // little preview chime when turning it on
    toast(next ? 'Notification sound on' : 'Notification sound off');
  };

  if (!user) return null;
  const initial = (user.fullname || '').charAt(0).toUpperCase();
  const avatarBg = `linear-gradient(135deg,${user.color || '#2563eb'},#0ea5e9)`;
  const showBackup = canBackupDatabase();
  const showManage = canManageDatabase();
  const showLogs = user.role === 'admin' && myPerm('view_logs');

  const handleRestoreFile = async (input) => {
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    const ok = await confirm({
      title: 'Restore data?',
      message: `Restore ${files.length} SQL file${files.length === 1 ? '' : 's'}? This will merge imported data into the current database.`,
      lines: [
        { label: 'Files Selected', value: String(files.length) },
        { label: 'Restore Mode', value: 'Merge imported data into current database' },
      ],
      okText: 'Restore',
      danger: true,
    });
    if (!ok) return;
    setRestoring(true);
    try {
      const sqlFiles = await Promise.all(files.map((file) => file.text()));
      await apiFetch('/backup/restore', 'POST', { files: sqlFiles });
      onClose();
      toast('Database restored. The app will reload in 7 seconds.');
      setTimeout(() => window.location.reload(), 7000);
    } catch (e) {
      toast('Restore failed: ' + (e.message || String(e)));
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div
      className={'hamburger-menu' + (open ? ' open' : '')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hamburger-panel">
        <div className="hamburger-user">
          <div className="user-avatar" style={{ background: avatarBg }}>
            {initial}
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{user.fullname}</div>
            <div style={{ fontSize: 12, color: 'var(--text3)' }}>
              {user.role === 'admin' ? 'Administrator' : 'Teacher'}
            </div>
          </div>
        </div>
        <ThemeToggle
          className="theme-btn"
          style={{ display: 'flex', width: '30%', justifyContent: 'center' }}
          onAfterToggle={onClose}
        />

        <button
          className="btn btn-secondary"
          onClick={toggleSound}
          style={{ display: 'flex', width: '30%', justifyContent: 'center', gap: 8 }}
          aria-pressed={soundOn}
        >
          <i
            className={'fa-solid ' + (soundOn ? 'fa-volume-high' : 'fa-volume-xmark')}
            aria-hidden="true"
          ></i>
          {soundOn ? 'Notif Sound: On' : 'Notif Sound: Off'}
        </button>

        {showBackup && (
          <button
            className="btn btn-secondary hamburger-backup-btn"
            onClick={() => setBackup('cloud')}
            style={{ display: 'flex', width: '30%', justifyContent: 'center' }}
          >
            Backup Data to Cloud
          </button>
        )}
        {showManage && (
          <button
            className="btn btn-secondary hamburger-backup-btn"
            onClick={() => setBackup('download')}
            style={{ display: 'flex', width: '30%', justifyContent: 'center' }}
          >
            Download Data
          </button>
        )}
        {showManage && (
          <button
            className="btn btn-secondary hamburger-backup-btn"
            onClick={() => fileRef.current?.click()}
            disabled={restoring}
            style={{ display: 'flex', width: '30%', justifyContent: 'center' }}
          >
            {restoring ? <><span className="spinner"></span> Restoring...</> : 'Restore Data'}
          </button>
        )}
        {showManage && (
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".sql,application/sql,text/plain"
            onChange={(e) => handleRestoreFile(e.target)}
            style={{ display: 'none' }}
          />
        )}

        {showLogs && (
          <button
            className="btn btn-secondary hamburger-backup-btn"
            onClick={() => setLogsOpen(true)}
            style={{ display: 'flex', width: '30%', justifyContent: 'center', gap: 8 }}
          >
            <i className="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> View Activity Logs
          </button>
        )}

        <button
          className="btn btn-secondary"
          onClick={() => {
            onClose();
            logout();
          }}
          style={{ display: 'flex', width: '30%', justifyContent: 'center' }}
        >
          Sign Out
        </button>
      </div>

      <DataBackupModal open={!!backup} mode={backup || 'download'} onClose={() => setBackup(null)} />
      {showLogs && <LogsModal open={logsOpen} onClose={() => setLogsOpen(false)} />}
    </div>
  );
}
