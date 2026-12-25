// src/components/EvaluationReport.tsx
import {
  Award,
  BookOpen,
  CheckCircle2,
  Home,
  Play,
  XCircle,
} from 'lucide-react';
import type { CaseCard, CaseMode, CaseSession, EvaluationResult } from '../types/case';
import type { ExamLogRecord } from '../ai/patientEngine';

export interface EvaluationReportProps {
  caseCard: CaseCard;
  session: CaseSession;
  evaluation: EvaluationResult;
  modelUsed?: string;
  onStartNewCase: () => void;
  onBackHome: () => void;
}

const MODE_BADGES: Record<CaseMode, { label: string; classes: string }> = {
  diagnostic: {
    label: 'Klinik Vaka',
    classes: 'border-sky-700/60 bg-sky-950/50 text-sky-300',
  },
  procedural: {
    label: 'Müdahale / Prosedür',
    classes: 'border-amber-700/60 bg-amber-950/50 text-amber-300',
  },
  oral_quiz: {
    label: 'Hoca Sözlüsü',
    classes: 'border-indigo-700/60 bg-indigo-950/50 text-indigo-300',
  },
};

function scoreColorClasses(score: number): { ring: string; text: string; bg: string } {
  if (score >= 80) {
    return {
      ring: 'border-emerald-500/60',
      text: 'text-emerald-400',
      bg: 'bg-emerald-950/40',
    };
  }
  if (score >= 50) {
    return {
      ring: 'border-amber-500/60',
      text: 'text-amber-400',
      bg: 'bg-amber-950/40',
    };
  }
  return {
    ring: 'border-rose-500/60',
    text: 'text-rose-400',
    bg: 'bg-rose-950/40',
  };
}

