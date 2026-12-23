// src/components/CaseWorkspace.tsx
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ClipboardCheck,
  ClipboardList,
  FlaskConical,
  Loader2,
  LogOut,
  MessageSquare,
  Send,
  Stethoscope,
  X,
} from 'lucide-react';
import type { CaseCard, CaseSession, ChatMessage, ExamLogEntry, UserDiagnosis } from '../types/case';
import { db, type StoredSettings } from '../db/database';
import {
  askPatient,
  requestExamOrTest,
  type ShortcutKey,
} from '../ai/patientEngine';
import { TriageHeader } from './TriageHeader';
import { DiagnosisModal } from './DiagnosisModal';

export interface CaseWorkspaceProps {
  caseCard: CaseCard;
  session: CaseSession;
  settings: StoredSettings;
  onSessionUpdate: (updated: CaseSession) => void;
  onFinishCase: (diagnosis: UserDiagnosis) => Promise<void>;
  onExitCase: () => void;
  isEvaluating: boolean;
  evaluationError: string | null;
}

type InputMode = 'chat' | 'exam';

/** IndexedDB kaydında ekstra metadata olarak tutulan model bilgisini tip-güvenli okur. */
type ChatMessageWithMeta = ChatMessage & { modelUsed?: string };

const EXAM_SHORTCUTS: readonly { key: ShortcutKey; label: string }[] = [
  { key: 'fizik_muayene', label: 'Fizik Muayene' },
  { key: 'hemogram', label: 'Hemogram' },
  { key: 'biyokimya', label: 'Biyokimya' },
  { key: 'ekg', label: 'EKG' },
  { key: 'tit', label: 'TİT' },
];

