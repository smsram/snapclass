import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbQuery } from '../db/pool';
import {
  AuthenticatedRequest,
  requireTeacherAuth,
  signHostSocketToken,
} from '../middleware/auth';
import {
  buildPersonalStudentState,
  buildRoomStates,
  createSessionForQuiz,
  deleteSessionRoom,
  finishQuizSession,
  isSubmittedStatus,
  loadQuizSnapshotData,
  loadSessionByRoomCode,
  parseSnapshotQuestions,
  reconcileSessionState,
  renameSessionRoom,
  saveParticipantDraftAnswers,
  scheduleBroadcastRoomState,
  startQuizSession,
  submitStudentQuiz,
} from '../services/roomEngine';

const router = Router();

function escapeCsvCell(value: string | number): string {
  let str = String(value ?? '');
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatDurationMs(ms: number | null): string {
  if (ms === null || ms === undefined) return '';
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

const createSessionSchema = z.object({
  quizId: z.number().int().positive(),
  roomName: z.string().max(120).optional().nullable(),
});

const renameSessionSchema = z.object({
  roomName: z.string().max(120).nullable(),
});

const joinSessionSchema = z.object({
  studentName: z
    .string()
    .trim()
    .min(1, 'Please enter your name')
    .max(120, 'Name must be under 120 characters'),
  rollNumber: z
    .string()
    .trim()
    .min(1, 'Please enter your Roll Number / Student ID')
    .max(64, 'Roll Number must be under 64 characters'),
});

const rejoinSchema = z.object({
  sessionToken: z.string().trim().min(10),
});

const submitQuizSchema = z.object({
  sessionToken: z.string().trim().min(10),
  answers: z.record(z.string(), z.number().int().min(0).max(3)),
});

// Teacher: create a brand-new live session with an immutable quiz snapshot & optional room name
router.post('/', requireTeacherAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = createSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid quizId is required' });
      return;
    }

    const session = await createSessionForQuiz({
      quizId: parsed.data.quizId,
      teacherId: req.teacher!.teacherId,
      roomName: parsed.data.roomName,
    });

    res.status(201).json({
      session,
      hostSocketToken: signHostSocketToken(req.teacher!.teacherId, session.roomCode),
    });
  } catch (err) {
    const typed = err as Error & { statusCode?: number };
    const status = typed.statusCode || 500;
    if (status === 500) console.error('Create session error:', err);
    res.status(status).json({ error: typed.message || 'Failed to launch live quiz session' });
  }
});

// Teacher: rename room
router.patch('/:roomCode', requireTeacherAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const roomCode = String(req.params.roomCode || '').trim().toUpperCase();
    const parsed = renameSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid room name (max 120 characters)' });
      return;
    }

    const hostState = await renameSessionRoom(
      roomCode,
      req.teacher!.teacherId,
      parsed.data.roomName
    );
    res.json({ hostState });
  } catch (err) {
    const typed = err as Error & { statusCode?: number };
    const status = typed.statusCode || 500;
    if (status === 500) console.error('Rename session error:', err);
    res.status(status).json({ error: typed.message || 'Failed to rename room' });
  }
});

// Teacher: delete room & broadcast session:deleted to connected clients
router.delete('/:roomCode', requireTeacherAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const roomCode = String(req.params.roomCode || '').trim().toUpperCase();
    await deleteSessionRoom(roomCode, req.teacher!.teacherId);
    res.json({ ok: true });
  } catch (err) {
    const typed = err as Error & { statusCode?: number };
    const status = typed.statusCode || 500;
    if (status === 500) console.error('Delete session error:', err);
    res.status(status).json({ error: typed.message || 'Failed to delete room' });
  }
});

