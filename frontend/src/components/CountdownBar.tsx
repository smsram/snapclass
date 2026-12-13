'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';

interface CountdownBarProps {
  startedAtMs: number | null;
  endsAtMs: number | null;
  serverNowMs: number;
  totalTimeMinutes: number | null;
  isActive: boolean;
  large?: boolean;
  onExpire?: () => void;
}

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CountdownBar({
  startedAtMs,
  endsAtMs,
  serverNowMs,
  totalTimeMinutes,
  isActive,
  large = false,
  onExpire,
}: CountdownBarProps) {
  const hasTimeLimit = Boolean(totalTimeMinutes && totalTimeMinutes > 0 && endsAtMs && startedAtMs);
  const totalMs = hasTimeLimit && totalTimeMinutes ? totalTimeMinutes * 60_000 : 1;
  const [remainingMs, setRemainingMs] = useState<number>(hasTimeLimit ? totalMs : 0);
  const expiredFiredRef = useRef(false);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    expiredFiredRef.current = false;
  }, [startedAtMs, endsAtMs]);

  useEffect(() => {
    if (!isActive || !hasTimeLimit || !endsAtMs) {
      return;
    }

    const clockOffsetMs = serverNowMs - Date.now();

    const tick = () => {
      const estimatedServerNow = Date.now() + clockOffsetMs;
      const left = Math.max(0, endsAtMs - estimatedServerNow);
      setRemainingMs(left);
      if (left <= 0 && !expiredFiredRef.current) {
        expiredFiredRef.current = true;
        onExpireRef.current?.();
      }
    };

    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [isActive, hasTimeLimit, endsAtMs, serverNowMs]);

  if (!hasTimeLimit) {
    return (
      <div className="flex items-center justify-between rounded-control border border-hairline bg-canvas px-3.5 py-2">
        <span
          className={`inline-flex items-center gap-1.5 font-mono font-semibold text-ink ${
            large ? 'text-base' : 'text-xs'
          }`}
        >
          <Clock className={`${large ? 'h-5 w-5' : 'h-4 w-4'} text-brand-cyan`} />
          No Time Limit
        </span>
        <span className="text-xs font-medium text-ink-muted">
          {isActive ? 'Untimed Session' : 'Session Closed'}
        </span>
      </div>
    );
  }

  const progressPct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
  const isUrgent = isActive && remainingMs <= 60_000;

  return (
    <div className="w-full">
      <div className="mb-1.5 flex items-center justify-between">
        <span
          className={`inline-flex items-center gap-1.5 font-mono font-bold tabular-nums ${
            large ? 'text-2xl' : 'text-sm'
          } ${isUrgent ? 'text-red-600' : 'text-ink'}`}
        >
          <Clock
            className={`${large ? 'h-6 w-6' : 'h-4 w-4'} ${
              isUrgent ? 'text-red-600' : 'text-brand'
            }`}
          />
          {isActive ? formatClock(remainingMs) : '00:00'}
        </span>
        <span className="text-xs font-medium uppercase tracking-wider text-ink-muted">
          {isActive ? 'Quiz Time Remaining' : 'Quiz Closed'}
        </span>
      </div>
      <div
        className={`w-full overflow-hidden rounded-full bg-slate-200 ${
          large ? 'h-3' : 'h-2'
        }`}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-200 ease-linear ${
            isUrgent
              ? 'bg-red-600'
              : progressPct < 25
              ? 'bg-amberRank'
              : 'bg-brand'
          }`}
          style={{ width: `${isActive ? progressPct : 0}%` }}
        />
      </div>
    </div>
  );
}
