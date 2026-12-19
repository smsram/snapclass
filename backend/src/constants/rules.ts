export const DEFAULT_TEST_RULES = [
  'Read each question carefully before selecting your answer.',
  'You can navigate freely between questions and change your answers before submitting.',
  'Avoid closing the tab or refreshing unnecessarily while the quiz is active.',
  'Once you click Submit Quiz—or when the timer expires—your answers are locked and graded automatically.',
  'Rankings are ordered by highest score, with fastest completion time as the tie-breaker.',
].join('\n');

export function normalizeRulesText(showRules: boolean, raw?: string | null): string | null {
  if (!showRules) {
    return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 4000) : null;
  }
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return (trimmed || DEFAULT_TEST_RULES).slice(0, 4000);
}