export function EvaluationReport({
  caseCard,
  session,
  evaluation,
  modelUsed,
  onStartNewCase,
  onBackHome,
}: EvaluationReportProps) {
  const mode: CaseMode = caseCard.case_mode ?? 'diagnostic';
  const modeBadge = MODE_BADGES[mode];
  const palette = scoreColorClasses(evaluation.score);
  const hintsUsedCount = (session as any).hints_used ?? 0;

  const unnecessaryLogs = session.exam_logs.filter(
    (entry) => (entry as Partial<ExamLogRecord>).isUnnecessary === true,
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      {/* Üst Başlık */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">
              Hoca Değerlendirme Karnesi
            </p>
            <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${modeBadge.classes}`}>
              {modeBadge.label}
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-bold text-slate-100">
            {caseCard.gold_standard.primary_diagnosis}
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Branş: <span className="text-slate-200">{caseCard.department}</span>
            {mode === 'diagnostic' && (
              <>
                {' '}
                &middot; Ortam:{' '}
                <span className="text-slate-200">
                  {caseCard.setting === 'acil_gizli' ? 'Acil Servis (Branş Gizli)' : 'Poliklinik'}
                </span>
              </>
            )}
            {hintsUsedCount > 0 && (
              <>
                {' '}
                &middot; Kullanılan Kıdemli İpucu:{' '}
                <span className="font-semibold text-slate-200">{hintsUsedCount} / 2</span>
              </>
            )}
            {modelUsed && (
              <>
                {' '}
                &middot; Değerlendiren: <span className="font-mono text-slate-300">{modelUsed}</span>
              </>
            )}
          </p>
        </div>

        <div
          className={`flex h-20 w-20 flex-col items-center justify-center rounded-2xl border-2 ${palette.ring} ${palette.bg}`}
        >
          <span className={`text-2xl font-bold ${palette.text}`}>{evaluation.score}</span>
          <span className="text-[10px] font-medium text-slate-400">/ 100</span>
        </div>
      </div>

      {/* 1. Genel Puan & Tanı/Tedavi Doğruluğu */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
        <div className="flex items-center gap-2 text-slate-100">
          <Award className="h-5 w-5 text-sky-400"/>
          <h2 className="text-base font-semibold">
            {mode === 'procedural'
              ? '1. Genel Puan & Müdahale Doğruluğu'
              : mode === 'oral_quiz'
                ? '1. Genel Puan & Sözlü Performans Özeti'
                : '1. Genel Puan & Tanı / Tedavi Doğruluğu'}
          </h2>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-slate-200">{evaluation.summary}</p>

        {mode !== 'oral_quiz' && (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
              <p className="text-xs font-medium text-slate-400">
                {mode === 'procedural' ? 'Senin Özet Müdahalen' : 'Senin Kesin / Ön Tanın'}
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-100">
                {session.user_diagnosis?.primary_diagnosis ?? '—'}
              </p>
              {session.user_diagnosis && session.user_diagnosis.differentials.length > 0 && (
                <p className="mt-2 text-xs text-slate-400">
                  {mode === 'procedural' ? 'Notlar: ' : 'Ayırıcılar: '}
                  {session.user_diagnosis.differentials.join(', ')}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-emerald-900/60 bg-emerald-950/20 p-3.5">
              <p className="text-xs font-medium text-emerald-400">
                {mode === 'procedural' ? 'Ders Notundaki Hedef Müdahale' : 'Ders Notundaki Kesin Tanı'}
              </p>
              <p className="mt-1 text-sm font-semibold text-emerald-200">
                {caseCard.gold_standard.primary_diagnosis}
              </p>
              {caseCard.gold_standard.acceptable_differentials.length > 0 && (
                <p className="mt-2 text-xs text-slate-400">
                  {mode === 'procedural' ? 'İlgili Başlıklar: ' : 'Kabul Edilen Ayırıcılar: '}
                  {caseCard.gold_standard.acceptable_differentials.join(', ')}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Tedavi & Yönetim / İşlem Basamakları Değerlendirmesi */}
        {evaluation.management_eval.length > 0 && (
          <div className="mt-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              {mode === 'procedural'
                ? 'Zorunlu İşlem Basamakları & Güvenlik'
                : mode === 'oral_quiz'
                  ? 'Kritik Tedavi / Klinik Uygulama Noktaları'
                  : 'Tedavi & Yönetim Adımları'}
            </h3>
            <ul className="space-y-2">
              {evaluation.management_eval.map((entry, idx) => (
                <li
                  key={`${entry.item}-${idx}`}
                  className="flex items-start gap-2.5 rounded-xl border border-slate-800/80 bg-slate-950/50 p-3 text-sm"
                >
                  {entry.done ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"/>
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400"/>
                  )}
                  <div>
                    <p className="font-medium text-slate-100">{entry.item}</p>
                    <p className="mt-0.5 text-xs text-slate-400">{entry.comment}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* OSCE Rubrik Puanlama Kartı */}
      {evaluation.osce_rubric && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
          <div className="flex items-center gap-2 text-slate-100">
            <Award className="h-5 w-5 text-indigo-400" />
            <h2 className="text-base font-semibold">OSCE Rubrik Puanlama</h2>
          </div>
          <div className="mt-4 space-y-3">
            {[
              { label: 'Anamnez', item: evaluation.osce_rubric.anamnesis },
              { label: 'Kırmızı Bayrak Sorgulama', item: evaluation.osce_rubric.red_flags },
              { label: 'Fizik Muayene & Tetkik', item: evaluation.osce_rubric.physical_exam_tests },
              { label: 'Tanı & Ayırıcı Tanı', item: evaluation.osce_rubric.diagnosis },
              { label: 'Tedavi & Yönetim', item: evaluation.osce_rubric.treatment_management },
            ].map(({ label, item }) => {
              const pct = Math.round((item.score / item.maxScore) * 100);
              const barColor = pct >= 80 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : 'bg-rose-500';
              return (
                <div key={label} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-slate-200">{label}</span>
                    <span className="text-slate-300">{item.score} / {item.maxScore}</span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div className={`h-full ${barColor} transition-all`} style={{ width: `${pct}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-slate-400">{item.comment}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 2. Zorunlu Sorular ve Tetkikler Değerlendirmesi */}
      {mode !== 'oral_quiz' && (
        <section className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
            <h3 className="mb-3 text-sm font-semibold text-slate-100">Kritik Anamnez Soruları</h3>
            {evaluation.must_ask_eval.length === 0 ? (
              <p className="text-xs text-slate-500">Zorunlu anamnez kriteri bulunmuyor.</p>
            ) : (
              <ul className="space-y-2.5">
                {evaluation.must_ask_eval.map((entry, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 rounded-xl bg-slate-950/50 p-3 text-xs">
                    {entry.done ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"/>
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400"/>
                    )}
                    <div>
                      <p className="font-medium text-slate-200">{entry.item}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">{entry.comment}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
            <h3 className="mb-3 text-sm font-semibold text-slate-100">Kilit Muayene & Tetkikler</h3>
            {evaluation.must_order_eval.length === 0 ? (
              <p className="text-xs text-slate-500">Zorunlu tetkik kriteri bulunmuyor.</p>
            ) : (
              <ul className="space-y-2.5">
                {evaluation.must_order_eval.map((entry, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 rounded-xl bg-slate-950/50 p-3 text-xs">
                    {entry.done ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"/>
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400"/>
                    )}
                    <div>
                      <p className="font-medium text-slate-200">{entry.item}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">{entry.comment}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* 3. Not Uyumu & Gelişim Geri Bildirimi */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
        <div className="flex items-center gap-2 text-slate-100">
          <BookOpen className="h-5 w-5 text-sky-400"/>
          <h2 className="text-base font-semibold">Ders Notu Uyumu & Hoca Gözlemi</h2>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-slate-200">{evaluation.note_alignment_feedback}</p>

        {unnecessaryLogs.length > 0 && (
          <div className="mt-4 rounded-xl border border-amber-800/60 bg-amber-950/30 p-4 text-xs text-amber-200">
            <p className="font-semibold">Fazladan / Gereksiz İstenen Tetkikler:</p>
            <ul className="mt-1.5 list-disc pl-4 space-y-1">
              {unnecessaryLogs.map((log) => (
                <li key={log.id}>
                  <strong>{log.name}:</strong> {(log as Partial<ExamLogRecord> & { unnecessaryReason?: string }).unnecessaryReason ?? 'Klinik endikasyonu zayıftı.'}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Alt Aksiyonlar */}
      <div className="flex flex-wrap items-center justify-end gap-3 pt-4">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
        >
          <Home className="h-4 w-4"/>
          Ana Ekrana Dön
        </button>
        <button
          type="button"
          onClick={onStartNewCase}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg transition hover:bg-emerald-500"
        >
          <Play className="h-4 w-4"/>
          Sonraki Vaka
        </button>
      </div>
    </div>
  );
}
