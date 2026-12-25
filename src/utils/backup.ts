// src/utils/backup.ts
import { Capacitor, registerPlugin } from '@capacitor/core';
import { db } from '../db/database';
import type { ParsedNote } from '../parsers/noteParser';
import type { CaseCard, CaseSession } from '../types/case';
import type { NoteStat } from '../db/database';

export interface NativeFilePlugin {
  saveFile(options: { filename: string; content: string; mimeType?: string }): Promise<{ saved?: boolean; cancelled?: boolean; filename?: string }>;
  shareFile(options: { filename: string; content: string; mimeType?: string; title?: string }): Promise<{ shared?: boolean }>;
}

export const NativeFile = registerPlugin<NativeFilePlugin>('NativeFile');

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

export interface CoursePack {
  type: 'kliniksim-course-pack';
  schemaVersion: number;
  department: string;
  exportedAt: number;
  notes: ParsedNote[];
}

export interface SaveResult {
  success: boolean;
  message: string;
  filePath?: string;
}

export async function saveOrShareJsonFile(
  filename: string,
  jsonString: string,
  shareTitle: string,
  preferredAction?: 'save' | 'share',
): Promise<SaveResult> {
  // 1. Android Native Capacitor (NativeFile plugin)
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      if (preferredAction === 'save') {
        const res = await NativeFile.saveFile({ filename, content: jsonString, mimeType: 'application/json' });
        if (res && res.cancelled) {
          return { success: false, message: '' };
        }
        if (res && res.saved) {
          const savedName = res.filename || filename;
          return { success: true, message: `Yedek seçtiğin konuma kaydedildi (${savedName})`, filePath: savedName };
        }
      } else {
        const res = await NativeFile.shareFile({ filename, content: jsonString, mimeType: 'application/json', title: shareTitle });
        if (res && res.shared) {
          return { success: true, message: 'Dosya paylaşım menüsüne aktarıldı.' };
        }
      }
    } catch (err) {
      console.error('NativeFile plugin error:', err);
    }
  }

  // 2. Windows Electron
  if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.saveJson === 'function') {
    try {
      const res = await window.electronAPI.saveJson(filename, jsonString);
      if (res && res.filePath) {
        return { success: true, message: `Kaydedildi: ${res.filePath}`, filePath: res.filePath };
      }
      return { success: false, message: 'Dosya kaydetme iptal edildi.' };
    } catch (err) {
      console.error('Electron save error:', err);
    }
  }

  // 3. Mobile Native Share (iPhone PWA / web)
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([jsonString], filename, { type: 'application/json' });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: shareTitle,
          text: `${shareTitle} - Klinik Vaka Simülatörü`,
          files: [file],
        });
        return { success: true, message: 'Dosya paylaşım/kaydetme menüsüne aktarıldı.' };
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        console.warn('Share API fallback to download:', err);
      } else {
        return { success: false, message: 'Paylaşım iptal edildi.' };
      }
    }
  }

  // 4. Web File System Access API (showSaveFilePicker)
  if (typeof window !== 'undefined' && 'showSaveFilePicker' in window) {
    try {
      const pickerOpts = {
        suggestedName: filename,
        types: [{ description: 'JSON Dosyası', accept: { 'application/json': ['.json'] } }],
      };
      // @ts-ignore
      const handle = await window.showSaveFilePicker(pickerOpts);
      const writable = await handle.createWritable();
      await writable.write(jsonString);
      await writable.close();
      return { success: true, message: `${filename} başarıyla kaydedildi.` };
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        return { success: false, message: 'Dosya kaydetme iptal edildi.' };
      }
      console.warn('showSaveFilePicker error, falling back to download:', err);
    }
  }

  // 5. Fallback Blob Download
  try {
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return {
      success: true,
      message: `${filename} indirildi. Dosyayı cihazının İndirilenler (Downloads) klasöründe bulabilirsin.`,
    };
  } catch (err) {
    console.error('Download fallback error:', err);
    throw err;
  }
}

export async function exportDatabaseToJson(): Promise<SaveResult> {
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
  const filename = `kliniksim-yedek-${dateStr}.json`;
  const jsonStr = JSON.stringify(backup, null, 2);

  return saveOrShareJsonFile(filename, jsonStr, 'KlinikSim Tam Sistem Yedeği', 'save');
}

export async function exportCoursePack(department: string, action: 'share' | 'save' = 'share'): Promise<SaveResult> {
  const allNotes = await db.notes.toArray();
  const deptNotes = allNotes.filter((n) => n.department === department);

  const pack: CoursePack = {
    type: 'kliniksim-course-pack',
    schemaVersion: 1,
    department,
    exportedAt: Date.now(),
    notes: deptNotes,
  };

  const safeName = department.toLowerCase().replace(/[^a-z0-9ğüşıöç]+/g, '-');
  const filename = `kliniksim-ders-paketi-${safeName}.json`;
  const jsonStr = JSON.stringify(pack, null, 2);

  return saveOrShareJsonFile(filename, jsonStr, `${department} Ders Paketi`, action);
}

export async function importCoursePack(file: File): Promise<{ department: string; importedCount: number; skippedCount: number }> {
  const text = await file.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch (_e) {
    throw new Error('Geçersiz JSON dosyası.');
  }

  if (!data || typeof data !== 'object') {
    throw new Error('Geçersiz dosya formatı.');
  }

  // Check if it's a full system backup
  if (Array.isArray(data.notes) && (data.casePool || data.version === 1 || data.settings)) {
    throw new Error('Bu dosya tam sistem yedeği, Sistem sekmesindeki Geri Yükle\'yi kullan');
  }

  if (data.type !== 'kliniksim-course-pack' && !Array.isArray(data.notes)) {
    throw new Error('Bu dosya geçerli bir ders paketi formatında değil.');
  }

  const department = typeof data.department === 'string' && data.department ? data.department : 'Genel';
  const notesToImport: ParsedNote[] = Array.isArray(data.notes) ? data.notes : [];

  if (notesToImport.length === 0) {
    throw new Error('Ders paketinde içe aktarılacak slayt/not bulunamadı.');
  }

  const existingNotes = await db.notes.toArray();
  const existingSet = new Set(existingNotes.map((n) => `${n.department}||${n.title}`));

  let importedCount = 0;
  let skippedCount = 0;

  const validNotes: ParsedNote[] = [];
  for (const note of notesToImport) {
    if (!note || !note.id || !note.title) continue;
    const key = `${note.department || department}||${note.title}`;
    if (existingSet.has(key)) {
      skippedCount++;
    } else {
      existingSet.add(key);
      validNotes.push({
        ...note,
        department: note.department || department,
      });
      importedCount++;
    }
  }

  if (validNotes.length > 0) {
    await db.notes.bulkPut(validNotes);
  }

  return { department, importedCount, skippedCount };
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
    // Check if user accidentally selected a course pack
    if (data && (data as any).type === 'kliniksim-course-pack') {
      throw new Error('Bu dosya bir ders paketidir. Lütfen dersi içe aktarmak için Ayarlar\'daki "Ders Paketi İçe Aktar" düğmesini kullan.');
    }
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
