'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Socket } from 'socket.io-client';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Send,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import { CountdownBar } from '@/components/CountdownBar';
import { apiFetch, ApiError } from '@/lib/api';
import { formatDurationMs, formatTimeLimitLabel } from '@/lib/format';
import { createSnapSocket } from '@/lib/socket';
import {
  clearRoomCache,
  getCachedItem,
  getRoomAnswersKey,
  getRoomResultKey,
  getRoomTokenKey,
  removeCachedItem,
  setCachedItem,
  sweepExpiredStorage,
  TTL_COMPLETED_MS,
  TTL_IN_PROGRESS_MS,
} from '@/lib/storage';
import {
  AnswerKeyEntry,
  RoomPublicState,
  StudentPersonalState,
} from '@/lib/types';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export default function StudentPlayPage() {
  const params = useParams();
  const roomCode = String(params?.roomCode || '').trim().toUpperCase();
  const tokenStorageKey = getRoomTokenKey(roomCode);
  const answersStorageKey = getRoomAnswersKey(roomCode);
  const resultStorageKey = getRoomResultKey(roomCode);

  const [loading, setLoading] = useState(true);
  const [roomDeleted, setRoomDeleted] = useState(false);
  const [fatalError, setFatalError] = useState('');
  const [roomState, setRoomState] = useState<RoomPublicState | null>(null);
  const [personalState, setPersonalState] = useState<StudentPersonalState | null>(null);
  const [answerKey, setAnswerKey] = useState<AnswerKeyEntry[]>([]);
  const [sessionToken, setSessionToken] = useState<string>('');

  // Join form
  const [studentName, setStudentName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState('');

  // Self-paced navigation & draft answers
  const [currentIdx, setCurrentIdx] = useState(0);
  const [draftAnswers, setDraftAnswers] = useState<Record<number, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);

  // Results view toggles
  const [showAllRankings, setShowAllRankings] = useState(false);
  const [showAnswerReview, setShowAnswerReview] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const draftAnswersRef = useRef<Record<number, number>>({});

  useEffect(() => {
    draftAnswersRef.current = draftAnswers;
  }, [draftAnswers]);

  // Sweep expired localStorage keys and restore saved draft answers on mount
  useEffect(() => {
    if (!roomCode) return;
    sweepExpiredStorage();
    const savedDrafts = getCachedItem<Record<number, number>>(answersStorageKey);
    if (savedDrafts && typeof savedDrafts === 'object') {
      setDraftAnswers(savedDrafts);
    }
  }, [roomCode, answersStorageKey]);

  const persistCompletedCache = useCallback(
    (
      nextRoomState: RoomPublicState,
      nextPersonal: StudentPersonalState,
      nextAnswerKey: AnswerKeyEntry[]
    ) => {
      if (!roomCode) return;
      if (nextPersonal.status === 'submitted' || nextRoomState.status === 'finished') {
        setCachedItem(
          resultStorageKey,
          {
            roomState: nextRoomState,
            personalState: nextPersonal,
            answerKey: nextAnswerKey,
          },
          TTL_COMPLETED_MS
        );
        if (sessionToken) {
          setCachedItem(tokenStorageKey, sessionToken, TTL_COMPLETED_MS);
        }
      }
    },
    [roomCode, resultStorageKey, tokenStorageKey, sessionToken]
  );

  const bootstrapRoom = useCallback(async () => {
    if (!roomCode) {
      setFatalError('Invalid room code.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setFatalError('');
    setRoomDeleted(false);

    try {
      const savedToken = getCachedItem<string>(tokenStorageKey);

      if (savedToken) {
        try {
          const rejoined = await apiFetch<{
            roomState: RoomPublicState;
            personalState: StudentPersonalState;
            answerKey: AnswerKeyEntry[];
          }>(`/api/sessions/${encodeURIComponent(roomCode)}/rejoin`, {
            method: 'POST',
            body: JSON.stringify({ sessionToken: savedToken }),
          });
          setSessionToken(savedToken);
          setRoomState(rejoined.roomState);
          setPersonalState(rejoined.personalState);
          setAnswerKey(rejoined.answerKey || []);
          if (rejoined.personalState.status === 'submitted') {
            setDraftAnswers(rejoined.personalState.myAnswers || {});
            setCachedItem(tokenStorageKey, savedToken, TTL_COMPLETED_MS);
            setCachedItem(
              resultStorageKey,
              {
                roomState: rejoined.roomState,
                personalState: rejoined.personalState,
                answerKey: rejoined.answerKey || [],
              },
              TTL_COMPLETED_MS
            );
          }
          setLoading(false);
          return;
        } catch (rejoinErr) {
          if (rejoinErr instanceof ApiError && rejoinErr.status === 404) {
            removeCachedItem(tokenStorageKey);
          }
        }
      }

      const pub = await apiFetch<{ roomState: RoomPublicState }>(
        `/api/sessions/${encodeURIComponent(roomCode)}/public`
      );
      setRoomState(pub.roomState);
      if (pub.roomState.answerKey?.length) {
        setAnswerKey(pub.roomState.answerKey);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        clearRoomCache(roomCode);
        setRoomDeleted(true);
      } else if (err instanceof ApiError) {
        setFatalError(err.message);
      } else {
        // Fallback to completed cache only if offline/unreachable (24h TTL)
        const cached = getCachedItem<{
          roomState: RoomPublicState;
          personalState: StudentPersonalState;
          answerKey: AnswerKeyEntry[];
        }>(resultStorageKey);
        if (cached) {
          setRoomState(cached.roomState);
          setPersonalState(cached.personalState);
          setAnswerKey(cached.answerKey || []);
        } else {
          setFatalError('Unable to load classroom session.');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [roomCode, tokenStorageKey, resultStorageKey]);

  useEffect(() => {
    bootstrapRoom();
  }, [bootstrapRoom]);

  useEffect(() => {
    if (!roomCode || !sessionToken || roomDeleted) return;

    const socket = createSnapSocket();
    socketRef.current = socket;

    const joinStudentRoom = () => {
      socket.emit(
        'room:join_student',
        { roomCode, sessionToken },
        (ack: {
          ok?: boolean;
          roomState?: RoomPublicState;
          personalState?: StudentPersonalState;
          answerKey?: AnswerKeyEntry[];
        }) => {
          if (ack?.ok) {
            if (ack.roomState) setRoomState(ack.roomState);
            if (ack.personalState) setPersonalState(ack.personalState);
            if (ack.answerKey?.length) setAnswerKey(ack.answerKey);
          }
        }
      );
    };

    socket.on('connect', joinStudentRoom);

    socket.on('room:state', (nextRoomState: RoomPublicState) => {
      setRoomState(nextRoomState);
      if (nextRoomState.answerKey?.length) {
        setAnswerKey(nextRoomState.answerKey);
      }
    });

    socket.on(
      'student:personal',
      (payload: { personalState: StudentPersonalState; answerKey?: AnswerKeyEntry[] }) => {
        if (payload?.personalState) {
          setPersonalState(payload.personalState);
        }
        if (payload?.answerKey?.length) {
          setAnswerKey(payload.answerKey);
        }
      }
    );

    socket.on('session:deleted', () => {
      clearRoomCache(roomCode);
      setSessionToken('');
      setPersonalState(null);
      setRoomState(null);
      setRoomDeleted(true);
      socket.disconnect();
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [roomCode, sessionToken, roomDeleted]);

  useEffect(() => {
    if (roomState && personalState) {
      persistCompletedCache(roomState, personalState, answerKey);
    }
  }, [roomState, personalState, answerKey, persistCompletedCache]);

  async function handleJoinSubmit(e: React.FormEvent) {
    e.preventDefault();
    setJoinError('');
    setJoining(true);

    try {
      const res = await apiFetch<{
        sessionToken: string;
        roomState: RoomPublicState;
        personalState: StudentPersonalState;
        answerKey: AnswerKeyEntry[];
      }>(`/api/sessions/${encodeURIComponent(roomCode)}/join`, {
        method: 'POST',
        body: JSON.stringify({
          studentName: studentName.trim(),
          rollNumber: rollNumber.trim(),
        }),
      });

      setCachedItem(tokenStorageKey, res.sessionToken, TTL_IN_PROGRESS_MS);
      setSessionToken(res.sessionToken);
      setRoomState(res.roomState);
      setPersonalState(res.personalState);
      setAnswerKey(res.answerKey || []);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        clearRoomCache(roomCode);
        setRoomDeleted(true);
      } else if (err instanceof ApiError) {
        setJoinError(err.message);
      } else {
        setJoinError('Could not join room. Please check your connection.');
      }
    } finally {
      setJoining(false);
    }
  }

  function handleSelectOption(questionId: number, optionIndex: number) {
    setDraftAnswers((prev) => {
      const next = { ...prev, [questionId]: optionIndex };
      setCachedItem(answersStorageKey, next, TTL_IN_PROGRESS_MS);
      return next;
    });
  }

  const submitAllAnswers = useCallback(async () => {
    if (!sessionToken || submitting) return;
    if (personalState?.status === 'submitted') return;

    setSubmitting(true);
    setSubmitError('');
    setConfirmSubmitOpen(false);

    const payloadAnswers: Record<string, number> = {};
    for (const [qId, opt] of Object.entries(draftAnswersRef.current)) {
      payloadAnswers[String(qId)] = Number(opt);
    }

    try {
      const socket = socketRef.current;
      let res: {
        personalState: StudentPersonalState;
        answerKey: AnswerKeyEntry[];
        roomState: RoomPublicState;
      };

      if (socket && socket.connected) {
        res = await new Promise((resolve, reject) => {
          socket.emit(
            'student:submit_quiz',
            {
              roomCode,
              sessionToken,
              answers: payloadAnswers,
            },
            (ack: {
              ok?: boolean;
              personalState?: StudentPersonalState;
              answerKey?: AnswerKeyEntry[];
              roomState?: RoomPublicState;
              error?: string;
            }) => {
              if (ack?.ok && ack.personalState && ack.roomState) {
                resolve({
                  personalState: ack.personalState,
                  answerKey: ack.answerKey || [],
                  roomState: ack.roomState,
                });
              } else {
                reject(new Error(ack?.error || 'Could not submit quiz'));
              }
            }
          );
        });
      } else {
        res = await apiFetch(`/api/sessions/${encodeURIComponent(roomCode)}/submit`, {
          method: 'POST',
          body: JSON.stringify({
            sessionToken,
            answers: payloadAnswers,
          }),
        });
      }

      setPersonalState(res.personalState);
      setRoomState(res.roomState);
      setAnswerKey(res.answerKey || []);
      removeCachedItem(answersStorageKey);
      setCachedItem(tokenStorageKey, sessionToken, TTL_COMPLETED_MS);
      setCachedItem(
        resultStorageKey,
        {
          roomState: res.roomState,
          personalState: res.personalState,
          answerKey: res.answerKey || [],
        },
        TTL_COMPLETED_MS
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        clearRoomCache(roomCode);
        setRoomDeleted(true);
      } else {
        setSubmitError(err instanceof Error ? err.message : 'Failed to submit quiz');
      }
    } finally {
      setSubmitting(false);
    }
  }, [
    roomCode,
    sessionToken,
    submitting,
    personalState?.status,
    answersStorageKey,
    tokenStorageKey,
    resultStorageKey,
  ]);

  const questions = roomState?.questions || [];
  const totalQuestions = roomState?.totalQuestions || questions.length;
  const answeredCount = questions.filter((q) => draftAnswers[q.id] !== undefined).length;
  const activeQuestion = questions[currentIdx] || questions[0] || null;

  const isSubmittedOrFinished =
    personalState?.status === 'submitted' || roomState?.status === 'finished';

  const displayedRankings = showAllRankings
    ? roomState?.rankings || []
    : roomState?.top5 || [];

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      {/* Minimal Student Top Bar */}
      <header className="border-b border-hairline bg-surface">
        <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2">
            <img
              src="/logo.png"
              alt="SnapClass logo"
              className="h-8 w-8 rounded-control object-contain"
            />
            <span className="text-base font-bold tracking-tight text-ink">
              Snap<span className="text-brand">Class</span>
            </span>
          </Link>

          <div className="flex items-center gap-2">
            <span className="rounded-control border border-hairline bg-canvas px-2.5 py-1 font-mono text-xs font-bold text-ink">
              {roomCode}
            </span>
            {personalState && !roomDeleted && (
              <span className="rounded-control bg-brand-tint px-2.5 py-1 text-xs font-semibold text-brand">
                {personalState.rollNumber}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-6">
        {loading ? (
          <div className="rounded-card border border-hairline bg-surface p-8 text-center text-sm text-ink-muted shadow-sm">
            Connecting to room {roomCode}...
          </div>
        ) : roomDeleted ? (
          <div className="mx-auto w-full max-w-md rounded-card border border-hairline bg-surface p-8 text-center shadow-sm">
            <h1 className="text-xl font-bold text-ink">Room Closed</h1>
            <p className="mt-2.5 text-sm leading-relaxed text-ink-secondary">
              This quiz room has been closed and deleted by the host.
            </p>
            <Link
              href="/"
              className="mt-6 inline-flex h-11 items-center justify-center rounded-control bg-brand px-6 text-sm font-semibold text-white transition-colors hover:bg-brand-hover"
            >
              Return to Home
            </Link>
          </div>
        ) : fatalError ? (
          <div className="rounded-card border border-hairline bg-surface p-6 text-center shadow-sm">
            <h1 className="text-lg font-bold text-ink">Room Unavailable</h1>
            <p className="mt-2 text-sm text-red-700">{fatalError}</p>
            <Link
              href="/"
              className="mt-5 inline-flex h-11 items-center justify-center rounded-control bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-hover"
            >
              Return to Home
            </Link>
          </div>
        ) : !sessionToken || !personalState ? (
          roomState?.status === 'finished' ? (
            <div className="space-y-4">
              <div className="rounded-card border border-hairline bg-surface p-6 text-center shadow-sm">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amberRank-tint text-amberRank">
                  <Trophy className="h-6 w-6" />
                </div>
                <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Session Complete
                </p>
                <h1 className="mt-1 text-2xl font-bold text-ink">{roomState.quizTitle}</h1>
                <p className="mt-1 text-sm text-ink-secondary">
                  {roomState.submittedCount} of {roomState.participantCount} students submitted
                </p>
              </div>

              <section className="rounded-card border border-hairline bg-surface p-5 shadow-sm">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-ink-secondary">
                    {showAllRankings ? 'All Rankings' : 'Top 5 Leaderboard'}
                  </h2>
                  {roomState.rankings.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setShowAllRankings((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
                    >
                      <span>
                        {showAllRankings
                          ? 'Show Top 5'
                          : `Show All Rankings (${roomState.rankings.length})`}
                      </span>
                      {showAllRankings ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {roomState.rankings.length === 0 ? (
                  <p className="py-6 text-center text-sm text-ink-muted">
                    No submissions were recorded in this session.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {displayedRankings.map((entry) => (
                      <div
                        key={entry.participant_id}
                        className={`flex items-center justify-between rounded-control border px-3.5 py-2.5 text-sm ${
                          entry.rank === 1
                            ? 'border-amber-300 bg-amberRank-tint'
                            : 'border-hairline bg-canvas'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={`flex h-7 min-w-[28px] items-center justify-center rounded font-mono text-xs font-bold ${
                              entry.rank === 1
                                ? 'bg-amberRank text-white'
                                : 'bg-surface text-ink'
                            }`}
                          >
                            #{entry.rank}
                          </span>
                          <div>
                            <p className="font-semibold text-ink">{entry.student_name}</p>
                            <p className="font-mono text-xs text-ink-secondary">
                              {entry.roll_number}
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="font-mono font-bold text-ink tabular-nums">
                            {entry.correct_count}/{entry.total_questions}
                          </p>
                          <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                            {formatDurationMs(entry.completion_time_ms)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-md rounded-card border border-hairline bg-surface p-6 shadow-sm">
              <div className="mb-5">
                <span className="inline-flex items-center rounded-full bg-brand-tint px-2.5 py-1 text-xs font-semibold text-brand">
                  {roomState?.quizTitle}
                </span>
                <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink">
                  Enter your details
                </h1>
                <p className="mt-1 text-sm text-ink-secondary">
                  {roomState?.totalQuestions} questions ·{' '}
                  {formatTimeLimitLabel(roomState?.totalTimeMinutes)}. No sign-up required.
                </p>
              </div>

              <form onSubmit={handleJoinSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="student-name"
                    className="mb-1.5 block text-sm font-semibold text-ink"
                  >
                    Full Name
                  </label>
                  <input
                    id="student-name"
                    type="text"
                    required
                    autoComplete="name"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="e.g. Aarav Mehta"
                    className="h-12 w-full rounded-control border border-hairline bg-canvas px-3.5 text-base text-ink placeholder:text-ink-muted focus:border-brand focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="roll-number"
                    className="mb-1.5 block text-sm font-semibold text-ink"
                  >
                    Roll Number / Student ID
                  </label>
                  <input
                    id="roll-number"
                    type="text"
                    required
                    autoCapitalize="characters"
                    value={rollNumber}
                    onChange={(e) => setRollNumber(e.target.value)}
                    placeholder="e.g. CS2026-042"
                    className="h-12 w-full rounded-control border border-hairline bg-canvas px-3.5 font-mono text-base uppercase text-ink placeholder:font-sans placeholder:normal-case placeholder:text-ink-muted focus:border-brand focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand/20"
                  />
                </div>

                {joinError && (
                  <div
                    role="alert"
                    className="rounded-control border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
                  >
                    {joinError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={joining}
                  className="h-12 w-full rounded-control bg-brand px-4 text-base font-semibold text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
                >
                  {joining ? 'Joining Room...' : 'Join Quiz Session'}
                </button>
              </form>
            </div>
          )
        ) : roomState?.status === 'waiting' ? (
          <div className="mx-auto w-full max-w-md rounded-card border border-hairline bg-surface p-6 text-center shadow-sm">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-tint text-brand">
              <Clock className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-xl font-bold text-ink">You&apos;re in!</h1>
            <p className="mt-1 text-sm text-ink-secondary">{roomState.quizTitle}</p>

            <div className="mt-5 rounded-control border border-hairline bg-canvas p-4">
              <p className="text-sm font-bold text-ink">{personalState.studentName}</p>
              <p className="mt-0.5 font-mono text-xs text-ink-secondary">
                {personalState.rollNumber}
              </p>
            </div>

            <div className="mt-4 flex items-center justify-center gap-4 text-xs font-semibold text-ink-secondary">
              <span>{roomState.totalQuestions} questions</span>
              <span>·</span>
              <span>{formatTimeLimitLabel(roomState.totalTimeMinutes)}</span>
            </div>

            <div className="mt-4 flex items-center justify-center gap-2 text-sm font-medium text-ink-secondary">
              <Users className="h-4 w-4 text-brand-cyan" />
              <span>
                {roomState.participantCount}{' '}
                {roomState.participantCount === 1 ? 'student' : 'students'} in lobby
              </span>
            </div>

            <p className="mt-4 text-xs text-ink-muted">
              Keep this tab open — the quiz will unlock automatically when your lecturer clicks Start Quiz.
            </p>
          </div>
        ) : !isSubmittedOrFinished && activeQuestion ? (
          <div className="space-y-4">
            <div className="rounded-card border border-hairline bg-surface p-4 shadow-sm sm:p-5">
              <CountdownBar
                startedAtMs={roomState?.startedAtMs ?? null}
                endsAtMs={roomState?.endsAtMs ?? null}
                serverNowMs={roomState?.serverNowMs ?? Date.now()}
                totalTimeMinutes={roomState?.totalTimeMinutes ?? null}
                isActive={roomState?.status === 'active'}
                onExpire={() => {
                  submitAllAnswers();
                }}
              />

              <div className="mt-4 flex items-center justify-between gap-2 text-xs text-ink-secondary">
                <span className="font-semibold">
                  Answered {answeredCount} of {totalQuestions}
                </span>
                <span className="font-mono">
                  Question {currentIdx + 1} / {totalQuestions}
                </span>
              </div>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {questions.map((q, idx) => {
                  const isCurrent = idx === currentIdx;
                  const isAnswered = draftAnswers[q.id] !== undefined;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentIdx(idx)}
                      aria-label={`Go to question ${idx + 1}`}
                      className={`flex h-9 min-w-[36px] items-center justify-center rounded-control border px-2 font-mono text-xs font-bold transition-colors ${
                        isCurrent
                          ? 'border-brand bg-brand text-white'
                          : isAnswered
                          ? 'border-brand/50 bg-brand-tint text-brand'
                          : 'border-hairline bg-canvas text-ink-secondary hover:border-slate-300'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-card border border-hairline bg-surface p-5 shadow-sm sm:p-6">
              <span className="inline-block rounded-control bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-ink">
                Question {currentIdx + 1}
              </span>
              <h1 className="mt-3 text-lg font-bold leading-snug text-ink sm:text-xl">
                {activeQuestion.question_text}
              </h1>

              <div className="mt-5 grid gap-3">
                {activeQuestion.options.map((opt, optIdx) => {
                  const isSelected = draftAnswers[activeQuestion.id] === optIdx;
                  return (
                    <button
                      key={optIdx}
                      type="button"
                      onClick={() => handleSelectOption(activeQuestion.id, optIdx)}
                      className={`flex min-h-[58px] w-full items-center gap-3.5 rounded-card border p-4 text-left transition-colors ${
                        isSelected
                          ? 'border-brand bg-brand-tint ring-2 ring-brand/20'
                          : 'border-hairline bg-surface hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-control font-mono text-sm font-bold ${
                          isSelected
                            ? 'bg-brand text-white'
                            : 'border border-hairline bg-canvas text-ink'
                        }`}
                      >
                        {OPTION_LETTERS[optIdx]}
                      </span>
                      <span className="text-base font-semibold leading-snug text-ink">
                        {opt}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {submitError && (
              <div
                role="alert"
                className="rounded-control border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
              >
                {submitError}
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="inline-flex h-11 items-center gap-1.5 rounded-control border border-hairline bg-surface px-4 text-sm font-semibold text-ink hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Previous</span>
              </button>

              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex h-11 items-center gap-1.5 rounded-control border border-hairline bg-surface px-5 text-sm font-semibold text-ink hover:bg-slate-50"
                >
                  <span>Next</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <div className="w-2" />
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  if (answeredCount < totalQuestions) {
                    setConfirmSubmitOpen(true);
                  } else {
                    submitAllAnswers();
                  }
                }}
                className="inline-flex h-11 items-center gap-2 rounded-control bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                <span>{submitting ? 'Submitting...' : 'Submit Quiz'}</span>
              </button>
            </div>
          </div>
        ) : (
          (() => {
            const submitted = personalState.status === 'submitted';
            const accuracy =
              personalState.totalQuestions > 0
                ? Math.round((personalState.correctCount / personalState.totalQuestions) * 100)
                : 0;
            const keyMap = new Map(answerKey.map((k) => [k.id, k]));

            return (
              <div className="space-y-4">
                <section className="rounded-card border border-hairline bg-surface p-6 text-center shadow-sm">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amberRank-tint text-amberRank">
                    <Trophy className="h-7 w-7" />
                  </div>
                  <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    {roomState?.status === 'finished'
                      ? `Final Results · ${roomState.quizTitle}`
                      : `Submitted · ${roomState?.quizTitle}`}
                  </p>
                  <h1 className="mt-1 text-2xl font-bold text-ink">
                    {personalState.studentName}
                  </h1>
                  <p className="font-mono text-xs text-ink-secondary">
                    {personalState.rollNumber}
                  </p>

                  {submitted ? (
                    <div className="mt-6 grid grid-cols-3 gap-2.5">
                      <div className="rounded-control border border-amber-200 bg-amberRank-tint p-3">
                        <p className="text-[11px] font-semibold uppercase text-amber-800">
                          Rank
                        </p>
                        <p className="mt-1 font-mono text-2xl font-extrabold text-ink tabular-nums">
                          #{personalState.rank ?? '-'}
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          of {personalState.totalSubmitted} submitted
                        </p>
                      </div>

                      <div className="rounded-control border border-hairline bg-canvas p-3">
                        <p className="text-[11px] font-semibold uppercase text-ink-muted">
                          Score
                        </p>
                        <p className="mt-1 font-mono text-2xl font-extrabold text-brand tabular-nums">
                          {personalState.correctCount}/{personalState.totalQuestions}
                        </p>
                        <p className="text-[11px] text-ink-muted">{accuracy}% correct</p>
                      </div>

                      <div className="rounded-control border border-hairline bg-canvas p-3">
                        <p className="text-[11px] font-semibold uppercase text-ink-muted">
                          Time
                        </p>
                        <p className="mt-1 font-mono text-xl font-extrabold text-ink tabular-nums">
                          {formatDurationMs(personalState.completionTimeMs)}
                        </p>
                        <p className="text-[11px] text-ink-muted">completion</p>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-5 rounded-control border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700">
                      This session has closed before your answers were submitted.
                    </div>
                  )}

                  {roomState?.status === 'active' && (
                    <p className="mt-4 text-xs text-ink-muted">
                      Live standings update automatically as your classmates submit ({roomState.submittedCount}/{roomState.participantCount} submitted).
                    </p>
                  )}
                </section>

                {roomState && (
                  <section className="rounded-card border border-hairline bg-surface p-5 shadow-sm">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-bold uppercase tracking-wider text-ink-secondary">
                        {showAllRankings
                          ? `All Rankings (${roomState.rankings.length})`
                          : 'Top 5 Live Leaderboard'}
                      </h2>

                      {roomState.rankings.length > 5 && (
                        <button
                          type="button"
                          onClick={() => setShowAllRankings((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-control border border-hairline bg-canvas px-3 py-1.5 text-xs font-semibold text-brand hover:bg-brand-tint"
                        >
                          <span>
                            {showAllRankings
                              ? 'Show Top 5'
                              : `Show All Rankings (${roomState.rankings.length})`}
                          </span>
                          {showAllRankings ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    {roomState.rankings.length === 0 ? (
                      <p className="py-6 text-center text-sm text-ink-muted">
                        Waiting for submissions...
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {displayedRankings.map((entry) => {
                          const isMe = entry.participant_id === personalState.participantId;
                          const isFirst = entry.rank === 1;
                          return (
                            <div
                              key={entry.participant_id}
                              className={`flex items-center justify-between rounded-control border px-3.5 py-2.5 text-sm ${
                                isMe
                                  ? 'border-brand bg-brand-tint'
                                  : isFirst
                                  ? 'border-amber-300 bg-amberRank-tint'
                                  : 'border-hairline bg-canvas'
                              }`}
                            >
                              <div className="flex items-center gap-2.5">
                                <span
                                  className={`flex h-7 min-w-[28px] items-center justify-center rounded font-mono text-xs font-bold ${
                                    isFirst
                                      ? 'bg-amberRank text-white'
                                      : isMe
                                      ? 'bg-brand text-white'
                                      : 'bg-surface text-ink'
                                  }`}
                                >
                                  #{entry.rank}
                                </span>
                                <div>
                                  <p className="font-semibold text-ink">
                                    {entry.student_name}
                                    {isMe && (
                                      <span className="ml-1.5 text-xs font-bold text-brand">
                                        (You)
                                      </span>
                                    )}
                                  </p>
                                  <p className="font-mono text-xs text-ink-secondary">
                                    {entry.roll_number}
                                  </p>
                                </div>
                              </div>

                              <div className="text-right">
                                <p className="font-mono font-bold text-ink tabular-nums">
                                  {entry.correct_count}/{entry.total_questions}
                                </p>
                                <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                                  {formatDurationMs(entry.completion_time_ms)}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                )}

                {questions.length > 0 && answerKey.length > 0 && (
                  <section className="rounded-card border border-hairline bg-surface p-5 shadow-sm">
                    <button
                      type="button"
                      onClick={() => setShowAnswerReview((v) => !v)}
                      className="flex w-full items-center justify-between text-left"
                    >
                      <span className="text-sm font-bold text-ink">
                        Review Your Answers ({questions.length} questions)
                      </span>
                      {showAnswerReview ? (
                        <ChevronUp className="h-4 w-4 text-ink-secondary" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-ink-secondary" />
                      )}
                    </button>

                    {showAnswerReview && (
                      <div className="mt-4 space-y-4 border-t border-hairline pt-4">
                        {questions.map((q, idx) => {
                          const keyEntry = keyMap.get(q.id);
                          const chosen = personalState.myAnswers?.[q.id];
                          const correctIdx = keyEntry?.correct_option_index;
                          const gotItRight =
                            chosen !== undefined && chosen === correctIdx;

                          return (
                            <div
                              key={q.id}
                              className="rounded-control border border-hairline bg-canvas p-4"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-sm font-bold text-ink">
                                  {idx + 1}. {q.question_text}
                                </p>
                                {gotItRight ? (
                                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                                ) : (
                                  <XCircle className="h-5 w-5 shrink-0 text-red-600" />
                                )}
                              </div>

                              <div className="mt-3 space-y-1.5 text-xs">
                                {q.options.map((opt, optIdx) => {
                                  const isCorrect = optIdx === correctIdx;
                                  const isChosen = optIdx === chosen;
                                  return (
                                    <div
                                      key={optIdx}
                                      className={`flex items-center justify-between rounded border px-3 py-2 ${
                                        isCorrect
                                          ? 'border-emerald-400 bg-emerald-50 font-semibold text-emerald-900'
                                          : isChosen
                                          ? 'border-red-300 bg-red-50 font-semibold text-red-900'
                                          : 'border-hairline bg-surface text-ink-secondary'
                                      }`}
                                    >
                                      <span>
                                        <span className="mr-2 font-mono font-bold">
                                          {OPTION_LETTERS[optIdx]}.
                                        </span>
                                        {opt}
                                      </span>
                                      {isCorrect && <span>Correct</span>}
                                      {!isCorrect && isChosen && <span>Your choice</span>}
                                    </div>
                                  );
                                })}
                              </div>

                              {keyEntry?.explanation && (
                                <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
                                  <span className="font-semibold text-ink">Explanation: </span>
                                  {keyEntry.explanation}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                )}

                <div className="pt-1 text-center">
                  <Link
                    href="/"
                    className="inline-flex h-10 items-center justify-center rounded-control border border-hairline bg-surface px-5 text-xs font-semibold text-ink-secondary hover:bg-slate-50 hover:text-ink"
                  >
                    Join Another Session
                  </Link>
                </div>
              </div>
            );
          })()
        )}
      </main>

      {confirmSubmitOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setConfirmSubmitOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-card border border-hairline bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-ink">Submit incomplete quiz?</h3>
            <p className="mt-2 text-sm text-ink-secondary">
              You have answered{' '}
              <span className="font-semibold text-ink">
                {answeredCount} of {totalQuestions}
              </span>{' '}
              questions. Unanswered questions earn 0 points.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="h-10 rounded-control border border-hairline bg-surface px-4 text-sm font-semibold text-ink-secondary hover:bg-slate-50"
              >
                Review Answers
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={submitAllAnswers}
                className="h-10 rounded-control bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
              >
                Submit Anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
