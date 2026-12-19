import { Router, Response } from 'express';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbQuery, withTransaction } from '../db/pool';
import { normalizeRulesText } from '../constants/rules';
import { AuthenticatedRequest, requireTeacherAuth, signHostSocketToken } from '../middleware/auth';
import { createSessionForQuiz } from '../services/roomEngine';

const router = Router();

const questionSchema = z.object({
  id: z.number().int().positive().optional(),
  question_text: z.string().trim().min(1, 'Question text cannot be empty').max(2000),
  options: z
    .array(z.string().trim().min(1, 'All 4 options must be non-empty').max(500))
    .length(4, 'Each question must have exactly 4 options'),
  correct_option_index: z.number().int().min(0).max(3),
  explanation: z.string().trim().max(1000).optional().nullable(),
});

const quizPayloadSchema = z.object({
  title: z.string().trim().min(1, 'Quiz title is required').max(255),
  total_time_minutes: z
    .number()
    .int()
    .min(0, 'Time limit must be 0 or greater')
    .max(300, 'Maximum quiz duration is 300 minutes')
    .nullable()
    .optional(),
  shuffle_questions: z.boolean().optional().default(false),
  show_rules: z.boolean().optional().default(false),
  rules_text: z.string().max(4000).optional().nullable(),
  questions: z
    .array(questionSchema)
    .min(1, 'Quiz must contain at least 1 question')
    .max(100, 'Maximum 100 questions per quiz'),
});

function normalizeTimeMinutes(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

export function parseOptionsJson(raw: unknown): [string, string, string, string] {
  let list: string[] = [];
  if (Array.isArray(raw)) {
    list = raw.map((item) => String(item));
  } else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        list = parsed.map((item) => String(item));
      }
    } catch {
      list = [];
    }
  }
  return [list[0] || '', list[1] || '', list[2] || '', list[3] || ''];
}

router.use(requireTeacherAuth);

router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const teacherId = req.teacher!.teacherId;

    const [quizRows] = await dbQuery<RowDataPacket[]>(
      `SELECT q.id, q.title, q.total_time_minutes, q.shuffle_questions, q.show_rules, q.rules_text, q.created_at,
              COUNT(DISTINCT qs.id) AS question_count
       FROM quizzes q
       LEFT JOIN questions qs ON qs.quiz_id = q.id
       WHERE q.teacher_id = ?
       GROUP BY q.id, q.title, q.total_time_minutes, q.shuffle_questions, q.show_rules, q.rules_text, q.created_at
       ORDER BY q.created_at DESC`,
      [teacherId]
    );

    const [sessionRows] = await dbQuery<RowDataPacket[]>(
      `SELECT s.id, s.quiz_id, s.room_code, s.room_name, s.status, s.total_time_minutes, s.created_at,
              COUNT(p.id) AS participant_count,
              SUM(CASE WHEN p.status IN ('submitted', 'auto_submitted') THEN 1 ELSE 0 END) AS submitted_count
       FROM sessions s
       INNER JOIN quizzes q ON q.id = s.quiz_id
       LEFT JOIN participants p ON p.session_id = s.id
       WHERE q.teacher_id = ?
       GROUP BY s.id, s.quiz_id, s.room_code, s.room_name, s.status, s.total_time_minutes, s.created_at
       ORDER BY s.created_at DESC`,
      [teacherId]
    );

    const sessionsByQuiz = new Map<
      number,
      Array<{
        id: number;
        room_code: string;
        room_name: string | null;
        status: string;
        total_time_minutes: number | null;
        created_at: Date;
        participant_count: number;
        submitted_count: number;
      }>
    >();

    for (const s of sessionRows) {
      const qId = Number(s.quiz_id);
      const list = sessionsByQuiz.get(qId) || [];
      list.push({
        id: Number(s.id),
        room_code: String(s.room_code),
        room_name: s.room_name ? String(s.room_name) : null,
        status: String(s.status),
        total_time_minutes: normalizeTimeMinutes(s.total_time_minutes),
        created_at: s.created_at,
        participant_count: Number(s.participant_count || 0),
        submitted_count: Number(s.submitted_count || 0),
      });
      sessionsByQuiz.set(qId, list);
    }

    const quizzes = quizRows.map((row) => ({
      id: Number(row.id),
      title: String(row.title),
      total_time_minutes: normalizeTimeMinutes(row.total_time_minutes),
      shuffle_questions: Boolean(row.shuffle_questions),
      show_rules: Boolean(row.show_rules),
      rules_text: row.rules_text ? String(row.rules_text) : null,
      created_at: row.created_at,
      question_count: Number(row.question_count),
      sessions: sessionsByQuiz.get(Number(row.id)) || [],
    }));

    res.json({ quizzes });
  } catch (err) {
    console.error('List quizzes error:', err);
    res.status(500).json({ error: 'Failed to load quizzes' });
  }
});