// Teacher: get host state & socket auth token for a room
router.get('/:roomCode/host', requireTeacherAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const roomCode = String(req.params.roomCode || '').trim().toUpperCase();
    const loaded = await loadSessionByRoomCode(roomCode);

    if (!loaded || loaded.teacher_id !== req.teacher!.teacherId) {
      res.status(404).json({ error: 'Live session not found' });
      return;
    }

    const states = await buildRoomStates(roomCode);
    if (!states) {
      res.status(404).json({ error: 'Live session not found' });
      return;
    }

    res.json({
      hostState: states.hostState,
      hostSocketToken: signHostSocketToken(req.teacher!.teacherId, loaded.room_code),
    });
  } catch (err) {
    console.error('Get host room error:', err);
    res.status(500).json({ error: 'Failed to load host room' });
  }
});

// Teacher: REST control endpoint (start / finish)
router.post('/:roomCode/control', requireTeacherAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const roomCode = String(req.params.roomCode || '').trim().toUpperCase();
    const action = String(req.body?.action || '');
    const teacherId = req.teacher!.teacherId;

    let hostState;
    if (action === 'start') {
      hostState = await startQuizSession(roomCode, teacherId);
    } else if (action === 'finish') {
      hostState = await finishQuizSession(roomCode, teacherId);
    } else {
      res.status(400).json({ error: 'Unknown control action' });
      return;
    }

    res.json({ hostState });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Control action failed';
    res.status(400).json({ error: msg });
  }
});

// Student / Public: check if a room exists and fetch current room state
router.get('/:roomCode/public', async (req: Request, res: Response) => {
  try {
    const roomCode = String(req.params.roomCode || '').trim().toUpperCase();
    if (!roomCode) {
      res.status(400).json({ error: 'Room code is required' });
      return;
    }

    const states = await buildRoomStates(roomCode);
    if (!states) {
      res.status(404).json({ error: 'Room not found. Check the 6-character code on the screen.' });
      return;
    }

    res.json({
      roomState: states.publicState,
    });
  } catch (err) {
    console.error('Public room lookup error:', err);
    res.status(500).json({ error: 'Failed to look up room' });
  }
});

// Student: join room with Name + Roll Number
router.post('/:roomCode/join', async (req: Request, res: Response) => {
  try {
    const roomCode = String(req.params.roomCode || '').trim().toUpperCase();
    const parsed = joinSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid join details' });
      return;
    }

    const rawSession = await loadSessionByRoomCode(roomCode);
    if (!rawSession) {
      res.status(404).json({ error: 'Room not found. Verify the 6-character code.' });
      return;
    }
    const session = await reconcileSessionState(rawSession);

    if (session.status === 'finished') {
      res.status(400).json({ error: 'This quiz session has already finished.' });
      return;
    }

    const studentName = parsed.data.studentName;
    const rollNumber = parsed.data.rollNumber.trim().replace(/\s+/g, ' ').toUpperCase();
    const sessionToken = crypto.randomUUID();

    // Case-insensitive & trimmed duplicate roll enforcement
    const [existingRoll] = await dbQuery<RowDataPacket[]>(
      `SELECT id FROM participants WHERE session_id = ? AND UPPER(TRIM(roll_number)) = ? LIMIT 1`,
      [session.id, rollNumber]
    );
    if (existingRoll.length > 0) {
      res.status(409).json({
        error: 'This Roll Number / ID is already registered in this session.',
      });
      return;
    }

    try {
      await dbQuery<ResultSetHeader>(
        `INSERT INTO participants (session_id, student_name, roll_number, session_token, status, total_score, correct_count)
         VALUES (?, ?, ?, ?, 'in_progress', 0, 0)`,
        [session.id, studentName, rollNumber, sessionToken]
      );
    } catch (err: unknown) {
      const mysqlErr = err as { code?: string };
      if (mysqlErr?.code === 'ER_DUP_ENTRY') {
        res.status(409).json({
          error: 'This Roll Number / ID is already registered in this session.',
        });
        return;
      }
      throw err;
    }

    scheduleBroadcastRoomState(session.room_code, 60);

    const states = await buildRoomStates(session.room_code);
    const built = await buildPersonalStudentState(session.room_code, sessionToken);

    res.status(201).json({
      sessionToken,
      roomState: states?.publicState,
      personalState: built?.personalState,
      answerKey: built?.answerKey || [],
    });
  } catch (err) {
    console.error('Join room error:', err);
    res.status(500).json({ error: 'Failed to join session' });
  }
});

