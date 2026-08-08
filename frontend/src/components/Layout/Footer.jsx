import { Link } from '../../lib/router.jsx';

// Site footer shown on every main (mobile-nav) page. Theme-aware via CSS vars.
export default function Footer() {
  const year = new Date().getFullYear();
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <img
            className="site-footer-logo"
            src="/assets/img/logo/android-chrome-512x512.png"
            alt="Sunset-Speaks logo"
          />
          <div>
            <div className="site-footer-name">Sunset-Speaks</div>
            <div className="site-footer-tag">Online Tutorial Service.</div>
          </div>
        </div>

        <nav className="site-footer-links" aria-label="Legal">
          <Link to="/privacy">Privacy Policy</Link>
          <span className="site-footer-dot" aria-hidden="true">·</span>
          <Link to="/terms">Terms of Service</Link>
        </nav>

        <div className="site-footer-contact">
          <a href="mailto:esl.educonnect@gmail.com">
            <i className="fa-solid fa-envelope" aria-hidden="true"></i> esl.educonnect@gmail.com
          </a>
        </div>

        <div className="site-footer-copy">© {year} Sunset-Speaks. All rights reserved.</div>
      </div>
    </footer>
  );
}
