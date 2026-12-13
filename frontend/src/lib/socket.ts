import { io, Socket } from 'socket.io-client';
import { API_BASE_URL } from './api';

export function createSnapSocket(hostToken?: string): Socket {
  return io(API_BASE_URL, {
    withCredentials: true,
    transports: ['websocket', 'polling'],
    auth: hostToken ? { hostToken } : undefined,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 600,
    reconnectionDelayMax: 3000,
  });
}