// Student: restore state from localStorage sessionToken
router.post('/:roomCode/rejoin', async (req: Request, res: Response) => {
  try {
    const roomCode = String(req.params.roomCode || '').trim().toUpperCase();
    const parsed = rejoinSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid session token' });
      return;
    }

    const built = await buildPersonalStudentState(roomCode, parsed.data.sessionToken);
    if (!built) {
      res.status(404).json({ error: 'No participant found for this token' });
      return;
    }

    const states = await buildRoomStates(roomCode);
    res.json({
      roomState: states?.publicState,
      personalState: built.personalState,
      answerKey: built.answerKey,
    });
  } catch (err) {
    console.error('Rejoin error:', err);
    res.status(500).json({ error: 'Failed to restore session' });
  }
});

// Student: sync in-progress draft answers periodically
router.post('/:roomCode/draft', async (req: Request, res: Response) => {
  try {
    const roomCode = String(req.params.roomCode || '').trim().toUpperCase();
    const parsed = submitQuizSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid draft payload' });
      return;
    }

    const result = await saveParticipantDraftAnswers({
      roomCode,
      sessionToken: parsed.data.sessionToken,
      answers: parsed.data.answers,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to sync draft answers';
    res.status(400).json({ error: message });
  }
});

// Student: submit all self-paced answers at once
router.post('/:roomCode/submit', async (req: Request, res: Response) => {
  try {
    const roomCode = String(req.params.roomCode || '').trim().toUpperCase();
    const parsed = submitQuizSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid quiz submission payload' });
      return;
    }

    const result = await submitStudentQuiz({
      roomCode,
      sessionToken: parsed.data.sessionToken,
      answers: parsed.data.answers,
    });

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to submit quiz';
    res.status(400).json({ error: message });
  }
});

