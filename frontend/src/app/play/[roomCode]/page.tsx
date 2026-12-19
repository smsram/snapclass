'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  ListChecks,
  Send,
  Shuffle,
  Trophy,
  Users,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { CountdownBar } from '@/components/CountdownBar';
import { apiFetch, ApiError } from '@/lib/api';
import { formatDurationMs, formatTimeLimitLabel } from '@/lib/format';
import { parseRulesLines } from '@/lib/rules';
import { createSnapSocket } from '@/lib/socket';
import {
  clearRoomCache,
  getCachedItem,
  getRoomActiveCacheKey,
  getRoomAnswersKey,
  getRoomPendingSubmitKey,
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
  ParticipantStatus,
  RoomPublicState,
  StudentPersonalState,
} from '@/lib/types';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

function isDoneStatus(status: ParticipantStatus | undefined): boolean {
  return status === 'submitted' || status === 'auto_submitted';
}

export default function StudentPlayPage() {
  const params = useParams();
  const roomCode = String(params?.roomCode || '').trim().toUpperCase();
  const tokenStorageKey = getRoomTokenKey(roomCode);
  const answersStorageKey = getRoomAnswersKey(roomCode);
  const resultStorageKey = getRoomResultKey(roomCode);
  const activeCacheKey = getRoomActiveCacheKey(roomCode);
  const pendingSubmitKey = getRoomPendingSubmitKey(roomCode);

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

  // Offline & sync state
  const [isOnline, setIsOnline] = useState(true);
  const [pendingSubmit, setPendingSubmit] = useState(false);

  // Results view toggles
  const [showAllRankings, setShowAllRankings] = useState(false);
  const [showAnswerReview, setShowAnswerReview] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const draftAnswersRef = useRef<Record<number, number>>({});
  const draftDirtyRef = useRef(false);
  const submittingRef = useRef(false);
  const personalStatusRef = useRef<ParticipantStatus | undefined>(undefined);
  const participantIdRef = useRef<number | null>(null);
  const jitterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finalizeFetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    draftAnswersRef.current = draftAnswers;
  }, [draftAnswers]);

  useEffect(() => {
    personalStatusRef.current = personalState?.status;
    participantIdRef.current = personalState?.participantId ?? null;
    if (isDoneStatus(personalState?.status) && submittingRef.current) {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [personalState?.status, personalState?.participantId]);

  // Monitor browser online/offline state
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOnline(navigator.onLine);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Sweep expired localStorage keys and restore saved draft answers & pendingSubmit on mount
  useEffect(() => {
    if (!roomCode) return;
    sweepExpiredStorage();
    const savedDrafts = getCachedItem<Record<number, number>>(answersStorageKey);
    if (savedDrafts && typeof savedDrafts === 'object') {
      setDraftAnswers(savedDrafts);
      draftAnswersRef.current = savedDrafts;
    }
    const savedPending = getCachedItem<boolean>(pendingSubmitKey);
    if (savedPending) {
      setPendingSubmit(true);
    }
  }, [roomCode, answersStorageKey, pendingSubmitKey]);

  useEffect(() => {
    return () => {
      if (jitterTimerRef.current) clearTimeout(jitterTimerRef.current);
      if (finalizeFetchTimerRef.current) clearTimeout(finalizeFetchTimerRef.current);
    };
  }, []);

  const persistCaches = useCallback(
    (
      nextRoomState: RoomPublicState,
      nextPersonal: StudentPersonalState,
      nextAnswerKey: AnswerKeyEntry[]
    ) => {
      if (!roomCode) return;
      if (isDoneStatus(nextPersonal.status) || nextRoomState.status === 'finished') {
        setCachedItem(
          resultStorageKey,
          {
            roomState: nextRoomState,
            personalState: nextPersonal,
            answerKey: nextAnswerKey,
          },
          TTL_COMPLETED_MS
        );
        removeCachedItem(activeCacheKey);
        if (sessionToken) {
          setCachedItem(tokenStorageKey, sessionToken, TTL_COMPLETED_MS);
        }
      } else if (nextRoomState.status === 'active') {
        setCachedItem(
          activeCacheKey,
          {
            roomState: nextRoomState,
            personalState: nextPersonal,
          },
          TTL_IN_PROGRESS_MS
        );
      }
    },
    [roomCode, resultStorageKey, activeCacheKey, tokenStorageKey, sessionToken]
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

          if (isDoneStatus(rejoined.personalState.status)) {
            setDraftAnswers(rejoined.personalState.myAnswers || {});
            setPendingSubmit(false);
            removeCachedItem(pendingSubmitKey);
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
          } else {
            // Merge any server-synced draft answers with local unsynced answers (local wins)
            const localDrafts = getCachedItem<Record<number, number>>(answersStorageKey) || {};
            const merged = {
              ...(rejoined.personalState.myAnswers || {}),
              ...localDrafts,
            };
            setDraftAnswers(merged);
            draftAnswersRef.current = merged;
            if (rejoined.roomState.status === 'active') {
              setCachedItem(
                activeCacheKey,
                {
                  roomState: rejoined.roomState,
                  personalState: rejoined.personalState,
                },
                TTL_IN_PROGRESS_MS
              );
            }
          }
          setLoading(false);
          return;
        } catch (rejoinErr) {
          if (rejoinErr instanceof ApiError && rejoinErr.status === 404) {
            removeCachedItem(tokenStorageKey);
          } else if (!(rejoinErr instanceof ApiError)) {
            // Network error on rejoin — restore active or completed local cache smoothly
            const activeCached = getCachedItem<{
              roomState: RoomPublicState;
              personalState: StudentPersonalState;
            }>(activeCacheKey);
            if (activeCached) {
              setSessionToken(savedToken);
              setRoomState(activeCached.roomState);
              setPersonalState(activeCached.personalState);
              setLoading(false);
              return;
            }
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
        const completedCached = getCachedItem<{
          roomState: RoomPublicState;
          personalState: StudentPersonalState;
          answerKey: AnswerKeyEntry[];
        }>(resultStorageKey);
        const activeCached = getCachedItem<{
          roomState: RoomPublicState;
          personalState: StudentPersonalState;
        }>(activeCacheKey);

        if (completedCached) {
          setRoomState(completedCached.roomState);
          setPersonalState(completedCached.personalState);
          setAnswerKey(completedCached.answerKey || []);
        } else if (activeCached) {
          const savedToken = getCachedItem<string>(tokenStorageKey) || '';
          if (savedToken) setSessionToken(savedToken);
          setRoomState(activeCached.roomState);
          setPersonalState(activeCached.personalState);
        } else {
          setFatalError('Unable to load classroom session.');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [roomCode, tokenStorageKey, resultStorageKey, activeCacheKey, answersStorageKey, pendingSubmitKey]);

  useEffect(() => {
    bootstrapRoom();
  }, [bootstrapRoom]);

  const syncDraftsToServer = useCallback(async () => {
    if (
      !roomCode ||
      !sessionToken ||
      !isOnline ||
      roomState?.status !== 'active' ||
      isDoneStatus(personalState?.status)
    ) {
      return;
    }

    const payloadAnswers: Record<string, number> = {};
    for (const [qId, opt] of Object.entries(draftAnswersRef.current)) {
      payloadAnswers[String(qId)] = Number(opt);
    }

    try {
      const socket = socketRef.current;
      if (socket && socket.connected) {
        await new Promise<void>((resolve, reject) => {
          socket.emit(
            'student:sync_draft',
            { roomCode, sessionToken, answers: payloadAnswers },
            (ack: { ok?: boolean; error?: string }) => {
              if (ack?.ok) resolve();
              else reject(new Error(ack?.error || 'Draft sync failed'));
            }
          );
        });
      } else {
        await apiFetch(`/api/sessions/${encodeURIComponent(roomCode)}/draft`, {
          method: 'POST',
          body: JSON.stringify({ sessionToken, answers: payloadAnswers }),
        });
      }
      draftDirtyRef.current = false;
    } catch {
      // Keep dirty flag true; will retry on next periodic sync or reconnect
    }
  }, [roomCode, sessionToken, isOnline, roomState?.status, personalState?.status]);

  const submitAllAnswers = useCallback(async () => {
    if (!sessionToken || submittingRef.current) return;
    if (isDoneStatus(personalStatusRef.current)) return;

    const payloadAnswers: Record<string, number> = {};
    for (const [qId, opt] of Object.entries(draftAnswersRef.current)) {
      payloadAnswers[String(qId)] = Number(opt);
    }

    // If offline right now, queue submission cleanly and notify user non-blockingly
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setPendingSubmit(true);
      setCachedItem(pendingSubmitKey, true, TTL_IN_PROGRESS_MS);
      setConfirmSubmitOpen(false);
      setSubmitError('');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError('');
    setConfirmSubmitOpen(false);

    try {
      const socket = socketRef.current;
      let res: {
        personalState: StudentPersonalState;
        answerKey: AnswerKeyEntry[];
        roomState: RoomPublicState;
      } | null = null;

      // Primary path: Socket.IO with explicit 8s ACK timeout so it can never hang forever
      if (socket && socket.connected) {
        try {
          res = await new Promise((resolve, reject) => {
            socket.timeout(8000).emit(
              'student:submit_quiz',
              {
                roomCode,
                sessionToken,
                answers: payloadAnswers,
              },
              (
                timeoutErr: Error | null,
                ack?: {
                  ok?: boolean;
                  personalState?: StudentPersonalState;
                  answerKey?: AnswerKeyEntry[];
                  roomState?: RoomPublicState;
                  error?: string;
                }
              ) => {
                if (timeoutErr) {
                  reject(new Error('SOCKET_TIMEOUT'));
                  return;
                }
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
        } catch (socketErr) {
          // If server returned a clear business error (not a timeout/transport error), surface it directly
          const msg = socketErr instanceof Error ? socketErr.message : '';
          if (msg && msg !== 'SOCKET_TIMEOUT' && !msg.includes('timeout')) {
            throw new ApiError(msg, 400);
          }
          // Otherwise seamlessly fall back to HTTP POST below
        }
      }

      // Fallback / direct HTTP submit with 15s AbortController timeout
      if (!res) {
        res = await apiFetch<{
          personalState: StudentPersonalState;
          answerKey: AnswerKeyEntry[];
          roomState: RoomPublicState;
        }>(`/api/sessions/${encodeURIComponent(roomCode)}/submit`, {
          method: 'POST',
          timeoutMs: 15000,
          body: JSON.stringify({
            sessionToken,
            answers: payloadAnswers,
          }),
        });
      }

      if (!res) {
        throw new Error('Submission failed');
      }

      setPersonalState(res.personalState);
      setRoomState(res.roomState);
      setAnswerKey(res.answerKey || []);
      setPendingSubmit(false);
      draftDirtyRef.current = false;
      removeCachedItem(answersStorageKey);
      removeCachedItem(pendingSubmitKey);
      removeCachedItem(activeCacheKey);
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
      } else if (!(err instanceof ApiError)) {
        // Network error / abort during submit — queue for automatic flush upon reconnect
        setPendingSubmit(true);
        setCachedItem(pendingSubmitKey, true, TTL_IN_PROGRESS_MS);
        setSubmitError(
          'Submission is taking longer than expected — saved locally and will retry automatically.'
        );
      } else {
        setSubmitError(err.message);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [
    roomCode,
    sessionToken,
    answersStorageKey,
    pendingSubmitKey,
    activeCacheKey,
    tokenStorageKey,
    resultStorageKey,
  ]);

  // Socket.IO connection + automatic reconnect flush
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

      if (draftDirtyRef.current) {
        syncDraftsToServer();
      }
      if (getCachedItem<boolean>(pendingSubmitKey)) {
        submitAllAnswers();
      }
    };

    socket.on('connect', () => {
      setIsOnline(true);
      joinStudentRoom();
    });

    socket.on('room:state', (nextRoomState: RoomPublicState) => {
      setRoomState(nextRoomState);
      if (nextRoomState.answerKey?.length) {
        setAnswerKey(nextRoomState.answerKey);
      }

      // Sync live rank/totalSubmitted from roomState.rankings (avoids N+1 server personal broadcasts)
      const myId = participantIdRef.current;
      if (myId !== null && isDoneStatus(personalStatusRef.current)) {
        const myEntry = nextRoomState.rankings.find((r) => r.participant_id === myId);
        if (myEntry) {
          setPersonalState((prev) =>
            prev
              ? {
                  ...prev,
                  rank: myEntry.rank,
                  totalSubmitted: nextRoomState.submittedCount,
                  totalParticipants: nextRoomState.participantCount,
                }
              : prev
          );
        }
      }

      // If the session just ended while this student was still in_progress, fetch finalized auto_submitted state
      if (
        nextRoomState.status === 'finished' &&
        !isDoneStatus(personalStatusRef.current) &&
        !finalizeFetchTimerRef.current
      ) {
        const jitterMs = Math.floor(Math.random() * 600);
        finalizeFetchTimerRef.current = setTimeout(() => {
          finalizeFetchTimerRef.current = null;
          apiFetch<{
            roomState: RoomPublicState;
            personalState: StudentPersonalState;
            answerKey: AnswerKeyEntry[];
          }>(`/api/sessions/${encodeURIComponent(roomCode)}/rejoin`, {
            method: 'POST',
            timeoutMs: 12000,
            body: JSON.stringify({ sessionToken }),
          })
            .then((rejoined) => {
              setRoomState(rejoined.roomState);
              setPersonalState(rejoined.personalState);
              if (rejoined.answerKey?.length) setAnswerKey(rejoined.answerKey);
              setPendingSubmit(false);
              removeCachedItem(pendingSubmitKey);
              removeCachedItem(answersStorageKey);
            })
            .catch(() => {
              // ignore transient error; next reconnect or reload will restore
            });
        }, jitterMs);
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
      setPendingSubmit(false);
      setRoomDeleted(true);
      socket.disconnect();
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [roomCode, sessionToken, roomDeleted, pendingSubmitKey, syncDraftsToServer, submitAllAnswers]);

  // Flush pending drafts or queued submission whenever browser comes back online
  useEffect(() => {
    if (!isOnline || !sessionToken || roomDeleted) return;
    if (pendingSubmit) {
      submitAllAnswers();
    } else if (draftDirtyRef.current) {
      syncDraftsToServer();
    }
  }, [isOnline, sessionToken, roomDeleted, pendingSubmit, submitAllAnswers, syncDraftsToServer]);

  // Debounced draft sync (2s after answer change) + 15s periodic backup sync
  useEffect(() => {
    if (
      !sessionToken ||
      roomState?.status !== 'active' ||
      isDoneStatus(personalState?.status)
    ) {
      return;
    }

    const debounceTimer = setTimeout(() => {
      if (draftDirtyRef.current) {
        syncDraftsToServer();
      }
    }, 2000);

    return () => clearTimeout(debounceTimer);
  }, [draftAnswers, sessionToken, roomState?.status, personalState?.status, syncDraftsToServer]);

  useEffect(() => {
    if (
      !sessionToken ||
      roomState?.status !== 'active' ||
      isDoneStatus(personalState?.status)
    ) {
      return;
    }

    const interval = setInterval(() => {
      if (draftDirtyRef.current) {
        syncDraftsToServer();
      }
    }, 15000);

    return () => clearInterval(interval);
  }, [sessionToken, roomState?.status, personalState?.status, syncDraftsToServer]);

  useEffect(() => {
    if (roomState && personalState) {
      persistCaches(roomState, personalState, answerKey);
    }
  }, [roomState, personalState, answerKey, persistCaches]);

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
    draftDirtyRef.current = true;
    setDraftAnswers((prev) => {
      const next = { ...prev, [questionId]: optionIndex };
      setCachedItem(answersStorageKey, next, TTL_IN_PROGRESS_MS);
      return next;
    });
  }

  function handleTimerExpireWithJitter() {
    if (jitterTimerRef.current) return;
    const jitterMs = Math.floor(Math.random() * 1500);
    jitterTimerRef.current = setTimeout(() => {
      jitterTimerRef.current = null;
      submitAllAnswers();
    }, jitterMs);
  }

  const questions = useMemo(() => {
    const raw = roomState?.questions || [];
    const order = personalState?.questionOrder;
    if (!order || order.length === 0 || raw.length === 0) {
      return raw;
    }
    const byId = new Map(raw.map((q) => [q.id, q]));
    const ordered: typeof raw = [];
    for (const id of order) {
      const found = byId.get(id);
      if (found) {
        ordered.push(found);
        byId.delete(id);
      }
    }
    for (const remaining of byId.values()) {
      ordered.push(remaining);
    }
    return ordered;
  }, [roomState?.questions, personalState?.questionOrder]);

  const rulesLines = useMemo(
    () => parseRulesLines(roomState?.rulesText),
    [roomState?.rulesText]
  );

  const totalQuestions = roomState?.totalQuestions || questions.length;
  const answeredCount = questions.filter((q) => draftAnswers[q.id] !== undefined).length;
  const activeQuestion = questions[currentIdx] || questions[0] || null;
  const isFinalQuestion = currentIdx >= Math.max(0, questions.length - 1);

  const isSubmittedOrFinished =
    isDoneStatus(personalState?.status) || roomState?.status === 'finished';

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

            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-xs font-semibold text-ink-secondary">
              <span>{roomState.totalQuestions} questions</span>
              <span>·</span>
              <span>{formatTimeLimitLabel(roomState.totalTimeMinutes)}</span>
              {roomState.shuffleQuestions && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-brand">
                    <Shuffle className="h-3.5 w-3.5" />
                    Shuffled order
                  </span>
                </>
              )}
            </div>

            {rulesLines.length > 0 && (
              <div className="mt-5 rounded-control border border-hairline bg-canvas p-4 text-left">
                <div className="mb-2.5 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-ink">
                  <ListChecks className="h-4 w-4 text-brand" />
                  <span>Test Rules</span>
                </div>
                <ul className="space-y-2 text-xs leading-relaxed text-ink-secondary">
                  {rulesLines.map((rule, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-brand-tint font-mono text-[10px] font-bold text-brand">
                        {idx + 1}
                      </span>
                      <span>{rule}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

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
            {/* Non-blocking Offline / Pending Sync Banner */}
            {(!isOnline || pendingSubmit) && (
              <div
                role="status"
                className="flex items-center gap-2.5 rounded-control border border-amber-300 bg-amberRank-tint px-4 py-2.5 text-xs font-semibold text-amber-900"
              >
                <WifiOff className="h-4 w-4 shrink-0 text-amberRank" />
                <span>
                  {pendingSubmit
                    ? 'Waiting for connection — your saved answers will submit automatically when reconnected.'
                    : 'Offline — answers saved locally, will sync when reconnected.'}
                </span>
              </div>
            )}

            {/* Top Control Card: Timer + Progress + Primary Submit Quiz Button */}
            <div className="rounded-card border border-hairline bg-surface p-4 shadow-sm sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-[180px] flex-1">
                  <CountdownBar
                    startedAtMs={roomState?.startedAtMs ?? null}
                    endsAtMs={roomState?.endsAtMs ?? null}
                    serverNowMs={roomState?.serverNowMs ?? Date.now()}
                    totalTimeMinutes={roomState?.totalTimeMinutes ?? null}
                    isActive={roomState?.status === 'active'}
                    onExpire={handleTimerExpireWithJitter}
                  />
                </div>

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
                  className="inline-flex h-10 shrink-0 items-center gap-2 rounded-control bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  <span>
                    {submitting
                      ? 'Submitting...'
                      : pendingSubmit
                      ? 'Queued...'
                      : 'Submit Quiz'}
                  </span>
                </button>
              </div>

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

              {submitError && (
                <div
                  role="alert"
                  className="mt-3 rounded-control border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
                >
                  {submitError}
                </div>
              )}
            </div>

            {/* Active Question Card */}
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

            {/* Bottom Navigation: Previous (left) & Next / Review & Submit (right) */}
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

              {!isFinalQuestion ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex h-11 items-center gap-1.5 rounded-control border border-hairline bg-surface px-5 text-sm font-semibold text-ink hover:bg-slate-50"
                >
                  <span>Next</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmSubmitOpen(true)}
                  className="inline-flex h-11 items-center gap-2 rounded-control border border-brand bg-brand-tint px-5 text-sm font-semibold text-brand transition-colors hover:bg-blue-100 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Review &amp; Submit</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          (() => {
            const submitted = isDoneStatus(personalState.status);
            const wasAutoSubmitted = personalState.status === 'auto_submitted';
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
                    {wasAutoSubmitted
                      ? `Auto-Submitted · ${roomState?.quizTitle}`
                      : roomState?.status === 'finished'
                      ? `Final Results · ${roomState.quizTitle}`
                      : `Submitted · ${roomState?.quizTitle}`}
                  </p>
                  <h1 className="mt-1 text-2xl font-bold text-ink">
                    {personalState.studentName}
                  </h1>
                  <p className="font-mono text-xs text-ink-secondary">
                    {personalState.rollNumber}
                  </p>

                  {wasAutoSubmitted && (
                    <div className="mt-4 rounded-control border border-amber-200 bg-amberRank-tint px-3.5 py-2 text-xs font-medium text-amber-900">
                      Time expired or the host ended the session — your saved answers were automatically submitted and graded.
                    </div>
                  )}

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

      {/* Review & Submit Confirmation Modal */}
      {confirmSubmitOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setConfirmSubmitOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-card border border-hairline bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-ink">
              {answeredCount < totalQuestions ? 'Submit incomplete quiz?' : 'Ready to submit?'}
            </h3>
            <p className="mt-2 text-sm text-ink-secondary">
              You have answered{' '}
              <span className="font-semibold text-ink">
                {answeredCount} of {totalQuestions}
              </span>{' '}
              questions.
              {answeredCount < totalQuestions
                ? ' Unanswered questions earn 0 points.'
                : ' Once submitted, your answers are locked and graded.'}
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="h-10 rounded-control border border-hairline bg-surface px-4 text-sm font-semibold text-ink-secondary hover:bg-slate-50"
              >
                Keep Reviewing
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={submitAllAnswers}
                className="h-10 rounded-control bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
              >
                {submitting ? 'Submitting...' : 'Confirm Submit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
