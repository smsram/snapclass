export const DEFAULT_TEST_RULES = [
  'Read each question carefully before selecting your answer.',
  'You can navigate freely between questions and change your answers before submitting.',
  'Avoid closing the tab or refreshing unnecessarily while the quiz is active.',
  'Once you click Submit Quiz—or when the timer expires—your answers are locked and graded automatically.',
  'Rankings are ordered by highest score, with fastest completion time as the tie-breaker.',
].join('\n');

export function parseRulesLines(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter(Boolean);
}
