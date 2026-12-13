import React from 'react';
import Link from 'next/link';
import { ArrowRight, Clock, FileSpreadsheet, QrCode, Users } from 'lucide-react';
import { Navbar } from '@/components/Navbar';

export default function AboutPage() {
  return (
    <div className="bg-canvas">
      <Navbar
        logoHref="/"
        rightSlot={
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="text-sm font-semibold text-ink-secondary transition-colors hover:text-ink"
            >
              Join Quiz
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center rounded-control border border-hairline bg-surface px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              Faculty Login
            </Link>
          </div>
        }
      />

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="rounded-card border border-hairline bg-surface p-6 shadow-sm sm:p-10">
          <span className="inline-flex items-center rounded-full bg-brand-tint px-3 py-1 text-xs font-semibold text-brand">
            About SnapClass
          </span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Classroom quizzes without login friction
          </h1>
          <p className="mt-4 text-base leading-relaxed text-ink-secondary">
            SnapClass is designed for live university lectures, labs, and seminars. Lecturers create structured quizzes—manually or from lecture notes—display a high-contrast QR code on the classroom projector, and run self-paced timed sessions that grade automatically and update live rankings in real time.
          </p>

          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            <div className="rounded-card border border-hairline bg-canvas p-5">
              <QrCode className="h-5 w-5 text-brand" />
              <h2 className="mt-3 text-base font-bold text-ink">
                Instant QR &amp; Code Entry
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                Students scan the projected QR code or type the 6-character room code, enter their Name and Roll Number, and join immediately with no account creation or passwords.
              </p>
            </div>

            <div className="rounded-card border border-hairline bg-canvas p-5">
              <Clock className="h-5 w-5 text-brand-cyan" />
              <h2 className="mt-3 text-base font-bold text-ink">
                Self-Paced With Synced Timers
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                Students move freely across questions within the whole-quiz time limit (or untimed mode). Answers auto-save locally so page refreshes never lose progress.
              </p>
            </div>

            <div className="rounded-card border border-hairline bg-canvas p-5">
              <Users className="h-5 w-5 text-amberRank" />
              <h2 className="mt-3 text-base font-bold text-ink">
                Live Rankings &amp; Multi-Run Snapshots
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                A single quiz can be hosted across multiple lecture sections. Each room snapshots its questions at launch, so later quiz edits never disturb active rooms or past results.
              </p>
            </div>

            <div className="rounded-card border border-hairline bg-canvas p-5">
              <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
              <h2 className="mt-3 text-base font-bold text-ink">
                One-Click Gradebook Exports
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                Export complete session attendance, accuracy percentages, completion times, and ranked scores to UTF-8 CSV, multi-sheet Excel (.xlsx), or print-ready A4 PDF reports.
              </p>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-hairline pt-6">
            <Link
              href="/"
              className="inline-flex h-11 items-center gap-2 rounded-control bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover"
            >
              <span>Join a Live Session</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login"
              className="inline-flex h-11 items-center rounded-control border border-hairline bg-surface px-5 text-sm font-semibold text-ink hover:bg-slate-50"
            >
              Open Faculty Portal
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
