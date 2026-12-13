export const TTL_IN_PROGRESS_MS = 12 * 60 * 60 * 1000; // 12 hours
export const TTL_COMPLETED_MS = 24 * 60 * 60 * 1000; // 24 hours

interface ExpiringEnvelope<T> {
  data: T;
  expiresAt: number;
}

const SNAPCLASS_KEY_PREFIX = 'snapclass_';

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function isEnvelope(value: unknown): value is ExpiringEnvelope<unknown> {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    'data' in (value as Record<string, unknown>) &&
    typeof (value as Record<string, unknown>).expiresAt === 'number'
  );
}

/**
 * Sweeps all expired SnapClass cache keys from localStorage.
 */
export function sweepExpiredStorage(): void {
  if (!isBrowser()) return;
  try {
    const now = Date.now();
    const keysToRemove: string[] = [];

    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(SNAPCLASS_KEY_PREFIX)) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        if (isEnvelope(parsed) && now > parsed.expiresAt) {
          keysToRemove.push(key);
        }
      } catch {
        // Legacy raw string token without envelope: wrap/leave or ignore
      }
    }

    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors (e.g. private browsing restrictions)
  }
}

export function setCachedItem<T>(key: string, data: T, ttlMs: number): void {
  if (!isBrowser()) return;
  try {
    const envelope: ExpiringEnvelope<T> = {
      data,
      expiresAt: Date.now() + ttlMs,
    };
    window.localStorage.setItem(key, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedItem<T>(key: string): T | null {
  if (!isBrowser()) return null;
  sweepExpiredStorage();

  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;

    try {
      const parsed = JSON.parse(raw);
      if (isEnvelope(parsed)) {
        if (Date.now() > parsed.expiresAt) {
          window.localStorage.removeItem(key);
          return null;
        }
        return parsed.data as T;
      }
      return parsed as T;
    } catch {
      // Legacy un-wrapped string token
      return raw as unknown as T;
    }
  } catch {
    return null;
  }
}

export function removeCachedItem(key: string): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

export function getRoomTokenKey(roomCode: string): string {
  return `snapclass_participant_${roomCode.trim().toUpperCase()}`;
}

export function getRoomAnswersKey(roomCode: string): string {
  return `snapclass_answers_${roomCode.trim().toUpperCase()}`;
}

export function getRoomResultKey(roomCode: string): string {
  return `snapclass_result_${roomCode.trim().toUpperCase()}`;
}

export function getRoomActiveCacheKey(roomCode: string): string {
  return `snapclass_active_${roomCode.trim().toUpperCase()}`;
}

export function getRoomPendingSubmitKey(roomCode: string): string {
  return `snapclass_pending_submit_${roomCode.trim().toUpperCase()}`;
}

export function clearRoomCache(roomCode: string): void {
  removeCachedItem(getRoomTokenKey(roomCode));
  removeCachedItem(getRoomAnswersKey(roomCode));
  removeCachedItem(getRoomResultKey(roomCode));
  removeCachedItem(getRoomActiveCacheKey(roomCode));
  removeCachedItem(getRoomPendingSubmitKey(roomCode));
}
