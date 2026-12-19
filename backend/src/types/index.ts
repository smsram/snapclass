export type SessionStatus = 'waiting' | 'active' | 'finished';

export type ParticipantStatus = 'in_progress' | 'submitted' | 'auto_submitted';

export interface Teacher {
  id: number;
  name: string;
  email: string;
  created_at: Date;
}

export interface Quiz {
  id: number;
  teacher_id: number;
  title: string;
  total_time_minutes: number | null;
  shuffle_questions: boolean;
  show_rules: boolean;
  rules_text: string | null;
  created_at: Date;
}

export interface QuestionSnapshot {
  id: number;
  order_index: number;
  question_text: string;
  options: [string, string, string, string];
  correct_option_index: number;
  explanation?: string | null;
}

export interface PublicQuestion {
  id: number;
  order_index: number;
  question_text: string;
  options: string[];
}

export interface SessionRecord {
  id: number;
  quiz_id: number;
  room_code: string;
  room_name: string | null;
  status: SessionStatus;
  started_at: Date | null;
  total_time_minutes: number | null;
  shuffle_questions_snapshot: boolean;
  rules_snapshot: string | null;
  quiz_title_snapshot: string;
  questions_snapshot_json: string | null;
  created_at: Date;
}

export interface ParticipantRecord {
  id: number;
  session_id: number;
  student_name: string;
  roll_number: string;
  session_token: string;
  status: ParticipantStatus;
  total_score: number;
  correct_count: number;
  completion_time_ms: number | null;
  submitted_at: Date | null;
  created_at: Date;
}

export interface LeaderboardEntry {
  rank: number;
  participant_id: number;
  student_name: string;
  roll_number: string;
  status: ParticipantStatus;
  total_score: number;
  correct_count: number;
  total_questions: number;
  completion_time_ms: number | null;
  submitted_at: string | null;
}

export interface GeneratedQuestionDraft {
  question_text: string;
  options: [string, string, string, string];
  correct_option_index: number;
  explanation: string;
}
