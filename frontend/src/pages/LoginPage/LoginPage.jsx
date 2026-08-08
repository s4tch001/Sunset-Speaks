import { useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';

// Build the error message from the server's failure payload (legacy
// showLoginFailure, app.js:1030-1058).
function loginErrorMessage(data) {
  if (data?.account_blocked) {
    return (
      data.error ||
      'Your account has been blocked from logging in. Please contact an administrator.'
    );
  }
  const failed = Number(data?.failed_attempts || 0);
  const max = Number(data?.max_failed_attempts || 5);
  if (failed > 0) {
    return `Invalid username or password. Failed login attempt ${failed}/${max}.`;
  }
  return 'Invalid username or password.';
}

export default function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    if (e) e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login({ username: username.trim(), password, remember });
      // success → AuthProvider sets user; the /login route redirects out.
    } catch (err) {
      setError(loginErrorMessage(err.data));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="login-page">
      <div className="login-bg-layer" aria-hidden="true">
        <video
          id="login-bg-video"
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          src="/assets/video/login-background.mp4"
        ></video>
      </div>
      <form className="login-card" onSubmit={submit}>
        <div className="login-logo">
          <div className="logo-icon">
            <img src="/assets/img/logo/android-chrome-512x512.png" alt="" />
          </div>
          <h1>Sunset-Speaks</h1>
          <p>Online Tutorial Services</p>
        </div>
        {error && (
          <div className="error-msg" style={{ display: 'block' }}>
            {error}
          </div>
        )}
        <div className="form-group">
          <label>Username</label>
          <input
            type="text"
            className="form-control"
            placeholder="Enter your username"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </div>
        <div className="form-group">
          <label>Password</label>
          <div className="password-wrap">
            <input
              type={showPwd ? 'text' : 'password'}
              className="form-control"
              placeholder="Enter your password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="pwd-toggle"
              onClick={() => setShowPwd((s) => !s)}
              title="Show/hide password"
            >
              <i
                className={'fa-solid ' + (showPwd ? 'fa-eye-slash' : 'fa-eye')}
                aria-hidden="true"
              ></i>
            </button>
          </div>
        </div>
        <label className="remember-me-row">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          <span>Remember me</span>
        </label>
        <button className="btn btn-primary" id="login-btn" type="submit" disabled={busy}>
          {busy ? (
            <>
              <span className="spinner"></span> Signing in…
            </>
          ) : (
            <>
              Sign In <i className="fa-solid fa-arrow-right" aria-hidden="true"></i>
            </>
          )}
        </button>
      </form>
    </div>
  );
}
