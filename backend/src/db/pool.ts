import mysql, { Pool, PoolConnection, PoolOptions, QueryResult, RowDataPacket } from 'mysql2/promise';
import { env } from '../config/env';

const TRANSIENT_DB_ERROR_CODES = new Set([
  'ECONNRESET',
  'PROTOCOL_CONNECTION_LOST',
  'EPIPE',
  'ETIMEDOUT',
  'ECONNREFUSED',
  'ER_LOCK_DEADLOCK',
  'ER_LOCK_WAIT_TIMEOUT',
]);

function buildPoolOptions(databaseUrl: string): PoolOptions {
  const parsed = new URL(databaseUrl);
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';

  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 4000,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.replace(/^\//, ''),
    ssl: isLocal
      ? undefined
      : {
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
        },
    timezone: 'Z',
    waitForConnections: true,
    connectionLimit: 12,
    maxIdle: 2,
    idleTimeout: 60000,
    connectTimeout: 20000,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    supportBigNumbers: true,
  };
}

export const pool: Pool = mysql.createPool(buildPoolOptions(env.databaseUrl));

function isTransientDbError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string; cause?: { code?: string } };
  const code = e.code || e.cause?.code || '';
  if (TRANSIENT_DB_ERROR_CODES.has(code)) {
    return true;
  }
  const msg = e.message || '';
  return (
    msg.includes('ECONNRESET') ||
    msg.includes('PROTOCOL_CONNECTION_LOST') ||
    msg.includes('EPIPE') ||
    msg.includes('ETIMEDOUT')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffDelayMs(attempt: number): number {
  const base = attempt === 0 ? 150 : 350;
  return base + Math.floor(Math.random() * 100);
}

export async function dbQuery<T extends QueryResult = RowDataPacket[]>(
  sql: string,
  params?: unknown[]
): Promise<[T, mysql.FieldPacket[]]> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await pool.query<T>(sql, params);
    } catch (err) {
      if (attempt < 2 && isTransientDbError(err)) {
        console.warn(
          `Transient TiDB query error (attempt ${attempt + 1}/3), retrying:`,
          (err as Error).message
        );
        await sleep(backoffDelayMs(attempt));
        continue;
      }
      throw err;
    }
  }
  throw new Error('Database query failed after retries');
}

export async function withTransaction<T>(
  fn: (conn: PoolConnection) => Promise<T>
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let conn: PoolConnection | null = null;
    try {
      conn = await pool.getConnection();
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      conn.release();
      return result;
    } catch (err) {
      const transient = isTransientDbError(err);
      if (conn) {
        try {
          await conn.rollback();
        } catch {
          // ignore rollback failure if connection dropped
        }
        if (transient) {
          try {
            conn.destroy();
          } catch {
            // ignore destroy error
          }
        } else {
          try {
            conn.release();
          } catch {
            // ignore release error
          }
        }
      }

      if (attempt < 2 && transient) {
        console.warn(
          `Transient TiDB transaction error (attempt ${attempt + 1}/3), destroying connection and retrying:`,
          (err as Error).message
        );
        await sleep(backoffDelayMs(attempt));
        continue;
      }
      throw err;
    }
  }

  throw new Error('Failed to execute database transaction');
}

async function getColumnInfo(tableName: string, columnName: string): Promise<RowDataPacket | null> {
  const [rows] = await dbQuery<RowDataPacket[]>(
    `SELECT COLUMN_NAME, COLUMN_TYPE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
     LIMIT 1`,
    [tableName, columnName]
  );
  return rows[0] || null;
}

