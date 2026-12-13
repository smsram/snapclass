import React from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/Navbar';

export default function PrivacyPolicyPage() {
  return (
    <div className="bg-canvas">
      <Navbar
        logoHref="/"
        rightSlot={
          <Link
            href="/"
            className="text-sm font-semibold text-ink-secondary transition-colors hover:text-ink"
          >
            Back to Home
          </Link>
        }
      />

      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
        <article className="rounded-card border border-hairline bg-surface p-6 shadow-sm sm:p-10">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand">
            Legal Documentation
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink">
            Privacy Policy
          </h1>
          <p className="mt-2 text-xs text-ink-muted">
            Effective Date: December 2026
          </p>

          <div className="mt-6 space-y-6 text-sm leading-relaxed text-ink-secondary">
            <section>
              <h2 className="text-base font-bold text-ink">1. Faculty Accounts</h2>
              <p className="mt-1.5">
                Lecturers who create an account provide a name, email address, and password. Passwords are never stored in plain text; they are salted and hashed with <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-ink">bcryptjs</code>. Authentication uses signed HTTP-only session cookies so browser scripts cannot read credentials.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-ink">
                2. Student Participation (No Login Required)
              </h2>
              <p className="mt-1.5">
                Students join live rooms without creating an account. SnapClass records only the Name and Roll Number / Student ID entered for that session, along with submitted answers, score, and completion time. This data is visible to the hosting lecturer for classroom grading and attendance, and ranked names/roll identifiers appear on the session leaderboard.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-ink">
                3. Local Browser Storage &amp; Automatic Expiry
              </h2>
              <p className="mt-1.5">
                To prevent accidental data loss if a student refreshes or loses network connectivity during a quiz, SnapClass stores a random participant session token, in-progress answer selections, and completed session caches in browser <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-ink">localStorage</code> with automatic expiration:
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>In-progress quiz tokens and draft answers expire automatically after <strong>12 hours</strong>.</li>
                <li>Completed quiz result caches expire automatically after <strong>24 hours</strong>.</li>
                <li>If a host deletes a room, connected browsers immediately clear that room&apos;s local storage entry.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-base font-bold text-ink">
                4. Infrastructure &amp; AI Processing
              </h2>
              <p className="mt-1.5">
                Quiz definitions, room snapshots, and session responses are persisted in TiDB Serverless over TLS-encrypted connections. When a lecturer explicitly invokes the optional &ldquo;Generate with AI&rdquo; drawer, only the topic or lecture notes entered in that prompt are transmitted to Google Gemini to draft editable multiple-choice questions. Student names, roll numbers, and scores are never sent to AI models.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-ink">5. Data Deletion</h2>
              <p className="mt-1.5">
                Lecturers can delete any quiz or individual live room at any time from the Faculty Workspace or Live Host view. Deleting a room immediately removes all associated participant and response records from TiDB.
              </p>
            </section>
          </div>
        </article>
      </main>
    </div>
  );
}
