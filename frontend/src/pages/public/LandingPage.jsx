import { useEffect } from 'react';
import { Link } from '../../lib/router.jsx';
import { useAuth, defaultRouteFor } from '../../context/AuthContext.jsx';
import Footer from '../../components/Layout/Footer.jsx';

const AUDIENCE = [
  {
    icon: 'fa-chalkboard-user',
    title: 'Teachers',
    body: 'See your own schedule, file class reports with photos, and download your lesson tracker — your data only.',
  },
  {
    icon: 'fa-user-shield',
    title: 'Admins',
    body: 'Manage accounts, schedules, reports, receipts and remaining classes, and export everything to Excel or Drive.',
  },
];

const FEATURES = [
  {
    icon: 'fa-calendar-days',
    title: 'Scheduling',
    body: 'Per-teacher class schedules with copy/move tools and live status.',
  },
  {
    icon: 'fa-file-lines',
    title: 'Class Reports',
    body: 'Teachers file lesson reports with screenshots for quality assurance.',
  },
  {
    icon: 'fa-table-list',
    title: 'Lesson Tracker',
    body: 'A running record of every lesson, exportable to Excel and Google Drive.',
  },
  {
    icon: 'fa-receipt',
    title: 'Remaining Classes',
    body: 'Receipts, balances and transactions kept tidy and searchable.',
  },
];

export default function LandingPage() {
  const { user } = useAuth();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className='public-page landing'>
      <header className='public-header landing-header'>
        <div className='public-header-brand'>
          <img
            src='/assets/img/logo/android-chrome-512x512.png'
            alt='Sunset-Speaks logo'
          />
          <span>Sunset-Speaks</span>
        </div>
        <div className='public-header-actions'>
          <Link
            className='btn btn-primary btn-sm'
            to={user ? defaultRouteFor(user) : '/login'}
          >
            {user ? 'Open App' : 'Login'}
          </Link>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className='landing-hero'>
          <div className='landing-hero-bg' aria-hidden='true'>
            <video
              autoPlay
              muted
              loop
              playsInline
              preload='auto'
              src='/assets/video/login-background.mp4'
            ></video>
          </div>
          <div className='landing-hero-inner'>
            <img
              className='landing-hero-logo'
              src='/assets/img/logo/android-chrome-512x512.png'
              alt=''
            />
            <h1>About Sunset-Speaks</h1>
            <p className='landing-lead'>
              Sunset-Speaks is an online English as a Second Language (ESL)
              tutoring service. This app is the class-management platform our
              teachers, and admins use to run live lessons — from scheduling and
              reports to lesson tracking and remaining classes.
            </p>
            <div className='landing-cta'>
              <Link
                className='btn btn-primary'
                to={user ? defaultRouteFor(user) : '/login'}
              >
                {user ? 'Open App' : 'Login'}{' '}
                <i className='fa-solid fa-arrow-right' aria-hidden='true'></i>
              </Link>
              <Link className='btn btn-secondary' to='/privacy'>
                Privacy Policy
              </Link>
              <Link className='btn btn-secondary' to='/terms'>
                Terms of Service
              </Link>
            </div>
          </div>
        </section>

        {/* What the app does */}
        <section className='landing-section'>
          <h2>What the app does</h2>
          <div className='landing-grid'>
            {FEATURES.map((f) => (
              <div className='landing-card' key={f.title}>
                <span className='landing-card-icon'>
                  <i className={'fa-solid ' + f.icon} aria-hidden='true'></i>
                </span>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Who it's for */}
        <section className='landing-section landing-section-alt'>
          <h2>Who it’s for</h2>
          <div className='landing-grid landing-grid-3'>
            {AUDIENCE.map((a) => (
              <div className='landing-card' key={a.title}>
                <span className='landing-card-icon'>
                  <i className={'fa-solid ' + a.icon} aria-hidden='true'></i>
                </span>
                <h3>{a.title}</h3>
                <p>{a.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Data usage */}
        <section className='landing-section'>
          <h2>How we use your data</h2>
          <div className='landing-data card'>
            <p>
              The only personal data <strong>Sunset-Speaks</strong> collects is{' '}
              <strong>screenshots of online classes</strong> taken during live
              lessons (which may include student and teacher faces and classroom
              interaction). These are used strictly for internal purposes —
              class monitoring and quality assurance, teacher evaluation,
              student progress review, training, and dispute resolution.
            </p>
            <p>
              We do <strong>not</strong> sell your data, and we do{' '}
              <strong>not</strong> share it with third parties for marketing.
              Google Drive is used only as an optional destination when an admin
              chooses to export their own class/report spreadsheets to their own
              Google account — the app requests the minimum Drive scope needed
              to create those files.
            </p>
            <p>
              Read the full details in our{' '}
              <Link to='/privacy'>Privacy Policy</Link> and{' '}
              <Link to='/terms'>Terms of Service</Link>.
            </p>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