router.get('/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const quizId = Number(req.params.id);
    if (!Number.isInteger(quizId) || quizId <= 0) {
      res.status(400).json({ error: 'Invalid quiz ID' });
      return;
    }

    const [quizRows] = await dbQuery<RowDataPacket[]>(
      `SELECT id, teacher_id, title, total_time_minutes, shuffle_questions, show_rules, rules_text, created_at
       FROM quizzes WHERE id = ? AND teacher_id = ? LIMIT 1`,
      [quizId, req.teacher!.teacherId]
    );

    if (quizRows.length === 0) {
      res.status(404).json({ error: 'Quiz not found' });
      return;
    }

    const [questionRows] = await dbQuery<RowDataPacket[]>(
      `SELECT id, quiz_id, order_index, question_text, options_json, correct_option_index, explanation
       FROM questions
       WHERE quiz_id = ?
       ORDER BY order_index ASC, id ASC`,
      [quizId]
    );

    const quiz = {
      id: Number(quizRows[0].id),
      title: String(quizRows[0].title),
      total_time_minutes: normalizeTimeMinutes(quizRows[0].total_time_minutes),
      shuffle_questions: Boolean(quizRows[0].shuffle_questions),
      show_rules: Boolean(quizRows[0].show_rules),
      rules_text: quizRows[0].rules_text ? String(quizRows[0].rules_text) : null,
      created_at: quizRows[0].created_at,
      questions: questionRows.map((q) => ({
        id: Number(q.id),
        order_index: Number(q.order_index),
        question_text: String(q.question_text),
        options: parseOptionsJson(q.options_json),
        correct_option_index: Number(q.correct_option_index),
        explanation: q.explanation ? String(q.explanation) : '',
      })),
    };

    res.json({ quiz });
  } catch (err) {
    console.error('Get quiz error:', err);
    res.status(500).json({ error: 'Failed to load quiz' });
  }
});

router.post('/', async (req: AuthenticatedRequest, res: Response) => {
  const parsed = quizPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid quiz payload' });
    return;
  }

  const totalTimeMinutes = normalizeTimeMinutes(parsed.data.total_time_minutes);
  const shuffleQuestions = Boolean(parsed.data.shuffle_questions);
  const showRules = Boolean(parsed.data.show_rules);
  const rulesText = normalizeRulesText(showRules, parsed.data.rules_text);

  try {
    const quizId = await withTransaction(async (conn) => {
      const [quizResult] = await conn.query<ResultSetHeader>(
        'INSERT INTO quizzes (teacher_id, title, total_time_minutes, shuffle_questions, show_rules, rules_text) VALUES (?, ?, ?, ?, ?, ?)',
        [
          req.teacher!.teacherId,
          parsed.data.title,
          totalTimeMinutes,
          shuffleQuestions ? 1 : 0,
          showRules ? 1 : 0,
          rulesText,
        ]
      );
      const id = quizResult.insertId;

      if (parsed.data.questions.length > 0) {
        const values = parsed.data.questions.map((q, i) => [
          id,
          i,
          q.question_text,
          JSON.stringify(q.options),
          q.correct_option_index,
          q.explanation || null,
        ]);
        await conn.query(
          `INSERT INTO questions (quiz_id, order_index, question_text, options_json, correct_option_index, explanation)
           VALUES ?`,
          [values]
        );
      }

      return id;
    });

    res.status(201).json({
      quiz: {
        id: quizId,
        title: parsed.data.title,
        total_time_minutes: totalTimeMinutes,
        shuffle_questions: shuffleQuestions,
        show_rules: showRules,
        rules_text: rulesText,
        question_count: parsed.data.questions.length,
      },
    });
  } catch (err) {
    console.error('Create quiz error:', err);
    res.status(500).json({ error: 'Failed to create quiz' });
  }
});

