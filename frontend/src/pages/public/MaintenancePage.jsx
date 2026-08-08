// Full-screen "under maintenance" page. Shown to every non-devpau user while
// maintenance mode is on. Self-contained + responsive; branded sunset look.
export default function MaintenancePage() {
  return (
    <div className="maintenance-screen">
      <div className="maintenance-stars" aria-hidden="true"></div>
      <div className="maintenance-card" role="status" aria-live="polite">
        <div className="maintenance-badge">
          <i className="fa-solid fa-screwdriver-wrench" aria-hidden="true"></i>
        </div>
        <h1 className="maintenance-title">We&rsquo;ll be right back</h1>
        <p className="maintenance-text">
          Sunset&ndash;Speaks is undergoing scheduled maintenance to make things better.
          The site will be back online shortly &mdash; thank you for your patience.
        </p>
        <div className="maintenance-pill">
          <span className="maintenance-dot" aria-hidden="true"></span>
          Maintenance in progress
        </div>
        <div className="maintenance-foot">
          <img
            className="maintenance-foot-logo"
            src="/assets/img/logo/android-chrome-512x512.png"
            alt="Sunset-Speaks logo"
          />
          The Sunset&ndash;Speaks Team
        </div>
      </div>
    </div>
  );
}
