import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';

// Resolve directly to backend/.env from both backend/src/config and backend/dist/config
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function parseAllowedOrigins(): string[] {
  const defaults = ['http://localhost:3000', 'http://127.0.0.1:3000'];
  const configured = (process.env.FRONTEND_URL || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return Array.from(new Set([...defaults, ...configured]));
}

const databaseUrl = process.env.DATABASE_URL || '';
if (!databaseUrl) {
  throw new Error('DATABASE_URL environment variable is required');
}

const jwtSecret =
  process.env.JWT_SECRET?.trim() ||
  crypto
    .createHmac('sha256', 'snapclass-jwt-key-derivation-v1')
    .update(databaseUrl)
    .digest('hex');

export const env = {
  port: Number(process.env.PORT) || 4000,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  databaseUrl,
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
  jwtSecret,
  allowedOrigins: parseAllowedOrigins(),
};
