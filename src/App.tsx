// src/App.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronRight,
  Clock,
  History,
  Home,
  Loader2,
  Play,
  Settings,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import type { CaseCard, CaseSession, UserDiagnosis } from './types/case';
import { db, getSettings, type StoredSettings } from './db/database';
import type { ParsedNote } from './parsers/noteParser';
import { generateCaseCard, selectRandomNote } from './ai/caseGenerator';
import { evaluateCase } from './ai/evaluator';
import { SettingsView } from './components/SettingsView';
import { CaseWorkspace } from './components/CaseWorkspace';
import { EvaluationReport } from './components/EvaluationReport';

type AppView = 'home' | 'settings' | 'case' | 'report';
type SettingPreference = 'auto' | 'poliklinik' | 'acil_gizli';

function formatDate(ts: number): string {
  return new Date(ts).toLocaleString('tr-TR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function App() {
  const [isLoading, setIsLoading] = useState(true);
  const [view, setView] = useState<AppView>('home');

  const [settings, setSettings] = useState<StoredSettings | null>(null);
  const [notes, setNotes] = useState<ParsedNote[]>([]);
  const [sessions, setSessions] = useState<CaseSession[]>([]);
  const [caseMap, setCaseMap] = useState<Record<string, CaseCard>>({});

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [reportSessionId, setReportSessionId] = useState<string | null>(null);
  const [reportModelUsed, setReportModelUsed] = useState<string | undefined>(undefined);

  const [settingPref, setSettingPref] = useState<SettingPreference>('auto');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [evaluationError, setEvaluationError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const reloadData = useCallback(async (): Promise<{
    loadedSettings: StoredSettings;
    loadedNotes: ParsedNote[];
  }> => {
    const [loadedSettings, loadedNotes, loadedSessions, loadedCases] = await Promise.all([
      getSettings(),
      db.notes.toArray(),
      db.sessions.orderBy('started_at').reverse().toArray(),
      db.casePool.toArray(),
    ]);

    const nextCaseMap: Record<string, CaseCard> = {};
    for (const card of loadedCases) {
      nextCaseMap[card.id] = card;
    }

    setSettings(loadedSettings);
    setNotes(loadedNotes);
    setSessions(loadedSessions);
    setCaseMap(nextCaseMap);

    return { loadedSettings, loadedNotes };
  }, []);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const { loadedSettings, loadedNotes } = await reloadData();
        if (!mounted) return;
        const hasKey = loadedSettings.geminiApiKey.trim().length > 0;
        const hasEligibleNotes = loadedNotes.some((n) => n.isEligible);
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

  const eligibleNotes = useMemo(() => notes.filter((n) => n.isEligible), [notes]);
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

  const handleStartNewCase = async (): Promise<void> => {
    if (!settings || !isReady) {
      setView('settings');
      return;
    }

    setHomeError(null);
    setIsGenerating(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const recentNoteIds = sessions
        .map((s) => caseMap[s.case_id]?.source_note_id)
        .filter((id): id is string => Boolean(id));

      const selectedNote = selectRandomNote(notes, recentNoteIds);
      if (!selectedNote) {
        setHomeError('Vaka üretimine uygun ders notu bulunamadı. Ayarlar ekranından .md klasörü yükleyin.');
        return;
      }

      const { caseCard } = await generateCaseCard(selectedNote, settings, {
        ...(settingPref !== 'auto' && { forceSetting: settingPref }),
        signal: controller.signal,
      });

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
  };

  const handleFinishCase = async (diagnosis: UserDiagnosis): Promise<void> => {
    if (!activeSession || !activeCase || !settings) return;

    setEvaluationError(null);
    setIsEvaluating(true);

    try {
      const sessionWithDiagnosis: CaseSession = {
        ...activeSession,
        user_diagnosis: diagnosis,
      };
      await db.sessions.put(sessionWithDiagnosis);
      handleSessionUpdate(sessionWithDiagnosis);

      const sourceNote = await db.notes.get(activeCase.source_note_id);
      if (!sourceNote) {
        throw new Error(
          'Bu vakanın kaynak ders notu veritabanında bulunamadı (notlar temizlenmiş olabilir).',
        );
      }

      const { evaluation, modelUsed } = await evaluateCase(
        sessionWithDiagnosis,
        sourceNote,
        settings,
        activeCase,
      );

      const completedSession: CaseSession = {
        ...sessionWithDiagnosis,
        status: 'completed',
        completed_at: Date.now(),
        evaluation,
      };
      await db.sessions.put(completedSession);
      handleSessionUpdate(completedSession);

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

  if (isLoading || !settings) {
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
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Üst Navigasyon */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur">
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

      {/* İçerik Alanı */}
      <main className="mx-auto max-w-6xl px-4 py-4">
        {/* İlk Kurulum Yönlendirme Uyarısı */}
        {!isReady && view !== 'settings' && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-800/70 bg-amber-950/30 p-4 text-sm text-amber-200">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" />
              <span>
                Vaka başlatabilmek için Gemini API anahtarını girmen ve vaka üretimine uygun en az bir <code className="font-mono">.md</code> ders notu yüklemen gerekiyor.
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
            onSettingsChange={setSettings}
            onNotesChange={refreshNotes}
            onGoHome={() => setView('home')}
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
            {...(reportModelUsed !== undefined && { modelUsed: reportModelUsed })}
            onStartNewCase={() => {
              setView('home');
              void handleStartNewCase();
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
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                      <Clock className="h-3.5 w-3.5" />
                      Yarım Kalan Vaka Var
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

            {/* Yeni Vaka Başlatma Kartı */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 sm:p-8">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h1 className="text-2xl font-bold text-slate-100">Yeni Klinik Vaka</h1>
                  <p className="mt-1.5 max-w-xl text-sm text-slate-400">
                    Yüklü <strong className="text-slate-200">{eligibleNotes.length}</strong> uygun ders notun arasından rastgele bir hasta üretilir; anamnez, fizik muayene ve tetkiklerle tanıya ulaşırsın.
                  </p>
                </div>

                <div className="flex shrink-0 flex-col gap-2">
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
                    <button
                      type="button"
                      onClick={() => void handleStartNewCase()}
                      disabled={!isReady}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-sky-950/50 transition hover:bg-sky-500 disabled:opacity-40"
                    >
                      <Play className="h-4 w-4" />
                      Rastgele Yeni Vaka Başlat
                    </button>
                  )}
                </div>
              </div>

              {/* İsteğe Bağlı Ortam Seçici */}
              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4">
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

              {isGenerating && (
                <div className="mt-4 flex items-center gap-3 rounded-xl border border-sky-800/60 bg-sky-950/30 px-4 py-3 text-sm text-sky-200">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
                  <span>Ders notundan gerçekçi hasta kartı hazırlanıyor...</span>
                </div>
              )}

              {homeError && (
                <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-800/70 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{homeError}</span>
                </div>
              )}
            </section>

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
                              <span className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                                {card.department}
                              </span>
                              {card.setting === 'acil_gizli' && (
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
    </div>
  );
}

export default App;
