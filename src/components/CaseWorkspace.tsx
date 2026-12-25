// src/components/CaseWorkspace.tsx
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FlaskConical,
  GraduationCap,
  Loader2,
  LogOut,
  MessageSquare,
  Mic,
  Send,
  Stethoscope,
  X,
} from 'lucide-react';
import type {
  CaseCard,
  CaseMode,
  CaseSession,
  ChatMessage,
  ExamLogEntry,
  UserDiagnosis,
} from '../types/case';
import { db, type StoredSettings } from '../db/database';
import {
  askPatient,
  requestExamOrTest,
  type ShortcutKey,
} from '../ai/patientEngine';
import { generateWithFallback } from '../ai/modelRouter';
import { TriageHeader } from './TriageHeader';
import { DiagnosisModal } from './DiagnosisModal';

export interface CaseWorkspaceProps {
  caseCard: CaseCard;
  session: CaseSession;
  settings: StoredSettings;
  onSessionUpdate: (updated: CaseSession) => void;
  onFinishCase: (diagnosis?: UserDiagnosis) => Promise<void>;
  onExitCase: () => void;
  isEvaluating: boolean;
  evaluationError: string | null;
}

type InputMode = 'chat' | 'exam';

/** IndexedDB kaydında ekstra metadata olarak tutulan model bilgisini tip-güvenli okur. */
type ChatMessageWithMeta = ChatMessage & { modelUsed?: string };

const DIAGNOSTIC_SHORTCUTS: readonly { key: ShortcutKey; label: string }[] = [
  { key: 'fizik_muayene', label: 'Fizik Muayene' },
  { key: 'hemogram', label: 'Hemogram' },
  { key: 'biyokimya', label: 'Biyokimya' },
  { key: 'ekg', label: 'EKG' },
  { key: 'tit', label: 'TİT' },
];