const EXAM_TYPE_LABELS: Record<ExamLogEntry['type'], string> = {
  fizik_muayene: 'Fizik Muayene',
  tetkik: 'Tetkik',
  goruntuleme: 'Görüntüleme',
  diger: 'Diğer',
};

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function CaseWorkspace({
  caseCard,
  session,
  settings,
  onSessionUpdate,
  onFinishCase,
  onExitCase,
  isEvaluating,
  evaluationError,
}: CaseWorkspaceProps) {
  const [mode, setMode] = useState<InputMode>('chat');
  const [input, setInput] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showNotebookMobile, setShowNotebookMobile] = useState(false);
  const [showDiagnosisModal, setShowDiagnosisModal] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const loggedKeys = useMemo(
    () => new Set(session.exam_logs.map((log) => log.key)),
    [session.exam_logs],
  );

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [session.messages.length, isBusy]);

  const persistSession = async (next: CaseSession): Promise<void> => {
    await db.sessions.put(next);
    onSessionUpdate(next);
  };

  const handleSendChat = async (questionText: string): Promise<void> => {
    const trimmed = questionText.trim();
    if (!trimmed || isBusy) return;

    setErrorMsg(null);
    setInput('');
    setIsBusy(true);

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      sender: 'user',
      text: trimmed,
      timestamp: Date.now(),
    };

    const withUser: CaseSession = {
      ...session,
      messages: [...session.messages, userMessage],
    };
    await persistSession(withUser);

    try {
      const response = await askPatient(caseCard, withUser.messages, trimmed, settings);
      const patientMessage: ChatMessageWithMeta = {
        id: crypto.randomUUID(),
        sender: 'patient',
        text: response.text,
        timestamp: Date.now(),
        modelUsed: response.modelUsed,
      };
      await persistSession({
        ...withUser,
        messages: [...withUser.messages, patientMessage],
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Hasta yanıtı alınamadı.';
      setErrorMsg(msg);
    } finally {
      setIsBusy(false);
    }
  };

  const handleRequestExam = async (
    requestText: string,
    shortcutKey?: ShortcutKey,
  ): Promise<void> => {
    const trimmed = requestText.trim();
    if (!trimmed || isBusy) return;

    setErrorMsg(null);
    if (!shortcutKey) setInput('');
    setIsBusy(true);

    try {
      const response = await requestExamOrTest(
        caseCard,
        trimmed,
        session.exam_logs,
        settings,
        shortcutKey,
      );

      if (response.alreadyExists) {
        const names = response.entries.map((e) => e.name).join(', ');
        const noticeMsg: ChatMessageWithMeta = {
          id: crypto.randomUUID(),
          sender: 'system',
          text: `${names} sonucu zaten Vaka Defteri'nde kayıtlı.`,
          timestamp: Date.now(),
          modelUsed: response.modelUsed,
        };
        await persistSession({
          ...session,
          messages: [...session.messages, noticeMsg],
        });
        return;
      }

      if (response.entries.length === 0) {
        const invalidMsg: ChatMessageWithMeta = {
          id: crypto.randomUUID(),
          sender: 'system',
          text: `"${trimmed}" geçerli bir muayene veya tetkik olarak algılanmadı. Hasta soruları için "Hastayla Konuş" modunu kullanın.`,
          timestamp: Date.now(),
          modelUsed: response.modelUsed,
        };
        await persistSession({
          ...session,
          messages: [...session.messages, invalidMsg],
        });
        return;
      }

      const summaryText = response.entries
        .map((entry) => `[${entry.name}]\n${entry.result}`)
        .join('\n\n');

      const resultMsg: ChatMessageWithMeta = {
        id: crypto.randomUUID(),
        sender: 'system',
        text: summaryText,
        timestamp: Date.now(),
        modelUsed: response.modelUsed,
      };

      await persistSession({
        ...session,
        exam_logs: [...session.exam_logs, ...response.entries],
        messages: [...session.messages, resultMsg],
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Tetkik sonucu alınamadı.';
      setErrorMsg(msg);
    } finally {
      setIsBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (mode === 'chat') {
      void handleSendChat(input);
    } else {
      void handleRequestExam(input);
    }
  };

  const renderNotebookList = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-slate-100">Vaka Defteri</h2>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-300">
            {session.exam_logs.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowNotebookMobile(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 lg:hidden"
          aria-label="Vaka Defterini Kapat"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {session.exam_logs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 p-5 text-center text-xs text-slate-400">
            Henüz muayene veya tetkik istenmedi. Alt bardan &ldquo;Muayene &amp; Tetkik İste&rdquo; moduna geçerek sonuçları burada biriktirebilirsin.
          </div>
        ) : (
          session.exam_logs.map((entry) => (
            <article
              key={entry.id}
              className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-sky-300">{entry.name}</h3>
                <span className="rounded-md bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                  {EXAM_TYPE_LABELS[entry.type]}
                </span>
              </div>
              <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-slate-200">
                {entry.result}
              </p>
              <p className="mt-2 text-right text-[10px] text-slate-500">
                {formatTime(entry.timestamp)}
              </p>
            </article>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100vh-4.5rem)] flex-col gap-3">
      {/* Üst Aksiyon Barı */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExitCase}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-slate-100"
        >
          <LogOut className="h-3.5 w-3.5" />
          Vakadan Çık
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNotebookMobile(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 lg:hidden"
          >
            <ClipboardList className="h-3.5 w-3.5 text-sky-400" />
            Vaka Defteri
            <span className="rounded-full bg-sky-600/30 px-1.5 py-0.2 text-[11px] text-sky-300">
              {session.exam_logs.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowDiagnosisModal(true)}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-50"
          >
            <ClipboardCheck className="h-4 w-4" />
            Tanı Koy &amp; Bitir
          </button>
        </div>
      </div>

      {/* Sabit Triyaj Kartı */}
      <TriageHeader caseCard={caseCard} />

      {/* Ana Çalışma Alanı: Sohbet + Vaka Defteri */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[1fr_360px]">
        {/* Sol/Orta: Klinik Akış ve Girdi */}
        <div className="flex min-h-0 flex-col rounded-2xl border border-slate-800 bg-slate-900/70">
          {/* Mesaj Akışı */}
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {session.messages.length === 0 && (
              <div className="mx-auto my-8 max-w-md rounded-2xl border border-slate-800 bg-slate-950/60 p-5 text-center text-sm text-slate-400">
                <Stethoscope className="mx-auto mb-2.5 h-6 w-6 text-sky-400/80" />
                <p className="font-medium text-slate-200">Muayene Odasına Hoş Geldin</p>
                <p className="mt-1 text-xs leading-relaxed">
                  Aşağıdan hasta ile konuşarak anamnez alabilir veya &ldquo;Muayene &amp; Tetkik İste&rdquo; moduna geçip bulguları inceleyebilirsin.
                </p>
              </div>
            )}

            {session.messages.map((rawMsg) => {
              const msg = rawMsg as ChatMessageWithMeta;
              if (msg.sender === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-md bg-sky-600 px-4 py-2.5 text-sm text-white shadow-sm">
                      <p className="whitespace-pre-line leading-relaxed">{msg.text}</p>
                      <p className="mt-1 text-right text-[10px] text-sky-200/80">
                        {formatTime(msg.timestamp)}
                      </p>
                    </div>
                  </div>
                );
              }

              if (msg.sender === 'system') {
                return (
                  <div key={msg.id} className="flex justify-center">
                    <div className="w-full max-w-2xl rounded-xl border border-slate-700/80 bg-slate-950/85 px-4 py-3 text-xs text-slate-200">
                      <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-sky-400">
                        <span className="inline-flex items-center gap-1.5">
                          <FlaskConical className="h-3.5 w-3.5" />
                          Klinik Sonuç / Sistem
                        </span>
                        <span className="text-slate-500">{formatTime(msg.timestamp)}</span>
                      </div>
                      <p className="whitespace-pre-line leading-relaxed text-slate-200">{msg.text}</p>
                      {msg.modelUsed && (
                        <div className="mt-2 flex justify-end">
                          <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                            {msg.modelUsed}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex justify-start">
                  <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-slate-800 bg-slate-800/80 px-4 py-2.5 text-sm text-slate-100">
                    <p className="mb-1 text-[11px] font-medium text-emerald-400">
                      {caseCard.persona.speaker === 'refakatci_ebeveyn' ? 'Hasta Yakını (Ebeveyn)' : 'Hasta'}
                    </p>
                    <p className="whitespace-pre-line leading-relaxed">{msg.text}</p>
                    <div className="mt-1.5 flex items-center justify-between gap-3">
                      {msg.modelUsed ? (
                        <span className="rounded bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                          {msg.modelUsed}
                        </span>
                      ) : (
                        <span />
                      )}
                      <span className="text-[10px] text-slate-400">{formatTime(msg.timestamp)}</span>
                    </div>
                  </div>
                </div>
              );
            })}

            {isBusy && (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                <span>
                  {mode === 'chat' ? 'Hasta yanıtlıyor...' : 'Muayene / tetkik sonucu hazırlanıyor...'}
                </span>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Hata Bildirimi */}
          {errorMsg && (
            <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-xl border border-rose-800/70 bg-rose-950/50 px-3.5 py-2 text-xs text-rose-200">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-rose-300 hover:text-rose-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Alt Girdi Paneli */}
          <div className="border-t border-slate-800 bg-slate-950/70 p-3">
            {/* Mod Geçişi */}
            <div className="mb-2.5 flex gap-2">
              <button
                type="button"
                onClick={() => setMode('chat')}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition sm:flex-none ${
                  mode === 'chat'
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'border border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Hastayla Konuş
              </button>
              <button
                type="button"
                onClick={() => setMode('exam')}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition sm:flex-none ${
                  mode === 'exam'
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'border border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                <FlaskConical className="h-3.5 w-3.5" />
                Muayene &amp; Tetkik İste
              </button>
            </div>

            {/* 5 Temel Spoiler'sız Kısayol (Sadece Muayene & Tetkik Modunda) */}
            {mode === 'exam' && (
              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {EXAM_SHORTCUTS.map((sc) => {
                  const alreadyDone = loggedKeys.has(sc.key);
                  return (
                    <button
                      key={sc.key}
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRequestExam(sc.label, sc.key)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                        alreadyDone
                          ? 'border-emerald-800/70 bg-emerald-950/40 text-emerald-300'
                          : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-500/60 hover:text-amber-200'
                      }`}
                    >
                      {alreadyDone && <Check className="h-3 w-3" />}
                      {sc.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Metin Girişi */}
            <form onSubmit={handleSubmit} className="flex gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={isBusy}
                placeholder={
                  mode === 'chat'
                    ? 'Hastaya sorunuzu yazın (ör. Ağrınız ne zaman başladı, yayılıyor mu?)...'
                    : 'Özel muayene veya tetkik yazın (ör. Troponin, Akciğer grafisi, Babinski)...'
                }
                className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isBusy || !input.trim()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-sky-500 disabled:opacity-40"
              >
                {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                <span className="hidden sm:inline">Gönder</span>
              </button>
            </form>
          </div>
        </div>

        {/* Sağ Panel: Vaka Defteri (Masaüstü) */}
        <aside className="hidden min-h-0 flex-col rounded-2xl border border-slate-800 bg-slate-900/70 lg:flex">
          {renderNotebookList()}
        </aside>
      </div>

      {/* Mobil Vaka Defteri Çekmecesi */}
      {showNotebookMobile && (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/75 backdrop-blur-sm lg:hidden">
          <div className="h-full w-full max-w-sm border-l border-slate-800 bg-slate-900 shadow-2xl">
            {renderNotebookList()}
          </div>
        </div>
      )}

      {/* Tanı & Yönetim Modalı */}
      <DiagnosisModal
        isOpen={showDiagnosisModal}
        onClose={() => setShowDiagnosisModal(false)}
        onSubmit={onFinishCase}
        isEvaluating={isEvaluating}
        error={evaluationError}
      />
    </div>
  );
}
