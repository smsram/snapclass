import http from 'http';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { Server as SocketIOServer } from 'socket.io';
import { env } from './config/env';
import { dbQuery, initDatabase } from './db/pool';
import authRoutes from './routes/auth';
import quizRoutes from './routes/quizzes';
import aiRoutes from './routes/ai';
import sessionRoutes from './routes/sessions';
import { registerSocketHandlers } from './socket/registerSocket';

const app = express();

app.set('trust proxy', 1);

const corsOriginValidator = (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
) => {
  // Allow same-origin / server-to-server / curl without Origin header
  if (!origin) {
    callback(null, true);
    return;
  }
  const normalized = origin.replace(/\/+$/, '');
  if (env.allowedOrigins.includes(normalized)) {
    callback(null, true);
    return;
  }
  callback(new Error(`Origin ${origin} not allowed by CORS`));
};

app.use(
  cors({
    origin: corsOriginValidator,
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.get('/health', async (_req, res) => {
  try {
    await dbQuery('SELECT 1');
    res.json({
      status: 'ok',
      service: 'snapclass-backend',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Healthcheck DB error:', err);
    res.status(503).json({
      status: 'error',
      service: 'snapclass-backend',
      database: 'disconnected',
    });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/quizzes', quizRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/sessions', sessionRoutes);

const server = http.createServer(app);

const io = new SocketIOServer(server, {
  cors: {
    origin: corsOriginValidator,
    credentials: true,
  },
});

// Discard initial HTTP upgrade request references to keep per-socket RAM minimal under high concurrency
io.engine.on('connection', (rawSocket) => {
  (rawSocket as unknown as { request: unknown }).request = null;
});

registerSocketHandlers(io);

async function bootstrap() {
  await initDatabase();
  console.log('TiDB schema initialized successfully');

  server.listen(env.port, () => {
    console.log(`SnapClass backend listening on port ${env.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start SnapClass backend:', err);
  process.exit(1);
});
