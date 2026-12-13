'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Calendar,
  Check,
  Clock,
  ExternalLink,
  History,
  Pencil,
  Play,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { apiFetch, ApiError } from '@/lib/api';
import { formatTimeLimitLabel } from '@/lib/format';
import { QuizSessionSummary, QuizSummary, TeacherUser } from '@/lib/types';

export default function DashboardPage() {
  const router = useRouter();
  const [teacher, setTeacher] = useState<TeacherUser | null>(null);
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Launch Host Modal (optional room name)
  const [hostModalQuiz, setHostModalQuiz] = useState<QuizSummary | null>(null);
  const [newRoomName, setNewRoomName] = useState('');
  const [launchingQuiz, setLaunchingQuiz] = useState(false);

  // Quiz Delete Modal
  const [deletingQuizId, setDeletingQuizId] = useState<number | null>(null);
  const [confirmDeleteQuiz, setConfirmDeleteQuiz] = useState<QuizSummary | null>(null);

  // Quiz Sessions History Modal + inline rename + room delete
  const [sessionsModalQuizId, setSessionsModalQuizId] = useState<number | null>(null);
  const [renamingRoomCode, setRenamingRoomCode] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renamingBusy, setRenamingBusy] = useState(false);

  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState<QuizSessionSummary | null>(null);
  const [deletingRoomBusy, setDeletingRoomBusy] = useState(false);

  const sessionsModalQuiz =
    sessionsModalQuizId !== null
      ? quizzes.find((q) => q.id === sessionsModalQuizId) || null
      : null;

  const loadWorkspace = useCallback(async () => {
    try {
      const [meRes, quizzesRes] = await Promise.all([
        apiFetch<{ teacher: TeacherUser }>('/api/auth/me'),
        apiFetch<{ quizzes: QuizSummary[] }>('/api/quizzes'),
      ]);
      setTeacher(meRes.teacher);
      setQuizzes(quizzesRes.quizzes);
      setError('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace('/login');
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    router.replace('/login');
  }

  function openLaunchModal(quiz: QuizSummary) {
    setNewRoomName('');
    setHostModalQuiz(quiz);
  }

  async function handleLaunchLive(e: React.FormEvent) {
    e.preventDefault();
    if (!hostModalQuiz || launchingQuiz) return;

    setLaunchingQuiz(true);
    setError('');
    try {
      const res = await apiFetch<{
        session: { id: number; roomCode: string };
        hostSocketToken: string;
      }>(`/api/quizzes/${hostModalQuiz.id}/host`, {
        method: 'POST',
        body: JSON.stringify({
          roomName: newRoomName.trim() || null,
        }),
      });
      if (typeof window !== 'undefined' && res.hostSocketToken) {
        sessionStorage.setItem(
          `snapclass_host_token_${res.session.roomCode}`,
          res.hostSocketToken
        );
      }
      router.push(`/host/${res.session.roomCode}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start live session');
      setLaunchingQuiz(false);
      setHostModalQuiz(null);
    }
  }

  async function handleConfirmDeleteQuiz() {
    if (!confirmDeleteQuiz) return;
    const quizId = confirmDeleteQuiz.id;
    setDeletingQuizId(quizId);
    try {
      await apiFetch(`/api/quizzes/${quizId}`, { method: 'DELETE' });
      setQuizzes((prev) => prev.filter((q) => q.id !== quizId));
      setConfirmDeleteQuiz(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete quiz');
    } finally {
      setDeletingQuizId(null);
    }
  }

  async function handleSaveRoomRename(roomCode: string) {
    if (renamingBusy) return;
    setRenamingBusy(true);
    try {
      const res = await apiFetch<{ hostState: { roomName: string | null } }>(
        `/api/sessions/${encodeURIComponent(roomCode)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ roomName: renameDraft.trim() || null }),
        }
      );
      setQuizzes((prev) =>
        prev.map((q) => ({
          ...q,
          sessions: q.sessions.map((s) =>
            s.room_code === roomCode
              ? { ...s, room_name: res.hostState.roomName }
              : s
          ),
        }))
      );
      setRenamingRoomCode(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rename room');
    } finally {
      setRenamingBusy(false);
    }
  }

  async function handleConfirmDeleteRoom() {
    if (!confirmDeleteRoom || deletingRoomBusy) return;
    const roomCode = confirmDeleteRoom.room_code;
    setDeletingRoomBusy(true);
    try {
      await apiFetch(`/api/sessions/${encodeURIComponent(roomCode)}`, {
        method: 'DELETE',
      });
      setQuizzes((prev) =>
        prev.map((q) => ({
          ...q,
          sessions: q.sessions.filter((s) => s.room_code !== roomCode),
        }))
      );
      setConfirmDeleteRoom(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete room');
    } finally {
      setDeletingRoomBusy(false);
    }
  }

  return (
    <div className="bg-canvas">
      <Navbar
        logoHref="/dashboard"
        teacherName={teacher?.name}
        onLogout={handleLogout}
      />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-col gap-4 border-b border-hairline pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              Quiz Workspace
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              Create quizzes, launch named live rooms anytime, and export session rankings.
            </p>
          </div>
          <Link
            href="/quiz/create"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-control bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover"
          >
            <Plus className="h-4 w-4" />
            <span>Create Quiz</span>
          </Link>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-6 rounded-control border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-52 animate-pulse rounded-card border border-hairline bg-surface p-6"
              />
            ))}
          </div>
        ) : quizzes.length === 0 ? (
          <div className="mt-10 rounded-card border border-dashed border-slate-300 bg-surface p-10 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-tint text-brand">
              <BookOpen className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-ink">No quizzes yet</h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-secondary">
              Create your first classroom quiz manually or draft one from your lecture notes in seconds.
            </p>
            <Link
              href="/quiz/create"
              className="mt-6 inline-flex h-11 items-center gap-2 rounded-control bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover"
            >
              <Plus className="h-4 w-4" />
              <span>Create Your First Quiz</span>
            </Link>
          </div>
        ) : (
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {quizzes.map((quiz) => {
              const sessionCount = quiz.sessions.length;
              const liveCount = quiz.sessions.filter((s) => s.status !== 'finished').length;
              return (
                <article
                  key={quiz.id}
                  className="flex flex-col justify-between rounded-card border border-hairline bg-surface p-5 shadow-sm transition-colors hover:border-slate-300"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="line-clamp-2 text-lg font-semibold leading-snug text-ink">
                        {quiz.title}
                      </h2>
                      <span className="shrink-0 rounded-md bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold text-ink-secondary tabular-nums">
                        {quiz.question_count} Qs
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-muted">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {formatTimeLimitLabel(quiz.total_time_minutes)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        {new Date(quiz.created_at).toLocaleDateString()}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5" />
                        {sessionCount === 0
                          ? 'No rooms yet'
                          : `${sessionCount} ${sessionCount === 1 ? 'room' : 'rooms'}`}
                        {liveCount > 0 && (
                          <span className="ml-1 rounded-full bg-brand-tint px-1.5 py-0.5 text-[10px] font-bold text-brand">
                            {liveCount} open
                          </span>
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="mt-6 space-y-2.5 border-t border-hairline pt-4">
                    <button
                      type="button"
                      onClick={() => openLaunchModal(quiz)}
                      className="flex h-10 w-full items-center justify-center gap-2 rounded-control bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-hover"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      <span>Host Live</span>
                    </button>

                    <div className="grid grid-cols-3 gap-2">
                      <Link
                        href={`/quiz/${quiz.id}/edit`}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-control border border-hairline bg-surface px-2.5 text-xs font-semibold text-ink-secondary transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-ink"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </Link>

                      <button
                        type="button"
                        onClick={() => {
                          setRenamingRoomCode(null);
                          setSessionsModalQuizId(quiz.id);
                        }}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-control border border-hairline bg-surface px-2.5 text-xs font-semibold text-ink-secondary transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-ink"
                      >
                        <History className="h-3.5 w-3.5" />
                        <span>Sessions</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmDeleteQuiz(quiz)}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-control border border-hairline bg-surface px-2.5 text-xs font-semibold text-red-600 transition-colors hover:border-red-200 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Host Live Launch Modal (with optional Room Name) */}
      {hostModalQuiz && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => !launchingQuiz && setHostModalQuiz(null)}
        >
          <div
            className="w-full max-w-md rounded-card border border-hairline bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-hairline pb-4">
              <div>
                <h3 className="text-lg font-bold text-ink">Launch Live Room</h3>
                <p className="mt-0.5 text-sm text-ink-secondary">{hostModalQuiz.title}</p>
              </div>
              <button
                type="button"
                disabled={launchingQuiz}
                onClick={() => setHostModalQuiz(null)}
                className="rounded-control p-1 text-ink-muted hover:bg-slate-100 hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleLaunchLive} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="optional-room-name"
                  className="mb-1.5 block text-sm font-semibold text-ink"
                >
                  Room Name <span className="font-normal text-ink-muted">(Optional, faculty-only)</span>
                </label>
                <input
                  id="optional-room-name"
                  type="text"
                  maxLength={120}
                  autoFocus
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder="e.g. CS201 Section A — Monday 9 AM"
                  className="h-11 w-full rounded-control border border-hairline bg-canvas px-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand/20"
                />
                <p className="mt-1.5 text-xs text-ink-muted">
                  Leave blank to label automatically by room code. Only visible in your workspace and exports.
                </p>
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={launchingQuiz}
                  onClick={() => setHostModalQuiz(null)}
                  className="h-10 rounded-control border border-hairline bg-surface px-4 text-sm font-semibold text-ink-secondary hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={launchingQuiz}
                  className="inline-flex h-10 items-center gap-2 rounded-control bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>{launchingQuiz ? 'Creating Room...' : 'Create & Open Projector'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quiz Sessions History Modal */}
      {sessionsModalQuiz && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setSessionsModalQuizId(null)}
        >
          <div
            className="w-full max-w-2xl rounded-card border border-hairline bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
              <div>
                <h3 className="text-lg font-bold text-ink">Quiz Sessions &amp; Rooms</h3>
                <p className="mt-0.5 text-sm text-ink-secondary">{sessionsModalQuiz.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setSessionsModalQuizId(null)}
                className="rounded-control p-1.5 text-ink-muted hover:bg-slate-100 hover:text-ink"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {sessionsModalQuiz.sessions.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm font-medium text-ink-secondary">
                  No rooms have been hosted for this quiz yet.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const target = sessionsModalQuiz;
                    setSessionsModalQuizId(null);
                    openLaunchModal(target);
                  }}
                  className="mt-4 inline-flex h-10 items-center gap-2 rounded-control bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Host First Live Room</span>
                </button>
              </div>
            ) : (
              <>
                <div className="mt-4 max-h-96 space-y-2.5 overflow-y-auto pr-1">
                  {sessionsModalQuiz.sessions.map((sess) => {
                    const badgeStyle =
                      sess.status === 'finished'
                        ? 'bg-slate-200/80 text-ink-secondary'
                        : sess.status === 'active'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-brand-tint text-brand';
                    const statusText =
                      sess.status === 'finished'
                        ? 'Finished'
                        : sess.status === 'active'
                        ? 'Live'
                        : 'Waiting';
                    const isRenaming = renamingRoomCode === sess.room_code;
                    const displayLabel = sess.room_name || `Room #${sess.room_code}`;

                    return (
                      <div
                        key={sess.id}
                        className="flex flex-col gap-3 rounded-control border border-hairline bg-canvas p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          {isRenaming ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                maxLength={120}
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                placeholder={`Room #${sess.room_code}`}
                                className="h-8 w-full max-w-xs rounded border border-brand bg-surface px-2.5 text-sm text-ink focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={renamingBusy}
                                onClick={() => handleSaveRoomRename(sess.room_code)}
                                className="inline-flex h-8 items-center rounded bg-brand px-2.5 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingRoomCode(null)}
                                className="inline-flex h-8 items-center rounded border border-hairline bg-surface px-2 text-xs text-ink-secondary hover:bg-slate-50"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-bold text-ink">
                                {displayLabel}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingRoomCode(sess.room_code);
                                  setRenameDraft(sess.room_name || '');
                                }}
                                title="Rename room"
                                className="rounded p-1 text-ink-muted hover:bg-slate-200 hover:text-ink"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <span className="rounded bg-slate-200/80 px-2 py-0.5 font-mono text-xs font-bold text-ink">
                                {sess.room_code}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${badgeStyle}`}
                              >
                                {statusText}
                              </span>
                              <span className="text-xs text-ink-muted">
                                {formatTimeLimitLabel(sess.total_time_minutes)}
                              </span>
                            </div>
                          )}

                          <p className="mt-1 text-xs text-ink-muted">
                            {new Date(sess.created_at).toLocaleString()} · {sess.participant_count}{' '}
                            joined · {sess.submitted_count} submitted
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/host/${sess.room_code}`}
                            className="inline-flex h-8 items-center gap-1 rounded-control border border-brand bg-surface px-2.5 text-xs font-semibold text-brand hover:bg-brand-tint"
                          >
                            <span>Host View</span>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                          <Link
                            href={`/results/${sess.id}`}
                            className="inline-flex h-8 items-center gap-1 rounded-control bg-brand px-2.5 text-xs font-semibold text-white hover:bg-brand-hover"
                          >
                            <BarChart3 className="h-3.5 w-3.5" />
                            <span>Results</span>
                          </Link>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRoom(sess)}
                            title="Delete room"
                            className="inline-flex h-8 items-center gap-1 rounded-control border border-red-200 bg-surface px-2.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-hairline pt-4">
                  <span className="text-xs text-ink-muted">
                    Hosting again creates a new room with an independent snapshot.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const target = sessionsModalQuiz;
                      setSessionsModalQuizId(null);
                      openLaunchModal(target);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-control bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-hover"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Room</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Delete Room Confirmation Modal */}
      {confirmDeleteRoom && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => !deletingRoomBusy && setConfirmDeleteRoom(null)}
        >
          <div
            className="w-full max-w-md rounded-card border border-hairline bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-ink">Delete room?</h3>
                <p className="mt-1 text-sm text-ink-secondary">
                  This will permanently delete{' '}
                  <span className="font-semibold text-ink">
                    {confirmDeleteRoom.room_name || `Room #${confirmDeleteRoom.room_code}`}
                  </span>{' '}
                  (<span className="font-mono">{confirmDeleteRoom.room_code}</span>) and all participant responses.
                </p>
                {(confirmDeleteRoom.status === 'waiting' ||
                  confirmDeleteRoom.status === 'active') && (
                  <div className="mt-3 rounded-control border border-amber-300 bg-amberRank-tint px-3 py-2 text-xs font-semibold text-amber-900">
                    Warning: This room is currently {confirmDeleteRoom.status}. Any connected students will be disconnected immediately.
                  </div>
                )}
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={deletingRoomBusy}
                onClick={() => setConfirmDeleteRoom(null)}
                className="h-10 rounded-control border border-hairline bg-surface px-4 text-sm font-semibold text-ink-secondary hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingRoomBusy}
                onClick={handleConfirmDeleteRoom}
                className="h-10 rounded-control bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deletingRoomBusy ? 'Deleting...' : 'Delete Room'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Quiz Confirmation Modal */}
      {confirmDeleteQuiz && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setConfirmDeleteQuiz(null)}
        >
          <div
            className="w-full max-w-md rounded-card border border-hairline bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-ink">Delete quiz?</h3>
            <p className="mt-2 text-sm text-ink-secondary">
              Are you sure you want to delete{' '}
              <span className="font-semibold text-ink">{confirmDeleteQuiz.title}</span>? This will also remove its past session records.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDeleteQuiz(null)}
                className="h-10 rounded-control border border-hairline bg-surface px-4 text-sm font-semibold text-ink-secondary hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingQuizId === confirmDeleteQuiz.id}
                onClick={handleConfirmDeleteQuiz}
                className="h-10 rounded-control bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deletingQuizId === confirmDeleteQuiz.id ? 'Deleting...' : 'Delete Quiz'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