async function fetchSessionAnalytics(sessionId: number, teacherId: number) {
  const [sessionRows] = await dbQuery<RowDataPacket[]>(
    `SELECT s.id, s.quiz_id, s.room_code, s.room_name, s.status, s.total_time_minutes, s.started_at, s.created_at,
            s.questions_snapshot_json,
            COALESCE(NULLIF(s.quiz_title_snapshot, ''), q.title) AS quiz_title,
            q.teacher_id
     FROM sessions s
     INNER JOIN quizzes q ON q.id = s.quiz_id
     WHERE s.id = ? AND q.teacher_id = ?
     LIMIT 1`,
    [sessionId, teacherId]
  );

  if (sessionRows.length === 0) return null;
  const s = sessionRows[0];

  let questions = parseSnapshotQuestions(s.questions_snapshot_json);
  if (questions.length === 0 && !s.questions_snapshot_json) {
    const fallback = await loadQuizSnapshotData(Number(s.quiz_id));
    if (fallback) questions = fallback.questions;
  }

  const [participantRows] = await dbQuery<RowDataPacket[]>(
    `SELECT p.id, p.student_name, p.roll_number, p.status, p.total_score, p.correct_count,
            p.completion_time_ms, p.submitted_at,
            COUNT(r.id) AS answered_count
     FROM participants p
     LEFT JOIN responses r ON r.participant_id = p.id AND r.session_id = p.session_id
     WHERE p.session_id = ?
     GROUP BY p.id, p.student_name, p.roll_number, p.status, p.total_score, p.correct_count,
              p.completion_time_ms, p.submitted_at
     ORDER BY
       CASE WHEN p.status IN ('submitted', 'auto_submitted') THEN 0 ELSE 1 END ASC,
       p.correct_count DESC,
       p.total_score DESC,
       COALESCE(p.completion_time_ms, 2147483647) ASC,
       p.id ASC`,
    [sessionId]
  );

  const totalQuestions = questions.length;
  let rankCounter = 0;
  const results = participantRows.map((row) => {
    const status = String(row.status);
    const isSubmitted = isSubmittedStatus(status);
    const rank = isSubmitted ? ++rankCounter : null;
    const correctCount = Number(row.correct_count || 0);
    const answeredCount = Number(row.answered_count || 0);
    const accuracyPercent =
      totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

    return {
      rank,
      participant_id: Number(row.id),
      student_name: String(row.student_name),
      roll_number: String(row.roll_number),
      status,
      total_score: Number(row.total_score),
      correct_count: correctCount,
      answered_count: answeredCount,
      accuracy_percent: accuracyPercent,
      completion_time_ms:
        row.completion_time_ms !== null && row.completion_time_ms !== undefined
          ? Number(row.completion_time_ms)
          : null,
      submitted_at: row.submitted_at ? new Date(row.submitted_at).toISOString() : null,
    };
  });

  return {
    session: {
      id: Number(s.id),
      quiz_id: Number(s.quiz_id),
      quiz_title: String(s.quiz_title),
      room_code: String(s.room_code),
      room_name: s.room_name ? String(s.room_name) : null,
      status: String(s.status),
      total_time_minutes:
        s.total_time_minutes !== null && s.total_time_minutes !== undefined && Number(s.total_time_minutes) > 0
          ? Number(s.total_time_minutes)
          : null,
      created_at: s.created_at,
      total_questions: totalQuestions,
      participant_count: results.length,
      submitted_count: results.filter((r) => isSubmittedStatus(r.status)).length,
    },
    results,
  };
}

// Teacher: session analytics
router.get('/:sessionId/results', requireTeacherAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const sessionId = Number(req.params.sessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      res.status(400).json({ error: 'Invalid session ID' });
      return;
    }

    const analytics = await fetchSessionAnalytics(sessionId, req.teacher!.teacherId);
    if (!analytics) {
      res.status(404).json({ error: 'Session results not found' });
      return;
    }

    res.json(analytics);
  } catch (err) {
    console.error('Get results error:', err);
    res.status(500).json({ error: 'Failed to load session results' });
  }
});

// Teacher: UTF-8 BOM CSV export
router.get('/:sessionId/results.csv', requireTeacherAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const sessionId = Number(req.params.sessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      res.status(400).json({ error: 'Invalid session ID' });
      return;
    }

    const analytics = await fetchSessionAnalytics(sessionId, req.teacher!.teacherId);
    if (!analytics) {
      res.status(404).json({ error: 'Session results not found' });
      return;
    }

    const headers = [
      'Rank',
      'Status',
      'Student Name',
      'Roll Number / ID',
      'Score',
      'Total Questions',
      'Accuracy (%)',
      'Completion Time',
      'Submitted At',
    ];

    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const row of analytics.results) {
      const statusLabel =
        row.status === 'submitted'
          ? 'Submitted'
          : row.status === 'auto_submitted'
          ? 'Auto-Submitted'
          : 'In Progress';
      lines.push(
        [
          row.rank ?? '-',
          statusLabel,
          row.student_name,
          row.roll_number,
          row.correct_count,
          analytics.session.total_questions,
          row.accuracy_percent,
          isSubmittedStatus(row.status) ? formatDurationMs(row.completion_time_ms) : 'In Progress',
          row.submitted_at ? new Date(row.submitted_at).toISOString() : '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    const safeTitle =
      analytics.session.quiz_title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40) || 'snapclass-results';

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeTitle}-${analytics.session.room_code}.csv"`
    );
    res.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (err) {
    console.error('CSV export error:', err);
    res.status(500).json({ error: 'Failed to export CSV' });
  }
});

export default router;
