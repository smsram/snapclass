import { Server as SocketIOServer, Socket } from 'socket.io';
import {
  AUTH_COOKIE_NAME,
  parseCookieHeader,
  verifyAuthToken,
  verifyHostSocketToken,
} from '../middleware/auth';
import {
  buildPersonalStudentState,
  buildRoomStates,
  finishQuizSession,
  loadSessionByRoomCode,
  saveParticipantDraftAnswers,
  setSocketServer,
  startQuizSession,
  submitStudentQuiz,
} from '../services/roomEngine';

function resolveTeacherIdForSocket(socket: Socket, roomCode: string): number | null {
  const hostToken =
    typeof socket.handshake.auth?.hostToken === 'string'
      ? socket.handshake.auth.hostToken
      : '';
  if (hostToken) {
    const verified = verifyHostSocketToken(hostToken);
    if (verified && verified.roomCode === roomCode) {
      return verified.teacherId;
    }
  }

  const cookies = parseCookieHeader(socket.handshake.headers.cookie);
  const authCookie = cookies[AUTH_COOKIE_NAME];
  if (authCookie) {
    const payload = verifyAuthToken(authCookie);
    if (payload) return payload.teacherId;
  }

  return null;
}

export function registerSocketHandlers(io: SocketIOServer): void {
  setSocketServer(io);

  io.on('connection', (socket) => {
    // Drop the raw HTTP upgrade request reference once socket.handshake has been built to keep per-socket RAM minimal
    if (socket.conn && 'request' in socket.conn) {
      (socket.conn as unknown as { request: unknown }).request = null;
    }

    socket.on(
      'room:join_host',
      async (payload: { roomCode?: string }, ack?: (res: unknown) => void) => {
        try {
          const roomCode = String(payload?.roomCode || '').trim().toUpperCase();
          if (!roomCode) {
            ack?.({ ok: false, error: 'Room code is required' });
            return;
          }

          const teacherId = resolveTeacherIdForSocket(socket, roomCode);
          if (!teacherId) {
            ack?.({ ok: false, error: 'Faculty authentication required' });
            return;
          }

          const session = await loadSessionByRoomCode(roomCode);
          if (!session || session.teacher_id !== teacherId) {
            ack?.({ ok: false, error: 'Live session not found or unauthorized' });
            return;
          }

          await socket.join(`room:${session.room_code}`);
          await socket.join(`host:${session.room_code}`);

          const states = await buildRoomStates(session.room_code);
          ack?.({ ok: true, hostState: states?.hostState });
        } catch (err) {
          ack?.({
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to join host room',
          });
        }
      }
    );

    socket.on(
      'room:join_student',
      async (
        payload: { roomCode?: string; sessionToken?: string },
        ack?: (res: unknown) => void
      ) => {
        try {
          const roomCode = String(payload?.roomCode || '').trim().toUpperCase();
          const sessionToken = String(payload?.sessionToken || '').trim();
          if (!roomCode || !sessionToken) {
            ack?.({ ok: false, error: 'Room code and session token are required' });
            return;
          }

          const built = await buildPersonalStudentState(roomCode, sessionToken);
          if (!built) {
            ack?.({ ok: false, error: 'Participant session not found' });
            return;
          }

          const states = await buildRoomStates(roomCode);
          if (!states) {
            ack?.({ ok: false, error: 'Room not found' });
            return;
          }

          await socket.join(`room:${states.publicState.roomCode}`);
          await socket.join(`participant:${built.personalState.participantId}`);

          ack?.({
            ok: true,
            roomState: states.publicState,
            personalState: built.personalState,
            answerKey: built.answerKey,
          });
        } catch (err) {
          ack?.({
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to join student room',
          });
        }
      }
    );

    socket.on(
      'host:start_quiz',
      async (payload: { roomCode?: string }, ack?: (res: unknown) => void) => {
        try {
          const roomCode = String(payload?.roomCode || '').trim().toUpperCase();
          const teacherId = resolveTeacherIdForSocket(socket, roomCode);
          if (!teacherId) {
            ack?.({ ok: false, error: 'Unauthorized' });
            return;
          }
          const hostState = await startQuizSession(roomCode, teacherId);
          ack?.({ ok: true, hostState });
        } catch (err) {
          ack?.({
            ok: false,
            error: err instanceof Error ? err.message : 'Could not start quiz',
          });
        }
      }
    );

    socket.on(
      'host:end_quiz',
      async (payload: { roomCode?: string }, ack?: (res: unknown) => void) => {
        try {
          const roomCode = String(payload?.roomCode || '').trim().toUpperCase();
          const teacherId = resolveTeacherIdForSocket(socket, roomCode);
          if (!teacherId) {
            ack?.({ ok: false, error: 'Unauthorized' });
            return;
          }
          const hostState = await finishQuizSession(roomCode, teacherId);
          ack?.({ ok: true, hostState });
        } catch (err) {
          ack?.({
            ok: false,
            error: err instanceof Error ? err.message : 'Could not end quiz',
          });
        }
      }
    );

    socket.on(
      'student:sync_draft',
      async (
        payload: {
          roomCode?: string;
          sessionToken?: string;
          answers?: Record<string, number>;
        },
        ack?: (res: unknown) => void
      ) => {
        try {
          const result = await saveParticipantDraftAnswers({
            roomCode: String(payload?.roomCode || '').trim().toUpperCase(),
            sessionToken: String(payload?.sessionToken || '').trim(),
            answers: payload?.answers || {},
          });
          ack?.({ ok: true, ...result });
        } catch (err) {
          ack?.({
            ok: false,
            error: err instanceof Error ? err.message : 'Could not sync draft answers',
          });
        }
      }
    );

    socket.on(
      'student:submit_quiz',
      async (
        payload: {
          roomCode?: string;
          sessionToken?: string;
          answers?: Record<string, number>;
        },
        ack?: (res: unknown) => void
      ) => {
        try {
          const result = await submitStudentQuiz({
            roomCode: String(payload?.roomCode || '').trim().toUpperCase(),
            sessionToken: String(payload?.sessionToken || '').trim(),
            answers: payload?.answers || {},
          });
          ack?.({ ok: true, ...result });
        } catch (err) {
          ack?.({
            ok: false,
            error: err instanceof Error ? err.message : 'Could not submit quiz',
          });
        }
      }
    );
  });
}
