// Central nav definition shared by Sidebar + MobileNav. Mirrors the legacy
// sidebar items (index.html:293-360) and buildMobileNav (app.js:1531-1581).
// Sidebar uses the long label; mobile uses the short one.
export const NAV_ITEMS = [
  { id: 'accounts', path: '/accounts', icon: 'fa-users', sidebarLabel: 'Accounts', mobileLabel: 'Accounts', adminOnly: true },
  { id: 'students', path: '/students', icon: 'fa-user-graduate', sidebarLabel: 'Students', mobileLabel: 'Students', adminOnly: true },
  { id: 'schedule', path: '/schedule', icon: 'fa-calendar-days', sidebarLabel: 'Schedule', mobileLabel: 'Schedule', adminOnly: false },
  { id: 'reports', path: '/reports', icon: 'fa-chart-column', sidebarLabel: 'Class Reports', mobileLabel: 'Reports', adminOnly: true },
  { id: 'lesson-tracker', path: '/lesson-tracker', icon: 'fa-table-list', sidebarLabel: 'Lesson Tracker', mobileLabel: 'Tracker', adminOnly: false },
  { id: 'remaining-classes', path: '/remaining-classes', icon: 'fa-clock', sidebarLabel: 'Remaining Classes', mobileLabel: 'Classes', adminOnly: true, permKey: 'view_classes' },
];

// Filter to the items the current user may see (role + permission gated).
export function visibleNavItems(isAdmin, myPerm) {
  return NAV_ITEMS.filter((it) => {
    if (it.adminOnly && !isAdmin) return false;
    if (it.permKey && !myPerm(it.permKey)) return false;
    return true;
  });
}
