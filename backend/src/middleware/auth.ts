import { Request, Response, NextFunction, CookieOptions } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export const AUTH_COOKIE_NAME = 'snapclass_session';

export interface AuthPayload {
  teacherId: number;
  email: string;
  name: string;
}

export interface AuthenticatedRequest extends Request {
  teacher?: AuthPayload;
}

export function getAuthCookieOptions(req?: Request): CookieOptions {
  const isHttps =
    env.isProduction ||
    req?.secure ||
    req?.headers['x-forwarded-proto'] === 'https';

  return {
    httpOnly: true,
    secure: Boolean(isHttps),
    sameSite: isHttps ? 'none' : 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  };
}

export function signAuthToken(payload: AuthPayload): string {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: '7d' });
}

export function verifyAuthToken(token: string): AuthPayload | null {
  try {
    const decoded = jwt.verify(token, env.jwtSecret) as AuthPayload;
    if (!decoded || typeof decoded.teacherId !== 'number') {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function signHostSocketToken(teacherId: number, roomCode: string): string {
  return jwt.sign(
    { teacherId, roomCode, scope: 'host_socket' },
    env.jwtSecret,
    { expiresIn: '12h' }
  );
}

export function verifyHostSocketToken(
  token: string
): { teacherId: number; roomCode: string } | null {
  try {
    const decoded = jwt.verify(token, env.jwtSecret) as {
      teacherId: number;
      roomCode: string;
      scope?: string;
    };
    if (decoded?.scope !== 'host_socket' || typeof decoded.teacherId !== 'number') {
      return null;
    }
    return { teacherId: decoded.teacherId, roomCode: decoded.roomCode };
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      cookies[key] = decodeURIComponent(val);
    }
  }
  return cookies;
}

export function requireTeacherAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = req.cookies?.[AUTH_COOKIE_NAME];
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }

  req.teacher = payload;
  next();
}
