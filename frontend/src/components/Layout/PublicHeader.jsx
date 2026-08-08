import { Link } from '../../lib/router.jsx';
import { useAuth, defaultRouteFor } from '../../context/AuthContext.jsx';

// Slim top bar for the public pages (landing / privacy / terms). Theme-aware.
export default function PublicHeader() {
  const { user } = useAuth();
  return (
    <header className="public-header">
      <Link to="/" className="public-header-brand">
        <img src="/assets/img/logo/android-chrome-512x512.png" alt="Sunset-Speaks logo" />
        <span>Sunset-Speaks</span>
      </Link>
      <div className="public-header-actions">
        {user ? (
          <Link className="btn btn-primary btn-sm" to={defaultRouteFor(user)}>
            Open App
          </Link>
        ) : (
          <Link className="btn btn-primary btn-sm" to="/login">
            Login
          </Link>
        )}
      </div>
    </header>
  );
}
