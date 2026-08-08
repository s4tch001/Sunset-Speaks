import { useEffect } from 'react';
import { Link } from '../../lib/router.jsx';
import PublicHeader from '../../components/Layout/PublicHeader.jsx';

export default function TermsOfService() {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  return (
    <div className="public-page">
      <PublicHeader />
      <main className="legal-doc">
        <h1>Terms of Service</h1>
        <p className="legal-meta">
          <strong>Sunset-Speaks</strong>
          <br />
          Effective Date: January 2026
        </p>

        <h2>1. Acceptance of Terms</h2>
        <p>
          By accessing or using Sunset-Speaks services, you agree to comply with and be bound by
          these Terms of Service.
        </p>
        <p>If you do not agree to these Terms, you must discontinue use of the service.</p>

        <h2>2. Description of Service</h2>
        <p>
          Sunset-Speaks provides online English as a Second Language (ESL) tutoring services that
          allow teachers and students to participate in scheduled educational sessions.
        </p>

        <h2>3. User Responsibilities</h2>
        <p>Users agree to:</p>
        <ul>
          <li>Provide accurate information necessary for class participation</li>
          <li>Attend scheduled classes when applicable</li>
          <li>Treat teachers, students, administrators, and staff respectfully</li>
          <li>Use the platform only for lawful educational purposes</li>
          <li>Avoid disruptive, abusive, fraudulent, or inappropriate conduct</li>
        </ul>

        <h2>4. Class Monitoring and Screenshots</h2>
        <p>Users acknowledge and agree that:</p>
        <ul>
          <li>Screenshots may be captured automatically or manually during live classes</li>
          <li>Screenshots may include participant faces, video presence, and classroom interaction</li>
          <li>
            Screenshots may be used for quality assurance, teacher evaluation, student progress
            review, internal training, service improvement, and dispute resolution
          </li>
          <li>Such activities are governed by the Privacy Policy</li>
        </ul>

        <h2>5. Educational Records</h2>
        <p>
          Sunset-Speaks may maintain attendance records, lesson notes, schedules, and educational
          performance records necessary for providing and managing services.
        </p>

        <h2>6. Payment Verification</h2>
        <p>
          Where applicable, users may be required to provide payment confirmation information,
          including transaction reference numbers, for verification of payments related to
          educational services.
        </p>
        <p>
          Users are responsible for ensuring that payment information submitted for verification is
          accurate and belongs to the corresponding transaction.
        </p>
        <p>
          Sunset-Speaks does not collect or store credit card information, bank account credentials,
          or other sensitive payment credentials used by third-party payment providers.
        </p>

        <h2>7. Intellectual Property</h2>
        <p>
          All software, systems, materials, content, designs, logos, and educational resources
          provided through Sunset-Speaks remain the property of Sunset-Speaks or their respective
          owners unless otherwise stated.
        </p>
        <p>
          Users may not copy, reproduce, distribute, modify, sell, or commercially exploit such
          materials without prior written permission.
        </p>

        <h2>8. Suspension and Termination</h2>
        <p>
          We reserve the right to suspend, restrict, or terminate access to the service when users:
        </p>
        <ul>
          <li>Violate these Terms</li>
          <li>Engage in abusive, disruptive, or unlawful conduct</li>
          <li>Interfere with the operation or security of the platform</li>
        </ul>

        <h2>9. Service Availability</h2>
        <p>
          While we strive to maintain reliable service, we do not guarantee uninterrupted
          availability.
        </p>
        <p>
          Service interruptions may occur due to maintenance, technical issues, internet
          connectivity problems, or circumstances beyond our control.
        </p>

        <h2>10. Limitation of Liability</h2>
        <p>To the maximum extent permitted by law, Sunset-Speaks shall not be liable for:</p>
        <ul>
          <li>Temporary service interruptions</li>
          <li>Internet connectivity failures</li>
          <li>Loss of data caused by factors beyond our reasonable control</li>
          <li>Indirect, incidental, special, or consequential damages arising from use of the service</li>
        </ul>

        <h2>11. Privacy</h2>
        <p>
          Your use of Sunset-Speaks is also governed by the{' '}
          <Link to="/privacy">Privacy Policy</Link>, which forms part of these Terms of Service.
        </p>

        <h2>12. Changes to Terms</h2>
        <p>We may modify these Terms from time to time.</p>
        <p>
          Updated versions will be posted on the website. Continued use of the service after changes
          become effective constitutes acceptance of the updated Terms.
        </p>

        <h2>13. Contact Information</h2>
        <p>
          For questions or concerns regarding these Terms, please contact:
          <br />
          Sunset-Speaks Support
          <br />
          Email: <a href="mailto:esl.educonnect@gmail.com">esl.educonnect@gmail.com</a>
        </p>
      </main>
    </div>
  );
}
