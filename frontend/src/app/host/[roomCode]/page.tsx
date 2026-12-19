'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import { Socket } from 'socket.io-client';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Flag,
  ListChecks,
  Pencil,
  Play,
  QrCode,
  Share2,
  Shuffle,
  Trash2,
  Trophy,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { CountdownBar } from '@/components/CountdownBar';
import { ExportMenu } from '@/components/ExportMenu';
import { apiFetch, ApiError } from '@/lib/api';
import { formatDurationMs, formatTimeLimitLabel } from '@/lib/format';
import { generateQrShareCardBlob } from '@/lib/qrCard';
import { createSnapSocket } from '@/lib/socket';
import { HostRoomState } from '@/lib/types';

export default function HostRoomPage() {
  const params = useParams();
  const router = useRouter();
  const roomCode = String(params?.roomCode || '').trim().toUpperCase();

  const [hostState, setHostState] = useState<HostRoomState | null>(null);
  const [hostToken, setHostToken] = useState<string>('');
  const [origin, setOrigin] = useState<string>('');
  const [connected, setConnected] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [downloadingQr, setDownloadingQr] = useState(false);
  const [canShareFiles, setCanShareFiles] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);

  // Room rename & delete controls
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingRoom, setDeletingRoom] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOrigin(window.location.origin);
      setCanShareFiles(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
    }
  }, []);

  const loadInitialHostState = useCallback(async () => {
    if (!roomCode) return;
    try {
      const res = await apiFetch<{
        hostState: HostRoomState;
        hostSocketToken: string;
      }>(`/api/sessions/${encodeURIComponent(roomCode)}/host`);
      setHostState(res.hostState);
      setHostToken(res.hostSocketToken);
      if (typeof window !== 'undefined' && res.hostSocketToken) {
        sessionStorage.setItem(`snapclass_host_token_${roomCode}`, res.hostSocketToken);
      }
      setError('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace('/login');
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load live host room');
    }
  }, [roomCode, router]);

  useEffect(() => {
    loadInitialHostState();
  }, [loadInitialHostState]);

  useEffect(() => {
    if (!roomCode || !hostToken) return;

    const storedToken =
      typeof window !== 'undefined'
        ? sessionStorage.getItem(`snapclass_host_token_${roomCode}`) || hostToken
        : hostToken;

    const socket = createSnapSocket(storedToken);
    socketRef.current = socket;

    const joinAsHost = () => {
      socket.emit(
        'room:join_host',
        { roomCode },
        (ack: { ok?: boolean; hostState?: HostRoomState; error?: string }) => {
          if (ack?.ok && ack.hostState) {
            setHostState(ack.hostState);
            setError('');
          } else if (ack?.error) {
            setError(ack.error);
          }
        }
      );
    };

    socket.on('connect', () => {
      setConnected(true);
      joinAsHost();
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('host:state', (nextState: HostRoomState) => {
      setHostState(nextState);
    });

    socket.on('session:deleted', () => {
      router.replace('/dashboard');
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [roomCode, hostToken, router]);

  async function runHostControl(
    socketEvent: 'host:start_quiz' | 'host:end_quiz',
    restAction: 'start' | 'finish'
  ) {
    if (actionBusy) return;
    setActionBusy(true);
    setError('');

    try {
      const socket = socketRef.current;
      if (socket && socket.connected) {
        await new Promise<void>((resolve, reject) => {
          socket.emit(
            socketEvent,
            { roomCode },
            (ack: { ok?: boolean; hostState?: HostRoomState; error?: string }) => {
              if (ack?.ok && ack.hostState) {
                setHostState(ack.hostState);
                resolve();
              } else {
                reject(new Error(ack?.error || 'Control action failed'));
              }
            }
          );
        });
      } else {
        const res = await apiFetch<{ hostState: HostRoomState }>(
          `/api/sessions/${encodeURIComponent(roomCode)}/control`,
          {
            method: 'POST',
            body: JSON.stringify({ action: restAction }),
          }
        );
        setHostState(res.hostState);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSaveRoomName(e: React.FormEvent) {
    e.preventDefault();
    if (savingName) return;
    setSavingName(true);
    try {
      const res = await apiFetch<{ hostState: HostRoomState }>(
        `/api/sessions/${encodeURIComponent(roomCode)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ roomName: nameDraft.trim() || null }),
        }
      );
      setHostState(res.hostState);
      setEditingName(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update room name');
    } finally {
      setSavingName(false);
    }
  }

  async function handleDeleteRoom() {
    if (deletingRoom) return;
    setDeletingRoom(true);
    try {
      await apiFetch(`/api/sessions/${encodeURIComponent(roomCode)}`, {
        method: 'DELETE',
      });
      router.replace('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete room');
      setDeletingRoom(false);
      setConfirmDeleteOpen(false);
    }
  }

  const joinUrl = origin ? `${origin}/play/${roomCode}` : `/play/${roomCode}`;

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked
    }
  }

  async function handleDownloadQrImage() {
    if (!qrCanvasRef.current || !hostState || downloadingQr) return;
    setDownloadingQr(true);
    try {
      const blob = await generateQrShareCardBlob({
        qrCanvas: qrCanvasRef.current,
        roomCode: hostState.roomCode,
        quizTitle: hostState.quizTitle,
        joinUrl,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `snapclass-${hostState.roomCode}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export QR image');
    } finally {
      setDownloadingQr(false);
    }
  }

  async function handleShareQrImage() {
    if (!qrCanvasRef.current || !hostState || downloadingQr) return;
    setDownloadingQr(true);
    try {
      const blob = await generateQrShareCardBlob({
        qrCanvas: qrCanvasRef.current,
        roomCode: hostState.roomCode,
        quizTitle: hostState.quizTitle,
        joinUrl,
      });
      const file = new File([blob], `snapclass-${hostState.roomCode}.png`, {
        type: 'image/png',
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `${hostState.quizTitle} — SnapClass`,
          text: `Join live quiz with room code ${hostState.roomCode}: ${joinUrl}`,
          files: [file],
        });
      } else {
        await navigator.share({
          title: `${hostState.quizTitle} — SnapClass`,
          text: `Join live quiz with room code ${hostState.roomCode}`,
          url: joinUrl,
        });
      }
    } catch {
      // User dismissed share sheet
    } finally {
      setDownloadingQr(false);
    }
  }

  if (error && !hostState) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-canvas p-6 text-center">
        <div className="max-w-md rounded-card border border-hairline bg-surface p-8 shadow-sm">
          <h1 className="text-xl font-bold text-ink">Unable to open live room</h1>
          <p className="mt-2 text-sm text-red-700">{error}</p>
          <Link
            href="/dashboard"
            className="mt-6 inline-flex h-10 items-center gap-2 rounded-control bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Dashboard</span>
          </Link>
        </div>
      </div>
    );
  }

  if (!hostState) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-muted">
        Initializing projector console...
      </div>
    );
  }

  const displayRoomLabel = hostState.roomName || `Room #${hostState.roomCode}`;

  const exportPayload = {
    quizTitle: hostState.quizTitle,
    roomCode: hostState.roomCode,
    roomName: hostState.roomName,
    createdAt: hostState.startedAtMs
      ? new Date(hostState.startedAtMs).toISOString()
      : new Date().toISOString(),
    totalQuestions: hostState.totalQuestions,
    participantCount: hostState.participantCount,
    submittedCount: hostState.submittedCount,
    rows: hostState.participants.map((p) => ({
      rank: p.rank,
      student_name: p.student_name,
      roll_number: p.roll_number,
      status: p.status,
      correct_count: p.correct_count,
      accuracy_percent:
        hostState.totalQuestions > 0
          ? Math.round((p.correct_count / hostState.totalQuestions) * 100)
          : 0,
      completion_time_ms: p.completion_time_ms,
      submitted_at: p.submitted_at,
    })),
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      {/* Offscreen high-resolution QR canvas used for PNG card generation */}
      <div className="pointer-events-none fixed -left-[9999px] top-0 opacity-0" aria-hidden="true">
        <QRCodeCanvas
          ref={qrCanvasRef}
          value={joinUrl}
          size={600}
          level="M"
          bgColor="#FFFFFF"
          fgColor="#0F172A"
        />
      </div>

      {/* Projector Header */}
      <header className="border-b border-hairline bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-8">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex h-9 items-center gap-1.5 rounded-control border border-hairline bg-canvas px-3 text-xs font-semibold text-ink-secondary hover:bg-slate-100 hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Dashboard</span>
            </Link>
            <div className="flex items-center gap-2.5">
              <img
                src="/logo.png"
                alt="SnapClass logo"
                className="h-9 w-9 rounded-control object-contain"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  {editingName ? (
                    <form onSubmit={handleSaveRoomName} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        maxLength={120}
                        autoFocus
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        placeholder={`Room #${hostState.roomCode}`}
                        className="h-7 rounded border border-brand bg-canvas px-2 text-xs font-semibold text-ink focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={savingName}
                        className="inline-flex h-7 items-center rounded bg-brand px-2 text-xs font-semibold text-white"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingName(false)}
                        className="inline-flex h-7 items-center rounded border border-hairline bg-surface px-1.5 text-xs text-ink-secondary"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setNameDraft(hostState.roomName || '');
                        setEditingName(true);
                      }}
                      title="Rename room (faculty-only)"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-ink"
                    >
                      <span>{displayRoomLabel}</span>
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                </div>
                <h1 className="text-base font-bold text-ink sm:text-lg">
                  {hostState.quizTitle}
                </h1>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 rounded-control border border-hairline bg-canvas px-3 py-1.5">
              <span className="text-xs font-medium text-ink-secondary">Code</span>
              <span className="font-mono text-base font-bold tracking-wider text-ink">
                {hostState.roomCode}
              </span>
            </div>

            {hostState.status !== 'waiting' && (
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-control border border-hairline bg-surface px-3 text-xs font-semibold text-ink hover:bg-slate-50"
              >
                <QrCode className="h-3.5 w-3.5 text-brand" />
                <span>QR &amp; Share</span>
              </button>
            )}

            {hostState.status === 'finished' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-ink-secondary">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Finished</span>
              </span>
            ) : !connected ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amberRank-tint px-3 py-1 text-xs font-semibold text-amber-800">
                <WifiOff className="h-3.5 w-3.5" />
                <span>Syncing...</span>
              </span>
            ) : hostState.status === 'active' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                <Wifi className="h-3.5 w-3.5" />
                <span>Live</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-tint px-3 py-1 text-xs font-semibold text-brand">
                <Clock className="h-3.5 w-3.5" />
                <span>Waiting</span>
              </span>
            )}

            {hostState.status === 'active' && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => runHostControl('host:end_quiz', 'finish')}
                className="inline-flex h-9 items-center gap-1.5 rounded-control border border-red-200 bg-red-50 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
              >
                <Flag className="h-3.5 w-3.5" />
                <span>{actionBusy ? 'Closing...' : 'End Quiz'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-control border border-hairline bg-surface px-3 text-xs font-semibold text-red-600 hover:border-red-200 hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete Room</span>
            </button>
          </div>
        </div>
      </header>

      {error && (
        <div className="mx-auto mt-4 w-full max-w-7xl px-4 sm:px-8">
          <div className="rounded-control border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            {error}
          </div>
        </div>
      )}

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 py-6 sm:px-8 sm:py-8">
        {/* LOBBY STATE */}
        {hostState.status === 'waiting' && (
          <div className="grid flex-1 gap-6 lg:grid-cols-12">
            {/* Left: QR Code, Share Card Download, & Giant Room Code */}
            <section className="flex flex-col items-center justify-center rounded-card border border-hairline bg-surface p-8 text-center shadow-sm lg:col-span-5">
              <p className="text-xs font-semibold uppercase tracking-widest text-brand">
                Scan to Join Instantly
              </p>

              <div className="mt-5 rounded-card border border-hairline bg-white p-5 shadow-sm">
                <QRCodeSVG
                  value={joinUrl}
                  size={236}
                  level="M"
                  bgColor="#FFFFFF"
                  fgColor="#0F172A"
                />
              </div>

              <div className="mt-5 w-full rounded-card border border-hairline bg-canvas px-4 py-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Or Enter Room Code
                </p>
                <p className="mt-1 font-mono text-5xl font-extrabold tracking-[0.18em] text-ink sm:text-6xl">
                  {hostState.roomCode}
                </p>
              </div>

              <div className="mt-4 flex w-full items-center gap-2 rounded-control border border-hairline bg-canvas p-2">
                <span className="min-w-0 flex-1 truncate px-2 text-left font-mono text-xs text-ink-secondary">
                  {joinUrl}
                </span>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] border border-hairline bg-surface px-3 text-xs font-semibold text-ink hover:bg-slate-50"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
              </div>

              <div className="mt-3 flex w-full gap-2.5">
                <button
                  type="button"
                  disabled={downloadingQr}
                  onClick={handleDownloadQrImage}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-control border border-hairline bg-surface px-4 text-xs font-semibold text-ink hover:bg-slate-50 disabled:opacity-60"
                >
                  <Download className="h-4 w-4 text-brand" />
                  <span>{downloadingQr ? 'Generating...' : 'Download QR Image'}</span>
                </button>

                {canShareFiles && (
                  <button
                    type="button"
                    disabled={downloadingQr}
                    onClick={handleShareQrImage}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-control border border-hairline bg-surface px-3.5 text-xs font-semibold text-ink hover:bg-slate-50 disabled:opacity-60"
                  >
                    <Share2 className="h-4 w-4 text-brand" />
                    <span>Share</span>
                  </button>
                )}
              </div>
            </section>

            {/* Right: Live Joined Roster & Start Quiz Button */}
            <section className="flex flex-col justify-between rounded-card border border-hairline bg-surface p-8 shadow-sm lg:col-span-7">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline pb-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-full bg-brand-tint px-3 py-1 text-xs font-semibold text-brand">
                        Self-Paced · {hostState.totalQuestions} Questions
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-ink-secondary">
                        <Clock className="h-3.5 w-3.5" />
                        {formatTimeLimitLabel(hostState.totalTimeMinutes)}
                      </span>
                      {hostState.shuffleQuestions && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-ink-secondary">
                          <Shuffle className="h-3.5 w-3.5 text-brand" />
                          Shuffled Order
                        </span>
                      )}
                      {hostState.rulesText && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-ink-secondary">
                          <ListChecks className="h-3.5 w-3.5 text-brand" />
                          Rules Shown
                        </span>
                      )}
                    </div>
                    <h2 className="mt-2.5 text-2xl font-bold text-ink sm:text-3xl">
                      {hostState.participantCount}{' '}
                      {hostState.participantCount === 1 ? 'Student' : 'Students'} Joined
                    </h2>
                  </div>

                  <button
                    type="button"
                    disabled={actionBusy || hostState.totalQuestions === 0}
                    onClick={() => runHostControl('host:start_quiz', 'start')}
                    className="inline-flex h-14 items-center gap-2.5 rounded-control bg-brand px-8 text-lg font-bold text-white shadow-sm transition-colors hover:bg-brand-hover disabled:opacity-60"
                  >
                    <Play className="h-5 w-5 fill-current" />
                    <span>{actionBusy ? 'Starting...' : 'Start Quiz'}</span>
                  </button>
                </div>

                {hostState.participants.length === 0 ? (
                  <div className="mt-10 rounded-card border border-dashed border-slate-300 bg-canvas p-10 text-center">
                    <Users className="mx-auto h-10 w-10 text-ink-muted" />
                    <p className="mt-3 text-base font-semibold text-ink">
                      Waiting for students to join
                    </p>
                    <p className="mt-1 text-sm text-ink-secondary">
                      Ask students to scan the QR code or enter{' '}
                      <span className="font-mono font-bold text-ink">{hostState.roomCode}</span>{' '}
                      with their Name and Roll Number.
                    </p>
                  </div>
                ) : (
                  <div className="mt-6 flex max-h-[420px] flex-wrap gap-2.5 overflow-y-auto pr-1">
                    {hostState.participants.map((p) => (
                      <div
                        key={p.id}
                        className="inline-flex items-center gap-2 rounded-control border border-hairline bg-canvas px-3.5 py-2 text-sm font-semibold text-ink"
                      >
                        <span>{p.student_name}</span>
                        <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-xs font-medium text-ink-secondary">
                          {p.roll_number}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <p className="mt-6 border-t border-hairline pt-4 text-xs text-ink-muted">
                Once started, students answer all {hostState.totalQuestions} questions at their own pace. Late arrivals can still join while the quiz is active.
              </p>
            </section>
          </div>
        )}

        {/* ACTIVE / FINISHED LIVE LEADERBOARD & STATS */}
        {(hostState.status === 'active' || hostState.status === 'finished') && (
          <div className="space-y-6">
            {/* Real-time Stats & Controls */}
            <div className="grid gap-4 lg:grid-cols-12">
              <div className="grid grid-cols-3 gap-3 lg:col-span-6">
                <div className="rounded-card border border-hairline bg-surface p-5 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    Joined
                  </p>
                  <p className="mt-1.5 font-mono text-3xl font-extrabold text-ink tabular-nums">
                    {hostState.participantCount}
                  </p>
                </div>
                <div className="rounded-card border border-hairline bg-surface p-5 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    In Progress
                  </p>
                  <p className="mt-1.5 font-mono text-3xl font-extrabold text-brand-cyan tabular-nums">
                    {hostState.status === 'finished' ? 0 : hostState.inProgressCount}
                  </p>
                </div>
                <div className="rounded-card border border-hairline bg-surface p-5 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    Submitted
                  </p>
                  <p className="mt-1.5 font-mono text-3xl font-extrabold text-emerald-600 tabular-nums">
                    {hostState.submittedCount}
                  </p>
                </div>
              </div>

              <div className="flex flex-col justify-center rounded-card border border-hairline bg-surface p-5 shadow-sm lg:col-span-6">
                {hostState.status === 'active' ? (
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex-1">
                      <CountdownBar
                        startedAtMs={hostState.startedAtMs}
                        endsAtMs={hostState.endsAtMs}
                        serverNowMs={hostState.serverNowMs}
                        totalTimeMinutes={hostState.totalTimeMinutes}
                        isActive={true}
                        large={true}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => runHostControl('host:end_quiz', 'finish')}
                      className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-control bg-red-600 px-5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      <Flag className="h-4 w-4" />
                      <span>{actionBusy ? 'Ending...' : 'End Quiz'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Session Ended — Submissions Locked
                      </span>
                      <p className="mt-1.5 text-sm text-ink-secondary">
                        Students can revisit <span className="font-mono font-semibold text-ink">/play/{hostState.roomCode}</span> anytime to view standings.
                      </p>
                    </div>
                    <Link
                      href={`/results/${hostState.sessionId}`}
                      className="inline-flex h-10 items-center gap-2 rounded-control border border-hairline bg-surface px-4 text-sm font-semibold text-ink hover:bg-slate-50"
                    >
                      <BarChart3 className="h-4 w-4 text-brand" />
                      <span>Analytics View</span>
                    </Link>
                  </div>
                )}
              </div>
            </div>

            {/* Complete Live-Sorted Rankings Table */}
            <section className="rounded-card border border-hairline bg-surface shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-card border-b border-hairline px-6 py-4">
                <div className="flex items-center gap-2.5">
                  <Trophy className="h-5 w-5 text-amberRank" />
                  <div>
                    <h2 className="text-lg font-bold text-ink">
                      Live Standings ({hostState.submittedCount} submitted)
                    </h2>
                    <p className="text-xs text-ink-muted">
                      Ranked by score (descending), then fastest completion time
                    </p>
                  </div>
                </div>

                {hostState.participants.length > 0 && (
                  <ExportMenu payload={exportPayload} />
                )}
              </div>

              {hostState.participants.length === 0 ? (
                <div className="p-12 text-center text-sm text-ink-muted">
                  No students have joined this session yet. Share room code{' '}
                  <span className="font-mono font-bold text-ink">{hostState.roomCode}</span>{' '}
                  or click QR &amp; Share above.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-hairline bg-canvas text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                        <th className="px-5 py-3.5">Rank</th>
                        <th className="px-5 py-3.5">Student Name</th>
                        <th className="px-5 py-3.5">Roll Number</th>
                        <th className="px-5 py-3.5">Status</th>
                        <th className="px-5 py-3.5 text-right">Score</th>
                        <th className="px-5 py-3.5 text-right">Completion Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {hostState.participants.map((row) => {
                        const isFirst = row.rank === 1;
                        const accuracy =
                          hostState.totalQuestions > 0
                            ? Math.round((row.correct_count / hostState.totalQuestions) * 100)
                            : 0;
                        return (
                          <tr
                            key={row.id}
                            className={
                              isFirst ? 'bg-amberRank-tint/70' : 'hover:bg-slate-50'
                            }
                          >
                            <td className="px-5 py-3.5 font-mono font-bold text-ink">
                              {row.rank !== null ? (
                                <span
                                  className={`inline-flex h-7 min-w-[30px] items-center justify-center rounded px-2 text-xs ${
                                    isFirst
                                      ? 'bg-amberRank text-white'
                                      : 'bg-slate-100 text-ink'
                                  }`}
                                >
                                  #{row.rank}
                                </span>
                              ) : (
                                <span className="text-ink-muted">—</span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 font-semibold text-ink">
                              {row.student_name}
                            </td>
                            <td className="px-5 py-3.5 font-mono text-ink-secondary">
                              {row.roll_number}
                            </td>
                            <td className="px-5 py-3.5">
                              {row.status === 'submitted' ? (
                                <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                                  Submitted
                                </span>
                              ) : row.status === 'auto_submitted' ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amberRank-tint px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                                  Auto-Submitted
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded-full bg-brand-tint px-2.5 py-0.5 text-xs font-semibold text-brand">
                                  {hostState.status === 'finished' ? 'Not Submitted' : 'In Progress'}
                                </span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-right font-mono font-bold text-ink tabular-nums">
                              {row.status === 'submitted' || row.status === 'auto_submitted' ? (
                                <>
                                  {row.correct_count} / {hostState.totalQuestions}{' '}
                                  <span className="text-xs font-medium text-ink-muted">
                                    ({accuracy}%)
                                  </span>
                                </>
                              ) : (
                                <span className="text-ink-muted">—</span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-right font-mono text-ink-secondary tabular-nums">
                              {row.status === 'submitted' || row.status === 'auto_submitted'
                                ? formatDurationMs(row.completion_time_ms)
                                : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* QR & Share Modal (when quiz already started) */}
      {showQrModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setShowQrModal(false)}
        >
          <div
            className="w-full max-w-md rounded-card border border-hairline bg-surface p-6 text-center shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h3 className="text-base font-bold text-ink">Share Live Room</h3>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="rounded p-1 text-ink-muted hover:bg-slate-100 hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 inline-block rounded-card border border-hairline bg-white p-4">
              <QRCodeSVG
                value={joinUrl}
                size={210}
                level="M"
                bgColor="#FFFFFF"
                fgColor="#0F172A"
              />
            </div>

            <p className="mt-4 font-mono text-4xl font-extrabold tracking-[0.18em] text-ink">
              {hostState.roomCode}
            </p>
            <p className="mt-1 truncate font-mono text-xs text-ink-secondary">{joinUrl}</p>

            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-control border border-hairline bg-surface text-xs font-semibold text-ink hover:bg-slate-50"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? 'Copied' : 'Copy Link'}</span>
              </button>
              <button
                type="button"
                disabled={downloadingQr}
                onClick={handleDownloadQrImage}
                className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-control bg-brand text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                <span>{downloadingQr ? 'Exporting...' : 'Download PNG'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Room Confirmation Modal */}
      {confirmDeleteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => !deletingRoom && setConfirmDeleteOpen(false)}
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
                <h3 className="text-lg font-bold text-ink">Delete this room?</h3>
                <p className="mt-1 text-sm text-ink-secondary">
                  This permanently deletes <span className="font-semibold text-ink">{displayRoomLabel}</span> and all participant scores.
                </p>
                {(hostState.status === 'waiting' || hostState.status === 'active') && (
                  <div className="mt-3 rounded-control border border-amber-300 bg-amberRank-tint px-3 py-2 text-xs font-semibold text-amber-900">
                    Warning: This room is currently {hostState.status}. All connected students will be disconnected immediately.
                  </div>
                )}
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={deletingRoom}
                onClick={() => setConfirmDeleteOpen(false)}
                className="h-10 rounded-control border border-hairline bg-surface px-4 text-sm font-semibold text-ink-secondary hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingRoom}
                onClick={handleDeleteRoom}
                className="h-10 rounded-control bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deletingRoom ? 'Deleting...' : 'Delete Room'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