const PROCEDURAL_SHORTCUTS: readonly { key: ShortcutKey; label: string }[] = [
  { key: 'monitor_ritim', label: 'Monitör / Ritim' },
  { key: 'bilinc_refleks', label: 'Bilinç & Refleks' },
  { key: 'oksijen_spo2', label: 'Oksijen / SpO₂' },
  { key: 'ekipman_ortam', label: 'Ekipman & Ortam' },
  { key: 'solunum_sesleri', label: 'Solunum Sesleri' },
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
  const caseMode: CaseMode = caseCard.case_mode ?? 'diagnostic';
  const isProcedural = caseMode === 'procedural';
  const isOralQuiz = caseMode === 'oral_quiz';

  const [mode, setMode] = useState<InputMode>('chat');
  const [input, setInput] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showNotebookMobile, setShowNotebookMobile] = useState(false);
  const [showDiagnosisModal, setShowDiagnosisModal] = useState(false);

  // OSCE Timer
  const osceMinutes = settings.osceTimerMinutes ?? 0;
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (osceMinutes <= 0) return;
    const timer = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - session.started_at) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [osceMinutes, session.started_at]);

  const totalOsceSeconds = osceMinutes * 60;
  const remainingOsceSeconds = totalOsceSeconds - elapsedSeconds;
  const isOsceExpired = osceMinutes > 0 && remainingOsceSeconds <= 0;
  const osceTimeStr = (() => {
    if (remainingOsceSeconds <= 0) return 'Süre Doldu';
    const m = Math.floor(remainingOsceSeconds / 60);
    const s = remainingOsceSeconds % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  })();

  // Speech Recognition / Microphone
  const [isListening, setIsListening] = useState(false);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);

  const toggleSpeechRecognition = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setSpeechNotice('Bu cihazda/ortamda yerleşik sesli giriş kullanılamıyor; klavyedeki mikrofon tuşunu kullanabilirsin.');
      return;
    }
    if (isListening) {
      setIsListening(false);
      return;
    }
    try {
      const recognition = new SpeechRec();
      recognition.lang = 'tr-TR';
      recognition.interimResults = true;
      recognition.continuous = true;

      recognition.onstart = () => {
        setIsListening(true);
        setSpeechNotice(null);
      };
      recognition.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      recognition.onerror = () => {
        setIsListening(false);
        setSpeechNotice('Bu cihazda/ortamda yerleşik sesli giriş kullanılamıyor; klavyedeki mikrofon tuşunu kullanabilirsin.');
      };
      recognition.onend = () => {
        setIsListening(false);
      };
      recognition.start();
    } catch {
      setIsListening(false);
      setSpeechNotice('Bu cihazda/ortamda yerleşik sesli giriş kullanılamıyor; klavyedeki mikrofon tuşunu kullanabilirsin.');
    }
  };

  // Kıdemliye Danış (2-tier hints)
  const [hintsUsed, setHintsUsed] = useState<number>((session as any).hints_used ?? 0);
  const [isGettingHint, setIsGettingHint] = useState(false);

  const handleConsultSenior = async () => {
    if (hintsUsed >= 2 || isGettingHint || isBusy) return;
    setIsGettingHint(true);
    setErrorMsg(null);
    try {
      const hintLevel = hintsUsed + 1;
      const prompt = JSON.stringify({
        request_type: hintLevel === 1 ? 'hint_1' : 'hint_2',
        case_summary: {
          triage: caseCard.triage,
          primary_diagnosis: caseCard.gold_standard.primary_diagnosis,
          must_ask: caseCard.gold_standard.must_ask_questions,
          must_order: caseCard.gold_standard.must_order_tests,
        },
        current_chat: session.messages.map((m) => `${m.sender}: ${m.text}`),
      });

      const response = await generateWithFallback({
        apiKey: settings.geminiApiKey,
        chain: 'teacher',
        models: settings.teacherChain,
        systemInstruction: `Sen deneyimli bir kıdemli asistan / klinik eğitmensin. Öğrenci doktora vaka hakkında ${hintLevel}. kademe ipucunu veriyorsun.
KURALLAR:
- ASLA kesin tanıyı (primary_diagnosis) doğrudan söyleme.
- 1. İpucu: Dikkat edilmesi gereken kritik bir anamnez alanına, eksik sorulan kırmızı bayrağa veya olağandışı vital bulguya yönlendir.
- 2. İpucu: Ayırıcı tanıyı daraltan, istenecek kilit tetkik veya yaklaşım yönünü işaret et.
- Türkçe, kısa, net ve destekleyici bir tonda 1-2 cümle yaz.`,
        prompt,
        temperature: 0.3,
      });

      const nextHintsCount = hintLevel;
      setHintsUsed(nextHintsCount);

      const hintMessage: ChatMessage = {
        id: crypto.randomUUID(),
        sender: 'system',
        text: `[Kıdemli Asistan İpucu ${nextHintsCount}/2]: ${response.text}`,
        timestamp: Date.now(),
      };

      const nextSession: CaseSession = {
        ...session,
        hints_used: nextHintsCount,
        messages: [...session.messages, hintMessage] as any,
      };
      await persistSession(nextSession);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'İpucu alınamadı.');
    } finally {
      setIsGettingHint(false);
    }
  };

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const loggedKeys = useMemo(
    () => new Set(session.exam_logs.map((log) => log.key)),
    [session.exam_logs],
  );

  const shortcuts = isProcedural ? PROCEDURAL_SHORTCUTS : DIAGNOSTIC_SHORTCUTS;

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [session.messages.length, isBusy]);

  const persistSession = async (next: CaseSession): Promise<void> => {
    await db.sessions.put(next);
    onSessionUpdate(next);
  };

  const handleSendChat = async (questionText: string): Promise<void> => {
    const trimmed = questionText.trim();
    if (!trimmed || isBusy || isEvaluating) return;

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
      const msg = error instanceof Error ? error.message : 'Yanıt alınamadı.';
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
    if (!trimmed || isBusy || isEvaluating) return;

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
          text: 'İstenen muayene veya tetkik bu vaka için sonuç üretmedi.',
          timestamp: Date.now(),
          modelUsed: response.modelUsed,
        };
        await persistSession({
          ...session,
          messages: [...session.messages, invalidMsg],
        });
        return;
      }

      const nextLogs = [...session.exam_logs, ...response.entries];
      const resultNames = response.entries.map((e) => `• ${e.name}: ${e.result}`).join('\n');
      const examMsg: ChatMessageWithMeta = {
        id: crypto.randomUUID(),
        sender: 'system',
        text: `İstenen tetkik/muayene sonuçları:\n\n${resultNames}`,
        timestamp: Date.now(),
        modelUsed: response.modelUsed,
      };

      await persistSession({
        ...session,
        exam_logs: nextLogs,
        messages: [...session.messages, examMsg],
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'İşlem gerçekleştirilemedi.';
      setErrorMsg(msg);
    } finally {
      setIsBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'chat') {
      void handleSendChat(input);
    } else {
      void handleRequestExam(input);
    }
  };

  const finishButtonLabel = isOralQuiz
    ? 'Sözlüyü Bitir & Karneni Al'
    : isProcedural
      ? 'Müdahaleyi Bitir & Karneni Al'
      : 'Tanıyı Koy & Değerlendir';

  return (
    <div className="flex h-[calc(100vh-4.5rem)] flex-col gap-3">
      {/* Üst Aksiyon Barı */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExitCase}
            disabled={isEvaluating}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-slate-100 disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5"/>
            Vakadan Çık
          </button>

          {osceMinutes > 0 && (
            <div className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
              remainingOsceSeconds <= 60
                ? 'border-rose-700/80 bg-rose-950/60 text-rose-300 animate-pulse'
                : 'border-amber-700/60 bg-amber-950/40 text-amber-300'
            }`}>
              <Clock className="h-3.5 w-3.5" />
              <span>OSCE: {osceTimeStr}</span>
            </div>
          )}

          <button
            type="button"
            disabled={hintsUsed >= 2 || isGettingHint || isBusy}
            onClick={() => void handleConsultSenior()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-700/60 bg-indigo-950/40 px-3.5 py-2 text-xs font-semibold text-indigo-300 transition hover:bg-indigo-900/50 disabled:opacity-50"
          >
            {isGettingHint ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GraduationCap className="h-3.5 w-3.5" />}
            <span>Kıdemliye Danış ({hintsUsed}/2)</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {!isOralQuiz && (
            <button
              type="button"
              onClick={() => setShowNotebookMobile(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 lg:hidden"
            >
              <ClipboardList className="h-3.5 w-3.5 text-sky-400"/>
              Vaka Defteri
              <span className="rounded-full bg-sky-600/30 px-1.5 py-0.2 text-[11px] text-sky-300">
                {session.exam_logs.length}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (isOralQuiz) {
                void onFinishCase(undefined);
              } else {
                setShowDiagnosisModal(true);
              }
            }}
            disabled={isBusy || isEvaluating}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-50"
          >
            {isEvaluating ? (
              <Loader2 className="h-4 w-4 animate-spin"/>
            ) : (
              <ClipboardCheck className="h-4 w-4"/>
            )}
            {isEvaluating ? 'Değerlendiriliyor...' : finishButtonLabel}
          </button>
        </div>
      </div>

      {isOsceExpired && (
        <div className="rounded-xl border border-rose-800/80 bg-rose-950/60 p-3 text-xs font-medium text-rose-200">
          OSCE istasyon süresi doldu — tanını ve planını tamamlayıp değerlendirmeye geçebilirsin.
        </div>
      )}

      {/* Sabit Triyaj / Mod Kartı */}
      <TriageHeader caseCard={caseCard} />

      {/* Ana Çalışma Alanı */}
      <div
        className={`grid min-h-0 flex-1 grid-cols-1 gap-3 ${
          isOralQuiz ? '' : 'lg:grid-cols-[1fr_360px]'
        }`}
      >
        {/* Sol/Orta: Klinik Akış ve Girdi */}
        <div className="flex min-h-0 flex-col rounded-2xl border border-slate-800 bg-slate-900/70">
          {/* Mesaj Akışı */}
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {session.messages.length === 0 && (
              <div className="mx-auto my-8 max-w-md rounded-2xl border border-slate-800 bg-slate-950/60 p-5 text-center text-sm text-slate-400">
                {isOralQuiz ? (
                  <>
                    <GraduationCap className="mx-auto mb-2.5 h-6 w-6 text-indigo-400/80"/>
                    <p className="font-medium text-slate-200">Vizit Sözlüsü Başladı</p>
                    <p className="mt-1 text-xs leading-relaxed">
                      Yukarıdaki ilk soruya yanıtını yazarak sözlüye başlayabilirsin. Tüm sorular bitince üstten karneni al.
                    </p>
                  </>
                ) : isProcedural ? (
                  <>
                    <Stethoscope className="mx-auto mb-2.5 h-6 w-6 text-amber-400/80"/>
                    <p className="font-medium text-slate-200">Müdahale Odasına Hoş Geldin</p>
                    <p className="mt-1 text-xs leading-relaxed">
                      Ekibe net komutlar vererek müdahaleyi yönetebilir veya &ldquo;Monitör &amp; Durum Kontrolü&rdquo; modundan anlık bulguları kontrol edebilirsin.
                    </p>
                  </>
                ) : (
                  <>
                    <Stethoscope className="mx-auto mb-2.5 h-6 w-6 text-sky-400/80"/>
                    <p className="font-medium text-slate-200">Muayene Odasına Hoş Geldin</p>
                    <p className="mt-1 text-xs leading-relaxed">
                      Aşağıdan hasta ile konuşarak anamnez alabilir veya &ldquo;Muayene &amp; Tetkik İste&rdquo; moduna geçip bulguları inceleyebilirsin.
                    </p>
                  </>
                )}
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
                          <FlaskConical className="h-3.5 w-3.5"/>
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
                    <p className="whitespace-pre-line leading-relaxed">{msg.text}</p>
                    <div className="mt-1 flex items-center justify-between gap-3 text-[10px] text-slate-400">
                      <span>{isProcedural ? 'Hemşire / Asistan' : isOralQuiz ? 'Vizit Hocası' : 'Hasta'}</span>
                      <div className="flex items-center gap-2">
                        {msg.modelUsed && <span className="font-mono text-[9px] text-slate-500">{msg.modelUsed}</span>}
                        <span>{formatTime(msg.timestamp)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {isBusy && (
              <div className="flex justify-start">
                <div className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-slate-800 bg-slate-800/80 px-4 py-3 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-sky-400"/>
                  <span>
                    {mode === 'chat'
                      ? isOralQuiz
                        ? 'Hoca yanıt veriyor...'
                        : isProcedural
                          ? 'Ekip yanıtlıyor...'
                          : 'Hasta düşünüyor ve yanıtlıyor...'
                      : 'Tetkik sonuçları hazırlanıyor...'}
                  </span>
                </div>
              </div>
            )}

            <div ref={chatEndRef}/>
          </div>

          {/* Girdi / İstek Paneli */}
          <div className="border-t border-slate-800 bg-slate-950/80 p-3 sm:p-4">
            {!isOralQuiz && (
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMode('chat')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                      mode === 'chat'
                        ? 'bg-sky-600 text-white'
                        : 'border border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5"/>
                    {isProcedural ? 'Komut / İletişim' : 'Anamnez / Soru Sor'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode('exam')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                      mode === 'exam'
                        ? 'bg-sky-600 text-white'
                        : 'border border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <FlaskConical className="h-3.5 w-3.5"/>
                    {isProcedural ? 'Monitör & Durum' : 'Muayene & Tetkik İste'}
                  </button>
                </div>
              </div>
            )}

            {/* Hızlı Kısayollar */}
            {!isOralQuiz && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                {shortcuts.map((sc) => {
                  const alreadyDone = loggedKeys.has(sc.key);
                  return (
                    <button
                      key={sc.key}
                      type="button"
                      disabled={alreadyDone || isBusy || isEvaluating}
                      onClick={() => void handleRequestExam(sc.label, sc.key)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition ${
                        alreadyDone
                          ? 'border-emerald-900/60 bg-emerald-950/30 text-emerald-400/80 opacity-70'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-slate-100'
                      }`}
                    >
                      {alreadyDone && <Check className="h-3 w-3 text-emerald-400"/>}
                      {sc.label}
                    </button>
                  );
                })}
              </div>
            )}

            <form onSubmit={handleSubmit} className="relative flex items-center gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  mode === 'chat'
                    ? isOralQuiz
                      ? 'Sözlü soru yanıtını buraya yaz...'
                      : isProcedural
                        ? 'Ekibe talimat veya soru ver (örn. IV sıvı başla)...'
                        : 'Hastaya soru sor veya şikayeti aç (örn. Ağrı ne zaman başladı?)...'
                    : isProcedural
                      ? 'Monitör / durum kontrolü yaz (örn. EKG çek, ritim ne?)...'
                      : 'Muayene veya tetkik adı yaz (örn. Akciğer grafisi, Tam Kan)...'
                }
                disabled={isBusy || isEvaluating}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 py-2.5 pl-3.5 pr-20 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none disabled:opacity-50"
              />

              <div className="absolute right-2 flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleSpeechRecognition}
                  disabled={isBusy || isEvaluating}
                  title="Sesli Anamnez (Mikrofon)"
                  className={`rounded-lg p-1.5 transition ${
                    isListening
                      ? 'bg-rose-600 text-white animate-pulse'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  <Mic className="h-4 w-4" />
                </button>

                <button
                  type="submit"
                  disabled={!input.trim() || isBusy || isEvaluating}
                  className="rounded-lg bg-sky-600 p-2 text-white transition hover:bg-sky-500 disabled:opacity-40"
                  aria-label="Gönder"
                >
                  <Send className="h-4 w-4"/>
                </button>
              </div>
            </form>

            {speechNotice && (
              <p className="mt-2 text-[11px] text-amber-300">{speechNotice}</p>
            )}

            {errorMsg && (
              <p className="mt-2 text-xs text-rose-400" role="alert">
                {errorMsg}
              </p>
            )}

            {evaluationError && (
              <div className="mt-2 flex items-start gap-2 rounded-xl border border-rose-800/80 bg-rose-950/50 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400"/>
                <span>{evaluationError}</span>
              </div>
            )}
          </div>
        </div>

        {/* Sağ: Vaka Defteri (Masaüstü Sabit, Sadece Diagnostik & Prosedürel) */}
        {!isOralQuiz && (
          <div className="hidden lg:flex flex-col rounded-2xl border border-slate-800 bg-slate-900/70 p-4 overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-semibold text-slate-100">Vaka Defteri & Bulgular</h3>
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300">
                {session.exam_logs.length} Kayıt
              </span>
            </div>

            <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
              {session.exam_logs.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  Henüz istenen fizik muayene veya tetkik yok.
                </p>
              ) : (
                session.exam_logs.map((entry) => (
                  <article key={entry.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-sky-400">
                        {EXAM_TYPE_LABELS[entry.type] ?? entry.type}
                      </span>
                      <span className="text-xs font-medium text-slate-200">{entry.name}</span>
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
        )}
      </div>

      {/* Mobil Vaka Defteri Modalı */}
      {showNotebookMobile && !isOralQuiz && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Vaka Defteri"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/85 p-0 sm:p-4"
          style={{
            paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
          }}
        >
          <div className="flex h-[80vh] w-full max-w-lg flex-col rounded-t-3xl sm:rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-semibold text-slate-100">Vaka Defteri & Bulgular</h3>
              <button
                type="button"
                onClick={() => setShowNotebookMobile(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-5 w-5"/>
              </button>
            </div>

            <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto">
              {session.exam_logs.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-500">
                  Henüz istenen fizik muayene veya tetkik yok.
                </p>
              ) : (
                session.exam_logs.map((entry) => (
                  <article key={entry.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-sky-400">
                        {EXAM_TYPE_LABELS[entry.type] ?? entry.type}
                      </span>
                      <span className="text-xs font-medium text-slate-200">{entry.name}</span>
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

            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => setShowNotebookMobile(false)}
                className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tanı & Tedavi Planı Modalı */}
      {showDiagnosisModal && !isOralQuiz && (
        <DiagnosisModal
          caseMode={caseMode}
          isOpen={showDiagnosisModal}
          onClose={() => setShowDiagnosisModal(false)}
          onSubmit={async (diag) => {
            setShowDiagnosisModal(false);
            await onFinishCase(diag);
          }}
          isEvaluating={isEvaluating}
          error={null}
        />
      )}
    </div>
  );
}
