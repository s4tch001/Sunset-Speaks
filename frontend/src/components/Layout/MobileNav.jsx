import { NavLink } from '../../lib/router.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { visibleNavItems } from './navConfig.js';
import NotifBell from './NotifBell.jsx';
import { ReadyToggle } from '../../context/ReadinessProvider.jsx';

// Bottom/top mobile tab bar — each tab is its own route (NavLink), so a refresh
// stays on the current page. Matches legacy buildMobileNav classes.
export default function MobileNav({ onHamburger }) {
  const { isAdmin, myPerm } = useAuth();
  const items = visibleNavItems(isAdmin, myPerm);
  return (
    <div className="mobile-nav" id="mobile-nav">
      {/* hamburger (left) · tabs (center) · notif bell (right) */}
      <button className="mobile-hamburger-btn" onClick={onHamburger} aria-label="Menu">
        <i className="fa-solid fa-bars" aria-hidden="true"></i>
      </button>
      <div className={'mobile-nav-tabs' + (isAdmin ? ' is-admin' : '')}>
        {items.map((it) => (
          <NavLink
            key={it.id}
            aria-label={it.mobileLabel}
            to={it.path}
            className={({ isActive }) =>
              'mobile-nav-tab' + (isActive ? ' active' : '')
            }
          >
            <span className="nav-icon">
              <i className={'fa-solid ' + it.icon} aria-hidden="true"></i>
            </span>
            <span className="mobile-nav-label">{it.mobileLabel}</span>
          </NavLink>
        ))}
      </div>
      <ReadyToggle />
      <NotifBell />
    </div>
  );
}
