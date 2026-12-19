import crypto from 'crypto';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { Server as SocketIOServer } from 'socket.io';
import { dbQuery, withTransaction } from '../db/pool';
import { normalizeRulesText } from '../constants/rules';
import { parseOptionsJson } from '../routes/quizzes';
import {
  LeaderboardEntry,
  ParticipantStatus,
  PublicQuestion,
  QuestionSnapshot,
  SessionStatus,
} from '../types';

const SUBMISSION_GRACE_MS = 10_000;

export function isSubmittedStatus(status: string): boolean {
  return status === 'submitted' || status === 'auto_submitted';
}

function parseDraftAnswers(raw: unknown): Record<string, number> {
  if (!raw) return {};
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const cleaned: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const opt = Number(v);
    if (Number.isInteger(opt) && opt >= 0 && opt <= 3) {
      cleaned[String(k)] = opt;
    }
  }
  return cleaned;
}

function gradeAnswersAgainstSnapshot(
  questions: QuestionSnapshot[],
  answers: Record<string, number>
): {
  correctCount: number;
  gradedResponses: Array<{
    questionId: number;
    selectedOption: number;
    isCorrect: boolean;
    pointsAwarded: number;
  }>;
} {
  let correctCount = 0;
  const gradedResponses: Array<{
    questionId: number;
    selectedOption: number;
    isCorrect: boolean;
    pointsAwarded: number;
  }> = [];

  for (const q of questions) {
    const rawChoice = answers[String(q.id)];
    if (rawChoice === undefined || rawChoice === null) continue;
    const selectedOption = Number(rawChoice);
    if (!Number.isInteger(selectedOption) || selectedOption < 0 || selectedOption > 3) continue;

    const isCorrect = selectedOption === q.correct_option_index;
    if (isCorrect) correctCount += 1;

    gradedResponses.push({
      questionId: q.id,
      selectedOption,
      isCorrect,
      pointsAwarded: isCorrect ? 1 : 0,
    });
  }

  return { correctCount, gradedResponses };
}

export function computeParticipantQuestionOrder(
  sessionId: number,
  participantId: number,
  questions: QuestionSnapshot[],
  shuffleEnabled: boolean
): number[] {
  const ids = questions.map((q) => q.id);
  if (!shuffleEnabled || ids.length <= 1) {
    return ids;
  }

  // Deterministic seeded Fisher-Yates shuffle per (sessionId, participantId)
  // Gives each student a unique order while staying stable across page refreshes/rejoins.
  const digest = crypto
    .createHash('sha256')
    .update(`snapclass-order:${sessionId}:${participantId}`)
    .digest();
  let state = digest.readUInt32LE(0) || 1;
  const nextRand = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const temp = ids[i];
    ids[i] = ids[j];
    ids[j] = temp;
  }

  return ids;
}

interface LoadedSession {
  id: number;
  quiz_id: number;
  teacher_id: number;
  quiz_title: string;
  total_time_minutes: number | null;
  shuffle_questions: boolean;
  rules_text: string | null;
  room_code: string;
  room_name: string | null;
  status: SessionStatus;
  started_at: Date | null;
  created_at: Date;
  questions: QuestionSnapshot[];
}

export interface RoomPublicState {
  sessionId: number;
  roomCode: string;
  quizTitle: string;
  status: SessionStatus;
  totalTimeMinutes: number | null;
  shuffleQuestions: boolean;
  rulesText: string | null;
  startedAtMs: number | null;
  endsAtMs: number | null;
  serverNowMs: number;
  totalQuestions: number;
  participantCount: number;
  inProgressCount: number;
  submittedCount: number;
  questions: PublicQuestion[];
  answerKey: Array<{
    id: number;
    correct_option_index: number;
    explanation: string | null;
  }>;
  top5: LeaderboardEntry[];
  rankings: LeaderboardEntry[];
}

export interface HostParticipantRow {
  id: number;
  student_name: string;
  roll_number: string;
  status: ParticipantStatus;
  rank: number | null;
  total_score: number;
  correct_count: number;
  completion_time_ms: number | null;
  submitted_at: string | null;
  created_at: string;
}

export interface HostRoomState extends RoomPublicState {
  roomName: string | null;
  participants: HostParticipantRow[];
}

export interface StudentPersonalState {
  participantId: number;
  studentName: string;
  rollNumber: string;
  status: ParticipantStatus;
  totalScore: number;
  correctCount: number;
  totalQuestions: number;
  completionTimeMs: number | null;
  submittedAt: string | null;
  rank: number | null;
  totalSubmitted: number;
  totalParticipants: number;
  myAnswers: Record<number, number>;
  questionOrder: number[];
}

