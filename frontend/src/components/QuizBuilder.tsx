'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  BookOpenCheck,
  Check,
  Clock,
  FileText,
  ListChecks,
  Plus,
  RotateCcw,
  Save,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { apiFetch, ApiError } from '@/lib/api';
import { DEFAULT_TEST_RULES } from '@/lib/rules';
import { QuestionDraft, TeacherUser } from '@/lib/types';

interface QuizBuilderProps {
  mode: 'create' | 'edit';
  quizId?: number;
  initialTitle?: string;
  initialTotalTimeMinutes?: number | null;
  initialShuffleQuestions?: boolean;
  initialShowRules?: boolean;
  initialRulesText?: string | null;
  initialQuestions?: QuestionDraft[];
  teacher: TeacherUser;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;
const TIME_PRESETS = [5, 10, 15, 30] as const;
const AI_COUNT_PRESETS = [5, 10, 15, 20] as const;

type TimeMode = 'preset' | 'custom' | 'unlimited';

function createEmptyQuestion(): QuestionDraft {
  return {
    question_text: '',
    options: ['', '', '', ''],
    correct_option_index: 0,
    explanation: '',
  };
}

function getInitialTimeMode(minutes: number | null | undefined): TimeMode {
  if (!minutes || minutes <= 0) return 'unlimited';
  if ((TIME_PRESETS as readonly number[]).includes(minutes)) return 'preset';
  return 'custom';
}

export function QuizBuilder({
  mode,
  quizId,
  initialTitle = '',
  initialTotalTimeMinutes = 15,
  initialShuffleQuestions = false,
  initialShowRules = false,
  initialRulesText = null,
  initialQuestions,
  teacher,
}: QuizBuilderProps) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [shuffleQuestions, setShuffleQuestions] = useState<boolean>(
    Boolean(initialShuffleQuestions)
  );
  const [showRules, setShowRules] = useState<boolean>(Boolean(initialShowRules));
  const [rulesText, setRulesText] = useState<string>(
    initialRulesText && initialRulesText.trim() ? initialRulesText : DEFAULT_TEST_RULES
  );

  const [timeMode, setTimeMode] = useState<TimeMode>(() =>
    getInitialTimeMode(initialTotalTimeMinutes)
  );
  const [totalTimeMinutes, setTotalTimeMinutes] = useState<number>(
    initialTotalTimeMinutes && initialTotalTimeMinutes > 0 ? initialTotalTimeMinutes : 15
  );
  const [customTimeInput, setCustomTimeInput] = useState<string>(
    initialTotalTimeMinutes && initialTotalTimeMinutes > 0
      ? String(initialTotalTimeMinutes)
      : '20'
  );

  const [questions, setQuestions] = useState<QuestionDraft[]>(
    initialQuestions && initialQuestions.length > 0
      ? initialQuestions
      : [createEmptyQuestion()]
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // AI Drawer state
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [topicOrNotes, setTopicOrNotes] = useState('');
  const [aiCountMode, setAiCountMode] = useState<'preset' | 'custom'>('preset');
  const [aiQuestionCount, setAiQuestionCount] = useState<number>(10);
  const [aiCustomCountInput, setAiCustomCountInput] = useState<string>('25');
  const [aiInsertMode, setAiInsertMode] = useState<'replace' | 'append'>('replace');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState('');

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    router.replace('/login');
  }

  function updateQuestion(index: number, patch: Partial<QuestionDraft>) {
    setQuestions((prev) =>
      prev.map((q, idx) => (idx === index ? { ...q, ...patch } : q))
    );
  }

  function updateOption(qIndex: number, optIndex: number, value: string) {
    setQuestions((prev) =>
      prev.map((q, idx) => {
        if (idx !== qIndex) return q;
        const nextOptions: [string, string, string, string] = [
          q.options[0],
          q.options[1],
          q.options[2],
          q.options[3],
        ];
        nextOptions[optIndex] = value;
        return { ...q, options: nextOptions };
      })
    );
  }

  function moveQuestion(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
  }

