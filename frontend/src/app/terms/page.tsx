import React from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/Navbar';

export default function TermsOfUsePage() {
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
            Terms of Use
          </h1>
          <p className="mt-2 text-xs text-ink-muted">
            Effective Date: December 2026
          </p>

          <div className="mt-6 space-y-6 text-sm leading-relaxed text-ink-secondary">
            <section>
              <h2 className="text-base font-bold text-ink">1. Classroom Purpose</h2>
              <p className="mt-1.5">
                SnapClass is provided for educational instruction, formative assessment, and classroom participation tracking. Users agree not to disrupt active rooms, forge roll numbers, or automate submissions against live endpoints.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-ink">
                2. Faculty Content Ownership &amp; Review
              </h2>
              <p className="mt-1.5">
                Lecturers retain responsibility for all quiz questions, answer keys, and grading decisions conducted through their rooms. Questions drafted with the Gemini assistant are presented strictly as editable drafts and should be reviewed for accuracy prior to classroom use.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-ink">
                3. Student Identification &amp; Fair Use
              </h2>
              <p className="mt-1.5">
                Students must join sessions using their own accurate Name and institutional Roll Number / Student ID. Duplicate roll numbers within the same room are rejected to preserve assessment integrity.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-ink">4. Service Availability</h2>
              <p className="mt-1.5">
                While SnapClass uses server-authoritative timers, database retry handling, and browser progress caching to minimize disruption during live lectures, the service is offered on an &ldquo;as-is&rdquo; basis. Lecturers should export CSV, Excel, or PDF copies of critical grade records after sessions conclude.
              </p>
            </section>
          </div>
        </article>
      </main>
    </div>
  );
}
