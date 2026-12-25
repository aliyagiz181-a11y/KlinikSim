// src/App.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  BookOpen,
  ChevronRight,
  Clock,
  History,
  Home,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Settings,
  Stethoscope,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  CaseCard,
  CaseMode,
  CaseSession,
  UserDiagnosis,
} from './types/case';
import {
  db,
  getNoteStatsMap,
  getSettings,
  getWeakNoteStats,
  recordNoteStat,
  saveSettings,
  type NoteStat,
  type StoredSettings,
} from './db/database';
import type { ParsedNote } from './parsers/noteParser';
import { generateCaseCard, selectRandomNote } from './ai/caseGenerator';
import { evaluateCase } from './ai/evaluator';
import { fillCasePool, getPoolCount, popPooledCase } from './ai/poolManager';
import type { ScheduledNotificationPayload } from './platform/bridge';
import { generateRandomSchedule } from './platform/scheduler';
import { platformBridge } from './platform';
import { SettingsView } from './components/SettingsView';
import { CaseWorkspace } from './components/CaseWorkspace';
import { EvaluationReport } from './components/EvaluationReport';
import { UpdateBanner } from './components/UpdateBanner';
import { OnboardingModal } from './components/OnboardingModal';

type AppView = 'home' | 'settings' | 'case' | 'report';
type SettingPreference = 'auto' | 'poliklinik' | 'acil_gizli';

const MODE_LABELS: Record<CaseMode, { label: string; classes: string }> = {
  diagnostic: {
    label: 'Klinik Vaka',
    classes: 'border-sky-800/60 bg-sky-950/50 text-sky-300',
  },
  procedural: {
    label: 'Müdahale',
    classes: 'border-amber-800/60 bg-amber-950/50 text-amber-300',
  },
  oral_quiz: {
    label: 'Hoca Sözlüsü',
    classes: 'border-indigo-800/60 bg-indigo-950/50 text-indigo-300',
  },
};

