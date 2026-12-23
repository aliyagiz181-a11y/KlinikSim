// src/components/DiagnosisModal.tsx
import { useState } from 'react';
import { AlertCircle, ClipboardCheck, Loader2, X } from 'lucide-react';
import type { UserDiagnosis } from '../types/case';

export interface DiagnosisModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (diagnosis: UserDiagnosis) => Promise<void>;
  isEvaluating: boolean;
  error: string | null;
}

function parseListInput(raw: string, splitByComma: boolean): string[] {
  const pattern = splitByComma ? /[\n,]+/ : /\n+/;
  return raw
    .split(pattern)
    .map((item) => item.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter(Boolean);
}

export function DiagnosisModal({
  isOpen,
  onClose,
  onSubmit,
  isEvaluating,
  error,
}: DiagnosisModalProps) {
  const [primaryDiagnosis, setPrimaryDiagnosis] = useState('');
  const [differentialsText, setDifferentialsText] = useState('');
  const [managementText, setManagementText] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleFormSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setValidationError(null);

    const primary = primaryDiagnosis.trim();
    const management = parseListInput(managementText, false);

    if (!primary) {
      setValidationError('Lütfen kesin / ön tanınızı yazın.');
      return;
    }
    if (management.length === 0) {
      setValidationError('Lütfen en az bir tedavi veya yönetim adımı yazın.');
      return;
    }

    const diagnosis: UserDiagnosis = {
      primary_diagnosis: primary,
      differentials: parseListInput(differentialsText, true),
      management_plan: management,
    };

    await onSubmit(diagnosis);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2 text-slate-100">
            <ClipboardCheck className="h-5 w-5 text-emerald-400" />
            <h2 className="text-base font-semibold">Tanı Koy &amp; Vakayı Bitir</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isEvaluating}
            aria-label="Kapat"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-4 p-5">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-200">
              Kesin / Ön Tanı <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              value={primaryDiagnosis}
              onChange={(e) => setPrimaryDiagnosis(e.target.value)}
              disabled={isEvaluating}
              placeholder="Örn. Akut ST Elevasyonlu Miyokard Enfarktüsü"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-200">
              Ayırıcı Tanılar <span className="font-normal text-slate-400">(opsiyonel, virgül veya satırla)</span>
            </label>
            <textarea
              rows={2}
              value={differentialsText}
              onChange={(e) => setDifferentialsText(e.target.value)}
              disabled={isEvaluating}
              placeholder="Örn. Aort diseksiyonu, Pulmoner emboli, Akut perikardit"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-200">
              Tedavi &amp; Yönetim Planı <span className="text-rose-400">*</span>
            </label>
            <textarea
              rows={4}
              value={managementText}
              onChange={(e) => setManagementText(e.target.value)}
              disabled={isEvaluating}
              placeholder={'Her satıra bir adım yazabilirsin:\n- Acil monitörizasyon ve damar yolu\n- 300 mg ASA çiğnetilmesi\n- Primer PKG için kardiyoloji konsültasyonu'}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            />
          </div>

          {(validationError || error) && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-800/70 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{validationError ?? error}</span>
            </div>
          )}

          {isEvaluating && (
            <div className="flex items-center gap-3 rounded-xl border border-sky-800/70 bg-sky-950/40 px-4 py-3 text-sm text-sky-200">
              <Loader2 className="h-5 w-5 shrink-0 animate-spin text-sky-400" />
              <div>
                <p className="font-medium">Hoca ders notuna göre değerlendiriyor...</p>
                <p className="text-xs text-sky-300/80">
                  Anamnez, tetkikler ve tedavi planın kaynak notla karşılaştırılıyor.
                </p>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isEvaluating}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-300 transition hover:bg-slate-700 disabled:opacity-40"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={isEvaluating}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {isEvaluating && <Loader2 className="h-4 w-4 animate-spin" />}
              Değerlendirmeye Gönder
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
