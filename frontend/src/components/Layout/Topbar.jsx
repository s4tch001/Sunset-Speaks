import { useAuth } from '../../context/AuthContext.jsx';
import NotifBell from './NotifBell.jsx';
import { ReadyToggle } from '../../context/ReadinessProvider.jsx';
import ThemeToggle from './ThemeToggle.jsx';

export default function Topbar() {
  const { user, logout } = useAuth();
  if (!user) return null;
  const initial = (user.fullname || '').charAt(0).toUpperCase();
  const avatarBg = `linear-gradient(135deg,${user.color || '#2563eb'},#0ea5e9)`;
  return (
    <div className="topbar">
      <div className="topbar-left">
        <div className="topbar-logo">
          <div className="dot"></div>
          EduConnect
        </div>
      </div>
      <div className="topbar-right">
        <ReadyToggle />
        <NotifBell />
        <ThemeToggle />
        <div className="topbar-user">
          <div>
            <div className="user-name">{user.fullname}</div>
            <span className="user-role">
              {user.role === 'admin' ? 'Administrator' : 'Teacher'}
            </span>
          </div>
          <div className="user-avatar" style={{ background: avatarBg }}>
            {initial}
          </div>
          <button className="btn btn-secondary btn-sm" onClick={() => logout()}>
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
