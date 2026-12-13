'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, ExternalLink, Trophy, Users } from 'lucide-react';
import { ExportMenu } from '@/components/ExportMenu';
import { Navbar } from '@/components/Navbar';
import { apiFetch, ApiError } from '@/lib/api';
import { formatDurationMs, formatTimeLimitLabel } from '@/lib/format';
import { SessionAnalyticsResponse, TeacherUser } from '@/lib/types';

export default function SessionResultsPage() {
  const params = useParams();
  const router = useRouter();
  const sessionId = Number(params?.sessionId);

  const [teacher, setTeacher] = useState<TeacherUser | null>(null);
  const [analytics, setAnalytics] = useState<SessionAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      setError('Invalid session ID');
      setLoading(false);
      return;
    }

    Promise.all([
      apiFetch<{ teacher: TeacherUser }>('/api/auth/me'),
      apiFetch<SessionAnalyticsResponse>(`/api/sessions/${sessionId}/results`),
    ])
      .then(([meRes, analyticsRes]) => {
        setTeacher(meRes.teacher);
        setAnalytics(analyticsRes);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.replace('/login');
          return;
        }
        setError(err instanceof Error ? err.message : 'Failed to load session analytics');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [sessionId, router]);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    router.replace('/login');
  }

  const submittedRows =
    analytics?.results.filter(
      (r) => r.status === 'submitted' || r.status === 'auto_submitted'
    ) || [];

  const avgAccuracy =
    submittedRows.length > 0
      ? Math.round(
          submittedRows.reduce((sum, r) => sum + r.accuracy_percent, 0) /
            submittedRows.length
        )
      : 0;

  const topRow = submittedRows.length > 0 ? submittedRows[0] : null;

  const displayRoomLabel = analytics
    ? analytics.session.room_name || `Room #${analytics.session.room_code}`
    : '';

  return (
    <div className="bg-canvas">
      <Navbar
        logoHref="/dashboard"
        teacherName={teacher?.name}
        onLogout={handleLogout}
      />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-hairline pb-5">
          <div>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-secondary hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Dashboard</span>
            </Link>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              {analytics ? analytics.session.quiz_title : 'Session Analytics'}
            </h1>
            {analytics && (
              <p className="mt-1 text-sm text-ink-secondary">
                <span className="font-semibold text-ink">{displayRoomLabel}</span> · Code{' '}
                <span className="font-mono font-bold text-ink">
                  {analytics.session.room_code}
                </span>{' '}
                · {formatTimeLimitLabel(analytics.session.total_time_minutes)} ·{' '}
                {new Date(analytics.session.created_at).toLocaleString()}
              </p>
            )}
          </div>

          {analytics && (
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href={`/host/${analytics.session.room_code}`}
                className="inline-flex h-10 items-center gap-2 rounded-control border border-hairline bg-surface px-4 text-sm font-semibold text-ink hover:bg-slate-50"
              >
                <span>Open Host View</span>
                <ExternalLink className="h-4 w-4" />
              </Link>

              <ExportMenu
                payload={{
                  quizTitle: analytics.session.quiz_title,
                  roomCode: analytics.session.room_code,
                  roomName: analytics.session.room_name,
                  createdAt: analytics.session.created_at,
                  totalQuestions: analytics.session.total_questions,
                  participantCount: analytics.session.participant_count,
                  submittedCount: analytics.session.submitted_count,
                  rows: analytics.results,
                }}
              />
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mb-6 rounded-control border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="h-64 animate-pulse rounded-card border border-hairline bg-surface" />
        ) : analytics ? (
          <>
            <div className="mb-6 grid gap-4 sm:grid-cols-4">
              <div className="rounded-card border border-hairline bg-surface p-4 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Submitted / Joined
                </p>
                <p className="mt-1.5 font-mono text-2xl font-bold text-ink tabular-nums">
                  {analytics.session.submitted_count} / {analytics.session.participant_count}
                </p>
              </div>
              <div className="rounded-card border border-hairline bg-surface p-4 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Questions
                </p>
                <p className="mt-1.5 font-mono text-2xl font-bold text-ink tabular-nums">
                  {analytics.session.total_questions}
                </p>
              </div>
              <div className="rounded-card border border-hairline bg-surface p-4 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Avg Accuracy
                </p>
                <p className="mt-1.5 font-mono text-2xl font-bold text-brand tabular-nums">
                  {avgAccuracy}%
                </p>
              </div>
              <div className="rounded-card border border-hairline bg-surface p-4 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Top Score
                </p>
                <p className="mt-1.5 font-mono text-2xl font-bold text-amberRank tabular-nums">
                  {topRow
                    ? `${topRow.correct_count} / ${analytics.session.total_questions}`
                    : `0 / ${analytics.session.total_questions}`}
                </p>
              </div>
            </div>

            {analytics.results.length === 0 ? (
              <div className="rounded-card border border-dashed border-slate-300 bg-surface p-12 text-center">
                <Users className="mx-auto h-10 w-10 text-ink-muted" />
                <h2 className="mt-3 text-lg font-semibold text-ink">
                  No student responses recorded
                </h2>
                <p className="mt-1 text-sm text-ink-secondary">
                  Once students join and submit in this room, their ranked table will appear here.
                </p>
              </div>
            ) : (
              <div className="overflow-hidden rounded-card border border-hairline bg-surface shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-hairline bg-canvas text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                        <th className="px-5 py-3.5">Rank</th>
                        <th className="px-5 py-3.5">Roll Number</th>
                        <th className="px-5 py-3.5">Student Name</th>
                        <th className="px-5 py-3.5">Status</th>
                        <th className="px-5 py-3.5 text-right">Score</th>
                        <th className="px-5 py-3.5 text-right">Accuracy</th>
                        <th className="px-5 py-3.5 text-right">Completion Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {analytics.results.map((row) => {
                        const isFirst = row.rank === 1;
                        return (
                          <tr
                            key={row.participant_id}
                            className={isFirst ? 'bg-amberRank-tint/70' : 'hover:bg-slate-50'}
                          >
                            <td className="px-5 py-3.5 font-mono font-bold text-ink">
                              {row.rank !== null ? (
                                <span
                                  className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded px-2 text-xs ${
                                    isFirst
                                      ? 'bg-amberRank text-white'
                                      : 'bg-slate-100 text-ink-secondary'
                                  }`}
                                >
                                  {isFirst && <Trophy className="mr-1 h-3 w-3" />}
                                  #{row.rank}
                                </span>
                              ) : (
                                <span className="text-ink-muted">—</span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 font-mono font-semibold text-ink">
                              {row.roll_number}
                            </td>
                            <td className="px-5 py-3.5 font-semibold text-ink">
                              {row.student_name}
                            </td>
                            <td className="px-5 py-3.5">
                              {row.status === 'submitted' ? (
                                <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                                  Submitted
                                </span>
                              ) : row.status === 'auto_submitted' ? (
                                <span className="inline-flex items-center rounded-full bg-amberRank-tint px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                                  Auto-Submitted
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-ink-secondary">
                                  Not Submitted
                                </span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-right font-mono font-bold text-ink tabular-nums">
                              {row.correct_count} / {analytics.session.total_questions}
                            </td>
                            <td className="px-5 py-3.5 text-right font-mono text-ink-secondary tabular-nums">
                              {row.accuracy_percent}%
                            </td>
                            <td className="px-5 py-3.5 text-right font-mono text-ink-secondary tabular-nums">
                              {formatDurationMs(row.completion_time_ms)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}
