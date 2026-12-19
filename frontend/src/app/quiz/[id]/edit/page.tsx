'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { QuizBuilder } from '@/components/QuizBuilder';
import { apiFetch, ApiError } from '@/lib/api';
import { QuizDetail, TeacherUser } from '@/lib/types';

export default function EditQuizPage() {
  const params = useParams();
  const router = useRouter();
  const quizId = Number(params?.id);

  const [teacher, setTeacher] = useState<TeacherUser | null>(null);
  const [quiz, setQuiz] = useState<QuizDetail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!Number.isInteger(quizId) || quizId <= 0) {
      setError('Invalid quiz ID');
      return;
    }

    Promise.all([
      apiFetch<{ teacher: TeacherUser }>('/api/auth/me'),
      apiFetch<{ quiz: QuizDetail }>(`/api/quizzes/${quizId}`),
    ])
      .then(([meRes, quizRes]) => {
        setTeacher(meRes.teacher);
        setQuiz(quizRes.quiz);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.replace('/login');
          return;
        }
        setError(err instanceof Error ? err.message : 'Failed to load quiz');
      });
  }, [quizId, router]);

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-canvas p-4 text-center">
        <p className="text-sm font-medium text-red-700">{error}</p>
        <Link
          href="/dashboard"
          className="mt-4 rounded-control bg-brand px-4 py-2 text-sm font-semibold text-white"
        >
          Back to Dashboard
        </Link>
      </div>
    );
  }

  if (!teacher || !quiz) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-muted">
        Loading quiz...
      </div>
    );
  }

  return (
    <QuizBuilder
      mode="edit"
      quizId={quiz.id}
      initialTitle={quiz.title}
      initialTotalTimeMinutes={quiz.total_time_minutes}
      initialShuffleQuestions={quiz.shuffle_questions}
      initialShowRules={quiz.show_rules}
      initialRulesText={quiz.rules_text}
      initialQuestions={quiz.questions}
      teacher={teacher}
    />
  );
}
