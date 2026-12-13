import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbQuery } from '../db/pool';
import {
  AUTH_COOKIE_NAME,
  AuthenticatedRequest,
  getAuthCookieOptions,
  requireTeacherAuth,
  signAuthToken,
} from '../middleware/auth';

const router = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  email: z.string().trim().email('Please enter a valid email address').max(255),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

router.post('/register', async (req, res: Response) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
      return;
    }

    const name = parsed.data.name;
    const email = parsed.data.email.toLowerCase();
    const passwordHash = await bcrypt.hash(parsed.data.password, 10);

    const [existing] = await dbQuery<RowDataPacket[]>(
      'SELECT id FROM teachers WHERE email = ? LIMIT 1',
      [email]
    );
    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const [result] = await dbQuery<ResultSetHeader>(
      'INSERT INTO teachers (name, email, password_hash) VALUES (?, ?, ?)',
      [name, email, passwordHash]
    );

    const teacher = {
      id: result.insertId,
      name,
      email,
    };

    const token = signAuthToken({
      teacherId: teacher.id,
      email: teacher.email,
      name: teacher.name,
    });

    res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions(req));
    res.status(201).json({ teacher });
  } catch (err: unknown) {
    const mysqlErr = err as { code?: string };
    if (mysqlErr?.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }
    console.error('Register error:', err);
    res.status(500).json({ error: 'Failed to create faculty account' });
  }
});

router.post('/login', async (req, res: Response) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid credentials' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const [rows] = await dbQuery<RowDataPacket[]>(
      'SELECT id, name, email, password_hash FROM teachers WHERE email = ? LIMIT 1',
      [email]
    );

    if (rows.length === 0) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const row = rows[0];
    const valid = await bcrypt.compare(parsed.data.password, String(row.password_hash));
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const teacher = {
      id: Number(row.id),
      name: String(row.name),
      email: String(row.email),
    };

    const token = signAuthToken({
      teacherId: teacher.id,
      email: teacher.email,
      name: teacher.name,
    });

    res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions(req));
    res.json({ teacher });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Failed to sign in' });
  }
});

router.post('/logout', (req, res: Response) => {
  const opts = getAuthCookieOptions(req);
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: opts.path,
  });
  res.json({ ok: true });
});

router.get('/me', requireTeacherAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    teacher: {
      id: req.teacher!.teacherId,
      name: req.teacher!.name,
      email: req.teacher!.email,
    },
  });
});

export default router;
