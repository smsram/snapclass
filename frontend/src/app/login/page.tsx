'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Navbar } from '@/components/Navbar';
import { apiFetch, ApiError } from '@/lib/api';
import { TeacherUser } from '@/lib/types';

type AuthTab = 'login' | 'register';

export default function LoginPage() {
  const router = useRouter();
  const [tab, setTab] = useState<AuthTab>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ teacher: TeacherUser }>('/api/auth/me')
      .then(() => {
        if (!cancelled) {
          router.replace('/dashboard');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCheckingSession(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      if (tab === 'register') {
        await apiFetch<{ teacher: TeacherUser }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, email, password }),
        });
      } else {
        await apiFetch<{ teacher: TeacherUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
      }
      router.push('/dashboard');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach server. Please try again.');
      }
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <Navbar
        logoHref="/"
        rightSlot={
          <Link
            href="/"
            className="text-sm font-semibold text-ink-secondary transition-colors hover:text-ink"
          >
            Join as Student
          </Link>
        }
      />

      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-md rounded-card border border-hairline bg-surface p-6 shadow-sm sm:p-8">
          <div className="mb-6">
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              Faculty Portal
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              Create quizzes, project live sessions, and export student scores.
            </p>
          </div>

          <div
            role="tablist"
            className="mb-6 grid grid-cols-2 rounded-control border border-hairline bg-canvas p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'login'}
              onClick={() => {
                setTab('login');
                setError('');
              }}
              className={`rounded-[6px] py-2 text-sm font-semibold transition-colors ${
                tab === 'login'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'register'}
              onClick={() => {
                setTab('register');
                setError('');
              }}
              className={`rounded-[6px] py-2 text-sm font-semibold transition-colors ${
                tab === 'register'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Create Account
            </button>
          </div>

          {checkingSession ? (
            <div className="py-10 text-center text-sm text-ink-muted">
              Checking existing session...
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {tab === 'register' && (
                <div>
                  <label
                    htmlFor="faculty-name"
                    className="mb-1.5 block text-sm font-medium text-ink"
                  >
                    Full Name
                  </label>
                  <input
                    id="faculty-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Dr. Ananya Rao"
                    className="h-11 w-full rounded-control border border-hairline bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="faculty-email"
                  className="mb-1.5 block text-sm font-medium text-ink"
                >
                  Email Address
                </label>
                <input
                  id="faculty-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="lecturer@university.edu"
                  className="h-11 w-full rounded-control border border-hairline bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                />
              </div>

              <div>
                <label
                  htmlFor="faculty-password"
                  className="mb-1.5 block text-sm font-medium text-ink"
                >
                  Password
                </label>
                <input
                  id="faculty-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="h-11 w-full rounded-control border border-hairline bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-control border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="h-11 w-full rounded-control bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting
                  ? tab === 'login'
                    ? 'Signing In...'
                    : 'Creating Account...'
                  : tab === 'login'
                  ? 'Sign In to Workspace'
                  : 'Create Faculty Account'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
