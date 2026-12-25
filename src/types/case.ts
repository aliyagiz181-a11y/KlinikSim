// src/types/case.ts
export type CaseMode = 'diagnostic' | 'procedural' | 'oral_quiz';

export type DepartmentModePreference = 'auto' | CaseMode | 'exclude';

export interface ProceduralBriefData {
  setting_label: string;
  monitor_status: string;
  available_equipment: string[];
  planned_traps: string[];
}

export interface OralQuizQuestion {
  prompt: string;
  expected_key_points: string[];
}

export interface OralQuizPlanData {
  clinical_hook: string;
  questions: OralQuizQuestion[];
}

export interface TriageData {
  age: number;
  sex: string;
  chief_complaint: string;
  vitals: {
    bp: string;
    hr: string;
    temp: string;
    rr: string;
    spo2: string;
  };
  general_appearance: string;
}

export interface PersonaData {
  speaker: 'hasta' | 'refakatci_ebeveyn' | 'hemsire_asistan' | 'vizit_hocasi';
  archetype: 'gecistiren' | 'panik' | 'detayci' | 'halk_dili' | 'unutkan' | 'isbirlikci';
  tone_instructions: string;
  background: string;
}

export interface HiddenAnamnesisData {
  history_of_present_illness: string[];
  associated_symptoms: string[];
  past_medical_history: string;
  medications_and_allergies: string;
  family_and_social_history: string;
}

export interface PhysicalExamData {
  rutin_poliklinik_bakisi?: string;
  acil_sistemik_tarama?: string;
  ozel_manevralar?: Record<string, string>;
  genel: string;
  kardiyovaskuler: string;
  solunum: string;
  abdomen: string;
  norolojik: string;
  diger_ozel_bulgular: Record<string, string>;
}

export interface DiagnosticsData {
  ekg: string;
  hemogram: string;
  biyokimya: string;
  ozel_tetkikler: Record<string, string>;
  default_unspecified_result: string;
}

export interface GoldStandardData {
  primary_diagnosis: string;
  acceptable_differentials: string[];
  must_ask_questions: string[];
  must_order_tests: string[];
  must_do_management: string[];
  note_key_excerpts: string[];
  web_enrichment_notes: string[];
}

export interface CaseCard {
  id: string;
  source_note_id: string;
  source_note_title: string;
  department: string;
  setting: 'poliklinik' | 'acil_gizli';
  case_mode?: CaseMode;
  grounding_used: boolean;
  triage: TriageData;
  persona: PersonaData;
  hidden_anamnesis: HiddenAnamnesisData;
  physical_exam: PhysicalExamData;
  diagnostics: DiagnosticsData;
  gold_standard: GoldStandardData;
  procedural_brief?: ProceduralBriefData;
  oral_quiz_plan?: OralQuizPlanData;
}

export interface NoteDocument {
  id: string;
  title: string;
  content: string;
  department: string;
  file_path?: string;
  updated_at: number;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'patient' | 'system';
  text: string;
  timestamp: number;
}

export interface ExamLogEntry {
  id: string;
  type: 'fizik_muayene' | 'tetkik' | 'goruntuleme' | 'diger';
  key: string;
  name: string;
  result: string;
  timestamp: number;
}

export interface UserDiagnosis {
  primary_diagnosis: string;
  differentials: string[];
  management_plan: string[];
}

export interface OsceRubricItem {
  score: number;
  maxScore: number;
  comment: string;
}

export interface OsceRubric {
  anamnesis: OsceRubricItem; // 25
  red_flags: OsceRubricItem; // 20
  physical_exam_tests: OsceRubricItem; // 15
  diagnosis: OsceRubricItem; // 20
  treatment_management: OsceRubricItem; // 20
}

export interface EvaluationResult {
  score: number; // 0 - 100
  summary: string;
  must_ask_eval: { item: string; done: boolean; comment: string }[];
  must_order_eval: { item: string; done: boolean; comment: string }[];
  management_eval: { item: string; done: boolean; comment: string }[];
  note_alignment_feedback: string;
  web_enrichment_info: string[];
  osce_rubric?: OsceRubric;
}

export interface CaseSession {
  id: string;
  case_id: string;
  status: 'active' | 'completed';
  started_at: number;
  completed_at?: number;
  messages: ChatMessage[];
  exam_logs: ExamLogEntry[];
  user_diagnosis?: UserDiagnosis;
  evaluation?: EvaluationResult;
  hints_used?: number;
}

export interface AppSettings {
  geminiApiKey: string;
  selectedModel: string;
  emergencyRatio: number; // varsayılan 0.25 (%25)
  notesDirectory: string;
  notificationIntervalHours: number;
  osceTimerMinutes: number; // 0, 5, 8, 10
  priorityWeakTopics: boolean;
}
