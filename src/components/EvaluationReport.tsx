// src/components/EvaluationReport.tsx
import {
  Award,
  BookOpen,
  CheckCircle2,
  FlaskConical,
  Home,
  Info,
  MessageCircleQuestion,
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

  const unnecessaryLogs = session.exam_logs.filter(
    (entry) => (entry as Partial<ExamLogRecord>).isUnnecessary === true,
  );

  const enrichmentNotes =
    evaluation.web_enrichment_info.length > 0
      ? evaluation.web_enrichment_info
      : caseCard.gold_standard.web_enrichment_notes;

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

      {/* 2. Kritik Anamnez / Ön Kontrol / Mekanizma */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
        <div className="flex items-center gap-2 text-slate-100">
          <MessageCircleQuestion className="h-5 w-5 text-amber-400"/>
          <h2 className="text-base font-semibold">
            {mode === 'procedural'
              ? '2. Kritik Ön Kontroller & İletişim'
              : mode === 'oral_quiz'
                ? '2. Kritik Mekanizma & Kavram Noktaları'
                : '2. Sormayı Unuttuğun Kritik Anamnez / Muayene'}
          </h2>
        </div>

        {evaluation.must_ask_eval.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">Bu bölüm için kayıtlı değerlendirme maddesi yok.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {evaluation.must_ask_eval.map((entry, idx) => (
              <li
                key={`${entry.item}-${idx}`}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-sm ${
                  entry.done
                    ? 'border-slate-800/80 bg-slate-950/50'
                    : 'border-rose-900/50 bg-rose-950/20'
                }`}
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
        )}
      </section>

      {/* 3. Tetkikler / Monitör Kontrolleri / Ayırıcı Detaylar */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
        <div className="flex items-center gap-2 text-slate-100">
          <FlaskConical className="h-5 w-5 text-emerald-400"/>
          <h2 className="text-base font-semibold">
            {mode === 'procedural'
              ? '3. Monitör & Durum Kontrolleri'
              : mode === 'oral_quiz'
                ? '3. Kritik Ayrım & Tanısal Özellikler'
                : '3. Eksik ve Gereksiz Tetkikler'}
          </h2>
        </div>

        {evaluation.must_order_eval.length > 0 && (
          <div className="mt-3">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              {mode === 'oral_quiz' ? 'Beklenen Anahtar Ayrımlar' : 'Kritik Muayene ve Tetkikler'}
            </h3>
            <ul className="space-y-2">
              {evaluation.must_order_eval.map((entry, idx) => (
                <li
                  key={`${entry.item}-${idx}`}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-sm ${
                    entry.done
                      ? 'border-slate-800/80 bg-slate-950/50'
                      : 'border-amber-900/50 bg-amber-950/20'
                  }`}
                >
                  {entry.done ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"/>
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"/>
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

        {mode !== 'oral_quiz' && (
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Gereksiz İstenen Tetkikler
            </h3>
            {unnecessaryLogs.length === 0 ? (
              <p className="mt-1.5 text-xs text-emerald-300">
                Gereksiz tetkik veya kontrol istenmedi; yönetim yerindeydi.
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {unnecessaryLogs.map((log) => (
                  <span
                    key={log.id}
                    className="rounded-lg border border-amber-800/60 bg-amber-950/40 px-2.5 py-1 text-xs text-amber-200"
                  >
                    {log.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. Kaynak Not Özeti */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
        <div className="flex items-center gap-2 text-slate-100">
          <BookOpen className="h-5 w-5 text-sky-400"/>
          <h2 className="text-base font-semibold">4. Kaynak Not Özeti</h2>
        </div>

        <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-sm">
          <p className="text-xs text-slate-400">Kaynak Ders Notu</p>
          <p className="mt-0.5 font-mono text-sm font-semibold text-sky-300">
            {caseCard.source_note_title}
          </p>
          <p className="mt-2.5 leading-relaxed text-slate-200">
            {evaluation.note_alignment_feedback}
          </p>
        </div>

        {caseCard.gold_standard.note_key_excerpts.length > 0 && (
          <div className="mt-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Ders Notundan Kritik Alıntılar
            </h3>
            <ul className="space-y-2">
              {caseCard.gold_standard.note_key_excerpts.map((excerpt, idx) => (
                <li
                  key={idx}
                  className="rounded-xl border-l-2 border-sky-500 bg-slate-950/60 px-3.5 py-2.5 text-xs leading-relaxed text-slate-300"
                >
                  {excerpt}
                </li>
              ))}
            </ul>
          </div>
        )}

        {enrichmentNotes.length > 0 && (
          <div className="mt-4 rounded-xl border border-indigo-800/60 bg-indigo-950/30 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
              <Info className="h-4 w-4 shrink-0"/>
              <span>Ek Klinik Bilgi / İnternet Zenginleştirmesi</span>
            </div>
            <p className="mt-1 text-[11px] text-indigo-200/80">
              Bu ayrıntılar vaka gerçekçiliğini artırmak için eklenmiştir; ders notunda yer almadıkları için kesinlikle puan kırma sebebi değildir.
            </p>
            <ul className="mt-2.5 list-disc space-y-1 pl-5 text-xs text-indigo-100/90">
              {enrichmentNotes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Alt Aksiyon Butonları */}
      <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
        >
          <Home className="h-4 w-4"/>
          Ana Ekrana Dön
        </button>
        <button
          type="button"
          onClick={onStartNewCase}
          className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-500"
        >
          <Play className="h-4 w-4"/>
          Yeni Vaka Başlat
        </button>
      </div>
    </div>
  );
}
