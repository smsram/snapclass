'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  BarChart3,
  Clock,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  QrCode,
  SlidersHorizontal,
} from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { apiFetch, ApiError } from '@/lib/api';
import { TeacherUser } from '@/lib/types';

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

export default function HomePage() {
  const router = useRouter();
  const shouldReduceMotion = useReducedMotion();

  const [roomCode, setRoomCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [signedInTeacher, setSignedInTeacher] = useState<TeacherUser | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ teacher: TeacherUser }>('/api/auth/me')
      .then((res) => {
        if (!cancelled) {
          setSignedInTeacher(res.teacher);
        }
      })
      .catch(() => {
        // Not signed in as faculty; keep default Faculty Login state
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function handleCodeChange(value: string) {
    const cleaned = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    setRoomCode(cleaned);
    if (error) setError('');
  }

  async function handleJoinSubmit(e: React.FormEvent) {
    e.preventDefault();
    const code = roomCode.trim().toUpperCase();
    if (code.length < 4) {
      setError('Enter the 6-character room code shown on the classroom screen.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      await apiFetch(`/api/sessions/${encodeURIComponent(code)}/public`);
      router.push(`/play/${encodeURIComponent(code)}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach the server. Please try again.');
      }
      setLoading(false);
    }
  }

  const facultyHref = signedInTeacher ? '/dashboard' : '/login';

  const heroInitial = shouldReduceMotion ? false : { opacity: 0, y: 12 };
  const heroAnimate = { opacity: 1, y: 0 };

  const bentoInitial = shouldReduceMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 14 };
  const bentoInView = { opacity: 1, y: 0 };

  return (
    <div
      className="bg-canvas"
      style={{
        backgroundImage: 'radial-gradient(#CBD5E1 1px, transparent 1px)',
        backgroundSize: '22px 22px',
      }}
    >
      <Navbar
        logoHref="/"
        rightSlot={
          signedInTeacher ? (
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-control border border-brand bg-brand-tint px-3.5 py-2 text-sm font-semibold text-brand transition-colors hover:bg-blue-100"
            >
              <LayoutDashboard className="h-4 w-4" />
              <span>Go to Dashboard</span>
            </Link>
          ) : (
            <Link
              href="/login"
              className="inline-flex items-center rounded-control border border-hairline bg-surface px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              Faculty Login
            </Link>
          )
        }
      />

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6 sm:pt-12 lg:pt-16">
        {/* Split Hero — Above the Fold */}
        <section className="grid items-center gap-8 lg:grid-cols-12 lg:gap-12">
          {/* Left Column: Editorial Headline & Faculty CTA */}
          <motion.div
            initial={heroInitial}
            animate={heroAnimate}
            transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
            className="lg:col-span-7"
          >
            <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-5xl lg:text-[52px] lg:leading-[1.08]">
              Live classroom quizzes in one scan.
            </h1>

            <p className="mt-4 max-w-xl text-base leading-relaxed text-ink-secondary sm:text-lg">
              Students join instantly with a room code or QR scan—just enter a name and roll number, answer at your own pace, and view live standings with zero account setup.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <motion.div
                whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
              >
                <Link
                  href={facultyHref}
                  className="inline-flex h-11 items-center gap-2 rounded-control border border-hairline bg-surface px-5 text-sm font-semibold text-ink shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50"
                >
                  <span>
                    {signedInTeacher ? 'Open Faculty Workspace' : 'Create a Quiz — Faculty'}
                  </span>
                  <ArrowRight className="h-4 w-4 text-brand" />
                </Link>
              </motion.div>
            </div>
          </motion.div>

          {/* Right Column: Elevated Join a Quiz Focal Card */}
          <motion.div
            initial={heroInitial}
            animate={heroAnimate}
            transition={{ duration: 0.45, delay: shouldReduceMotion ? 0 : 0.08, ease: EASE_OUT_EXPO }}
            className="lg:col-span-5"
          >
            <div className="rounded-card border border-hairline bg-surface p-6 shadow-sm sm:p-7">
              <div className="flex items-center justify-between border-b border-hairline pb-4">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-ink">
                    Join a Quiz
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Enter the 6-character room code on the projector
                  </p>
                </div>
                <span className="flex h-9 w-9 items-center justify-center rounded-control bg-brand-tint text-brand">
                  <QrCode className="h-5 w-5" />
                </span>
              </div>

              <form onSubmit={handleJoinSubmit} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="room-code-input"
                    className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-secondary"
                  >
                    Room Code
                  </label>
                  <input
                    id="room-code-input"
                    type="text"
                    inputMode="text"
                    autoCapitalize="characters"
                    autoComplete="off"
                    autoFocus
                    maxLength={6}
                    value={roomCode}
                    onChange={(e) => handleCodeChange(e.target.value)}
                    placeholder="K7M4P2"
                    className="h-14 w-full rounded-control border border-hairline bg-canvas px-4 text-center font-mono text-2xl font-bold uppercase tracking-[0.24em] text-ink placeholder:text-xl placeholder:font-semibold placeholder:tracking-[0.18em] placeholder:text-slate-300 focus:border-brand focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand/20"
                  />
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-control border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
                  >
                    {error}
                  </div>
                )}

                <motion.button
                  type="submit"
                  disabled={loading}
                  whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-control bg-brand px-5 text-base font-semibold text-white transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span>{loading ? 'Checking Room...' : 'Join Session'}</span>
                  {!loading && <ArrowRight className="h-4 w-4" />}
                </motion.button>
              </form>
            </div>
          </motion.div>
        </section>

        {/* Asymmetric 3-Card Bento Showcase */}
        <section className="mt-14 sm:mt-20">
          <div className="mb-6 flex items-end justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-brand">
                Designed for Lecture Halls
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-ink">
                Built for speed from draft to gradebook
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
            {/* Card 1 (Wide): AI & Custom Timing */}
            <motion.article
              initial={bentoInitial}
              whileInView={bentoInView}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
              whileHover={shouldReduceMotion ? undefined : { y: -2 }}
              className="flex flex-col justify-between rounded-card border border-hairline bg-surface p-6 shadow-sm transition-colors hover:border-slate-300 md:col-span-7"
            >
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  <SlidersHorizontal className="h-4 w-4 text-brand" />
                  <span>Authoring &amp; Timing</span>
                </div>
                <h3 className="mt-2.5 text-xl font-bold text-ink">
                  Build in seconds.
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                  Draft clean multiple-choice questions from lecture notes with reviewable AI assistance, then set a whole-quiz timer or run untimed.
                </p>
              </div>

              {/* Minimal UI Micro-Preview */}
              <div className="mt-6 space-y-3 rounded-card border border-hairline bg-canvas p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-secondary">
                    <Clock className="h-3.5 w-3.5 text-brand" />
                    Quiz Timer
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="rounded-[6px] border border-hairline bg-surface px-2.5 py-1 text-xs font-semibold text-ink-secondary">
                      10 min
                    </span>
                    <span className="rounded-[6px] border border-brand bg-brand px-2.5 py-1 text-xs font-semibold text-white">
                      15 min
                    </span>
                    <span className="rounded-[6px] border border-hairline bg-surface px-2.5 py-1 text-xs font-semibold text-ink-secondary">
                      No Limit
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-secondary">
                    <FileText className="h-3.5 w-3.5 text-brand-cyan" />
                    Draft Count
                  </span>
                  <div className="flex items-center gap-1.5 font-mono text-xs font-bold">
                    <span className="rounded-[6px] border border-hairline bg-surface px-2.5 py-1 text-ink-secondary">
                      5
                    </span>
                    <span className="rounded-[6px] border border-brand bg-brand-tint px-2.5 py-1 text-brand">
                      10
                    </span>
                    <span className="rounded-[6px] border border-hairline bg-surface px-2.5 py-1 text-ink-secondary">
                      20
                    </span>
                    <span className="rounded-[6px] border border-dashed border-slate-300 bg-surface px-2.5 py-1 text-ink-muted">
                      1–50
                    </span>
                  </div>
                </div>
              </div>
            </motion.article>

            {/* Card 2 (Square): Zero-Friction QR */}
            <motion.article
              initial={bentoInitial}
              whileInView={bentoInView}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.45, delay: shouldReduceMotion ? 0 : 0.06, ease: EASE_OUT_EXPO }}
              whileHover={shouldReduceMotion ? undefined : { y: -2 }}
              className="flex flex-col justify-between rounded-card border border-hairline bg-surface p-6 shadow-sm transition-colors hover:border-slate-300 md:col-span-5"
            >
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  <QrCode className="h-4 w-4 text-brand-cyan" />
                  <span>Zero-Friction Access</span>
                </div>
                <h3 className="mt-2.5 text-xl font-bold text-ink">
                  Scan, type roll number, play.
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                  No passwords or downloads. Refresh-safe local session recovery keeps progress intact.
                </p>
              </div>

              {/* Clean Geometric Scan-Frame Micro-Visual */}
              <div className="mt-6 flex items-center justify-between gap-4 rounded-card border border-hairline bg-canvas p-4">
                <div className="relative flex h-20 w-20 shrink-0 items-center justify-center bg-surface p-2">
                  {/* Viewfinder Corner Brackets */}
                  <span className="absolute left-0 top-0 h-3.5 w-3.5 border-l-2 border-t-2 border-brand" />
                  <span className="absolute right-0 top-0 h-3.5 w-3.5 border-r-2 border-t-2 border-brand-cyan" />
                  <span className="absolute bottom-0 left-0 h-3.5 w-3.5 border-b-2 border-l-2 border-brand" />
                  <span className="absolute bottom-0 right-0 h-3.5 w-3.5 border-b-2 border-r-2 border-brand-cyan" />
                  {/* Geometric QR Matrix */}
                  <div className="grid grid-cols-3 gap-1">
                    <span className="h-3 w-3 rounded-[2px] bg-ink" />
                    <span className="h-3 w-3 rounded-[2px] bg-slate-200" />
                    <span className="h-3 w-3 rounded-[2px] bg-ink" />
                    <span className="h-3 w-3 rounded-[2px] bg-slate-200" />
                    <span className="h-3 w-3 rounded-[2px] bg-amberRank" />
                    <span className="h-3 w-3 rounded-[2px] bg-ink" />
                    <span className="h-3 w-3 rounded-[2px] bg-ink" />
                    <span className="h-3 w-3 rounded-[2px] bg-brand" />
                    <span className="h-3 w-3 rounded-[2px] bg-ink" />
                  </div>
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="rounded-[6px] border border-hairline bg-surface px-3 py-1.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                      Room Code
                    </p>
                    <p className="font-mono text-sm font-bold tracking-widest text-ink">
                      A7K2P9
                    </p>
                  </div>
                  <div className="rounded-[6px] border border-hairline bg-surface px-3 py-1.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                      Entry Fields
                    </p>
                    <p className="truncate text-xs font-semibold text-ink-secondary">
                      Name + Roll ID
                    </p>
                  </div>
                </div>
              </div>
            </motion.article>

            {/* Card 3 (Wide): Live Ranks & Exports */}
            <motion.article
              initial={bentoInitial}
              whileInView={bentoInView}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.45, delay: shouldReduceMotion ? 0 : 0.1, ease: EASE_OUT_EXPO }}
              whileHover={shouldReduceMotion ? undefined : { y: -2 }}
              className="rounded-card border border-hairline bg-surface p-6 shadow-sm transition-colors hover:border-slate-300 md:col-span-12"
            >
              <div className="grid items-center gap-6 md:grid-cols-12">
                <div className="md:col-span-5">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    <BarChart3 className="h-4 w-4 text-amberRank" />
                    <span>Live Scoring &amp; Reports</span>
                  </div>
                  <h3 className="mt-2.5 text-xl font-bold text-ink">
                    Real-time rankings &amp; instant reports.
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                    Watch standings update live with completion-time tie-breaking, then export clean attendance and grade sheets in one click.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-12 md:col-span-7">
                  {/* Abstract Rank-Bar Visual */}
                  <div className="space-y-2.5 rounded-card border border-hairline bg-canvas p-4 sm:col-span-7">
                    <div className="flex items-center gap-3">
                      <span className="flex h-6 w-8 items-center justify-center rounded bg-amberRank font-mono text-xs font-bold text-white">
                        #1
                      </span>
                      <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-200">
                        <div className="h-full w-[94%] rounded-full bg-amberRank" />
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="flex h-6 w-8 items-center justify-center rounded border border-hairline bg-surface font-mono text-xs font-bold text-ink">
                        #2
                      </span>
                      <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-200">
                        <div className="h-full w-[82%] rounded-full bg-brand" />
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="flex h-6 w-8 items-center justify-center rounded border border-hairline bg-surface font-mono text-xs font-bold text-ink">
                        #3
                      </span>
                      <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-200">
                        <div className="h-full w-[71%] rounded-full bg-brand-cyan" />
                      </div>
                    </div>
                  </div>

                  {/* Format Badges */}
                  <div className="flex flex-col justify-center gap-2 rounded-card border border-hairline bg-canvas p-4 sm:col-span-5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <FileSpreadsheet className="h-3.5 w-3.5 text-brand" />
                      Export Formats
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <span className="rounded-control border border-hairline bg-surface px-3 py-1.5 font-mono text-xs font-bold text-brand">
                        CSV
                      </span>
                      <span className="rounded-control border border-hairline bg-surface px-3 py-1.5 font-mono text-xs font-bold text-emerald-700">
                        XLSX
                      </span>
                      <span className="rounded-control border border-hairline bg-surface px-3 py-1.5 font-mono text-xs font-bold text-red-700">
                        PDF
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </motion.article>
          </div>
        </section>
      </main>
    </div>
  );
}