const sessionTimers = new Map<number, NodeJS.Timeout>();
const broadcastTimers = new Map<string, NodeJS.Timeout>();
const broadcastInFlight = new Set<string>();
const broadcastPending = new Set<string>();
// Lightweight immutable snapshot cache per roomCode (capped/cleared on delete) to eliminate repeated LONGTEXT fetches from TiDB
const snapshotMetaCache = new Map<
  string,
  {
    id: number;
    quiz_id: number;
    teacher_id: number;
    quiz_title: string;
    total_time_minutes: number | null;
    shuffle_questions: boolean;
    rules_text: string | null;
    room_code: string;
    questions: QuestionSnapshot[];
    created_at: Date;
  }
>();
let ioInstance: SocketIOServer | null = null;

export function setSocketServer(io: SocketIOServer): void {
  ioInstance = io;
}

export function clearSessionTimer(sessionId: number): void {
  const existing = sessionTimers.get(sessionId);
  if (existing) {
    clearTimeout(existing);
    sessionTimers.delete(sessionId);
  }
}

export function parseSnapshotQuestions(raw: unknown): QuestionSnapshot[] {
  if (!raw) return [];
  let arr: unknown = raw;
  if (typeof raw === 'string') {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];

  return arr.map((item, idx) => {
    const q = item as Record<string, unknown>;
    return {
      id: Number(q.id || idx + 1),
      order_index: Number(q.order_index ?? idx),
      question_text: String(q.question_text || ''),
      options: parseOptionsJson(q.options),
      correct_option_index: Number(q.correct_option_index ?? 0),
      explanation: q.explanation ? String(q.explanation) : null,
    };
  });
}

export async function loadQuizSnapshotData(quizId: number): Promise<{
  title: string;
  totalTimeMinutes: number | null;
  shuffleQuestions: boolean;
  showRules: boolean;
  rulesText: string | null;
  questions: QuestionSnapshot[];
} | null> {
  const [quizRows] = await dbQuery<RowDataPacket[]>(
    `SELECT id, title, total_time_minutes, shuffle_questions, show_rules, rules_text
     FROM quizzes WHERE id = ? LIMIT 1`,
    [quizId]
  );
  if (quizRows.length === 0) return null;

  const [qRows] = await dbQuery<RowDataPacket[]>(
    `SELECT id, order_index, question_text, options_json, correct_option_index, explanation
     FROM questions
     WHERE quiz_id = ?
     ORDER BY order_index ASC, id ASC`,
    [quizId]
  );

  const rawMinutes = quizRows[0].total_time_minutes;
  const totalTimeMinutes =
    rawMinutes !== null && rawMinutes !== undefined && Number(rawMinutes) > 0
      ? Number(rawMinutes)
      : null;

  const shuffleQuestions = Boolean(quizRows[0].shuffle_questions);
  const showRules = Boolean(quizRows[0].show_rules);
  const rulesText = showRules
    ? normalizeRulesText(true, quizRows[0].rules_text ? String(quizRows[0].rules_text) : null)
    : null;

  return {
    title: String(quizRows[0].title),
    totalTimeMinutes,
    shuffleQuestions,
    showRules,
    rulesText,
    questions: qRows.map((q, idx) => ({
      id: Number(q.id),
      order_index: Number(q.order_index ?? idx),
      question_text: String(q.question_text),
      options: parseOptionsJson(q.options_json),
      correct_option_index: Number(q.correct_option_index),
      explanation: q.explanation ? String(q.explanation) : null,
    })),
  };
}

export async function loadSessionByRoomCode(roomCode: string): Promise<LoadedSession | null> {
  const normalized = roomCode.trim().toUpperCase();
  const cached = snapshotMetaCache.get(normalized);

  if (cached) {
    // Fast path: only read small mutable columns (no LONGTEXT snapshot JSON over TLS!)
    const [mutRows] = await dbQuery<RowDataPacket[]>(
      `SELECT room_name, status, started_at FROM sessions WHERE id = ? LIMIT 1`,
      [cached.id]
    );
    if (mutRows.length === 0) {
      snapshotMetaCache.delete(normalized);
      return null;
    }
    const m = mutRows[0];
    return {
      ...cached,
      room_name: m.room_name ? String(m.room_name) : null,
      status: String(m.status) as SessionStatus,
      started_at: m.started_at ? new Date(m.started_at) : null,
    };
  }

  const [rows] = await dbQuery<RowDataPacket[]>(
    `SELECT s.id, s.quiz_id, q.teacher_id,
            COALESCE(NULLIF(s.quiz_title_snapshot, ''), q.title) AS quiz_title,
            s.total_time_minutes,
            s.shuffle_questions_snapshot,
            s.rules_snapshot,
            s.room_code, s.room_name, s.status, s.started_at, s.questions_snapshot_json, s.created_at
     FROM sessions s
     INNER JOIN quizzes q ON q.id = s.quiz_id
     WHERE s.room_code = ?
     LIMIT 1`,
    [normalized]
  );

  if (rows.length === 0) return null;
  const r = rows[0];

  let questions = parseSnapshotQuestions(r.questions_snapshot_json);
  let totalTimeMinutes =
    r.total_time_minutes !== null && r.total_time_minutes !== undefined && Number(r.total_time_minutes) > 0
      ? Number(r.total_time_minutes)
      : null;

  // Fallback only for legacy rows created before snapshot columns existed
  if (questions.length === 0 && !r.questions_snapshot_json) {
    const fallback = await loadQuizSnapshotData(Number(r.quiz_id));
    if (fallback) {
      questions = fallback.questions;
      if (totalTimeMinutes === null) totalTimeMinutes = fallback.totalTimeMinutes;
    }
  }

  const immutable = {
    id: Number(r.id),
    quiz_id: Number(r.quiz_id),
    teacher_id: Number(r.teacher_id),
    quiz_title: String(r.quiz_title),
    total_time_minutes: totalTimeMinutes,
    shuffle_questions: Boolean(r.shuffle_questions_snapshot),
    rules_text: r.rules_snapshot ? String(r.rules_snapshot) : null,
    room_code: String(r.room_code),
    created_at: new Date(r.created_at),
    questions,
  };

  if (questions.length > 0) {
    snapshotMetaCache.set(normalized, immutable);
  }

  return {
    ...immutable,
    room_name: r.room_name ? String(r.room_name) : null,
    status: String(r.status) as SessionStatus,
    started_at: r.started_at ? new Date(r.started_at) : null,
  };
}

