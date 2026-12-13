'use client';

import React from 'react';
import Link from 'next/link';
import { LogOut } from 'lucide-react';

interface NavbarProps {
  rightSlot?: React.ReactNode;
  teacherName?: string;
  onLogout?: () => void;
  logoHref?: string;
}

export function Navbar({
  rightSlot,
  teacherName,
  onLogout,
  logoHref = '/',
}: NavbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-hairline bg-surface">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link
          href={logoHref}
          className="flex items-center gap-2.5 text-ink transition-opacity hover:opacity-85"
        >
          <img
            src="/logo.png"
            alt="SnapClass logo"
            className="h-9 w-9 rounded-control object-contain"
          />
          <span className="text-lg font-bold tracking-tight text-ink">
            Snap<span className="text-brand">Class</span>
          </span>
        </Link>

        <div className="flex items-center gap-3">
          {rightSlot}
          {teacherName && (
            <div className="flex items-center gap-3">
              <span className="hidden text-sm font-medium text-ink-secondary sm:inline">
                {teacherName}
              </span>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 rounded-control border border-hairline bg-surface px-3 py-1.5 text-sm font-medium text-ink-secondary transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-ink"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
