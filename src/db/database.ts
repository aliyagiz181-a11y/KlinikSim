// src/db/database.ts
import Dexie, { type Table } from 'dexie';
import type { AppSettings, CaseCard, CaseSession } from '../types/case';
import type { ParsedNote } from '../parsers/noteParser';
import { HASTA_ZINCIRI, HOCA_ZINCIRI } from '../ai/modelRouter';

/** AppSettings + model zincirleri (case.ts değiştirilmeden genişletildi). */
export interface StoredSettings extends AppSettings {
  teacherChain: string[];
  patientChain: string[];
}

type SettingsRecord = Partial<StoredSettings> & { key: 'app' };

export class ClinicalDB extends Dexie {
  // `declare`: sınıf alanı, Dexie'nin oluşturduğu tablo özelliğini ezmesin.
  declare notes: Table<ParsedNote, string>;
  declare casePool: Table<CaseCard, string>;
  declare sessions: Table<CaseSession, string>;
  declare settings: Table<SettingsRecord, string>;

  constructor() {
    super('klinik-vaka-simulatoru');
    this.version(1).stores({
      notes: 'id, department, updated_at',
      casePool: 'id, source_note_id, department, setting',
      sessions: 'id, case_id, status, started_at',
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
  };
}

function withDefaults(record: SettingsRecord | undefined): StoredSettings {
  if (!record) return defaultSettings();
  const { key: _key, ...overrides } = record;
  return { ...defaultSettings(), ...overrides };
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