function scheduleSessionEndTimer(
  sessionId: number,
  roomCode: string,
  remainingMs: number
): void {
  clearSessionTimer(sessionId);
  const delay = Math.max(50, remainingMs);
  const timer = setTimeout(async () => {
    sessionTimers.delete(sessionId);
    try {
      const session = await loadSessionByRoomCode(roomCode);
      if (session && session.id === sessionId && session.status === 'active') {
        await finalizeSessionAndGradePending(session);
        await broadcastRoomState(roomCode);
      }
    } catch (err) {
      console.error(`Auto-close session timer failed for room ${roomCode}:`, err);
    }
  }, delay);

  sessionTimers.set(sessionId, timer);
}

export async function finalizeSessionAndGradePending(
  session: LoadedSession,
  endedAt = new Date()
): Promise<void> {
  clearSessionTimer(session.id);

  await withTransaction(async (conn) => {
    const [sessRows] = await conn.query<RowDataPacket[]>(
      `SELECT status, started_at, total_time_minutes FROM sessions WHERE id = ? LIMIT 1 FOR UPDATE`,
      [session.id]
    );
    if (sessRows.length === 0) return;

    const currentStatus = String(sessRows[0].status);
    if (currentStatus !== 'finished') {
      await conn.query(`UPDATE sessions SET status = 'finished' WHERE id = ?`, [session.id]);
    }

    const startedAtRaw = sessRows[0].started_at ? new Date(sessRows[0].started_at) : session.started_at;
    if (!startedAtRaw) {
      // Session was never started; leave participants as-is
      return;
    }

    const totalMinutes =
      sessRows[0].total_time_minutes !== null &&
      sessRows[0].total_time_minutes !== undefined &&
      Number(sessRows[0].total_time_minutes) > 0
        ? Number(sessRows[0].total_time_minutes)
        : session.total_time_minutes;

    const deadlineMs =
      totalMinutes && totalMinutes > 0
        ? startedAtRaw.getTime() + totalMinutes * 60_000
        : endedAt.getTime();
    const effectiveEndMs = Math.min(endedAt.getTime(), deadlineMs);

    const [pendingRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, draft_answers_json, created_at
       FROM participants
       WHERE session_id = ? AND status = 'in_progress'
       FOR UPDATE`,
      [session.id]
    );

    for (const pRow of pendingRows) {
      const participantId = Number(pRow.id);
      const draftAnswers = parseDraftAnswers(pRow.draft_answers_json);
      const { correctCount, gradedResponses } = gradeAnswersAgainstSnapshot(
        session.questions,
        draftAnswers
      );
      const totalScore = correctCount;

      const createdAtMs = new Date(pRow.created_at).getTime();
      const effectiveStartMs = Math.max(startedAtRaw.getTime(), createdAtMs);
      const completionTimeMs = Math.max(1, effectiveEndMs - effectiveStartMs);

      if (gradedResponses.length > 0) {
        const bulkValues = gradedResponses.map((item) => [
          session.id,
          participantId,
          item.questionId,
          item.selectedOption,
          item.isCorrect ? 1 : 0,
          item.pointsAwarded,
          endedAt,
        ]);
        await conn.query<ResultSetHeader>(
          `INSERT INTO responses (session_id, participant_id, question_id, selected_option, is_correct, points_awarded, answered_at)
           VALUES ?
           ON DUPLICATE KEY UPDATE
             selected_option = VALUES(selected_option),
             is_correct = VALUES(is_correct),
             points_awarded = VALUES(points_awarded),
             answered_at = VALUES(answered_at)`,
          [bulkValues]
        );
      }

      await conn.query(
        `UPDATE participants
         SET status = 'auto_submitted',
             total_score = ?,
             correct_count = ?,
             completion_time_ms = ?,
             submitted_at = ?
         WHERE id = ? AND status = 'in_progress'`,
        [totalScore, correctCount, completionTimeMs, endedAt, participantId]
      );
    }
  });
}

export async function reconcileSessionState(session: LoadedSession): Promise<LoadedSession> {
  if (session.status !== 'active' || !session.started_at || !session.total_time_minutes) {
    return session;
  }

  const limitWithGraceMs = session.total_time_minutes * 60_000 + SUBMISSION_GRACE_MS;
  const elapsedMs = Date.now() - session.started_at.getTime();

  if (elapsedMs >= limitWithGraceMs) {
    await finalizeSessionAndGradePending(session);
    return { ...session, status: 'finished' };
  }

  if (!sessionTimers.has(session.id)) {
    scheduleSessionEndTimer(session.id, session.room_code, limitWithGraceMs - elapsedMs);
  }

  return session;
}

async function fetchSessionParticipants(sessionId: number, totalQuestions: number): Promise<{
  rankings: LeaderboardEntry[];
  hostParticipants: HostParticipantRow[];
}> {
  const [rows] = await dbQuery<RowDataPacket[]>(
    `SELECT id, student_name, roll_number, status, total_score, correct_count,
            completion_time_ms, submitted_at, created_at
     FROM participants
     WHERE session_id = ?
     ORDER BY
       CASE WHEN status IN ('submitted', 'auto_submitted') THEN 0 ELSE 1 END ASC,
       correct_count DESC,
       total_score DESC,
       COALESCE(completion_time_ms, 2147483647) ASC,
       id ASC`,
    [sessionId]
  );

  const rankings: LeaderboardEntry[] = [];
  const hostParticipants: HostParticipantRow[] = [];

  let rankCounter = 0;
  for (const r of rows) {
    const status = String(r.status) as ParticipantStatus;
    const isSubmitted = isSubmittedStatus(status);
    const rank = isSubmitted ? ++rankCounter : null;
    const completionTimeMs =
      r.completion_time_ms !== null && r.completion_time_ms !== undefined
        ? Number(r.completion_time_ms)
        : null;
    const submittedAt = r.submitted_at ? new Date(r.submitted_at).toISOString() : null;

    if (isSubmitted && rank !== null) {
      rankings.push({
        rank,
        participant_id: Number(r.id),
        student_name: String(r.student_name),
        roll_number: String(r.roll_number),
        status,
        total_score: Number(r.total_score),
        correct_count: Number(r.correct_count),
        total_questions: totalQuestions,
        completion_time_ms: completionTimeMs,
        submitted_at: submittedAt,
      });
    }

    hostParticipants.push({
      id: Number(r.id),
      student_name: String(r.student_name),
      roll_number: String(r.roll_number),
      status,
      rank,
      total_score: Number(r.total_score),
      correct_count: Number(r.correct_count),
      completion_time_ms: completionTimeMs,
      submitted_at: submittedAt,
      created_at: new Date(r.created_at).toISOString(),
    });
  }

  return { rankings, hostParticipants };
}

export async function buildRoomStates(roomCode: string): Promise<{
  publicState: RoomPublicState;
  hostState: HostRoomState;
} | null> {
  const rawSession = await loadSessionByRoomCode(roomCode);
  if (!rawSession) return null;

  const session = await reconcileSessionState(rawSession);
  const totalQuestions = session.questions.length;
  const { rankings, hostParticipants } = await fetchSessionParticipants(
    session.id,
    totalQuestions
  );

  const participantCount = hostParticipants.length;
  const submittedCount = rankings.length;
  const inProgressCount = Math.max(0, participantCount - submittedCount);

  const startedAtMs = session.started_at ? session.started_at.getTime() : null;
  const endsAtMs =
    startedAtMs && session.total_time_minutes
      ? startedAtMs + session.total_time_minutes * 60_000
      : null;

  const isStarted = session.status === 'active' || session.status === 'finished';
  const publicQuestions: PublicQuestion[] = isStarted
    ? session.questions.map((q) => ({
        id: q.id,
        order_index: q.order_index,
        question_text: q.question_text,
        options: q.options,
      }))
    : [];

  const answerKey =
    session.status === 'finished'
      ? session.questions.map((q) => ({
          id: q.id,
          correct_option_index: q.correct_option_index,
          explanation: q.explanation ?? null,
        }))
      : [];

  const publicState: RoomPublicState = {
    sessionId: session.id,
    roomCode: session.room_code,
    quizTitle: session.quiz_title,
    status: session.status,
    totalTimeMinutes: session.total_time_minutes,
    shuffleQuestions: session.shuffle_questions,
    rulesText: session.rules_text,
    startedAtMs,
    endsAtMs,
    serverNowMs: Date.now(),
    totalQuestions,
    participantCount,
    inProgressCount,
    submittedCount,
    questions: publicQuestions,
    answerKey,
    top5: rankings.slice(0, 5),
    rankings,
  };

  const hostState: HostRoomState = {
    ...publicState,
    roomName: session.room_name,
    participants: hostParticipants,
  };

  return { publicState, hostState };
}

export async function buildPersonalStudentState(
  roomCode: string,
  sessionToken: string
): Promise<{
  personalState: StudentPersonalState;
  answerKey: Array<{ id: number; correct_option_index: number; explanation: string | null }>;
} | null> {
  const rawSession = await loadSessionByRoomCode(roomCode);
  if (!rawSession) return null;

  const session = await reconcileSessionState(rawSession);
  const totalQuestions = session.questions.length;

  const [pRows] = await dbQuery<RowDataPacket[]>(
    `SELECT id, student_name, roll_number, session_token, status, draft_answers_json,
            total_score, correct_count, completion_time_ms, submitted_at
     FROM participants
     WHERE session_id = ?
     ORDER BY
       CASE WHEN status IN ('submitted', 'auto_submitted') THEN 0 ELSE 1 END ASC,
       correct_count DESC,
       total_score DESC,
       COALESCE(completion_time_ms, 2147483647) ASC,
       id ASC`,
    [session.id]
  );

  const meRow = pRows.find((r) => String(r.session_token) === sessionToken);
  if (!meRow) return null;

  const participantId = Number(meRow.id);
  const status = String(meRow.status) as ParticipantStatus;
  const submittedRows = pRows.filter((r) => isSubmittedStatus(String(r.status)));
  const rankIdx = submittedRows.findIndex((r) => Number(r.id) === participantId);
  const rank = rankIdx !== -1 ? rankIdx + 1 : null;

  const [respRows] = await dbQuery<RowDataPacket[]>(
    `SELECT question_id, selected_option FROM responses WHERE participant_id = ? AND session_id = ?`,
    [participantId, session.id]
  );
  const myAnswers: Record<number, number> = {};
  for (const r of respRows) {
    myAnswers[Number(r.question_id)] = Number(r.selected_option);
  }
  if (!isSubmittedStatus(status) && Object.keys(myAnswers).length === 0) {
    const drafts = parseDraftAnswers(meRow.draft_answers_json);
    for (const [qId, opt] of Object.entries(drafts)) {
      myAnswers[Number(qId)] = opt;
    }
  }

  const revealAnswerKey = isSubmittedStatus(status) || session.status === 'finished';
  const answerKey = revealAnswerKey
    ? session.questions.map((q) => ({
        id: q.id,
        correct_option_index: q.correct_option_index,
        explanation: q.explanation ?? null,
      }))
    : [];

  return {
    personalState: {
      participantId,
      studentName: String(meRow.student_name),
      rollNumber: String(meRow.roll_number),
      status,
      totalScore: Number(meRow.total_score),
      correctCount: Number(meRow.correct_count),
      totalQuestions,
      completionTimeMs:
        meRow.completion_time_ms !== null && meRow.completion_time_ms !== undefined
          ? Number(meRow.completion_time_ms)
          : null,
      submittedAt: meRow.submitted_at ? new Date(meRow.submitted_at).toISOString() : null,
      rank,
      totalSubmitted: submittedRows.length,
      totalParticipants: pRows.length,
      myAnswers,
      questionOrder: computeParticipantQuestionOrder(
        session.id,
        participantId,
        session.questions,
        session.shuffle_questions
      ),
    },
    answerKey,
  };
}

/**
 * Broadcasts room:state & host:state using only 2 SQL queries total (NO N+1 per-participant loop!).
 * For session-level transitions (finished / started), emits a lightweight event so clients stay synced.
 */
export async function broadcastRoomState(roomCode: string): Promise<void> {
  if (!ioInstance) return;
  const states = await buildRoomStates(roomCode);
  if (!states) return;

  const normalized = states.publicState.roomCode;
  ioInstance.to(`room:${normalized}`).emit('room:state', states.publicState);
  ioInstance.to(`host:${normalized}`).emit('host:state', states.hostState);
}

/**
 * Coalesces rapid bursts of broadcast triggers (e.g. 50 students submitting in the same second)
 * so the TiDB pool stays cool and submit ACKs never block on broadcasts.
 */
export function scheduleBroadcastRoomState(roomCode: string, delayMs = 80): void {
  if (!ioInstance) return;
  const normalized = roomCode.trim().toUpperCase();
  if (broadcastTimers.has(normalized)) return;

  const timer = setTimeout(async () => {
    broadcastTimers.delete(normalized);
    if (broadcastInFlight.has(normalized)) {
      broadcastPending.add(normalized);
      return;
    }
    broadcastInFlight.add(normalized);
    try {
      await broadcastRoomState(normalized);
    } catch (err) {
      console.error(`Broadcast failed for room ${normalized}:`, err);
    } finally {
      broadcastInFlight.delete(normalized);
      if (broadcastPending.delete(normalized)) {
        scheduleBroadcastRoomState(normalized, 80);
      }
    }
  }, delayMs);

  broadcastTimers.set(normalized, timer);
}

export async function startQuizSession(
  roomCode: string,
  teacherId: number
): Promise<HostRoomState> {
  const session = await loadSessionByRoomCode(roomCode);
  if (!session || session.teacher_id !== teacherId) {
    throw new Error('Room not found or unauthorized');
  }
  if (session.questions.length === 0) {
    throw new Error('This quiz has no questions');
  }
  if (session.status === 'finished') {
    throw new Error('This session has already ended');
  }
  if (session.status === 'active') {
    const current = await buildRoomStates(session.room_code);
    return current!.hostState;
  }

  const startedAt = new Date();
  await dbQuery(
    `UPDATE sessions SET status = 'active', started_at = ? WHERE id = ?`,
    [startedAt, session.id]
  );

  if (session.total_time_minutes && session.total_time_minutes > 0) {
    scheduleSessionEndTimer(
      session.id,
      session.room_code,
      session.total_time_minutes * 60_000 + SUBMISSION_GRACE_MS
    );
  }

  await broadcastRoomState(session.room_code);
  const states = await buildRoomStates(session.room_code);
  return states!.hostState;
}

const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return code;
}

export function normalizeRoomName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 120);
}

export async function createSessionForQuiz(params: {
  quizId: number;
  teacherId: number;
  roomName?: string | null;
}): Promise<{
  id: number;
  quizId: number;
  roomCode: string;
  roomName: string | null;
  status: SessionStatus;
  totalTimeMinutes: number | null;
}> {
  const { quizId, teacherId } = params;
  const cleanRoomName = normalizeRoomName(params.roomName);

  const [quizOwnerRows] = await dbQuery<RowDataPacket[]>(
    `SELECT id FROM quizzes WHERE id = ? AND teacher_id = ? LIMIT 1`,
    [quizId, teacherId]
  );

  if (quizOwnerRows.length === 0) {
    const err = new Error('Quiz not found') as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }

  const snapshot = await loadQuizSnapshotData(quizId);
  if (!snapshot || snapshot.questions.length === 0) {
    const err = new Error('Add at least 1 question before hosting a live quiz') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const snapshotJson = JSON.stringify(snapshot.questions);

  let insertedId = 0;
  let roomCode = '';
  for (let attempt = 0; attempt < 10; attempt++) {
    roomCode = generateRoomCode();
    try {
      const [result] = await dbQuery<ResultSetHeader>(
        `INSERT INTO sessions (quiz_id, room_code, room_name, status, total_time_minutes, shuffle_questions_snapshot, rules_snapshot, quiz_title_snapshot, questions_snapshot_json)
         VALUES (?, ?, ?, 'waiting', ?, ?, ?, ?, ?)`,
        [
          quizId,
          roomCode,
          cleanRoomName,
          snapshot.totalTimeMinutes,
          snapshot.shuffleQuestions ? 1 : 0,
          snapshot.showRules ? snapshot.rulesText : null,
          snapshot.title,
          snapshotJson,
        ]
      );
      insertedId = result.insertId;
      break;
    } catch (err: unknown) {
      const mysqlErr = err as { code?: string };
      if (mysqlErr?.code !== 'ER_DUP_ENTRY') {
        throw err;
      }
    }
  }

  if (!insertedId) {
    throw new Error('Failed to allocate a unique room code');
  }

  return {
    id: insertedId,
    quizId,
    roomCode,
    roomName: cleanRoomName,
    status: 'waiting',
    totalTimeMinutes: snapshot.totalTimeMinutes,
  };
}

export async function renameSessionRoom(
  roomCode: string,
  teacherId: number,
  roomName: string | null
): Promise<HostRoomState> {
  const session = await loadSessionByRoomCode(roomCode);
  if (!session || session.teacher_id !== teacherId) {
    const err = new Error('Live session not found') as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }

  const cleanRoomName = normalizeRoomName(roomName);
  await dbQuery(`UPDATE sessions SET room_name = ? WHERE id = ?`, [cleanRoomName, session.id]);

  const states = await buildRoomStates(session.room_code);
  if (ioInstance && states) {
    ioInstance.to(`host:${session.room_code}`).emit('host:state', states.hostState);
  }
  return states!.hostState;
}

export async function deleteSessionRoom(
  roomCode: string,
  teacherId: number
): Promise<{ roomCode: string }> {
  const session = await loadSessionByRoomCode(roomCode);
  if (!session || session.teacher_id !== teacherId) {
    const err = new Error('Live session not found') as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }

  clearSessionTimer(session.id);
  snapshotMetaCache.delete(session.room_code);

  // Notify any connected students and host tabs before deleting from TiDB
  if (ioInstance) {
    ioInstance.to(`room:${session.room_code}`).emit('session:deleted', {
      roomCode: session.room_code,
      message: 'This quiz room has been closed and deleted by the host.',
    });
  }

  await dbQuery(`DELETE FROM sessions WHERE id = ?`, [session.id]);
  return { roomCode: session.room_code };
}

export async function finishQuizSession(
  roomCode: string,
  teacherId: number
): Promise<HostRoomState> {
  const session = await loadSessionByRoomCode(roomCode);
  if (!session || session.teacher_id !== teacherId) {
    throw new Error('Room not found or unauthorized');
  }

  await finalizeSessionAndGradePending(session);
  await broadcastRoomState(session.room_code);

  const states = await buildRoomStates(session.room_code);
  return states!.hostState;
}

export async function saveParticipantDraftAnswers(params: {
  roomCode: string;
  sessionToken: string;
  answers: Record<string, number>;
}): Promise<{ saved: boolean; status: SessionStatus }> {
  const rawSession = await loadSessionByRoomCode(params.roomCode);
  if (!rawSession) {
    throw new Error('Room not found');
  }
  const session = await reconcileSessionState(rawSession);
  if (session.status !== 'active') {
    return { saved: false, status: session.status };
  }

  const validQuestionIds = new Set(session.questions.map((q) => String(q.id)));
  const cleaned: Record<string, number> = {};
  for (const [qId, opt] of Object.entries(params.answers || {})) {
    if (!validQuestionIds.has(String(qId))) continue;
    const n = Number(opt);
    if (Number.isInteger(n) && n >= 0 && n <= 3) {
      cleaned[String(qId)] = n;
    }
  }

  await dbQuery(
    `UPDATE participants
     SET draft_answers_json = ?
     WHERE session_id = ? AND session_token = ? AND status = 'in_progress'`,
    [JSON.stringify(cleaned), session.id, params.sessionToken]
  );

  return { saved: true, status: session.status };
}

export async function submitStudentQuiz(params: {
  roomCode: string;
  sessionToken: string;
  answers: Record<string, number>;
}): Promise<{
  personalState: StudentPersonalState;
  answerKey: Array<{ id: number; correct_option_index: number; explanation: string | null }>;
  roomState: RoomPublicState;
}> {
  const { roomCode, sessionToken, answers } = params;
  const rawSession = await loadSessionByRoomCode(roomCode);
  if (!rawSession) {
    throw new Error('Room not found');
  }

  const session = await reconcileSessionState(rawSession);

  // Idempotent return if participant was already submitted or auto-submitted
  const existingCheck = await buildPersonalStudentState(session.room_code, sessionToken);
  if (!existingCheck) {
    throw new Error('Invalid student session token');
  }
  if (isSubmittedStatus(existingCheck.personalState.status)) {
    const states = await buildRoomStates(session.room_code);
    return {
      personalState: existingCheck.personalState,
      answerKey: existingCheck.answerKey,
      roomState: states!.publicState,
    };
  }

  if (session.status !== 'active' || !session.started_at) {
    throw new Error('Quiz submissions are closed for this session');
  }

  const submittedAt = new Date();
  if (session.total_time_minutes && session.total_time_minutes > 0) {
    const deadlineMs =
      session.started_at.getTime() + session.total_time_minutes * 60_000 + SUBMISSION_GRACE_MS;
    if (submittedAt.getTime() > deadlineMs) {
      await finalizeSessionAndGradePending(session, submittedAt);
      scheduleBroadcastRoomState(session.room_code, 50);
      const afterFinalize = await buildPersonalStudentState(session.room_code, sessionToken);
      const states = await buildRoomStates(session.room_code);
      if (afterFinalize && isSubmittedStatus(afterFinalize.personalState.status)) {
        return {
          personalState: afterFinalize.personalState,
          answerKey: afterFinalize.answerKey,
          roomState: states!.publicState,
        };
      }
      throw new Error('Time has expired — submissions are now closed');
    }
  }

  // Grade strictly against the immutable session snapshot
  const { correctCount, gradedResponses } = gradeAnswersAgainstSnapshot(
    session.questions,
    answers
  );
  const totalScore = correctCount;

  // Lookup participant cleanly WITHOUT FOR UPDATE so concurrent classroom submits never serialize or deadlock
  const [pRows] = await dbQuery<RowDataPacket[]>(
    `SELECT id, student_name, roll_number, status, created_at FROM participants WHERE session_id = ? AND session_token = ? LIMIT 1`,
    [session.id, sessionToken]
  );
  if (pRows.length === 0) {
    throw new Error('Invalid student session token');
  }

  const pRow = pRows[0];
  const participantId = Number(pRow.id);

  if (!isSubmittedStatus(String(pRow.status))) {
    const createdAtMs = new Date(pRow.created_at).getTime();
    const effectiveStartMs = Math.max(session.started_at.getTime(), createdAtMs);
    const completionTimeMs = Math.max(1, submittedAt.getTime() - effectiveStartMs);

    await withTransaction(async (conn) => {
      // Atomic conditional update guarantees exactly-once transition with zero range-lock contention
      const [upd] = await conn.query<ResultSetHeader>(
        `UPDATE participants
         SET status = 'submitted',
             draft_answers_json = ?,
             total_score = ?,
             correct_count = ?,
             completion_time_ms = ?,
             submitted_at = ?
         WHERE id = ? AND status = 'in_progress'`,
        [
          JSON.stringify(answers || {}),
          totalScore,
          correctCount,
          completionTimeMs,
          submittedAt,
          participantId,
        ]
      );

      if (upd.affectedRows === 1 && gradedResponses.length > 0) {
        const bulkValues = gradedResponses.map((item) => [
          session.id,
          participantId,
          item.questionId,
          item.selectedOption,
          item.isCorrect ? 1 : 0,
          item.pointsAwarded,
          submittedAt,
        ]);
        await conn.query<ResultSetHeader>(
          `INSERT INTO responses (session_id, participant_id, question_id, selected_option, is_correct, points_awarded, answered_at)
           VALUES ?
           ON DUPLICATE KEY UPDATE
             selected_option = VALUES(selected_option),
             is_correct = VALUES(is_correct),
             points_awarded = VALUES(points_awarded),
             answered_at = VALUES(answered_at)`,
          [bulkValues]
        );
      }
    });
  }

  // Compute both the submitting student's exact personal state and roomState from ONE single participants query
  const { rankings, hostParticipants } = await fetchSessionParticipants(
    session.id,
    session.questions.length
  );
  const totalParticipants = hostParticipants.length;
  const submittedCount = rankings.length;
  const inProgressCount = Math.max(0, totalParticipants - submittedCount);
  const myEntry = rankings.find((r) => r.participant_id === participantId);

  const startedAtMs = session.started_at ? session.started_at.getTime() : null;
  const endsAtMs =
    startedAtMs && session.total_time_minutes
      ? startedAtMs + session.total_time_minutes * 60_000
      : null;

  const publicQuestions: PublicQuestion[] = session.questions.map((q) => ({
    id: q.id,
    order_index: q.order_index,
    question_text: q.question_text,
    options: q.options,
  }));

  const answerKey = session.questions.map((q) => ({
    id: q.id,
    correct_option_index: q.correct_option_index,
    explanation: q.explanation ?? null,
  }));

  const myAnswersMap: Record<number, number> = {};
  for (const item of gradedResponses) {
    myAnswersMap[item.questionId] = item.selectedOption;
  }

  const finalPersonalState: StudentPersonalState = {
    participantId,
    studentName: myEntry ? myEntry.student_name : String(pRow.student_name || ''),
    rollNumber: myEntry ? myEntry.roll_number : String(pRow.roll_number || ''),
    status: myEntry ? myEntry.status : 'submitted',
    totalScore: myEntry ? myEntry.total_score : totalScore,
    correctCount: myEntry ? myEntry.correct_count : correctCount,
    totalQuestions: session.questions.length,
    completionTimeMs: myEntry ? myEntry.completion_time_ms : null,
    submittedAt: myEntry ? myEntry.submitted_at : submittedAt.toISOString(),
    rank: myEntry ? myEntry.rank : null,
    totalSubmitted: submittedCount,
    totalParticipants,
    myAnswers: myAnswersMap,
    questionOrder: computeParticipantQuestionOrder(
      session.id,
      participantId,
      session.questions,
      session.shuffle_questions
    ),
  };

  const finalPublicState: RoomPublicState = {
    sessionId: session.id,
    roomCode: session.room_code,
    quizTitle: session.quiz_title,
    status: session.status,
    totalTimeMinutes: session.total_time_minutes,
    shuffleQuestions: session.shuffle_questions,
    rulesText: session.rules_text,
    startedAtMs,
    endsAtMs,
    serverNowMs: Date.now(),
    totalQuestions: session.questions.length,
    participantCount: totalParticipants,
    inProgressCount,
    submittedCount,
    questions: publicQuestions,
    answerKey: [],
    top5: rankings.slice(0, 5),
    rankings,
  };

  if (ioInstance) {
    ioInstance.to(`participant:${participantId}`).emit('student:personal', {
      personalState: finalPersonalState,
      answerKey,
    });
    scheduleBroadcastRoomState(session.room_code, 80);
  }

  return {
    personalState: finalPersonalState,
    answerKey,
    roomState: finalPublicState,
  };
}