export async function initDatabase(): Promise<void> {
  const statements = [
    `CREATE TABLE IF NOT EXISTS teachers (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(255) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS quizzes (
      id INT AUTO_INCREMENT PRIMARY KEY,
      teacher_id INT NOT NULL,
      title VARCHAR(255) NOT NULL,
      total_time_minutes INT NULL DEFAULT NULL,
      shuffle_questions BOOLEAN NOT NULL DEFAULT FALSE,
      show_rules BOOLEAN NOT NULL DEFAULT FALSE,
      rules_text TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_quizzes_teacher (teacher_id),
      CONSTRAINT fk_quizzes_teacher FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS questions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      quiz_id INT NOT NULL,
      order_index INT NOT NULL,
      question_text TEXT NOT NULL,
      options_json JSON NOT NULL,
      correct_option_index TINYINT NOT NULL,
      explanation TEXT NULL,
      INDEX idx_questions_quiz_order (quiz_id, order_index),
      CONSTRAINT fk_questions_quiz FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      quiz_id INT NOT NULL,
      room_code VARCHAR(12) NOT NULL UNIQUE,
      room_name VARCHAR(120) NULL,
      status ENUM('waiting', 'active', 'finished') NOT NULL DEFAULT 'waiting',
      started_at DATETIME(3) NULL,
      total_time_minutes INT NULL DEFAULT NULL,
      shuffle_questions_snapshot BOOLEAN NOT NULL DEFAULT FALSE,
      rules_snapshot TEXT NULL,
      quiz_title_snapshot VARCHAR(255) NOT NULL DEFAULT '',
      questions_snapshot_json LONGTEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_sessions_quiz (quiz_id),
      CONSTRAINT fk_sessions_quiz FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS participants (
      id INT AUTO_INCREMENT PRIMARY KEY,
      session_id INT NOT NULL,
      student_name VARCHAR(120) NOT NULL,
      roll_number VARCHAR(64) NOT NULL,
      session_token VARCHAR(128) NOT NULL,
      status ENUM('in_progress', 'submitted', 'auto_submitted') NOT NULL DEFAULT 'in_progress',
      draft_answers_json LONGTEXT NULL,
      total_score INT NOT NULL DEFAULT 0,
      correct_count INT NOT NULL DEFAULT 0,
      completion_time_ms INT NULL,
      submitted_at DATETIME(3) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_session_roll (session_id, roll_number),
      INDEX idx_participants_token (session_token),
      INDEX idx_participants_rank (session_id, total_score DESC, completion_time_ms ASC),
      CONSTRAINT fk_participants_session FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS responses (
      id INT AUTO_INCREMENT PRIMARY KEY,
      session_id INT NOT NULL,
      participant_id INT NOT NULL,
      question_id INT NOT NULL,
      selected_option TINYINT NOT NULL,
      is_correct BOOLEAN NOT NULL DEFAULT FALSE,
      points_awarded INT NOT NULL DEFAULT 0,
      answered_at DATETIME(3) NOT NULL,
      UNIQUE KEY uq_participant_question (participant_id, question_id),
      INDEX idx_responses_session_question (session_id, question_id),
      CONSTRAINT fk_responses_session FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
      CONSTRAINT fk_responses_participant FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
    )`,
  ];

  for (const sql of statements) {
    await dbQuery(sql);
  }

  // Idempotent schema migrations for pre-existing tables
  if (!(await getColumnInfo('quizzes', 'total_time_minutes'))) {
    await dbQuery(`ALTER TABLE quizzes ADD COLUMN total_time_minutes INT NULL DEFAULT NULL`);
  }
  if (!(await getColumnInfo('quizzes', 'shuffle_questions'))) {
    await dbQuery(`ALTER TABLE quizzes ADD COLUMN shuffle_questions BOOLEAN NOT NULL DEFAULT FALSE`);
  }
  if (!(await getColumnInfo('quizzes', 'show_rules'))) {
    await dbQuery(`ALTER TABLE quizzes ADD COLUMN show_rules BOOLEAN NOT NULL DEFAULT FALSE`);
  }
  if (!(await getColumnInfo('quizzes', 'rules_text'))) {
    await dbQuery(`ALTER TABLE quizzes ADD COLUMN rules_text TEXT NULL`);
  }

  if (!(await getColumnInfo('questions', 'explanation'))) {
    await dbQuery(`ALTER TABLE questions ADD COLUMN explanation TEXT NULL`);
  }
  if (await getColumnInfo('questions', 'time_limit_sec')) {
    await dbQuery(`ALTER TABLE questions DROP COLUMN time_limit_sec`);
  }

  if (!(await getColumnInfo('sessions', 'started_at'))) {
    await dbQuery(`ALTER TABLE sessions ADD COLUMN started_at DATETIME(3) NULL`);
  }
  if (!(await getColumnInfo('sessions', 'total_time_minutes'))) {
    await dbQuery(`ALTER TABLE sessions ADD COLUMN total_time_minutes INT NULL DEFAULT NULL`);
  }
  if (!(await getColumnInfo('sessions', 'quiz_title_snapshot'))) {
    await dbQuery(`ALTER TABLE sessions ADD COLUMN quiz_title_snapshot VARCHAR(255) NOT NULL DEFAULT ''`);
  }
  if (!(await getColumnInfo('sessions', 'questions_snapshot_json'))) {
    await dbQuery(`ALTER TABLE sessions ADD COLUMN questions_snapshot_json LONGTEXT NULL`);
  }
  if (!(await getColumnInfo('sessions', 'room_name'))) {
    await dbQuery(`ALTER TABLE sessions ADD COLUMN room_name VARCHAR(120) NULL`);
  }
  if (!(await getColumnInfo('sessions', 'shuffle_questions_snapshot'))) {
    await dbQuery(
      `ALTER TABLE sessions ADD COLUMN shuffle_questions_snapshot BOOLEAN NOT NULL DEFAULT FALSE`
    );
  }
  if (!(await getColumnInfo('sessions', 'rules_snapshot'))) {
    await dbQuery(`ALTER TABLE sessions ADD COLUMN rules_snapshot TEXT NULL`);
  }

  const sessionStatusCol = await getColumnInfo('sessions', 'status');
  if (sessionStatusCol && String(sessionStatusCol.COLUMN_TYPE).includes('question_results')) {
    await dbQuery(`UPDATE sessions SET status = 'finished' WHERE status = 'question_results'`);
    await dbQuery(
      `ALTER TABLE sessions MODIFY COLUMN status ENUM('waiting', 'active', 'finished') NOT NULL DEFAULT 'waiting'`
    );
  }

  const participantStatusCol = await getColumnInfo('participants', 'status');
  if (!participantStatusCol) {
    await dbQuery(
      `ALTER TABLE participants ADD COLUMN status ENUM('in_progress', 'submitted', 'auto_submitted') NOT NULL DEFAULT 'in_progress'`
    );
  } else if (!String(participantStatusCol.COLUMN_TYPE).includes('auto_submitted')) {
    await dbQuery(
      `ALTER TABLE participants MODIFY COLUMN status ENUM('in_progress', 'submitted', 'auto_submitted') NOT NULL DEFAULT 'in_progress'`
    );
  }
  if (!(await getColumnInfo('participants', 'draft_answers_json'))) {
    await dbQuery(`ALTER TABLE participants ADD COLUMN draft_answers_json LONGTEXT NULL`);
  }
  if (!(await getColumnInfo('participants', 'correct_count'))) {
    await dbQuery(`ALTER TABLE participants ADD COLUMN correct_count INT NOT NULL DEFAULT 0`);
  }
  if (!(await getColumnInfo('participants', 'completion_time_ms'))) {
    await dbQuery(`ALTER TABLE participants ADD COLUMN completion_time_ms INT NULL`);
  }
  if (!(await getColumnInfo('participants', 'submitted_at'))) {
    await dbQuery(`ALTER TABLE participants ADD COLUMN submitted_at DATETIME(3) NULL`);
  }
}
