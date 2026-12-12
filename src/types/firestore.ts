export interface FirestoreProfileDoc {
  email?: string;
  full_name?: string;
  role?: "student" | "admin";
  is_active?: boolean;
  avatar_url?: string | null;
  registered_subject_ids?: string[];
  subject_combination_key?: string | null;
  subject_combination_label?: string | null;
  last_active_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface FirestoreSubjectDoc {
  title?: string;
  slug?: string;
  subject_code?: string;
  icon?: string | null;
  description?: string;
  display_order?: number;
  is_published?: boolean;
  is_archived?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface FirestoreTopicDoc {
  subject_id?: string;
  title?: string;
  description?: string;
  display_order?: number;
  is_published?: boolean;
  is_archived?: boolean;
  mastery_threshold?: number;
  created_at?: string;
  updated_at?: string;
}

export interface FirestoreQuestionSetDoc {
  topic_id?: string;
  title?: string;
  description?: string;
  is_active?: boolean;
  is_published?: boolean;
  is_archived?: boolean;
  is_withdrawn?: boolean;
  version?: number;
  content_checksum?: string;
  offline_policy?: "disabled" | "practice_only" | "offline_assessment";
  created_at?: string;
  updated_at?: string;
}

export interface FirestoreQuestionDoc {
  question_set_id?: string;
  practice_question_set_id?: string;
  subject_id?: string;
  topic_id?: string;
  question_type?: string;
  prompt_markdown?: string;
  difficulty?: string;
  marks?: number;
  display_order?: number;
  status?: string;
  explanation_private?: string | null;
  import_batch_id?: string | null;
  essay_config?: {
    expected_answer?: string | null;
    marking_guide?: string | null;
    rubric?: string | null;
    min_words?: number | null;
    max_words?: number | null;
    requires_manual_grading?: boolean;
  } | null;
  created_at?: string;
  updated_at?: string;
}

export interface FirestoreAttemptDoc {
  student_id?: string;
  subject_id?: string;
  topic_id?: string;
  question_set_id?: string;
  attempt_kind?: "topic_assessment" | "quiz_batch";
  quiz_batch_id?: string | null;
  quiz_version_id?: string | null;
  combination_key?: string | null;
  attempt_number?: number;
  status?: string;
  terminal_state?: string;
  integrity_status?: string;
  manual_grading_status?: string;
  total_questions?: number;
  total_marks?: number;
  earned_marks?: number;
  answered_count?: number;
  correct_count?: number;
  incorrect_count?: number;
  score_percentage?: number;
  is_qualified?: boolean;
  question_order?: string[];
  option_orders?: Record<string, string[]>;
  server_deadline_at?: string | null;
  started_at?: string;
  submitted_at?: string | null;
  completed_at?: string | null;
  active_duration_seconds?: number;
  created_at?: string;
}

export interface FirestorePracticeSetDoc {
  subject_id?: string;
  topic_id?: string | null;
  title?: string;
  description?: string;
  is_published?: boolean;
  is_withdrawn?: boolean;
  version?: number;
  content_checksum?: string;
  offline_policy?: "disabled" | "practice_only" | "offline_assessment";
  created_at?: string;
  updated_at?: string;
}

export interface FirestorePracticeAttemptDoc {
  student_id?: string;
  subject_id?: string;
  topic_id?: string | null;
  practice_question_set_id?: string | null;
  status?: string;
  total_questions?: number;
  answered_count?: number;
  correct_count?: number;
  incorrect_count?: number;
  score_percentage?: number;
  started_at?: string;
  completed_at?: string | null;
  active_duration_seconds?: number;
  created_at?: string;
}

export interface FirestoreUnlockDoc {
  student_id?: string;
  subject_id?: string;
  topic_id?: string;
  unlocked_by_attempt_id?: string | null;
  unlock_source?: string;
  unlocked_at?: string;
}