  function removeQuestion(index: number) {
    if (questions.length <= 1) return;
    setQuestions((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleGenerateAI(e: React.FormEvent) {
    e.preventDefault();
    if (!topicOrNotes.trim()) {
      setAiError('Enter a lecture topic or paste lecture notes first.');
      return;
    }

    const requestedCount =
      aiCountMode === 'custom'
        ? Math.max(1, Math.min(50, Math.round(Number(aiCustomCountInput) || 0)))
        : aiQuestionCount;

    if (!Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > 50) {
      setAiError('Choose a question count between 1 and 50.');
      return;
    }

    setAiGenerating(true);
    setAiError('');
    try {
      const res = await apiFetch<{
        suggested_title: string;
        model_used: string;
        questions: QuestionDraft[];
      }>('/api/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          topicOrNotes: topicOrNotes.trim(),
          questionCount: requestedCount,
        }),
      });

      const drafts: QuestionDraft[] = res.questions.map((q) => ({
        question_text: q.question_text,
        options: [q.options[0], q.options[1], q.options[2], q.options[3]],
        correct_option_index: q.correct_option_index,
        explanation: q.explanation || '',
      }));

      if (!title.trim() && res.suggested_title) {
        setTitle(res.suggested_title);
      }

      const hasOnlyBlankPlaceholder =
        questions.length === 1 &&
        !questions[0].question_text.trim() &&
        questions[0].options.every((o) => !o.trim());

      if (aiInsertMode === 'replace' || hasOnlyBlankPlaceholder) {
        setQuestions(drafts);
      } else {
        setQuestions((prev) => [...prev, ...drafts]);
      }

      setNotice(
        `Drafted ${drafts.length} questions for review. Edit any question below, then click Save Quiz.`
      );
      setAiDrawerOpen(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setAiError(err.message);
      } else {
        setAiError('Failed to generate draft questions.');
      }
    } finally {
      setAiGenerating(false);
    }
  }

  async function handleSaveQuiz(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Please enter a quiz title.');
      return;
    }

