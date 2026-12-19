export type SessionStatus = 'waiting' | 'active' | 'finished';

export type ParticipantStatus = 'in_progress' | 'submitted' | 'auto_submitted';

export interface TeacherUser {
  id: number;
  name: string;
  email: string;
}

export interface QuizSessionSummary {
  id: number;
  room_code: string;
  room_name: string | null;
  status: SessionStatus;
  total_time_minutes: number | null;
  created_at: string;
  participant_count: number;
  submitted_count: number;
}

export interface QuizSummary {
  id: number;
  title: string;
  total_time_minutes: number | null;
  shuffle_questions: boolean;
  show_rules: boolean;
  rules_text: string | null;
  created_at: string;
  question_count: number;
  sessions: QuizSessionSummary[];
}

export interface QuestionDraft {
  id?: number;
  question_text: string;
  options: [string, string, string, string];
  correct_option_index: number;
  explanation?: string;
}

export interface QuizDetail {
  id: number;
  title: string;
  total_time_minutes: number | null;
  shuffle_questions: boolean;
  show_rules: boolean;
  rules_text: string | null;
  created_at: string;
  questions: QuestionDraft[];
}

export interface PublicQuestion {
  id: number;
  order_index: number;
  question_text: string;
  options: string[];
}

export interface AnswerKeyEntry {
  id: number;
  correct_option_index: number;
  explanation: string | null;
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

export interface HostParticipantRow {
  id: number;
  student_name: string;
  roll_number: string;
  status: ParticipantStatus;
  rank: number | null;
  total_score: number;
  correct_count: number;
  completion_time_ms: number | null;
  submitted_at: string | null;
  created_at: string;
}

export interface RoomPublicState {
  sessionId: number;
  roomCode: string;
  quizTitle: string;
  status: SessionStatus;
  totalTimeMinutes: number | null;
  shuffleQuestions: boolean;
  rulesText: string | null;
  startedAtMs: number | null;
  endsAtMs: number | null;
  serverNowMs: number;
  totalQuestions: number;
  participantCount: number;
  inProgressCount: number;
  submittedCount: number;
  questions: PublicQuestion[];
  answerKey: AnswerKeyEntry[];
  top5: LeaderboardEntry[];
  rankings: LeaderboardEntry[];
}

export interface HostRoomState extends RoomPublicState {
  roomName: string | null;
  participants: HostParticipantRow[];
}

export interface StudentPersonalState {
  participantId: number;
  studentName: string;
  rollNumber: string;
  status: ParticipantStatus;
  totalScore: number;
  correctCount: number;
  totalQuestions: number;
  completionTimeMs: number | null;
  submittedAt: string | null;
  rank: number | null;
  totalSubmitted: number;
  totalParticipants: number;
  myAnswers: Record<number, number>;
  questionOrder?: number[];
}

export interface SessionAnalyticsResponse {
  session: {
    id: number;
    quiz_id: number;
    quiz_title: string;
    room_code: string;
    room_name: string | null;
    status: SessionStatus;
    total_time_minutes: number | null;
    created_at: string;
    total_questions: number;
    participant_count: number;
    submitted_count: number;
  };
  results: Array<{
    rank: number | null;
    participant_id: number;
    student_name: string;
    roll_number: string;
    status: ParticipantStatus;
    total_score: number;
    correct_count: number;
    answered_count: number;
    accuracy_percent: number;
    completion_time_ms: number | null;
    submitted_at: string | null;
  }>;
}
