// src/components/SettingsView.tsx
import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  EyeOff,
  FolderOpen,
  KeyRound,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { db, saveSettings, type StoredSettings } from '../db/database';
import { parseNoteFile, type ParsedNote } from '../parsers/noteParser';
import {
  HASTA_ZINCIRI,
  HOCA_ZINCIRI,
  testApiKey,
  type ApiKeyTestResult,
} from '../ai/modelRouter';
import { webBridge } from '../platform/webBridge';

export interface SettingsViewProps {
  settings: StoredSettings;
  notes: ParsedNote[];
  onSettingsChange: (next: StoredSettings) => void;
  onNotesChange: () => Promise<void>;
  onGoHome?: () => void;
}

export function SettingsView({
  settings,
  notes,
  onSettingsChange,
  onNotesChange,
  onGoHome,
}: SettingsViewProps) {
  const [apiKeyInput, setApiKeyInput] = useState(settings.geminiApiKey);
  const [showKey, setShowKey] = useState(false);
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [isTestingKey, setIsTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<ApiKeyTestResult | null>(null);
  const [keySavedNotice, setKeySavedNotice] = useState(false);

  const [isImporting, setIsImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [confirmClearNotes, setConfirmClearNotes] = useState(false);

  const eligibleCount = useMemo(() => notes.filter((n) => n.isEligible).length, [notes]);

  const departmentStats = useMemo(() => {
    const counts = new Map<string, { total: number; eligible: number }>();
    for (const note of notes) {
      const prev = counts.get(note.department) ?? { total: 0, eligible: 0 };
      counts.set(note.department, {
        total: prev.total + 1,
        eligible: prev.eligible + (note.isEligible ? 1 : 0),
      });
    }
    return Array.from(counts.entries()).sort((a, b) => b[1].total - a[1].total);
  }, [notes]);

  const workingModels = useMemo(() => {
    if (!testResult?.ok) return [];
    const missing = new Set(testResult.missingModels);
    return [...HOCA_ZINCIRI, ...HASTA_ZINCIRI].filter((m) => !missing.has(m));
  }, [testResult]);

  const handleSaveApiKey = async (): Promise<void> => {
    setIsSavingKey(true);
    setKeySavedNotice(false);
    try {
      const updated = await saveSettings({ geminiApiKey: apiKeyInput.trim() });
      onSettingsChange(updated);
      setKeySavedNotice(true);
    } finally {
      setIsSavingKey(false);
    }
  };

  const handleTestApiKey = async (): Promise<void> => {
    setIsTestingKey(true);
    setTestResult(null);
    try {
      const trimmed = apiKeyInput.trim();
      if (trimmed !== settings.geminiApiKey) {
        const updated = await saveSettings({ geminiApiKey: trimmed });
        onSettingsChange(updated);
      }
      const result = await testApiKey(trimmed);
      setTestResult(result);
    } finally {
      setIsTestingKey(false);
    }
  };

  const handlePickFolder = async (): Promise<void> => {
    setIsImporting(true);
    setImportNotice(null);
    setConfirmClearNotes(false);
    try {
      const files = await webBridge.pickMarkdownFolder();
      if (files.length === 0) {
        setImportNotice('Klasör seçimi iptal edildi veya içinde .md dosyası bulunamadı.');
        return;
      }

      const parsed: ParsedNote[] = [];
      for (const file of files) {
        const note = parseNoteFile(file.fileName, file.relativePath, file.content, file.updatedAt);
        if (note) parsed.push(note);
      }

      await db.notes.bulkPut(parsed);
      const updatedSettings = await saveSettings({
        notesDirectory: `${parsed.length} .md dosyası yüklendi`,
      });
      onSettingsChange(updatedSettings);
      await onNotesChange();

      const parsedEligible = parsed.filter((n) => n.isEligible).length;
      setImportNotice(
        `${parsed.length} adet .md dosyası işlendi (${parsedEligible} tanesi vaka üretimine uygun).`,
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Bilinmeyen hata';
      setImportNotice(`Notlar yüklenirken hata oluştu: ${msg}`);
    } finally {
      setIsImporting(false);
    }
  };

  const handleClearNotes = async (): Promise<void> => {
    if (!confirmClearNotes) {
      setConfirmClearNotes(true);
      return;
    }
    await db.notes.clear();
    const updatedSettings = await saveSettings({ notesDirectory: '' });
    onSettingsChange(updatedSettings);
    await onNotesChange();
    setConfirmClearNotes(false);
    setImportNotice('Tüm ders notları temizlendi.');
  };

  const handleEmergencyRatioChange = async (percent: number): Promise<void> => {
    const updated = await saveSettings({ emergencyRatio: percent / 100 });
    onSettingsChange(updated);
  };

  const moveChainItem = async (
    chainKey: 'teacherChain' | 'patientChain',
    index: number,
    direction: -1 | 1,
  ): Promise<void> => {
    const list = [...settings[chainKey]];
    const target = index + direction;
    if (target < 0 || target >= list.length) return;
    const currentItem = list[index];
    const targetItem = list[target];
    if (!currentItem || !targetItem) return;
    list[index] = targetItem;
    list[target] = currentItem;

    const patch: Partial<StoredSettings> =
      chainKey === 'teacherChain'
        ? { teacherChain: list, selectedModel: list[0] ?? settings.selectedModel }
        : { patientChain: list };
    const updated = await saveSettings(patch);
    onSettingsChange(updated);
  };

  const resetChains = async (): Promise<void> => {
    const updated = await saveSettings({
      teacherChain: [...HOCA_ZINCIRI],
      patientChain: [...HASTA_ZINCIRI],
      selectedModel: HOCA_ZINCIRI[0] ?? '',
    });
    onSettingsChange(updated);
  };

  const isReady = settings.geminiApiKey.trim().length > 0 && eligibleCount > 0;
  const emergencyPercent = Math.round(settings.emergencyRatio * 100);

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-100">Ayarlar</h1>
          <p className="mt-1 text-sm text-slate-400">
            API anahtarını, ders notu klasörünü ve simülasyon tercihlerini yapılandır.
          </p>
        </div>
        {isReady && onGoHome && (
          <button
            type="button"
            onClick={onGoHome}
            className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-500"
          >
            Ana Panele Geç
          </button>
        )}
      </div>

      {/* 1. Gemini API Anahtarı */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
        <div className="flex items-center gap-2.5 text-slate-100">
          <KeyRound className="h-5 w-5 text-sky-400" />
          <h2 className="text-base font-semibold">Gemini API Anahtarı (BYOK)</h2>
        </div>
        <p className="mt-1.5 text-sm text-slate-400">
          Anahtar yalnızca bu tarayıcının yerel IndexedDB veritabanında saklanır ve doğrudan Google Gemini API&apos;ye gider.
        </p>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKeyInput}
              onChange={(e) => {
                setApiKeyInput(e.target.value);
                setKeySavedNotice(false);
              }}
              placeholder="AIza..."
              autoComplete="off"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 pr-10 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowKey((prev) => !prev)}
              aria-label={showKey ? 'Anahtarı gizle' : 'Anahtarı göster'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-200"
            >
              {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleSaveApiKey()}
              disabled={isSavingKey}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-100 transition hover:bg-slate-700 disabled:opacity-50"
            >
              {isSavingKey ? 'Kaydediliyor...' : 'Kaydet'}
            </button>
            <button
              type="button"
              onClick={() => void handleTestApiKey()}
              disabled={isTestingKey || !apiKeyInput.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-sky-500 disabled:opacity-50"
            >
              {isTestingKey && <Loader2 className="h-4 w-4 animate-spin" />}
              Bağlantıyı Test Et
            </button>
          </div>
        </div>

        {keySavedNotice && (
          <p className="mt-2.5 text-xs text-emerald-400">API anahtarı yerel olarak kaydedildi.</p>
        )}

        {testResult && (
          <div
            className={`mt-4 rounded-xl border p-4 text-sm ${
              testResult.ok
                ? 'border-emerald-800/70 bg-emerald-950/30 text-emerald-200'
                : 'border-rose-800/70 bg-rose-950/30 text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              {testResult.ok ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <AlertCircle className="h-4 w-4 text-rose-400" />
              )}
              <span>{testResult.message}</span>
            </div>

            {testResult.ok && (
              <div className="mt-3 space-y-2.5 text-xs">
                <div>
                  <p className="mb-1.5 font-medium text-emerald-300">
                    Erişilebilir Zincir Modelleri ({workingModels.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {workingModels.length > 0 ? (
                      workingModels.map((model) => (
                        <span
                          key={model}
                          className="rounded-md border border-emerald-800/60 bg-emerald-900/40 px-2 py-0.5 font-mono text-emerald-200"
                        >
                          {model}
                        </span>
                      ))
                    ) : (
                      <span className="text-slate-400">Zincirdeki modeller listede bulunamadı.</span>
                    )}
                  </div>
                </div>

                {testResult.missingModels.length > 0 && (
                  <div>
                    <p className="mb-1.5 font-medium text-amber-300">
                      Hesapta Görünmeyen Modeller ({testResult.missingModels.length}) — otomatik atlanır
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {testResult.missingModels.map((model) => (
                        <span
                          key={model}
                          className="rounded-md border border-amber-800/60 bg-amber-950/50 px-2 py-0.5 font-mono text-amber-200"
                        >
                          {model}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Ders Notları Klasörü */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-slate-100">
            <FolderOpen className="h-5 w-5 text-emerald-400" />
            <h2 className="text-base font-semibold">Ders Notları Klasörü (.md)</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handlePickFolder()}
              disabled={isImporting}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {isImporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FolderOpen className="h-4 w-4" />
              )}
              Not Klasörü Yükle (.md)
            </button>

            {notes.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClearNotes()}
                onBlur={() => setConfirmClearNotes(false)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-medium transition ${
                  confirmClearNotes
                    ? 'border-rose-500 bg-rose-600 text-white hover:bg-rose-500'
                    : 'border-slate-700 bg-slate-800 text-slate-300 hover:border-rose-700 hover:text-rose-300'
                }`}
              >
                <Trash2 className="h-4 w-4" />
                {confirmClearNotes ? 'Emin misin? Tıkla ve Sil' : 'Notları Temizle'}
              </button>
            )}
          </div>
        </div>

        <p className="mt-1.5 text-sm text-slate-400">
          Alt klasör adları branş olarak algılanır (ör. <span className="font-mono text-slate-300">Kardiyoloji/Aritmiler.md</span>). Yeterli klinik içeriğe sahip notlar vaka üretimine dahil edilir.
        </p>

        {importNotice && (
          <div className="mt-3 rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-200">
            {importNotice}
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <p className="text-xs text-slate-400">Toplam .md Dosyası</p>
            <p className="mt-1 text-2xl font-semibold text-slate-100">{notes.length}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <p className="text-xs text-slate-400">Vaka Üretimine Uygun</p>
            <p className="mt-1 text-2xl font-semibold text-emerald-400">{eligibleCount}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <p className="text-xs text-slate-400">Algılanan Branş</p>
            <p className="mt-1 text-2xl font-semibold text-sky-400">{departmentStats.length}</p>
          </div>
        </div>

        {departmentStats.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-400">
              Branş Dağılımı
            </p>
            <div className="flex flex-wrap gap-2">
              {departmentStats.map(([dept, stat]) => (
                <span
                  key={dept}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/70 px-2.5 py-1 text-xs text-slate-200"
                >
                  <span className="font-medium">{dept}</span>
                  <span className="text-slate-400">
                    {stat.eligible}/{stat.total}
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 3. Acil Gizli Vaka Oranı */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-slate-100">
            <ShieldAlert className="h-5 w-5 text-rose-400" />
            <h2 className="text-base font-semibold">Acil Gizli Vaka Oranı</h2>
          </div>
          <span className="rounded-lg border border-rose-800/60 bg-rose-950/50 px-2.5 py-1 text-sm font-semibold text-rose-300">
            %{emergencyPercent}
          </span>
        </div>

        <p className="mt-1.5 text-sm text-slate-400">
          Rastgele yeni vaka başlatıldığında branşı gizlenen acil servis vakası gelme olasılığı (varsayılan %25).
        </p>

        <div className="mt-4 flex items-center gap-4">
          <span className="text-xs text-slate-400">%0</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={emergencyPercent}
            onChange={(e) => void handleEmergencyRatioChange(Number(e.target.value))}
            className="h-2 flex-1 cursor-pointer appearance-none rounded-lg bg-slate-800 accent-rose-500"
          />
          <span className="text-xs text-slate-400">%100</span>
        </div>
      </section>

      {/* 4. Model Zincirleri */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-slate-100">
            <Sparkles className="h-5 w-5 text-amber-400" />
            <h2 className="text-base font-semibold">Otomatik Yedekleme (Fallback) Model Zincirleri</h2>
          </div>
          <button
            type="button"
            onClick={() => void resetChains()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-700 hover:text-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Varsayılana Sıfırla
          </button>
        </div>

        <p className="mt-1.5 text-sm text-slate-400">
          Kota (429), yoğunluk (503) veya şema hatasında sistem otomatik olarak sıradaki modele geçer.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Hoca Zinciri */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <h3 className="text-sm font-semibold text-sky-300">
              Hoca Zinciri (Vaka Üretimi &amp; Değerlendirme)
            </h3>
            <ol className="mt-3 space-y-2">
              {settings.teacherChain.map((model, idx) => (
                <li
                  key={model}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 overflow-hidden">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-800 text-[11px] font-semibold text-slate-300">
                      {idx + 1}
                    </span>
                    <span className="truncate font-mono text-slate-200">{model}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void moveChainItem('teacherChain', idx, -1)}
                      disabled={idx === 0}
                      aria-label="Yukarı taşı"
                      className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void moveChainItem('teacherChain', idx, 1)}
                      disabled={idx === settings.teacherChain.length - 1}
                      aria-label="Aşağı taşı"
                      className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {/* Hasta Zinciri */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <h3 className="text-sm font-semibold text-emerald-300">
              Hasta Zinciri (Anamnez &amp; Tetkik Yanıtları)
            </h3>
            <ol className="mt-3 space-y-2">
              {settings.patientChain.map((model, idx) => (
                <li
                  key={model}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 overflow-hidden">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-800 text-[11px] font-semibold text-slate-300">
                      {idx + 1}
                    </span>
                    <span className="truncate font-mono text-slate-200">{model}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void moveChainItem('patientChain', idx, -1)}
                      disabled={idx === 0}
                      aria-label="Yukarı taşı"
                      className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void moveChainItem('patientChain', idx, 1)}
                      disabled={idx === settings.patientChain.length - 1}
                      aria-label="Aşağı taşı"
                      className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>
    </div>
  );
}