    let resolvedTimeMinutes: number | null = null;
    if (timeMode === 'preset') {
      resolvedTimeMinutes = totalTimeMinutes;
    } else if (timeMode === 'custom') {
      const parsedMin = Math.round(Number(customTimeInput));
      if (!Number.isFinite(parsedMin) || parsedMin < 1 || parsedMin > 300) {
        setError('Custom time limit must be between 1 and 300 minutes.');
        return;
      }
      resolvedTimeMinutes = parsedMin;
    }

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.question_text.trim()) {
        setError(`Question ${i + 1} cannot be empty.`);
        return;
      }
      if (q.options.some((opt) => !opt.trim())) {
        setError(`All 4 options in Question ${i + 1} must be filled out.`);
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        title: trimmedTitle,
        total_time_minutes: resolvedTimeMinutes,
        shuffle_questions: shuffleQuestions,
        show_rules: showRules,
        rules_text: showRules ? rulesText.trim() || DEFAULT_TEST_RULES : rulesText.trim() || null,
        questions: questions.map((q) => ({
          ...(q.id ? { id: q.id } : {}),
          question_text: q.question_text.trim(),
          options: q.options.map((o) => o.trim()),
          correct_option_index: q.correct_option_index,
          explanation: q.explanation?.trim() || '',
        })),
      };

      if (mode === 'create') {
        await apiFetch('/api/quizzes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch(`/api/quizzes/${quizId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      }

      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save quiz');
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas pb-16">
      <Navbar logoHref="/dashboard" teacherName={teacher.name} onLogout={handleLogout} />

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex h-9 items-center gap-1.5 rounded-control border border-hairline bg-surface px-3 text-sm font-medium text-ink-secondary hover:bg-slate-50 hover:text-ink"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Dashboard</span>
            </Link>
            <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">
              {mode === 'create' ? 'Create Quiz' : 'Edit Quiz'}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setAiError('');
                setAiDrawerOpen(true);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-control border border-brand bg-brand-tint px-4 text-sm font-semibold text-brand transition-colors hover:bg-blue-100"
            >
              <FileText className="h-4 w-4" />
              <span>Generate with AI</span>
            </button>

            <button
              type="submit"
              form="quiz-builder-form"
              disabled={saving}
              className="inline-flex h-10 items-center gap-2 rounded-control bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving...' : 'Save Quiz'}</span>
            </button>
          </div>
        </div>

        {notice && (
          <div className="mb-6 flex items-center justify-between gap-3 rounded-control border border-amber-200 bg-amberRank-tint px-4 py-3 text-sm font-medium text-amber-900">
            <div className="flex items-center gap-2">
              <BookOpenCheck className="h-4 w-4 shrink-0 text-amberRank" />
              <span>{notice}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice('')}
              className="text-amber-700 hover:text-amber-950"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-6 rounded-control border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
          >
            {error}
          </div>
        )}

        <form id="quiz-builder-form" onSubmit={handleSaveQuiz} className="space-y-6">
          {/* Quiz Title & Whole-Quiz Time Limit */}
          <section className="rounded-card border border-hairline bg-surface p-5 shadow-sm sm:p-6">
            <div className="space-y-5">
              <div>
                <label
                  htmlFor="quiz-title"
                  className="mb-1.5 block text-sm font-semibold text-ink"
                >
                  Quiz Title
                </label>
                <input
                  id="quiz-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Week 4: Operating Systems & Scheduling"
                  className="h-11 w-full rounded-control border border-hairline bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                />
              </div>

              <div>
                <div className="mb-2 flex items-center gap-2">
                  <Clock className="h-4 w-4 text-brand" />
                  <span className="text-sm font-semibold text-ink">
                    Total Quiz Time Limit
                  </span>
                </div>
                <p className="mb-3 text-xs text-ink-secondary">
                  Applies to the entire self-paced quiz after you click Start Quiz.
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  {TIME_PRESETS.map((mins) => {
                    const selected = timeMode === 'preset' && totalTimeMinutes === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => {
                          setTimeMode('preset');
                          setTotalTimeMinutes(mins);
                        }}
                        className={`h-9 rounded-control border px-3.5 text-xs font-semibold transition-colors ${
                          selected
                            ? 'border-brand bg-brand text-white'
                            : 'border-hairline bg-canvas text-ink-secondary hover:border-slate-300 hover:text-ink'
                        }`}
                      >
                        {mins} min
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setTimeMode('custom')}
                    className={`h-9 rounded-control border px-3.5 text-xs font-semibold transition-colors ${
                      timeMode === 'custom'
                        ? 'border-brand bg-brand text-white'
                        : 'border-hairline bg-canvas text-ink-secondary hover:border-slate-300 hover:text-ink'
                    }`}
                  >
                    Custom
                  </button>

                  <button
                    type="button"
                    onClick={() => setTimeMode('unlimited')}
                    className={`h-9 rounded-control border px-3.5 text-xs font-semibold transition-colors ${
                      timeMode === 'unlimited'
                        ? 'border-brand bg-brand text-white'
                        : 'border-hairline bg-canvas text-ink-secondary hover:border-slate-300 hover:text-ink'
                    }`}
                  >
                    No Time Limit
                  </button>

                  {timeMode === 'custom' && (
                    <div className="flex items-center gap-2 pl-1">
                      <input
                        type="number"
                        min={1}
                        max={300}
                        value={customTimeInput}
                        onChange={(e) => setCustomTimeInput(e.target.value)}
                        aria-label="Custom time limit in minutes"
                        className="h-9 w-20 rounded-control border border-brand bg-surface px-2.5 text-center font-mono text-sm font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-brand/20"
                      />
                      <span className="text-xs font-medium text-ink-secondary">minutes</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Test Options: Jumble Question Order & Lobby Rules */}
              <div className="space-y-4 border-t border-hairline pt-5">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <Shuffle className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                    <div>
                      <label
                        htmlFor="toggle-shuffle-questions"
                        className="block cursor-pointer text-sm font-semibold text-ink"
                      >
                        Jumble Question Order
                      </label>
                      <p className="text-xs text-ink-secondary">
                        Off by default. When enabled, each student receives questions in a unique shuffled order that stays consistent on refresh.
                      </p>
                    </div>
                  </div>
                  <button
                    id="toggle-shuffle-questions"
                    type="button"
                    role="switch"
                    aria-checked={shuffleQuestions}
                    onClick={() => setShuffleQuestions((prev) => !prev)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-brand/25 ${
                      shuffleQuestions ? 'bg-brand' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        shuffleQuestions ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="space-y-3 border-t border-hairline pt-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-2.5">
                      <ListChecks className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                      <div>
                        <label
                          htmlFor="toggle-show-rules"
                          className="block cursor-pointer text-sm font-semibold text-ink"
                        >
                          Show Test Rules in Lobby
                        </label>
                        <p className="text-xs text-ink-secondary">
                          Displays default rules to participants waiting in the lobby before you start the quiz. You can customize them below.
                        </p>
                      </div>
                    </div>
                    <button
                      id="toggle-show-rules"
                      type="button"
                      role="switch"
                      aria-checked={showRules}
                      onClick={() => {
                        setShowRules((prev) => {
                          const next = !prev;
                          if (next && !rulesText.trim()) {
                            setRulesText(DEFAULT_TEST_RULES);
                          }
                          return next;
                        });
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-brand/25 ${
                        showRules ? 'bg-brand' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          showRules ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {showRules && (
                    <div className="rounded-control border border-hairline bg-canvas p-3.5">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="quiz-rules-textarea"
                          className="text-xs font-semibold uppercase tracking-wider text-ink-secondary"
                        >
                          Lobby Test Rules (one rule per line)
                        </label>
                        <button
                          type="button"
                          onClick={() => setRulesText(DEFAULT_TEST_RULES)}
                          className="inline-flex items-center gap-1 rounded-[6px] border border-hairline bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-secondary transition-colors hover:border-slate-300 hover:text-ink"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Reset to Default Rules</span>
                        </button>
                      </div>
                      <textarea
                        id="quiz-rules-textarea"
                        rows={5}
                        maxLength={4000}
                        value={rulesText}
                        onChange={(e) => setRulesText(e.target.value)}
                        placeholder={DEFAULT_TEST_RULES}
                        className="w-full rounded-control border border-hairline bg-surface px-3 py-2 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                      />
                      <p className="mt-1.5 text-[11px] text-ink-muted">
                        Participants will see these rules formatted cleanly in the waiting lobby.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Question Cards */}
          <div className="space-y-4">
            {questions.map((q, qIdx) => (
              <section
                key={qIdx}
                className="rounded-card border border-hairline bg-surface p-5 shadow-sm sm:p-6"
              >
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
                  <span className="inline-flex h-7 items-center rounded-md bg-slate-100 px-2.5 font-mono text-xs font-bold text-ink">
                    Question {qIdx + 1}
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={qIdx === 0}
                      onClick={() => moveQuestion(qIdx, -1)}
                      className="rounded p-1.5 text-ink-muted hover:bg-slate-100 hover:text-ink disabled:opacity-35"
                      title="Move up"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={qIdx === questions.length - 1}
                      onClick={() => moveQuestion(qIdx, 1)}
                      className="rounded p-1.5 text-ink-muted hover:bg-slate-100 hover:text-ink disabled:opacity-35"
                      title="Move down"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={questions.length <= 1}
                      onClick={() => removeQuestion(qIdx)}
                      className="rounded p-1.5 text-red-500 hover:bg-red-50 disabled:opacity-35"
                      title="Remove question"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                      Question Prompt
                    </label>
                    <textarea
                      rows={2}
                      value={q.question_text}
                      onChange={(e) => updateQuestion(qIdx, { question_text: e.target.value })}
                      placeholder="Write a clear, concise multiple-choice question..."
                      className="w-full rounded-control border border-hairline bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                    />
                  </div>

                  <div>
                    <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                      Options (Select the single correct answer)
                    </span>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {OPTION_LETTERS.map((letter, optIdx) => {
                        const isCorrect = q.correct_option_index === optIdx;
                        return (
                          <div
                            key={letter}
                            className={`flex items-center gap-2 rounded-control border p-1.5 transition-colors ${
                              isCorrect
                                ? 'border-emerald-500 bg-emerald-50/50'
                                : 'border-hairline bg-canvas'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(qIdx, { correct_option_index: optIdx })
                              }
                              title={`Mark option ${letter} as correct`}
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] font-mono text-xs font-bold transition-colors ${
                                isCorrect
                                  ? 'bg-emerald-600 text-white'
                                  : 'border border-hairline bg-surface text-ink-secondary hover:border-slate-300'
                              }`}
                            >
                              {isCorrect ? <Check className="h-4 w-4" /> : letter}
                            </button>
                            <input
                              type="text"
                              value={q.options[optIdx]}
                              onChange={(e) => updateOption(qIdx, optIdx, e.target.value)}
                              placeholder={`Option ${letter}`}
                              className="h-8 w-full bg-transparent px-1.5 text-sm text-ink placeholder:text-ink-muted focus:outline-none"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-muted">
                      Brief Explanation (Optional — shown after quiz submission)
                    </label>
                    <input
                      type="text"
                      value={q.explanation || ''}
                      onChange={(e) => updateQuestion(qIdx, { explanation: e.target.value })}
                      placeholder="Short note explaining why the correct answer is right"
                      className="h-9 w-full rounded-control border border-hairline bg-canvas px-3 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:bg-surface focus:outline-none"
                    />
                  </div>
                </div>
              </section>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <button
              type="button"
              onClick={() => setQuestions((prev) => [...prev, createEmptyQuestion()])}
              className="inline-flex h-11 items-center gap-2 rounded-control border border-hairline bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" />
              <span>Add Question ({questions.length} total)</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-11 items-center gap-2 rounded-control bg-brand px-6 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving Quiz...' : 'Save Quiz'}</span>
            </button>
          </div>
        </form>
      </main>

      {/* Generate with AI Drawer */}
      {aiDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
          onClick={() => !aiGenerating && setAiDrawerOpen(false)}
        >
          <aside
            className="flex h-full w-full max-w-lg flex-col border-l border-hairline bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-hairline px-6 py-4">
              <div>
                <h2 className="text-lg font-bold text-ink">Generate Draft Questions</h2>
                <p className="text-xs text-ink-secondary">
                  Drafts editable MCQs from your topic or lecture notes — nothing publishes until you review & save.
                </p>
              </div>
              <button
                type="button"
                disabled={aiGenerating}
                onClick={() => setAiDrawerOpen(false)}
                className="rounded-control p-1.5 text-ink-muted hover:bg-slate-100 hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleGenerateAI}
              className="flex flex-1 flex-col justify-between overflow-y-auto p-6"
            >
              <div className="space-y-5">
                <div>
                  <label
                    htmlFor="ai-topic-notes"
                    className="mb-1.5 block text-sm font-semibold text-ink"
                  >
                    Lecture Topic or Pasted Notes
                  </label>
                  <textarea
                    id="ai-topic-notes"
                    rows={8}
                    required
                    value={topicOrNotes}
                    onChange={(e) => setTopicOrNotes(e.target.value)}
                    placeholder="Paste lecture slides, textbook excerpts, or enter a topic like: 'TCP Congestion Control: slow start, AIMD, fast retransmit, and BBR'"
                    className="w-full rounded-control border border-hairline bg-canvas p-3.5 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus:border-brand focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand/20"
                  />
                </div>

                <div>
                  <span className="mb-2 block text-sm font-semibold text-ink">
                    Question Count
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {AI_COUNT_PRESETS.map((count) => {
                      const selected = aiCountMode === 'preset' && aiQuestionCount === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          onClick={() => {
                            setAiCountMode('preset');
                            setAiQuestionCount(count);
                          }}
                          className={`h-9 rounded-control border px-3.5 font-mono text-xs font-bold transition-colors ${
                            selected
                              ? 'border-brand bg-brand text-white'
                              : 'border-hairline bg-canvas text-ink-secondary hover:border-slate-300 hover:text-ink'
                          }`}
                        >
                          {count}
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => setAiCountMode('custom')}
                      className={`h-9 rounded-control border px-3.5 text-xs font-semibold transition-colors ${
                        aiCountMode === 'custom'
                          ? 'border-brand bg-brand text-white'
                          : 'border-hairline bg-canvas text-ink-secondary hover:border-slate-300 hover:text-ink'
                      }`}
                    >
                      Custom
                    </button>

                    {aiCountMode === 'custom' && (
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={aiCustomCountInput}
                          onChange={(e) => setAiCustomCountInput(e.target.value)}
                          aria-label="Custom question count (1 to 50)"
                          className="h-9 w-20 rounded-control border border-brand bg-surface px-2.5 text-center font-mono text-sm font-semibold text-ink focus:outline-none"
                        />
                        <span className="text-xs text-ink-muted">(1–50)</span>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="ai-insert-mode"
                    className="mb-1.5 block text-sm font-semibold text-ink"
                  >
                    Editor Action
                  </label>
                  <select
                    id="ai-insert-mode"
                    value={aiInsertMode}
                    onChange={(e) =>
                      setAiInsertMode(e.target.value as 'replace' | 'append')
                    }
                    className="h-11 w-full rounded-control border border-hairline bg-surface px-3 text-sm font-medium text-ink focus:border-brand focus:outline-none"
                  >
                    <option value="replace">Replace current draft</option>
                    <option value="append">Append to draft</option>
                  </select>
                </div>

                {aiError && (
                  <div
                    role="alert"
                    className="rounded-control border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
                  >
                    {aiError}
                  </div>
                )}
              </div>

              <div className="mt-6 flex items-center justify-end gap-3 border-t border-hairline pt-4">
                <button
                  type="button"
                  disabled={aiGenerating}
                  onClick={() => setAiDrawerOpen(false)}
                  className="h-11 rounded-control border border-hairline bg-surface px-4 text-sm font-semibold text-ink-secondary hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={aiGenerating}
                  className="inline-flex h-11 items-center gap-2 rounded-control bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
                >
                  <FileText className="h-4 w-4" />
                  <span>
                    {aiGenerating
                      ? 'Generating Draft...'
                      : `Generate ${
                          aiCountMode === 'custom'
                            ? Math.max(1, Math.min(50, Math.round(Number(aiCustomCountInput) || 10)))
                            : aiQuestionCount
                        } MCQs`}
                  </span>
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </div>
  );
}