function formatDate(ts: number): string {
  return new Date(ts).toLocaleString('tr-TR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function App() {
  const [_isLoading, setIsLoading] = useState(true);
  const [view, setView] = useState<AppView>('home');

  const [settings, setSettings] = useState<StoredSettings | null>(null);
  const [notes, setNotes] = useState<ParsedNote[]>([]);
  const [sessions, setSessions] = useState<CaseSession[]>([]);
  const [caseMap, setCaseMap] = useState<Record<string, CaseCard>>({});
  const [poolCount, setPoolCount] = useState(0);
  const [weakStats, setWeakStats] = useState<NoteStat[]>([]);

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [reportSessionId, setReportSessionId] = useState<string | null>(null);
  const [reportModelUsed, setReportModelUsed] = useState<string | undefined>(undefined);

  const [settingPref, setSettingPref] = useState<SettingPreference>('auto');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatingLabel, setGeneratingLabel] = useState<string | null>(null);
  const [isRefillingPool, setIsRefillingPool] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [evaluationError, setEvaluationError] = useState<string | null>(null);

  const [incomingBanner, setIncomingBanner] = useState<ScheduledNotificationPayload | null>(null);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(() => {
    if (typeof localStorage === 'undefined') return false;
    return !localStorage.getItem('kliniksim_onboarding_seen_v1');
  });

  const abortRef = useRef<AbortController | null>(null);

  const reloadData = useCallback(async (): Promise<{
    loadedSettings: StoredSettings;
    loadedNotes: ParsedNote[];
  }> => {
    const [loadedSettings, loadedNotes, loadedSessions, loadedCases, currentPool, loadedWeak] =
      await Promise.all([
        getSettings(),
        db.notes.toArray(),
        db.sessions.orderBy('started_at').reverse().toArray(),
        db.casePool.toArray(),
        getPoolCount(),
        getWeakNoteStats(5),
      ]);

    const nextCaseMap: Record<string, CaseCard> = {};
    for (const card of loadedCases) {
      nextCaseMap[card.id] = card;
    }

    setSettings(loadedSettings);
    setNotes(loadedNotes);
    setSessions(loadedSessions);
    setCaseMap(nextCaseMap);
    setPoolCount(currentPool);
    setWeakStats(loadedWeak);

    return { loadedSettings, loadedNotes };
  }, []);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const { loadedSettings, loadedNotes } = await reloadData();
        if (!mounted) return;
        const hasKey = loadedSettings.geminiApiKey.trim().length > 0;
        const hasEligibleNotes = loadedNotes.some(
          (n) => n.isEligible && loadedSettings.departmentModes[n.department] !== 'exclude',
        );
        if (!hasKey || !hasEligibleNotes) {
          setView('settings');
        }
      } finally {
        if (mounted) setIsLoading(false);
      }
    })();

    return () => {
      mounted = false;
      abortRef.current?.abort();
    };
  }, [reloadData]);

  const eligibleNotes = useMemo(
    () =>
      notes.filter(
        (n) => n.isEligible && settings?.departmentModes[n.department] !== 'exclude',
      ),
    [notes, settings?.departmentModes],
  );
  const isReady = Boolean(settings?.geminiApiKey.trim()) && eligibleNotes.length > 0;

  const unfinishedSession = useMemo(
    () => sessions.find((s) => s.status === 'active' && Boolean(caseMap[s.case_id])) ?? null,
    [sessions, caseMap],
  );

  const completedSessions = useMemo(
    () =>
      sessions.filter(
        (s) => s.status === 'completed' && Boolean(s.evaluation) && Boolean(caseMap[s.case_id]),
      ),
    [sessions, caseMap],
  );

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );
  const activeCase = activeSession ? (caseMap[activeSession.case_id] ?? null) : null;

  const reportSession = useMemo(
    () => sessions.find((s) => s.id === reportSessionId) ?? null,
    [sessions, reportSessionId],
  );
  const reportCase = reportSession ? (caseMap[reportSession.case_id] ?? null) : null;

  const refreshNotes = async (): Promise<void> => {
    const loadedNotes = await db.notes.toArray();
    setNotes(loadedNotes);
  };

  const launchCaseSession = useCallback(async (caseCard: CaseCard): Promise<void> => {
    const newSession: CaseSession = {
      id: crypto.randomUUID(),
      case_id: caseCard.id,
      status: 'active',
      started_at: Date.now(),
      messages: [],
      exam_logs: [],
    };

    await db.casePool.put(caseCard);
    await db.sessions.put(newSession);

    setCaseMap((prev) => ({ ...prev, [caseCard.id]: caseCard }));
    setSessions((prev) => [newSession, ...prev]);
    setActiveSessionId(newSession.id);
    setEvaluationError(null);
    setView('case');
    setPoolCount(await getPoolCount());
  }, []);

  const handleStartNewCase = useCallback(
    async (options?: { preferPool?: boolean; targetNoteId?: string }): Promise<void> => {
      if (!settings || !isReady) {
        setView('settings');
        return;
      }

      setHomeError(null);
      setIncomingBanner(null);

      // 1. Havuzdan anında başlatma (belirli not istenmediyse)
      if (options?.preferPool && !options.targetNoteId) {
        const pooledCard = await popPooledCase({
          ...(settingPref !== 'auto' && { forceSetting: settingPref }),
        });
        if (pooledCard) {
          await launchCaseSession(pooledCard);
          return;
        }
      }

      // 2. Normal anlık üretim (havuz boşsa veya belirli bir zayıf not seçildiyse)
      setIsGenerating(true);
      setGeneratingLabel(null);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        let selectedNote: ParsedNote | null = null;

        if (options?.targetNoteId) {
          selectedNote = notes.find((n) => n.id === options.targetNoteId) ?? null;
          if (!selectedNote) {
            setHomeError('Seçilen ders notu artık veritabanında bulunmuyor.');
            return;
          }
        } else {
          const recentNoteIds = sessions
            .map((s) => caseMap[s.case_id]?.source_note_id)
            .filter((id): id is string => Boolean(id));
          const statsMap = await getNoteStatsMap();
          selectedNote = selectRandomNote(
            notes,
            recentNoteIds,
            settings.departmentModes,
            statsMap,
          );
        }

        if (!selectedNote) {
          setHomeError(
            'Vaka üretimine uygun aktif ders notu bulunamadı. Ayarlar ekranından ders notu veya slayt yükleyin veya hariç tutulan branşları kontrol edin.',
          );
          return;
        }

        setGeneratingLabel(
          options?.targetNoteId
            ? `"${selectedNote.title}" konusundan tekrar vakası hazırlanıyor...`
            : 'Ders notundan senaryo kartı hazırlanıyor...',
        );

        const { caseCard } = await generateCaseCard(selectedNote, settings, {
          ...(settingPref !== 'auto' && { forceSetting: settingPref }),
          signal: controller.signal,
        });

        await launchCaseSession(caseCard);
      } catch (error) {
        if (controller.signal.aborted) {
          setHomeError('Vaka üretimi iptal edildi.');
        } else {
          const msg =
            error instanceof Error
              ? error.message
              : 'Vaka üretilirken beklenmeyen bir hata oluştu.';
          setHomeError(msg);
        }
      } finally {
        abortRef.current = null;
        setIsGenerating(false);
        setGeneratingLabel(null);
      }
    },
    [caseMap, isReady, launchCaseSession, notes, sessions, settingPref, settings],
  );

  // Bildirim zamanlayıcısını settings ile senkronize tut.
  const startFromNotificationRef = useRef<() => void>(() => {});
  startFromNotificationRef.current = () => {
    void handleStartNewCase({ preferPool: true });
  };

  useEffect(() => {
    if (!settings) return;

    if (!settings.notificationsEnabled) {
      platformBridge.cancelScheduledNotifications();
      return;
    }

    const now = Date.now();
    const future = settings.scheduledTimestamps.filter((ts) => ts > now);
    if (future.length === 0) {
      const regenerated = generateRandomSchedule(
        settings.activeHoursStart,
        settings.activeHoursEnd,
        settings.dailyCaseTarget,
        now,
      );
      if (regenerated.length > 0) {
        void saveSettings({ scheduledTimestamps: regenerated }).then((updated) => {
          setSettings(updated);
        });
      }
      return;
    }

    platformBridge.scheduleNotifications(future, {
      onTrigger: (payload) => {
        setIncomingBanner(payload);
        const remaining = future.filter((ts) => ts !== payload.timestamp);
        void saveSettings({ scheduledTimestamps: remaining }).then((updated) => {
          setSettings(updated);
        });
      },
      onClick: () => {
        setIncomingBanner(null);
        startFromNotificationRef.current();
      },
    });

    return () => {
      platformBridge.cancelScheduledNotifications();
    };
  }, [
    settings?.notificationsEnabled,
    settings?.scheduledTimestamps,
    settings?.activeHoursStart,
    settings?.activeHoursEnd,
    settings?.dailyCaseTarget,
  ]);

  const handleQuickRefillPool = async (): Promise<void> => {
    if (!settings || !isReady || isRefillingPool) return;
    setIsRefillingPool(true);
    setHomeError(null);
    try {
      const result = await fillCasePool(settings);
      setPoolCount(result.poolCount);
      if (result.errors.length > 0 && result.generated === 0) {
        setHomeError(`Havuz doldurulamadı: ${result.errors[0]}`);
      }
    } finally {
      setIsRefillingPool(false);
    }
  };

  const handleCancelGeneration = (): void => {
    abortRef.current?.abort();
  };

  const handleSessionUpdate = (updated: CaseSession): void => {
    setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  };

  const handleDiscardUnfinished = async (sessionId: string): Promise<void> => {
    await db.sessions.delete(sessionId);
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (activeSessionId === sessionId) setActiveSessionId(null);
    setPoolCount(await getPoolCount());
  };

  const handleFinishCase = async (diagnosis?: UserDiagnosis): Promise<void> => {
    if (!activeSession || !activeCase || !settings) return;

    setEvaluationError(null);
    setIsEvaluating(true);

    try {
      const sessionToEvaluate: CaseSession = diagnosis
        ? { ...activeSession, user_diagnosis: diagnosis }
        : activeSession;

      if (diagnosis) {
        await db.sessions.put(sessionToEvaluate);
        handleSessionUpdate(sessionToEvaluate);
      }

      const sourceNote = await db.notes.get(activeCase.source_note_id);
      if (!sourceNote) {
        throw new Error(
          'Bu vakanın kaynak ders notu veritabanında bulunamadı (notlar temizlenmiş olabilir).',
        );
      }

      const { evaluation, modelUsed } = await evaluateCase(
        sessionToEvaluate,
        sourceNote,
        settings,
        activeCase,
      );

      const completedSession: CaseSession = {
        ...sessionToEvaluate,
        status: 'completed',
        completed_at: Date.now(),
        evaluation,
      };
      await db.sessions.put(completedSession);
      handleSessionUpdate(completedSession);

      await recordNoteStat(sourceNote, evaluation);
      setWeakStats(await getWeakNoteStats(5));

      setReportSessionId(completedSession.id);
      setReportModelUsed(modelUsed);
      setActiveSessionId(null);
      setView('report');
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : 'Değerlendirme sırasında bir hata oluştu. Tekrar deneyebilirsiniz.';
      setEvaluationError(msg);
    } finally {
      setIsEvaluating(false);
    }
  };

  if (_isLoading || !settings) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
        <div className="flex items-center gap-2.5 text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
          <span>Klinik Vaka Simülatörü hazırlanıyor...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      <OnboardingModal
        isOpen={isOnboardingOpen}
        onClose={() => {
          setIsOnboardingOpen(false);
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem('kliniksim_onboarding_seen_v1', 'true');
          }
        }}
        onGoToSettings={() => setView('settings')}
      />

      {/* Masaüstü Üst Navigasyon */}
      <header className="hidden md:block sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur shrink-0">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <button
            type="button"
            onClick={() => setView('home')}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-600/20 text-sky-400">
              <Stethoscope className="h-4 w-4" />
            </div>
            <div>
              <span className="block text-sm font-semibold tracking-tight text-slate-100">
                Klinik Vaka Simülatörü
              </span>
              <span className="hidden text-[11px] text-slate-400 sm:block">
                Ders Notu Tabanlı Klinik Muhakeme
              </span>
            </div>
          </button>

          <nav className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsOnboardingOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition"
            >
              ? Rehber
            </button>
            <button
              type="button"
              onClick={() => setView('home')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                view === 'home'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <Home className="h-3.5 w-3.5" />
              Ana Ekran
            </button>
            <button
              type="button"
              onClick={() => setView('settings')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                view === 'settings'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              Ayarlar
            </button>
          </nav>
        </div>
      </header>

      {/* Mobil Üst Bar */}
      <header className="flex md:hidden shrink-0 items-center justify-between px-4 py-3 min-h-[56px] border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md pt-[max(env(safe-area-inset-top),0.75rem)] z-30">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-600/20 text-sky-400">
            <Stethoscope className="h-4 w-4" />
          </div>
          <div>
            <span className="block text-xs font-semibold text-slate-100">
              {view === 'home'
                ? 'Ana Ekran'
                : view === 'settings'
                  ? 'Ayarlar'
                  : view === 'case'
                    ? 'Aktif Vaka'
                    : 'Değerlendirme Karnesi'}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsOnboardingOpen(true)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-xs font-medium text-slate-300 hover:bg-slate-800"
          aria-label="Rehber"
        >
          ?
        </button>
      </header>

      <UpdateBanner />

      {/* Uygulama İçi Bildirim Bannerı */}
      {incomingBanner && (
        <div className="border-b border-emerald-800/70 bg-emerald-950/70 backdrop-blur shrink-0 z-20">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
            <div className="flex items-center gap-2.5 text-emerald-100">
              <Bell className="h-4 w-4 shrink-0 text-emerald-400" />
              <div>
                <span className="font-semibold">{incomingBanner.title}</span>
                <span className="ml-2 text-xs text-emerald-200/90">{incomingBanner.body}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!isReady || isGenerating}
                onClick={() => void handleStartNewCase({ preferPool: true })}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                <Zap className="h-3.5 w-3.5" />
                Vakayı Başlat
              </button>
              <button
                type="button"
                onClick={() => setIncomingBanner(null)}
                aria-label="Bildirimi kapat"
                className="rounded-lg p-1 text-emerald-300 hover:bg-emerald-900/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* İçerik Alanı */}
      <main className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 max-w-6xl w-full mx-auto">
        {/* İlk Kurulum Yönlendirme Uyarısı */}
        {!isReady && view !== 'settings' && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-800/70 bg-amber-950/30 p-4 text-sm text-amber-200">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" />
              <span>
                Vaka başlatabilmek için Gemini API anahtarını girmen ve vaka üretimine uygun en az bir ders notu veya slayt yüklemen gerekiyor.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setView('settings')}
              className="rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-amber-400"
            >
              Ayarlara Git
            </button>
          </div>
        )}

        {/* AYARLAR */}
        {view === 'settings' && (
          <SettingsView
            settings={settings}
            notes={notes}
            poolCount={poolCount}
            onPoolCountChange={setPoolCount}
            onSettingsChange={setSettings}
            onNotesChange={refreshNotes}
            onTestNotification={() =>
              setIncomingBanner({
                timestamp: Date.now(),
                title: 'Yeni Hasta Geldi! (Test)',
                body: 'Muayene odasında seni bekleyen yeni bir klinik vaka var.',
              })
            }
            onGoHome={() => setView('home')}
            onOpenOnboarding={() => setIsOnboardingOpen(true)}
          />
        )}

        {/* AKTİF VAKA */}
        {view === 'case' && activeSession && activeCase && (
          <CaseWorkspace
            caseCard={activeCase}
            session={activeSession}
            settings={settings}
            onSessionUpdate={handleSessionUpdate}
            onFinishCase={handleFinishCase}
            onExitCase={() => setView('home')}
            isEvaluating={isEvaluating}
            evaluationError={evaluationError}
          />
        )}

        {/* DEĞERLENDİRME KARNESİ */}
        {view === 'report' && reportSession && reportCase && reportSession.evaluation && (
          <EvaluationReport
            caseCard={reportCase}
            session={reportSession}
            evaluation={reportSession.evaluation}
            modelUsed={reportModelUsed}
            onStartNewCase={() => {
              setView('home');
              void handleStartNewCase({ preferPool: poolCount > 0 });
            }}
            onBackHome={() => setView('home')}
          />
        )}

        {/* ANA PANEL */}
        {view === 'home' && (
          <div className="mx-auto max-w-4xl space-y-6 py-2">
            {/* Yarım Kalan Vaka Kartı */}
            {unfinishedSession && caseMap[unfinishedSession.case_id] && (
              <section className="rounded-2xl border border-amber-700/60 bg-amber-950/20 p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                        <Clock className="h-3.5 w-3.5" />
                        Yarım Kalan Vaka Var
                      </span>
                      {(() => {
                        const mode = caseMap[unfinishedSession.case_id]!.case_mode ?? 'diagnostic';
                        const badge = MODE_LABELS[mode];
                        return (
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${badge.classes}`}
                          >
                            {badge.label}
                          </span>
                        );
                      })()}
                    </div>
                    <p className="text-sm font-medium text-slate-100">
                      &ldquo;{caseMap[unfinishedSession.case_id]!.triage.chief_complaint}&rdquo;
                    </p>
                    <p className="text-xs text-slate-400">
                      {unfinishedSession.messages.length} mesaj &middot;{' '}
                      {unfinishedSession.exam_logs.length} muayene/tetkik &middot;{' '}
                      {formatDate(unfinishedSession.started_at)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDiscardUnfinished(unfinishedSession.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-400 transition hover:border-rose-700 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Sil
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSessionId(unfinishedSession.id);
                        setEvaluationError(null);
                        setView('case');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-amber-400"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Yarım Kalan Vakaya Devam Et
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* Yeni Vaka Başlatma & Havuz Kartı */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 sm:p-8">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="text-2xl font-bold text-slate-100">Yeni Klinik Vaka</h1>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                        poolCount > 0
                          ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                          : 'border-slate-700 bg-slate-800/80 text-slate-400'
                      }`}
                    >
                      <Layers className="h-3 w-3" />
                      Havuz: {poolCount} / {settings.poolTargetSize}
                    </span>
                  </div>
                  <p className="mt-1.5 max-w-xl text-sm text-slate-400">
                    Yüklü <strong className="text-slate-200">{eligibleNotes.length}</strong> aktif ders notun arasından zayıf konulara ağırlık vererek senaryo seçilir.
                  </p>
                </div>

                <div className="flex shrink-0 flex-col gap-2 sm:items-end">
                  {isGenerating ? (
                    <button
                      type="button"
                      onClick={handleCancelGeneration}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-700 bg-rose-950/60 px-5 py-3 text-sm font-semibold text-rose-200 transition hover:bg-rose-900/60"
                    >
                      <Loader2 className="h-4 w-4 animate-spin" />
                      İptal Et
                    </button>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleStartNewCase({ preferPool: true })}
                        disabled={!isReady}
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-950/40 transition hover:bg-emerald-500 disabled:opacity-40"
                      >
                        <Zap className="h-4 w-4" />
                        {poolCount > 0 ? 'Havuzdan Anında Başlat' : 'Yeni Vaka Başlat'}
                      </button>

                      {poolCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleStartNewCase({ preferPool: false })}
                          disabled={!isReady}
                          className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-sm font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
                        >
                          <Play className="h-4 w-4" />
                          Sıfırdan Üret
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* İsteğe Bağlı Ortam Seçici + Havuzu Yenile */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-xs font-medium text-slate-400">Vaka Tipi:</span>
                  {(
                    [
                      {
                        value: 'auto',
                        label: `Otomatik (%${Math.round(settings.emergencyRatio * 100)} Acil)`,
                      },
                      { value: 'poliklinik', label: 'Poliklinik' },
                      { value: 'acil_gizli', label: 'Gizli Acil' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={isGenerating}
                      onClick={() => setSettingPref(opt.value)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                        settingPref === opt.value
                          ? 'border-sky-500/70 bg-sky-950/60 text-sky-200'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {isReady && poolCount < settings.poolTargetSize && (
                  <button
                    type="button"
                    disabled={isRefillingPool || isGenerating}
                    onClick={() => void handleQuickRefillPool()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-800/60 bg-sky-950/40 px-3 py-1.5 text-xs font-medium text-sky-300 transition hover:bg-sky-900/50 disabled:opacity-50"
                  >
                    {isRefillingPool ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    {isRefillingPool ? 'Havuz Dolduruluyor...' : 'Havuzu Yenile'}
                  </button>
                )}
              </div>

              {isGenerating && (
                <div className="mt-4 flex items-center gap-3 rounded-xl border border-sky-800/60 bg-sky-950/30 px-4 py-3 text-sm text-sky-200">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
                  <span>{generatingLabel ?? 'Ders notundan senaryo kartı hazırlanıyor...'}</span>
                </div>
              )}

              {homeError && (
                <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-800/70 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{homeError}</span>
                </div>
              )}
            </section>

            {/* Tekrar Gereken Zayıf Konular */}
            {weakStats.length > 0 && (
              <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6">
                <div className="flex items-center gap-2 text-slate-100">
                  <BookOpen className="h-5 w-5 text-amber-400" />
                  <h2 className="text-base font-semibold">Tekrar Gereken Zayıf Konular</h2>
                  <span className="rounded-full bg-amber-950/70 px-2 py-0.5 text-xs font-medium text-amber-300">
                    {weakStats.length}
                  </span>
                </div>

                <ul className="mt-4 space-y-2.5">
                  {weakStats.map((stat) => {
                    const noteExists = notes.some((n) => n.id === stat.noteId);
                    const scoreClasses =
                      stat.lastScore < 60
                        ? 'border-rose-700/60 bg-rose-950/50 text-rose-300'
                        : 'border-amber-700/60 bg-amber-950/50 text-amber-300';

                    return (
                      <li
                        key={stat.noteId}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold text-slate-100">
                              {stat.noteTitle}
                            </span>
                            <span className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                              {stat.department}
                            </span>
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${scoreClasses}`}
                            >
                              Son: {stat.lastScore}/100
                            </span>
                            <span className="text-[11px] text-slate-500">
                              Ort: {stat.avgScore} &middot; {stat.attempts} deneme
                            </span>
                          </div>

                          {stat.weakSummary.length > 0 && (
                            <p className="mt-1.5 line-clamp-1 text-xs text-slate-400">
                              Eksik noktalar: {stat.weakSummary.slice(0, 3).join(' • ')}
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={!isReady || !noteExists || isGenerating}
                          onClick={() =>
                            void handleStartNewCase({ targetNoteId: stat.noteId })
                          }
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-700/60 bg-amber-950/40 px-3.5 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-900/50 disabled:opacity-40"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Tekrar Çalış
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* Tamamlanan Vakalar Geçmişi */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6">
              <div className="flex items-center gap-2 text-slate-100">
                <History className="h-5 w-5 text-slate-400" />
                <h2 className="text-base font-semibold">Tamamlanan Vakalar</h2>
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                  {completedSessions.length}
                </span>
              </div>

              {completedSessions.length === 0 ? (
                <p className="mt-3 text-sm text-slate-400">
                  Henüz tamamladığın bir vaka yok. İlk vakayı bitirdiğinde karnen burada saklanacak.
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-slate-800/80">
                  {completedSessions.map((item) => {
                    const card = caseMap[item.case_id];
                    const score = item.evaluation?.score ?? 0;
                    if (!card) return null;

                    const mode: CaseMode = card.case_mode ?? 'diagnostic';
                    const modeBadge = MODE_LABELS[mode];

                    const badgeTone =
                      score >= 80
                        ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                        : score >= 50
                          ? 'border-amber-700/60 bg-amber-950/50 text-amber-300'
                          : 'border-rose-700/60 bg-rose-950/50 text-rose-300';

                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setReportSessionId(item.id);
                            setReportModelUsed(undefined);
                            setView('report');
                          }}
                          className="flex w-full items-center justify-between gap-4 py-3.5 text-left transition hover:bg-slate-800/40 sm:px-2 sm:rounded-xl"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-semibold text-slate-100">
                                {card.gold_standard.primary_diagnosis}
                              </span>
                              <span
                                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${modeBadge.classes}`}
                              >
                                {modeBadge.label}
                              </span>
                              <span className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                                {card.department}
                              </span>
                              {mode === 'diagnostic' && card.setting === 'acil_gizli' && (
                                <span className="rounded-md border border-rose-800/60 bg-rose-950/50 px-2 py-0.5 text-[11px] text-rose-300">
                                  Gizli Acil
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-slate-400">
                              {formatDate(item.completed_at ?? item.started_at)} &middot; Kaynak:{' '}
                              {card.source_note_title}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <span
                              className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${badgeTone}`}
                            >
                              {score} / 100
                            </span>
                            <ChevronRight className="h-4 w-4 text-slate-500" />
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        )}
      </main>

      {/* Mobil Sabit Alt Sekme Çubuğu */}
      <nav className="flex md:hidden shrink-0 items-center justify-around border-t border-slate-800 bg-slate-950/90 backdrop-blur-xl px-2 py-2 pb-safe z-30">
        <button
          type="button"
          onClick={() => setView('home')}
          className={`flex flex-col items-center justify-center min-h-[44px] min-w-[64px] rounded-xl px-2 py-1 transition ${
            view === 'home' ? 'text-sky-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Home className="h-5 w-5" />
          <span className="text-[10px] mt-1">Ana Ekran</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (activeSessionId) {
              setView('case');
            } else {
              void handleStartNewCase({ preferPool: true });
            }
          }}
          className={`flex flex-col items-center justify-center min-h-[44px] min-w-[64px] rounded-xl px-2 py-1 transition ${
            view === 'case' || isGenerating ? 'text-emerald-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Stethoscope className="h-5 w-5" />
          <span className="text-[10px] mt-1">Vaka</span>
        </button>

        <button
          type="button"
          onClick={() => setView('home')}
          className="flex flex-col items-center justify-center min-h-[44px] min-w-[64px] rounded-xl px-2 py-1 text-slate-400 hover:text-slate-200 transition"
        >
          <History className="h-5 w-5" />
          <span className="text-[10px] mt-1">Geçmiş</span>
        </button>

        <button
          type="button"
          onClick={() => setView('settings')}
          className={`flex flex-col items-center justify-center min-h-[44px] min-w-[64px] rounded-xl px-2 py-1 transition ${
            view === 'settings' ? 'text-sky-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Settings className="h-5 w-5" />
          <span className="text-[10px] mt-1">Ayarlar</span>
        </button>
      </nav>
    </div>
  );
}

export default App;