router.put('/:id', async (req: AuthenticatedRequest, res: Response) => {
  const quizId = Number(req.params.id);
  if (!Number.isInteger(quizId) || quizId <= 0) {
    res.status(400).json({ error: 'Invalid quiz ID' });
    return;
  }

  const parsed = quizPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid quiz payload' });
    return;
  }

  const totalTimeMinutes = normalizeTimeMinutes(parsed.data.total_time_minutes);
  const shuffleQuestions = Boolean(parsed.data.shuffle_questions);
  const showRules = Boolean(parsed.data.show_rules);
  const rulesText = normalizeRulesText(showRules, parsed.data.rules_text);

  try {
    const found = await withTransaction(async (conn) => {
      const [existingQuiz] = await conn.query<RowDataPacket[]>(
        'SELECT id FROM quizzes WHERE id = ? AND teacher_id = ? LIMIT 1',
        [quizId, req.teacher!.teacherId]
      );
      if (existingQuiz.length === 0) {
        return false;
      }

      await conn.query(
        'UPDATE quizzes SET title = ?, total_time_minutes = ?, shuffle_questions = ?, show_rules = ?, rules_text = ? WHERE id = ?',
        [
          parsed.data.title,
          totalTimeMinutes,
          shuffleQuestions ? 1 : 0,
          showRules ? 1 : 0,
          rulesText,
          quizId,
        ]
      );

      // Replace master questions cleanly; live/past sessions read from immutable session snapshots
      await conn.query('DELETE FROM questions WHERE quiz_id = ?', [quizId]);

      if (parsed.data.questions.length > 0) {
        const values = parsed.data.questions.map((q, i) => [
          quizId,
          i,
          q.question_text,
          JSON.stringify(q.options),
          q.correct_option_index,
          q.explanation || null,
        ]);
        await conn.query(
          `INSERT INTO questions (quiz_id, order_index, question_text, options_json, correct_option_index, explanation)
           VALUES ?`,
          [values]
        );
      }

      return true;
    });

    if (!found) {
      res.status(404).json({ error: 'Quiz not found' });
      return;
    }

    res.json({
      quiz: {
        id: quizId,
        title: parsed.data.title,
        total_time_minutes: totalTimeMinutes,
        shuffle_questions: shuffleQuestions,
        show_rules: showRules,
        rules_text: rulesText,
        question_count: parsed.data.questions.length,
      },
    });
  } catch (err) {
    console.error('Update quiz error:', err);
    res.status(500).json({ error: 'Failed to update quiz' });
  }
});

router.delete('/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const quizId = Number(req.params.id);
    if (!Number.isInteger(quizId) || quizId <= 0) {
      res.status(400).json({ error: 'Invalid quiz ID' });
      return;
    }

    const [result] = await dbQuery<ResultSetHeader>(
      'DELETE FROM quizzes WHERE id = ? AND teacher_id = ?',
      [quizId, req.teacher!.teacherId]
    );

    if (result.affectedRows === 0) {
      res.status(404).json({ error: 'Quiz not found' });
      return;
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('Delete quiz error:', err);
    res.status(500).json({ error: 'Failed to delete quiz' });
  }
});

router.post('/:id/host', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const quizId = Number(req.params.id);
    if (!Number.isInteger(quizId) || quizId <= 0) {
      res.status(400).json({ error: 'Invalid quiz ID' });
      return;
    }

    const roomName = typeof req.body?.roomName === 'string' ? req.body.roomName : null;
    const session = await createSessionForQuiz({
      quizId,
      teacherId: req.teacher!.teacherId,
      roomName,
    });

    res.status(201).json({
      session,
      hostSocketToken: signHostSocketToken(req.teacher!.teacherId, session.roomCode),
    });
  } catch (err) {
    const typed = err as Error & { statusCode?: number };
    const status = typed.statusCode || 500;
    if (status === 500) console.error('Host quiz error:', err);
    res.status(status).json({ error: typed.message || 'Failed to launch live quiz session' });
  }
});

export default router;
