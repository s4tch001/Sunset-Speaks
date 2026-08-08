import { NavLink } from '../../lib/router.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { visibleNavItems } from './navConfig.js';

export default function Sidebar() {
  const { isAdmin, myPerm } = useAuth();
  const items = visibleNavItems(isAdmin, myPerm);
  return (
    <div className="sidebar" id="sidebar">
      <div className="nav-label">Menu</div>
      {items.map((it) => (
        <NavLink
          key={it.id}
          to={it.path}
          className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}
        >
          <span className="nav-icon">
            <i className={'fa-solid ' + it.icon} aria-hidden="true"></i>
          </span>
          <span>{it.sidebarLabel}</span>
        </NavLink>
      ))}
    </div>
  );
}
