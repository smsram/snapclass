'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { sweepExpiredStorage } from '@/lib/storage';

function shouldHideFooter(pathname: string): boolean {
  if (!pathname) return false;
  return (
    pathname.startsWith('/play/') ||
    pathname === '/play' ||
    pathname.startsWith('/host/') ||
    pathname === '/host' ||
    pathname === '/login'
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';

  useEffect(() => {
    sweepExpiredStorage();
  }, [pathname]);

  const hideFooter = shouldHideFooter(pathname);

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <div className="flex-1">{children}</div>
      {!hideFooter && (
        <footer className="border-t border-hairline bg-surface">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-4 text-xs text-ink-muted sm:flex-row sm:px-6">
            <p>&copy; {new Date().getFullYear()} SnapClass. Real-time classroom quizzing.</p>
            <nav className="flex flex-wrap items-center gap-5 font-medium text-ink-secondary">
              <Link href="/about" className="transition-colors hover:text-ink">
                About
              </Link>
              <Link href="/privacy" className="transition-colors hover:text-ink">
                Privacy Policy
              </Link>
              <Link href="/terms" className="transition-colors hover:text-ink">
                Terms of Use
              </Link>
            </nav>
          </div>
        </footer>
      )}
    </div>
  );
}
