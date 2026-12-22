import { useState } from 'react';
import { Outlet } from '../../lib/router.jsx';
import Topbar from './Topbar.jsx';
import MobileNav from './MobileNav.jsx';
import HamburgerMenu from './HamburgerMenu.jsx';
import Sidebar from './Sidebar.jsx';
import { ReadinessProvider } from '../../context/ReadinessProvider.jsx';
import TeacherReadiness from './TeacherReadiness.jsx';

// Authenticated app frame — matches the legacy #app structure:
// topbar / mobile-nav / hamburger / (sidebar + main). The routed page renders
// into .main via <Outlet/>.
export default function AppShell() {
  const [hamOpen, setHamOpen] = useState(false);
  return (
    <div
      id="app"
      className="app"
      style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}
    >
      <ReadinessProvider>
        <Topbar />
        <MobileNav onHamburger={() => setHamOpen((o) => !o)} />
        <TeacherReadiness />
        <HamburgerMenu open={hamOpen} onClose={() => setHamOpen(false)} />
        <div className="body-wrap">
          <Sidebar />
          <div className="main">
            <Outlet />
          </div>
        </div>
      </ReadinessProvider>
    </div>
  );
}
