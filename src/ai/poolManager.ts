// src/ai/poolManager.ts
import type { CaseCard } from '../types/case';
import { db, getNoteStatsMap, type StoredSettings } from '../db/database';
import { generateCaseCard, selectRandomNote } from './caseGenerator';

export interface PopPooledCaseOptions {
  forceSetting?: CaseCard['setting'];
  department?: string;
}

export interface PoolFillProgress {
  completed: number;
  total: number;
  generated: number;
  failed: number;
  currentNoteTitle?: string;
}

export interface PoolFillResult {
  generated: number;
  failed: number;
  totalAttempted: number;
  poolCount: number;
  errors: string[];
}

const RATE_LIMIT_DELAY_MS = 1_500;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      globalThis.clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Oturuma bağlanmamış (hazır havuzda bekleyen) vaka kartlarını döndürür. */
async function getUnusedPooledCases(): Promise<CaseCard[]> {
  const [allCards, allSessions] = await Promise.all([
    db.casePool.toArray(),
    db.sessions.toArray(),
  ]);
  const usedIds = new Set(allSessions.map((s) => s.case_id));
  return allCards.filter((card) => !usedIds.has(card.id));
}

export async function getPoolCount(): Promise<number> {
  const unused = await getUnusedPooledCases();
  return unused.length;
}

/**
 * Havuzdan kriterlere uyan hazır bir CaseCard çeker ve havuzdan çıkarır.
 * (Çağırıcı yeni oturumu başlatırken kartı db.casePool + db.sessions ile kalıcılar.)
 */
export async function popPooledCase(
  options: PopPooledCaseOptions = {},
): Promise<CaseCard | null> {
  const unused = await getUnusedPooledCases();
  const candidates = unused.filter((card) => {
    if (options.forceSetting && card.setting !== options.forceSetting) return false;
    if (options.department && card.department !== options.department) return false;
    return true;
  });

  if (candidates.length === 0) return null;
  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  if (!chosen) return null;

  await db.casePool.delete(chosen.id);
  return chosen;
}

/**
 * Havuzu hedef sayıya kadar (veya belirtilen `count` kadar) arka arkaya vaka üreterek doldurur.
 * Bir kartta geçici hata olursa diğerlerini durdurmadan devam eder.
 */
export async function fillCasePool(
  settings: StoredSettings,
  count?: number,
  onProgress?: (progress: PoolFillProgress) => void,
  signal?: AbortSignal,
): Promise<PoolFillResult> {
  const [notes, statsMap, sessions, existingUnused] = await Promise.all([
    db.notes.toArray(),
    getNoteStatsMap(),
    db.sessions.orderBy('started_at').reverse().toArray(),
    getUnusedPooledCases(),
  ]);

  const toGenerate =
    count !== undefined
      ? Math.max(0, Math.round(count))
      : Math.max(0, settings.poolTargetSize - existingUnused.length);

  if (toGenerate === 0) {
    return {
      generated: 0,
      failed: 0,
      totalAttempted: 0,
      poolCount: existingUnused.length,
      errors: [],
    };
  }

  const allCases = await db.casePool.toArray();
  const caseById = new Map(allCases.map((c) => [c.id, c]));

  const recentNoteIds: string[] = [
    ...existingUnused.map((c) => c.source_note_id),
    ...sessions
      .map((s) => caseById.get(s.case_id)?.source_note_id)
      .filter((id): id is string => Boolean(id)),
  ];

  let generated = 0;
  let failed = 0;
  let totalAttempted = 0;
  const errors: string[] = [];

  for (let i = 0; i < toGenerate; i++) {
    if (signal?.aborted) break;

    const note = selectRandomNote(notes, recentNoteIds, settings.departmentModes, statsMap);
    if (!note) {
      errors.push('Vaka üretimine uygun aktif ders notu bulunamadı.');
      break;
    }

    totalAttempted++;
    onProgress?.({
      completed: i,
      total: toGenerate,
      generated,
      failed,
      currentNoteTitle: note.title,
    });

    try {
      const { caseCard } = await generateCaseCard(note, settings, {
        ...(signal && { signal }),
      });
      await db.casePool.put(caseCard);
      recentNoteIds.unshift(note.id);
      generated++;
    } catch (error) {
      if (signal?.aborted) break;
      failed++;
      const msg = error instanceof Error ? error.message : 'Bilinmeyen üretim hatası';
      errors.push(`${note.title}: ${msg}`);
    }

    onProgress?.({
      completed: i + 1,
      total: toGenerate,
      generated,
      failed,
      currentNoteTitle: note.title,
    });

    if (i < toGenerate - 1 && !signal?.aborted) {
      await sleep(RATE_LIMIT_DELAY_MS, signal);
    }
  }

  const poolCount = await getPoolCount();
  return { generated, failed, totalAttempted, poolCount, errors };
}

/** Yalnızca henüz oturuma bağlanmamış havuz vakalarını siler; geçmiş oturumları korur. */
export async function clearCasePool(): Promise<number> {
  const unused = await getUnusedPooledCases();
  if (unused.length === 0) return 0;
  await db.casePool.bulkDelete(unused.map((c) => c.id));
  return unused.length;
}
