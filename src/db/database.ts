// src/db/database.ts
import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  CaseCard,
  CaseSession,
  DepartmentModePreference,
  EvaluationResult,
  NoteDocument,
} from '../types/case';
import type { ParsedNote } from '../parsers/noteParser';
import { HASTA_ZINCIRI, HOCA_ZINCIRI } from '../ai/modelRouter';

export interface NoteStat {
  noteId: string;
  noteTitle: string;
  department: string;
  attempts: number;
  lastScore: number;
  avgScore: number;
  lastAttemptAt: number;
  weakSummary: string[];
}

/** AppSettings + model zincirleri, branş mod tercihleri ve vaka havuzu/bildirim ayarları. */
export interface StoredSettings extends AppSettings {
  teacherChain: string[];
  patientChain: string[];
  departmentModes: Record<string, DepartmentModePreference>;
  poolTargetSize: number;
  notificationsEnabled: boolean;
  scheduledTimestamps: number[];
  activeHoursStart: string;
  activeHoursEnd: string;
  dailyCaseTarget: number;
}

type SettingsRecord = Partial<StoredSettings> & { key: 'app' };

export class ClinicalDB extends Dexie {
  declare notes: Table<ParsedNote, string>;
  declare casePool: Table<CaseCard, string>;
  declare sessions: Table<CaseSession, string>;
  declare noteStats: Table<NoteStat, string>;
  declare settings: Table<SettingsRecord, string>;

  constructor() {
    super('klinik-vaka-simulatoru');
    this.version(1).stores({
      notes: 'id, department, updated_at',
      casePool: 'id, source_note_id, department, setting',
      sessions: 'id, case_id, status, started_at',
      settings: 'key',
    });
    this.version(2).stores({
      notes: 'id, department, updated_at',
      casePool: 'id, source_note_id, department, setting',
      sessions: 'id, case_id, status, started_at',
      noteStats: 'noteId, department',
      settings: 'key',
    });
  }
}

export const db = new ClinicalDB();

function defaultSettings(): StoredSettings {
  return {
    geminiApiKey: '',
    selectedModel: HOCA_ZINCIRI[0] ?? '',
    emergencyRatio: 0.25,
    notesDirectory: '',
    notificationIntervalHours: 4,
    teacherChain: [...HOCA_ZINCIRI],
    patientChain: [...HASTA_ZINCIRI],
    departmentModes: {},
    poolTargetSize: 5,
    notificationsEnabled: false,
    scheduledTimestamps: [],
    activeHoursStart: '09:00',
    activeHoursEnd: '22:00',
    dailyCaseTarget: 3,
    osceTimerMinutes: 0,
    priorityWeakTopics: true,
  };
}

function withDefaults(record: SettingsRecord | undefined): StoredSettings {
  if (!record) return defaultSettings();
  const { key: _key, ...overrides } = record;
  return {
    ...defaultSettings(),
    ...overrides,
    departmentModes: { ...(overrides.departmentModes ?? {}) },
    scheduledTimestamps: [...(overrides.scheduledTimestamps ?? [])],
  };
}

export async function getSettings(): Promise<StoredSettings> {
  return withDefaults(await db.settings.get('app'));
}

/** Yalnızca değiştirilen alanlar saklanır; diğerleri güncel varsayılanları izler. */
export async function saveSettings(patch: Partial<StoredSettings>): Promise<StoredSettings> {
  return db.transaction('rw', db.settings, async () => {
    const current = await db.settings.get('app');
    const next: SettingsRecord = { ...current, ...patch, key: 'app' };
    if (next.emergencyRatio !== undefined) {
      next.emergencyRatio = Number.isFinite(next.emergencyRatio)
        ? Math.min(1, Math.max(0, next.emergencyRatio))
        : 0.25;
    }
    await db.settings.put(next);
    return withDefaults(next);
  });
}

export async function getNoteStatsMap(): Promise<Record<string, NoteStat>> {
  const all = await db.noteStats.toArray();
  const map: Record<string, NoteStat> = {};
  for (const s of all) {
    map[s.noteId] = s;
  }
  return map;
}

export async function getWeakNoteStats(limit = 5): Promise<NoteStat[]> {
  const all = await db.noteStats.toArray();
  return all
    .filter((s) => s.attempts > 0 && s.lastScore < 85)
    .sort((a, b) => a.lastScore - b.lastScore)
    .slice(0, limit);
}

export async function recordNoteStat(
  note: NoteDocument,
  evaluation: EvaluationResult,
): Promise<void> {
  await db.transaction('rw', db.noteStats, async () => {
    const existing = await db.noteStats.get(note.id);
    const score = evaluation.score;
    const now = Date.now();

    const failedItems = [
      ...(evaluation.must_ask_eval ?? []).filter((i) => !i.done).map((i) => i.item),
      ...(evaluation.must_order_eval ?? []).filter((i) => !i.done).map((i) => i.item),
      ...(evaluation.management_eval ?? []).filter((i) => !i.done).map((i) => i.item),
    ];

    if (!existing) {
      const stat: NoteStat = {
        noteId: note.id,
        noteTitle: note.title,
        department: note.department,
        attempts: 1,
        lastScore: score,
        avgScore: score,
        lastAttemptAt: now,
        weakSummary: failedItems,
      };
      await db.noteStats.put(stat);
    } else {
      const attempts = existing.attempts + 1;
      const totalScore = existing.avgScore * existing.attempts + score;
      const avgScore = Math.round(totalScore / attempts);
      const stat: NoteStat = {
        ...existing,
        noteTitle: note.title,
        department: note.department,
        attempts,
        lastScore: score,
        avgScore,
        lastAttemptAt: now,
        weakSummary: Array.from(new Set([...failedItems, ...existing.weakSummary])).slice(0, 10),
      };
      await db.noteStats.put(stat);
    }
  });
}
