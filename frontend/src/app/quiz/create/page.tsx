'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { QuizBuilder } from '@/components/QuizBuilder';
import { apiFetch, ApiError } from '@/lib/api';
import { TeacherUser } from '@/lib/types';

export default function CreateQuizPage() {
  const router = useRouter();
  const [teacher, setTeacher] = useState<TeacherUser | null>(null);

  useEffect(() => {
    apiFetch<{ teacher: TeacherUser }>('/api/auth/me')
      .then((res) => setTeacher(res.teacher))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.replace('/login');
        }
      });
  }, [router]);

  if (!teacher) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-muted">
        Loading quiz editor...
      </div>
    );
  }

  return <QuizBuilder mode="create" teacher={teacher} />;
}
