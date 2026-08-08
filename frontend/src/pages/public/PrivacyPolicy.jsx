import { useEffect } from 'react';
import PublicHeader from '../../components/Layout/PublicHeader.jsx';

export default function PrivacyPolicy() {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  return (
    <div className="public-page">
      <PublicHeader />
      <main className="legal-doc">
        <h1>Privacy Policy</h1>
        <p className="legal-meta">
          <strong>Sunset-Speaks</strong>
          <br />
          Effective Date: January 2026
        </p>

        <h2>1. Introduction</h2>
        <p>
          Sunset-Speaks (“we,” “our,” or “us”) is an online English as a Second Language (ESL)
          tutoring service. We are committed to protecting the privacy of our students, teachers,
          administrators, and users.
        </p>
        <p>
          This Privacy Policy explains what information we collect, how we use it, how it is stored,
          and the rights available to users regarding their information.
        </p>

        <h2>2. Information We Collect</h2>
        <p>We collect only the information necessary to provide and manage our educational services.</p>
        <p>This may include:</p>
        <ul>
          <li>Screenshots captured during online classes</li>
          <li>Student and teacher video presence that may appear in screenshots</li>
          <li>Class attendance records (such as present, absent, or cancelled)</li>
          <li>Class schedules and lesson records</li>
          <li>
            Educational notes and performance reports related to lessons and language learning
            progress
          </li>
          <li>Display names or identifiers used for class management purposes</li>
          <li>
            Payment transaction reference numbers and payment confirmation records used solely for
            payment verification and account administration
          </li>
        </ul>
        <p>We do not intentionally collect:</p>
        <ul>
          <li>Government-issued identification documents</li>
          <li>Credit card information</li>
          <li>Bank account credentials</li>
          <li>Payment card security codes (CVV)</li>
          <li>Other sensitive personal information unrelated to educational services</li>
        </ul>

        <h2>3. How We Use Information</h2>
        <p>
          We use collected information strictly for legitimate educational and operational purposes,
          including:
        </p>
        <ul>
          <li>Class monitoring and quality assurance</li>
          <li>Teacher performance evaluation</li>
          <li>Student progress review</li>
          <li>Internal training and service improvement</li>
          <li>Attendance and scheduling management</li>
          <li>Dispute resolution and record verification</li>
          <li>Administration of educational services</li>
        </ul>
        <p>
          We do not sell personal information and we do not share personal information with third
          parties for advertising or marketing purposes.
        </p>

        <h2>4. Consent</h2>
        <p>
          By using Sunset-Speaks services, students and teachers acknowledge that screenshots may be
          captured during live classes.
        </p>
        <p>
          For users who are minors, a parent or legal guardian is responsible for providing consent
          before participation in classes.
        </p>
        <p>If you do not agree with this Privacy Policy, you should not use the service.</p>

        <h2>5. Data Storage and Security</h2>
        <p>
          We implement reasonable administrative, technical, and organizational measures to protect
          information against unauthorized access, disclosure, loss, misuse, or alteration.
        </p>
        <p>
          Access to screenshots and class records is restricted to authorized personnel who require
          access for operational purposes.
        </p>
        <p>
          Data may be stored and processed using trusted third-party infrastructure providers that
          assist in delivering our services, including cloud storage, databases, and application
          hosting services.
        </p>

        <h2>6. Data Retention</h2>
        <p>
          Screenshots, attendance records, schedules, and educational records are retained while a
          student or teacher remains actively associated with Sunset-Speaks.
        </p>
        <p>
          Records may be deleted after a student stops attending classes or a teacher ceases
          providing services, unless retention is required for legal, administrative, operational, or
          dispute-resolution purposes.
        </p>

        <h2>7. Google Drive Export</h2>
        <p>
          When an administrator chooses to export reports or spreadsheets to Google Drive,
          Sunset-Speaks may request limited Google Drive permissions necessary to create and manage
          exported files in the administrator's own Google account.
        </p>
        <p>
          Sunset-Speaks does not access, view, modify, transfer, or manage unrelated files stored in
          a user's Google Drive.
        </p>
        <p>
          Payment processing may be handled through third-party payment providers or payment
          channels. Sunset-Speaks may record transaction reference numbers and payment confirmation
          details for verification purposes but does not collect or store sensitive payment
          credentials.
        </p>

        <h2>8. Sharing of Information</h2>
        <p>We do not disclose collected information to third parties except:</p>
        <ul>
          <li>When required by law</li>
          <li>When responding to lawful requests from government authorities</li>
          <li>
            When necessary to protect the rights, safety, security, or operations of Sunset-Speaks
            and its users
          </li>
        </ul>

        <h2>9. Your Rights</h2>
        <p>Subject to applicable laws, users may request:</p>
        <ul>
          <li>Information regarding data related to them</li>
          <li>Correction of inaccurate information</li>
          <li>Deletion of specific records when appropriate</li>
          <li>Clarification regarding how information is collected and used</li>
        </ul>
        <p>Requests may be submitted using the contact information provided below.</p>

        <h2>10. Children's Privacy</h2>
        <p>Some students may be minors.</p>
        <p>
          Parents or legal guardians are responsible for providing consent for minors to participate
          in classes and related educational activities conducted through the platform.
        </p>

        <h2>11. Changes to This Privacy Policy</h2>
        <p>
          We may update this Privacy Policy from time to time. Updated versions will be posted on our
          website with a revised effective date.
        </p>

        <h2>12. Contact Us</h2>
        <p>
          For privacy-related questions or requests, please contact:
          <br />
          Sunset-Speaks Support
          <br />
          Email: <a href="mailto:esl.educonnect@gmail.com">esl.educonnect@gmail.com</a>
        </p>
      </main>
    </div>
  );
}
