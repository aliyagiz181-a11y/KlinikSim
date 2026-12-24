// src/utils/backup.ts
import { db } from '../db/database';
import type { ParsedNote } from '../parsers/noteParser';
import type { CaseCard, CaseSession } from '../types/case';
import type { NoteStat } from '../db/database';

export interface BackupData {
  version: number;
  exportedAt: number;
  notes: ParsedNote[];
  casePool: CaseCard[];
  sessions: CaseSession[];
  noteStats: NoteStat[];
  settings: Record<string, unknown>;
  localStorageSettings: Record<string, string>;
}

export async function exportDatabaseToJson(): Promise<void> {
  try {
    const notes = await db.notes.toArray();
    const casePool = await db.casePool.toArray();
    const sessions = await db.sessions.toArray();
    const noteStats = await db.noteStats.toArray();
    const settingsArr = await db.settings.toArray();
    const settingsObj = settingsArr[0] ?? { key: 'app' };

    const localStorageSettings: Record<string, string> = {};
    if (typeof window !== 'undefined') {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('kliniksim_') || key.startsWith('klinik_'))) {
          localStorageSettings[key] = localStorage.getItem(key) ?? '';
        }
      }
    }

    const backup: BackupData = {
      version: 1,
      exportedAt: Date.now(),
      notes,
      casePool,
      sessions,
      noteStats,
      settings: settingsObj,
      localStorageSettings,
    };

    const dateStr = new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kliniksim-yedek-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (error) {
    console.error('Yedek alma hatası:', error);
    throw error;
  }
}

export async function importDatabaseFromJson(file: File): Promise<{ notesCount: number; casesCount: number }> {
  const text = await file.text();
  let data: BackupData;
  try {
    data = JSON.parse(text) as BackupData;
  } catch (_e) {
    throw new Error('Geçersiz JSON yedek dosyası.');
  }

  if (!data || typeof data !== 'object' || !Array.isArray(data.notes)) {
    throw new Error('Yedek dosya yapısı kliniksim formatına uygun değil.');
  }

  await db.transaction('rw', db.notes, db.casePool, db.sessions, db.noteStats, db.settings, async () => {
    if (data.notes.length > 0) {
      await db.notes.clear();
      await db.notes.bulkPut(data.notes);
    }
    if (Array.isArray(data.casePool) && data.casePool.length > 0) {
      await db.casePool.clear();
      await db.casePool.bulkPut(data.casePool);
    }
    if (Array.isArray(data.sessions) && data.sessions.length > 0) {
      await db.sessions.clear();
      await db.sessions.bulkPut(data.sessions);
    }
    if (Array.isArray(data.noteStats) && data.noteStats.length > 0) {
      await db.noteStats.clear();
      await db.noteStats.bulkPut(data.noteStats);
    }
    if (data.settings && typeof data.settings === 'object') {
      await db.settings.put({ ...(data.settings as Record<string, unknown>), key: 'app' });
    }
  });

  if (data.localStorageSettings && typeof data.localStorageSettings === 'object' && typeof window !== 'undefined') {
    for (const [k, v] of Object.entries(data.localStorageSettings)) {
      localStorage.setItem(k, v);
    }
  }

  return {
    notesCount: data.notes.length,
    casesCount: Array.isArray(data.casePool) ? data.casePool.length : 0,
  };
}
