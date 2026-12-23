// src/components/TriageHeader.tsx
import {
  Activity,
  AlertTriangle,
  HeartPulse,
  Stethoscope,
  Thermometer,
  UserRound,
  Wind,
} from 'lucide-react';
import type { CaseCard } from '../types/case';

export interface TriageHeaderProps {
  caseCard: CaseCard;
}

export function TriageHeader({ caseCard }: TriageHeaderProps) {
  const { triage, setting, department } = caseCard;
  const isEmergency = setting === 'acil_gizli';

  const vitals = [
    { label: 'TA', value: triage.vitals.bp, icon: Activity },
    { label: 'Nabız', value: triage.vitals.hr, icon: HeartPulse },
    { label: 'Ateş', value: triage.vitals.temp, icon: Thermometer },
    { label: 'Solunum', value: triage.vitals.rr, icon: Wind },
    { label: 'SpO₂', value: triage.vitals.spo2, icon: Activity },
  ];

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/95 p-4 shadow-lg backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        {/* Demografi ve Genel Durum */}
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold tracking-wide ${
              isEmergency
                ? 'border-rose-500/60 bg-rose-950/70 text-rose-200'
                : 'border-sky-500/40 bg-sky-950/60 text-sky-200'
            }`}
          >
            {isEmergency ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                ACİL SERVİS — Branş Gizli
              </>
            ) : (
              <>
                <Stethoscope className="h-3.5 w-3.5 text-sky-400" />
                {department} Polikliniği
              </>
            )}
          </span>

          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-xs font-medium text-slate-200">
            <UserRound className="h-3.5 w-3.5 text-slate-400" />
            <span>
              {triage.age} yaş, {triage.sex}
            </span>
          </div>

          <span className="text-xs text-slate-400">
            Genel Durum: <strong className="font-medium text-slate-200">{triage.general_appearance}</strong>
          </span>
        </div>
      </div>

      {/* Başvuru Şikayeti */}
      <div className="mt-3 rounded-xl border border-slate-800/90 bg-slate-950/70 px-3.5 py-2.5">
        <span className="mr-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Başvuru Şikayeti:
        </span>
        <span className="text-sm leading-relaxed text-slate-100">
          &ldquo;{triage.chief_complaint}&rdquo;
        </span>
      </div>

      {/* 5 Vital Bulgu */}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {vitals.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/50 px-3 py-2"
            >
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <Icon className="h-3.5 w-3.5 text-sky-400/80" />
                <span>{item.label}</span>
              </div>
              <span className="text-xs font-semibold text-slate-100">{item.value}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
