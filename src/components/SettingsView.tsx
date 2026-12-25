// src/components/SettingsView.tsx
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  EyeOff,
  FileUp,
  FolderOpen,
  KeyRound,
  Loader2,
  Monitor,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { DepartmentModePreference } from '../types/case';
import { db, saveSettings, type StoredSettings } from '../db/database';
import { parseNoteFile, type ParsedNote } from '../parsers/noteParser';
import {
  createDocumentNote,
  isPdfFile,
  parseDocumentFile,
} from '../parsers/documentParser';
import {
  extractPdfVisually,
  type VisualImportProgress,
} from '../parsers/pdfVisualImporter';
import {
  HASTA_ZINCIRI,
  HOCA_ZINCIRI,
  testApiKey,
  type ApiKeyTestResult,
} from '../ai/modelRouter';
import {
  clearCasePool,
  fillCasePool,
  type PoolFillProgress,
} from '../ai/poolManager';
import type { NotificationPermissionState } from '../platform/bridge';
import { formatScheduleTime, generateRandomSchedule } from '../platform/scheduler';
import { platformBridge } from '../platform';
import { exportDatabaseToJson, importDatabaseFromJson, exportCoursePack, importCoursePack } from '../utils/backup';

export interface SettingsViewProps {
  settings: StoredSettings;
  notes: ParsedNote[];
  poolCount: number;
  onPoolCountChange: (count: number) => void;
  onSettingsChange: (next: StoredSettings) => void;
  onNotesChange: () => Promise<void>;
  onTestNotification?: () => void;
  onGoHome?: () => void;
  onOpenOnboarding?: () => void;
}

const MODE_OPTIONS: readonly { value: DepartmentModePreference; label: string }[] = [
  { value: 'auto', label: 'Otomatik' },
  { value: 'diagnostic', label: 'Klinik Vaka' },
  { value: 'procedural', label: 'Müdahale' },
  { value: 'oral_quiz', label: 'Hoca Sözlüsü' },
  { value: 'exclude', label: 'Hariç Tut' },
];

const PERMISSION_LABELS: Record<
  NotificationPermissionState,
  { text: string; classes: string }
> = {
  granted: {
    text: 'İzin Verildi',
    classes: 'border-emerald-800/60 bg-emerald-950/50 text-emerald-300',
  },
  denied: {
    text: 'Reddedildi (Uygulama içi banner aktif)',
    classes: 'border-rose-800/60 bg-rose-950/50 text-rose-300',
  },
  default: {
    text: 'Henüz Sorulmadı',
    classes: 'border-amber-800/60 bg-amber-950/50 text-amber-300',
  },
  unsupported: {
    text: 'Tarayıcı Desteklemiyor (Banner aktif)',
    classes: 'border-slate-700 bg-slate-800 text-slate-300',
  },
};

type PdfMode = 'fast' | 'visual';

interface NoteDraft {
  fileName: string;
  department: string;
  markdown: string;
  warning: string | null;
}

const COMMON_DEPARTMENTS = ['Dahiliye', 'Kardiyoloji', 'Pediatri', 'Genel Cerrahi', 'Kadın Doğum', 'Nöroloji'];

const PDF_MODES: readonly { value: PdfMode; label: string; hint: string }[] = [
  { value: 'fast', label: 'Hızlı Metin Oku (0 API)', hint: 'Düz dijital PDF ve slaytlar için.' },
  {
    value: 'visual',
    label: 'El Yazısı & Çarpı Algıla (Görsel AI)',
    hint: 'Üzerine not alınmış veya karalanmış slaytlar için. Sayfa görüntüleri Gemini’ye gönderilir.',
  },
];

interface NotePreviewModalProps {
  notes: ParsedNote[];
  noticeText?: string;
  onClose: () => void;
}

function NotePreviewModal({ notes, noticeText, onClose }: NotePreviewModalProps) {
  const [activeIdx, setActiveIdx] = useState(0);
  const current = notes[activeIdx] ?? notes[0];

  if (!current) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Çıkarılan Metin Önizlemesi"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-3"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
      }}
    >
      <div className="flex h-full max-h-[44rem] w-full max-w-3xl flex-col rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Çıkarılan Metin Önizlemesi</h3>
            {noticeText && <p className="mt-0.5 text-xs text-emerald-400">{noticeText}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {notes.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-1.5 border-b border-slate-800 pb-3 overflow-x-auto">
            {notes.map((n, idx) => (
              <button
                key={n.id}
                type="button"
                onClick={() => setActiveIdx(idx)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                  activeIdx === idx
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {n.title} ({n.department})
              </button>
            ))}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
          <span>Ders / Branş: <strong className="text-slate-200">{current.department}</strong></span>
          <span>Dosya: <strong className="text-slate-200">{current.title}</strong></span>
        </div>

        <textarea
          readOnly
          value={current.content}
          className="mt-2 min-h-0 flex-1 resize-none rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm leading-relaxed text-slate-100 focus:outline-none"
        />

        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500"
          >
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleString('tr-TR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface LoadedSlidesCardProps {
  notes: ParsedNote[];
  onNotesChange: () => Promise<void>;
}

function LoadedSlidesCard({ notes, onNotesChange }: LoadedSlidesCardProps) {
  const [openDepartments, setOpenDepartments] = useState<Record<string, boolean>>({});
  const [previewNote, setPreviewNote] = useState<ParsedNote | null>(null);
  const [previewNotesList, setPreviewNotesList] = useState<ParsedNote[] | null>(null);

  const toggleDept = (dept: string) => {
    setOpenDepartments((prev) => ({ ...prev, [dept]: !prev[dept] }));
  };

  const groupedNotes = useMemo(() => {
    const map = new Map<string, ParsedNote[]>();
    for (const note of notes) {
      const list = map.get(note.department) || [];
      list.push(note);
      map.set(note.department, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [notes]);

  const handleDeleteNote = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('Bu slaytı/notu silmek istediğinize emin misiniz?')) return;
    await db.notes.delete(id);
    await onNotesChange();
  };

  const handleDeleteDept = async (dept: string, deptNotes: ParsedNote[], e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm(`"${dept}" branşındaki ${deptNotes.length} notu silmek istediğinize emin misiniz?`)) return;
    for (const n of deptNotes) {
      await db.notes.delete(n.id);
    }
    await onNotesChange();
  };

  const handleImportPack = async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const res = await importCoursePack(file);
        alert(`${res.department} paketi eklendi: ${res.importedCount} yeni slayt içe aktarıldı, ${res.skippedCount} mevcut slayt atlandı`);
        await onNotesChange();
      } catch (error) {
        alert(error instanceof Error ? error.message : 'İçe aktarma hatası');
      }
    };
    input.click();
  };

  const handleSharePack = async (dept: string, e: React.MouseEvent, action: 'share' | 'save' = 'share') => {
    e.stopPropagation();
    try {
      const res = await exportCoursePack(dept, action);
      if (res.message) {
        alert(res.message);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : '';
      if (msg && !msg.includes('iptal') && !msg.includes('cancelled')) {
        alert('Paket paylaşma hatası: ' + msg);
      }
    }
  };

  if (notes.length === 0) {
    return (
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5 text-slate-100">
            <Database className="h-5 w-5 text-sky-400" />
            <h2 className="text-base font-semibold">Yüklü Slaytlar ve Dersler</h2>
          </div>
          <button
            type="button"
            onClick={() => void handleImportPack()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-800/60 bg-sky-950/40 px-3 py-1.5 text-xs font-medium text-sky-300 transition hover:bg-sky-900/50"
          >
            <FileUp className="h-3.5 w-3.5" />
            Ders Paketi İçe Aktar (.json)
          </button>
        </div>
        <p className="mt-3 text-xs text-slate-400">Henüz slayt yüklenmedi. Yukarıdan ders notu veya slayt ekleyerek başlayın.</p>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2.5 text-slate-100">
          <Database className="h-5 w-5 text-sky-400" />
          <h2 className="text-base font-semibold">Yüklü Slaytlar ve Dersler</h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleImportPack()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-800/60 bg-sky-950/40 px-3 py-1.5 text-xs font-medium text-sky-300 transition hover:bg-sky-900/50"
          >
            <FileUp className="h-3.5 w-3.5" />
            Ders Paketi İçe Aktar (.json)
          </button>
          <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-medium text-slate-300">
            {groupedNotes.length} Ders • {notes.length} Slayt/Not
          </span>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        {groupedNotes.map(([dept, deptNotes]) => {
          const isOpen = Boolean(openDepartments[dept]);
          return (
            <div key={dept} className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950/60">
              <div
                onClick={() => toggleDept(dept)}
                className="flex cursor-pointer items-center justify-between p-3.5 hover:bg-slate-800/40 transition"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-600/20 text-sky-400 text-xs font-bold">
                    {dept.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-200">{dept}</p>
                    <p className="text-[11px] text-slate-400">{deptNotes.length} slayt yüklü</p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => void handleSharePack(dept, e, 'share')}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition"
                    title="Derse ait notları paylaş (WhatsApp, vb.)"
                  >
                    Paylaş
                  </button>
                  <button
                    type="button"
                    onClick={(e) => void handleSharePack(dept, e, 'save')}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition"
                    title="Derse ait notları cihaza kaydet"
                  >
                    Kaydet
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteDept(dept, deptNotes, e)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-950/50 hover:text-rose-400 transition"
                    title="Dersin tüm notlarını sil"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <span className={`text-xs text-slate-400 transition-transform ${isOpen ? 'rotate-90' : ''}`}>
                    ▶
                  </span>
                </div>
              </div>

              {isOpen && (
                <div className="border-t border-slate-800/80 divide-y divide-slate-800/60 bg-slate-900/40">
                  {deptNotes.map((note) => (
                    <div key={note.id} className="flex items-center justify-between gap-3 p-3 pl-4">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-slate-100">{note.title}</p>
                        <p className="text-[11px] text-slate-400">
                          {Math.round((note.content.length || 0) / 1000)}k karakter • {formatDate(note.updated_at)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewNote(note);
                            setPreviewNotesList(deptNotes);
                          }}
                          className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
                        >
                          Metni Gör
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleDeleteNote(note.id, e)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-950/50 hover:text-rose-400 transition"
                          title="Slaytı sil"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {previewNote && (
        <NotePreviewModal
          notes={previewNotesList || [previewNote]}
          noticeText={`Seçilen Ders: ${previewNote.department}`}
          onClose={() => {
            setPreviewNote(null);
            setPreviewNotesList(null);
          }}
        />
      )}
    </section>
  );
}

interface OsceAndPriorityCardProps {
  settings: StoredSettings;
  onSettingsChange: (next: StoredSettings) => void;
}

function OsceAndPriorityCard({ settings, onSettingsChange }: OsceAndPriorityCardProps) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
      <div className="flex items-center gap-2.5 text-slate-100">
        <Clock className="h-5 w-5 text-indigo-400" />
        <h2 className="text-base font-semibold">OSCE Zamanlayıcı ve Zayıf Konu Önceliği</h2>
      </div>
      <p className="mt-1 text-xs text-slate-400">
        Sınav simülasyonu için istasyon süresi belirleyin ve hata defterindeki zayıf konulara öncelik verin.
      </p>

      <div className="mt-4 space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-300">OSCE İstasyon Süresi</label>
          <div className="mt-2 flex flex-wrap gap-2">
            {[
              { value: 0, label: 'Kapalı (Serbest)' },
              { value: 5, label: '5 Dakika' },
              { value: 8, label: '8 Dakika' },
              { value: 10, label: '10 Dakika' },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={async () => {
                  const next = await saveSettings({ osceTimerMinutes: opt.value });
                  onSettingsChange(next);
                }}
                className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                  (settings.osceTimerMinutes ?? 0) === opt.value
                    ? 'border-indigo-600 bg-indigo-950/60 text-indigo-200'
                    : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-800 pt-4">
          <div>
            <p className="text-sm font-medium text-slate-200">Zayıf Kaldığım Konulardan Öncelikli Sor</p>
            <p className="text-xs text-slate-400">Hata defterindeki zayıf notlara vaka üretiminde yüksek ağırlık verir.</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              const nextVal = !(settings.priorityWeakTopics ?? true);
              const next = await saveSettings({ priorityWeakTopics: nextVal });
              onSettingsChange(next);
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              (settings.priorityWeakTopics ?? true) ? 'bg-emerald-600' : 'bg-slate-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                (settings.priorityWeakTopics ?? true) ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>
    </section>
  );
}

interface DocumentImportCardProps {
  settings: StoredSettings;
  departments: string[];
  onImported: (count: number) => Promise<void>;
}

function DocumentImportCard({ settings, departments, onImported }: DocumentImportCardProps) {
  const [department, setDepartment] = useState('');
  const [pdfMode, setPdfMode] = useState<PdfMode>('fast');
  const [busyFile, setBusyFile] = useState<string | null>(null);
  const [progress, setProgress] = useState<VisualImportProgress | null>(null);
  const [messages, setMessages] = useState<string[]>([]);
  const [ocrPending, setOcrPending] = useState<{ file: File; department: string }[]>([]);
  const [drafts, setDrafts] = useState<NoteDraft[]>([]);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [savedNotesForPreview, setSavedNotesForPreview] = useState<ParsedNote[] | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const suggestions = Array.from(new Set([...departments, ...COMMON_DEPARTMENTS])).slice(0, 8);
  const draft = drafts[0];
  const addMessage = (text: string): void => setMessages((prev) => [...prev, text]);
  const errorText = (error: unknown): string =>
    error instanceof Error ? error.message : 'Bilinmeyen hata';

  const readVisually = async (file: File, dept: string, signal: AbortSignal): Promise<void> => {
    setProgress(null);
    const result = await extractPdfVisually(file, dept, settings, setProgress, signal);
    setDrafts((prev) => [
      ...prev,
      {
        fileName: file.name,
        department: dept,
        markdown: result.markdown,
        warning: result.failedRanges.length
          ? `Şu sayfalar okunamadı: ${result.failedRanges.join(', ')}. Not eksik olabilir.`
          : null,
      },
    ]);
  };

  const processFiles = async (
    items: { file: File; department: string }[],
    mode: PdfMode,
  ): Promise<void> => {
    const controller = new AbortController();
    abortRef.current = controller;
    setMessages([]);
    let saved = 0;
    const batchSavedNotes: ParsedNote[] = [];
    try {
      for (const { file, department: dept } of items) {
        if (controller.signal.aborted) break;
        setBusyFile(file.name);
        setProgress(null);
        try {
          if (mode === 'visual' && isPdfFile(file)) {
            await readVisually(file, dept, controller.signal);
            setOcrPending((prev) => prev.filter((p) => p.file !== file));
            continue;
          }
          const { note, needsVisualOcr } = await parseDocumentFile(file, dept);
          if (needsVisualOcr) {
            setOcrPending((prev) => [...prev, { file, department: dept }]);
          } else if (note) {
            await db.notes.put(note);
            saved += 1;
            batchSavedNotes.push(note);
            addMessage(
              `${file.name}: kaydedildi${note.isEligible ? '' : ' (vaka üretimi için içerik kısa)'}.`,
            );
          } else {
            addMessage(`${file.name}: metin bulunamadı.`);
          }
        } catch (error) {
          addMessage(
            controller.signal.aborted
              ? `${file.name}: okuma durduruldu.`
              : `${file.name}: ${errorText(error)}`,
          );
        }
      }
      if (saved > 0) {
        await onImported(saved);
        setSavedNotesForPreview(batchSavedNotes);
      }
    } finally {
      abortRef.current = null;
      setBusyFile(null);
      setProgress(null);
    }
  };

  const handlePick = async (): Promise<void> => {
    const dept = department.trim();
    if (!dept) return;
    const files = (await platformBridge.pickDocumentFiles?.()) ?? [];
    if (files.length === 0) return;
    setSavedNotesForPreview(null);
    await processFiles(files.map((file) => ({ file, department: dept })), pdfMode);
  };

  const closeDraft = (): void => {
    setDrafts((prev) => prev.slice(1));
    setConfirmDiscard(false);
    setSaveError(null);
  };

  const saveDraft = async (): Promise<void> => {
    if (!draft) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const newNote = createDocumentNote(draft.fileName, draft.department, draft.markdown);
      await db.notes.put(newNote);
      await onImported(1);
      setSavedNotesForPreview([newNote]);
      addMessage(`${draft.fileName}: not havuza kaydedildi.`);
      closeDraft();
    } catch (error) {
      setSaveError(`Kaydedilemedi: ${errorText(error)}`);
    } finally {
      setIsSaving(false);
    }
  };

  const percent = progress
    ? Math.round((progress.processedPages / Math.max(1, progress.totalPages)) * 100)
    : 0;

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
      <div className="flex items-center gap-2.5 text-slate-100">
        <FileUp className="h-5 w-5 shrink-0 text-emerald-400" />
        <h2 className="text-base font-semibold">Ders Notu / Slayt Yükle (PDF, PowerPoint, Word, Metin)</h2>
      </div>

      <label htmlFor="doc-department" className="mt-4 block text-xs text-slate-400">
        Ders / Branş Adı
      </label>
      <input
        id="doc-department"
        value={department}
        onChange={(e) => setDepartment(e.target.value)}
        placeholder="ör. Kardiyoloji"
        className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
      />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {suggestions.map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => setDepartment(name)}
            aria-pressed={department === name}
            className={`rounded-lg border px-2.5 py-1 text-xs ${
              department === name
                ? 'border-emerald-600 bg-emerald-950/60 text-emerald-200'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-slate-100'
            }`}
          >
            {name}
          </button>
        ))}
      </div>

      <fieldset className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <legend className="mb-1.5 text-xs text-slate-400">PDF Okuma Modu</legend>
        {PDF_MODES.map((mode) => (
          <label
            key={mode.value}
            className={`flex cursor-pointer gap-2.5 rounded-xl border p-3 ${
              pdfMode === mode.value ? 'border-sky-600 bg-sky-950/30' : 'border-slate-800 bg-slate-950/60'
            }`}
          >
            <input
              type="radio"
              name="pdf-mode"
              checked={pdfMode === mode.value}
              onChange={() => setPdfMode(mode.value)}
              className="mt-0.5 accent-sky-500"
            />
            <span>
              <span className="block text-sm font-medium text-slate-100">{mode.label}</span>
              <span className="text-xs text-slate-400">{mode.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <p className="mt-3 text-xs text-slate-400">
        Samsung Notes / Goodnotes kullananlar notu PDF olarak dışa aktarıp &ldquo;El Yazısı &amp; Çarpı Algıla&rdquo; moduyla yükleyebilir.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handlePick()}
          disabled={busyFile !== null || !department.trim()}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:opacity-50"
        >
          {busyFile ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
          Dosya Seç
        </button>
        {!department.trim() && <span className="text-xs text-amber-300">Önce ders adını yaz.</span>}
        {busyFile && (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="rounded-xl border border-rose-700 bg-rose-950/60 px-4 py-2.5 text-sm text-rose-200"
          >
            Durdur
          </button>
        )}
      </div>

      {busyFile && (
        <div className="mt-3 text-xs text-sky-200" role="status">
          <p className="break-all">
            {progress
              ? `Paket ${Math.min(progress.currentBatch + 1, progress.totalBatches)}/${progress.totalBatches} — ${progress.processedPages}/${progress.totalPages} sayfa okundu (${busyFile})`
              : `Okunuyor: ${busyFile}`}
          </p>
          {progress && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
              <div className="h-full bg-sky-500 transition-all" style={{ width: `${percent}%` }} />
            </div>
          )}
        </div>
      )}

      {ocrPending.map((item) => (
        <div
          key={`${item.department}/${item.file.name}`}
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-800/60 bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-200"
        >
          <span className="break-all">{item.file.name}: PDF’ten yeterli metin çıkmadı.</span>
          <button
            type="button"
            disabled={busyFile !== null}
            onClick={() => void processFiles([item], 'visual')}
            className="rounded-lg bg-sky-600 px-3 py-1.5 font-medium text-white disabled:opacity-50"
          >
            Görsel AI ile Oku
          </button>
        </div>
      ))}

      {messages.length > 0 && (
        <ul className="mt-3 space-y-1 break-all text-xs text-slate-300" role="status">
          {messages.map((text, i) => (
            <li key={i}>{text}</li>
          ))}
        </ul>
      )}

      {savedNotesForPreview && savedNotesForPreview.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-800/60 bg-emerald-950/40 p-3.5 text-xs text-emerald-200">
          <span>Uygulama hafızasına <strong>{savedNotesForPreview[0]?.department}</strong> dersine kaydedildi ({savedNotesForPreview.length} dosya).</span>
          <button
            type="button"
            onClick={() => setShowPreview(true)}
            className="rounded-lg bg-emerald-600 px-3.5 py-1.5 font-medium text-white transition hover:bg-emerald-500"
          >
            Çıkarılan Metni Gör
          </button>
        </div>
      )}

      {showPreview && savedNotesForPreview && (
        <NotePreviewModal
          notes={savedNotesForPreview}
          noticeText={`Uygulama hafızasına "${savedNotesForPreview[0]?.department}" dersine başarıyla kaydedildi.`}
          onClose={() => setShowPreview(false)}
        />
      )}

      {draft && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Önizle ve düzenle"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-3"
          style={{
            paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
            paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
          }}
        >
          <div className="flex h-full max-h-[44rem] w-full max-w-3xl flex-col rounded-2xl border border-slate-700 bg-slate-900 p-4">
            <h3 className="break-all text-base font-semibold text-slate-100">Önizle &amp; Düzenle: {draft.fileName}</h3>
            <p className="mt-1 text-xs text-slate-400">
              {draft.department}
              {drafts.length > 1 && `, sırada ${drafts.length - 1} not daha`}. Özellikle dozları, sayıları ve atlanması gereken yerleri kontrol et.
            </p>
            {draft.warning && <p className="mt-2 text-xs text-amber-300">{draft.warning}</p>}
            <textarea
              value={draft.markdown}
              onChange={(e) =>
                setDrafts((prev) =>
                  prev.map((d, i) => (i === 0 ? { ...d, markdown: e.target.value } : d)),
                )
              }
              aria-label="Çıkarılan not"
              className="mt-3 min-h-0 flex-1 resize-none rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm leading-relaxed text-slate-100 focus:border-sky-500 focus:outline-none"
            />
            {saveError && <p className="mt-2 text-xs text-rose-300">{saveError}</p>}
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => (confirmDiscard ? closeDraft() : setConfirmDiscard(true))}
                onBlur={() => setConfirmDiscard(false)}
                className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-300"
              >
                {confirmDiscard ? 'Emin misin? Taslak silinecek' : 'Vazgeç'}
              </button>
              <button
                type="button"
                onClick={() => void saveDraft()}
                disabled={isSaving || !draft.markdown.trim()}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                Notu Havuza Kaydet
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export function SettingsView({
  settings,
  notes,
  poolCount,
  onPoolCountChange,
  onSettingsChange,
  onNotesChange,
  onTestNotification,
  onGoHome,
  onOpenOnboarding,
}: SettingsViewProps) {
  const isDesktop = Boolean(platformBridge.isDesktop);
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(max-width: 767px)').matches;
  });
  const isIOSWeb = Boolean(platformBridge.isIOSWeb);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(max-width: 767px)');
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, []);

  const [apiKeyInput, setApiKeyInput] = useState(settings.geminiApiKey);
  const [showKey, setShowKey] = useState(false);
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [isTestingKey, setIsTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<ApiKeyTestResult | null>(null);
  const [keySavedNotice, setKeySavedNotice] = useState(false);

  const [isImporting, setIsImporting] = useState(false);
  const [mobileTab, setMobileTab] = useState<'slaytlar' | 'brans_havuz' | 'sistem'>('slaytlar');

  const handleTabChange = (tab: 'slaytlar' | 'brans_havuz' | 'sistem') => {
    setMobileTab(tab);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' });
      const mainEl = document.querySelector('main');
      if (mainEl) mainEl.scrollTop = 0;
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
  };
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateCheckResult, setUpdateCheckResult] = useState<string | null>(null);

  const handleCheckForUpdates = async () => {
    setIsCheckingUpdate(true);
    setUpdateCheckResult(null);
    try {
      const res = await fetch('https://api.github.com/repos/aliyagiz181-a11y/KlinikSim/releases/latest', {
        cache: 'no-store',
      });
      if (!res.ok) {
        setUpdateCheckResult('Güncelleme kontrolü başarısız oldu (GitHub API yanıt vermedi).');
        return;
      }
      const release = (await res.json()) as { tag_name: string; html_url: string; assets?: { name: string; browser_download_url: string }[] };
      if (!release || !release.tag_name) {
        setUpdateCheckResult('Sürüm bilgisi alınamadı.');
        return;
      }

      const remoteTag = release.tag_name;
      const [rMaj, rMin, rPat] = remoteTag.replace(/^v/i, '').trim().split('.').map((p) => parseInt(p, 10) || 0);
      const [cMaj, cMin, cPat] = __APP_VERSION__.replace(/^v/i, '').trim().split('.').map((p) => parseInt(p, 10) || 0);

      const isNewer = rMaj > cMaj || (rMaj === cMaj && rMin > cMin) || (rMaj === cMaj && rMin === cMin && rPat > cPat);

      if (isNewer) {
        let dlUrl = release.html_url;
        const isAndroid = Boolean(platformBridge.isNativeMobile || (typeof window !== 'undefined' && /android/i.test(navigator.userAgent)));
        if (isAndroid) {
          const apk = release.assets?.find((a) => a.name.toLowerCase().endsWith('.apk'));
          if (apk) dlUrl = apk.browser_download_url;
        }
        setUpdateCheckResult(`Yeni sürüm mevcut (${remoteTag})! İndirmek için tıklayın: ${dlUrl}`);
      } else {
        setUpdateCheckResult(`En güncel sürümü kullanıyorsunuz (v${__APP_VERSION__}).`);
      }
    } catch (_e) {
      setUpdateCheckResult('Ağ hatası: Güncelleme kontrol edilemedi.');
    } finally {
      setIsCheckingUpdate(false);
    }
  };
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [confirmClearNotes, setConfirmClearNotes] = useState(false);
  const [folderProgress, setFolderProgress] = useState<string | null>(null);
  const [folderSavedNotes, setFolderSavedNotes] = useState<ParsedNote[] | null>(null);
  const [showFolderPreview, setShowFolderPreview] = useState(false);

  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);

  const handleDownloadBackup = async () => {
    setIsBackingUp(true);
    setBackupNotice(null);
    try {
      const res = await exportDatabaseToJson();
      if (res.success && res.message) {
        setBackupNotice(res.message);
        alert(res.message);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : '';
      if (msg && !msg.includes('iptal') && !msg.includes('cancelled')) {
        setBackupNotice(`Yedek alınırken hata oluştu: ${msg}`);
      }
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleRestoreBackup = async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (!window.confirm('Mevcut verileriniz yedek dosyasındaki verilerle değiştirilecek. Onaylıyor musunuz?')) return;
      setIsRestoring(true);
      setBackupNotice(null);
      try {
        const res = await importDatabaseFromJson(file);
        setBackupNotice(`Geri yükleme başarılı! ${res.notesCount} not, ${res.casesCount} vaka yüklendi.`);
        await onNotesChange();
        window.location.reload();
      } catch (error) {
        setBackupNotice(`Geri yükleme hatası: ${error instanceof Error ? error.message : 'Bilinmeyen hata'}`);
      } finally {
        setIsRestoring(false);
      }
    };
    input.click();
  };

  const [isFillingPool, setIsFillingPool] = useState(false);
  const [poolProgress, setPoolProgress] = useState<PoolFillProgress | null>(null);
  const [poolNotice, setPoolNotice] = useState<string | null>(null);
  const poolAbortRef = useRef<AbortController | null>(null);

  const [notifPermission, setNotifPermission] = useState<NotificationPermissionState>(() =>
    platformBridge.getNotificationPermission(),
  );
  const [notifNotice, setNotifNotice] = useState<string | null>(null);

  const [autoLaunch, setAutoLaunch] = useState(false);
  const [isUpdatingAutoLaunch, setIsUpdatingAutoLaunch] = useState(false);

  useEffect(() => {
    if (!isDesktop || !platformBridge.getAutoLaunch) return;
    let active = true;
    void platformBridge.getAutoLaunch().then((enabled) => {
      if (active) setAutoLaunch(enabled);
    });
    return () => {
      active = false;
    };
  }, [isDesktop]);

  useEffect(() => {
    let active = true;
    void platformBridge.refreshNotificationPermission?.().then((state) => {
      if (active) setNotifPermission(state);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleDocumentsImported = async (count: number): Promise<void> => {
    if (!settings.notesDirectory) {
      onSettingsChange(await saveSettings({ notesDirectory: `${count} ders notu yüklendi` }));
    }
    await onNotesChange();
  };

  const eligibleCount = useMemo(
    () =>
      notes.filter(
        (n) => n.isEligible && settings.departmentModes[n.department] !== 'exclude',
      ).length,
    [notes, settings.departmentModes],
  );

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

  const upcomingSchedule = useMemo(() => {
    const now = Date.now();
    return settings.scheduledTimestamps.filter((ts) => ts > now).sort((a, b) => a - b);
  }, [settings.scheduledTimestamps]);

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

  const handleSaveApiKeyWrapper = async (): Promise<void> => {
    await handleSaveApiKey();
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
    setFolderProgress(null);
    setConfirmClearNotes(false);
    setFolderSavedNotes(null);
    try {
      const pickedFiles = await platformBridge.pickMarkdownFolder();
      if (pickedFiles.length === 0) {
        setImportNotice('Klasör seçimi iptal edildi veya desteklenen dosya bulunamadı.');
        return;
      }

      const total = pickedFiles.length;
      const parsed: ParsedNote[] = [];

      for (let i = 0; i < total; i += 1) {
        const item = pickedFiles[i];
        if (!item) continue;
        setFolderProgress(`Klasör taranıyor: ${i + 1} / ${total} dosya (${item.fileName})...`);

        try {
          if (item.isBinary && item.data) {
            const file = new File([new Uint8Array(item.data)], item.fileName, { lastModified: item.updatedAt ?? Date.now() });
            const { note, needsVisualOcr } = await parseDocumentFile(file, item.department);
            if (note && !needsVisualOcr) {
              parsed.push(note);
            }
          } else if (item.content !== undefined) {
            const lower = item.fileName.toLowerCase();
            if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
              const note = parseNoteFile(item.fileName, item.relativePath, item.content, item.updatedAt);
              if (note) parsed.push(note);
            } else if (lower.endsWith('.txt')) {
              const note = createDocumentNote(item.fileName, item.department, item.content, item.updatedAt);
              if (note) parsed.push(note);
            }
          }
        } catch {
          // ignore parse error
        }
      }

      if (parsed.length > 0) {
        await db.notes.bulkPut(parsed);
        const updatedSettings = await saveSettings({
          notesDirectory: `${parsed.length} ders notu yüklendi`,
        });
        onSettingsChange(updatedSettings);
        await onNotesChange();

        setFolderSavedNotes(parsed);
        setImportNotice(`Uygulama hafızasına ${parsed.length} ders notu kaydedildi.`);
      } else {
        setImportNotice('Seçilen klasörden işlenebilecek geçerli metin çıkmadı.');
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Bilinmeyen hata';
      setImportNotice(`Klasör yüklenirken hata oluştu: ${msg}`);
    } finally {
      setIsImporting(false);
      setFolderProgress(null);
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

  const handleDepartmentModeChange = async (
    department: string,
    mode: DepartmentModePreference,
  ): Promise<void> => {
    const nextModes: Record<string, DepartmentModePreference> = {
      ...settings.departmentModes,
      [department]: mode,
    };
    const updated = await saveSettings({ departmentModes: nextModes });
    onSettingsChange(updated);
  };

  const handleEmergencyRatioChange = async (percent: number): Promise<void> => {
    const updated = await saveSettings({ emergencyRatio: percent / 100 });
    onSettingsChange(updated);
  };

  const handlePoolTargetChange = async (nextTarget: number): Promise<void> => {
    const updated = await saveSettings({ poolTargetSize: nextTarget });
    onSettingsChange(updated);
  };

  const handleFillPool = async (): Promise<void> => {
    if (!isReady || isFillingPool) return;
    setIsFillingPool(true);
    setPoolProgress(null);
    setPoolNotice(null);

    const controller = new AbortController();
    poolAbortRef.current = controller;

    try {
      const missing = Math.max(0, settings.poolTargetSize - poolCount);
      if (missing === 0) {
        setPoolNotice(`Havuz zaten hedef sayıya (${settings.poolTargetSize}) ulaşmış durumda.`);
        return;
      }

      const result = await fillCasePool(
        settings,
        missing,
        (progress) => setPoolProgress(progress),
        controller.signal,
      );
      onPoolCountChange(result.poolCount);

      if (controller.signal.aborted) {
        setPoolNotice(
          `Havuz doldurma iptal edildi. ${result.generated} yeni vaka havuza eklendi (toplam: ${result.poolCount}).`,
        );
      } else if (result.failed > 0) {
        setPoolNotice(
          `${result.generated} vaka üretildi, ${result.failed} vaka hata nedeniyle atlandı. ${result.errors[0] ?? ''}`,
        );
      } else {
        setPoolNotice(
          `${result.generated} yeni vaka havuza eklendi. Toplam hazır vaka: ${result.poolCount}.`,
        );
      }
    } finally {
      poolAbortRef.current = null;
      setIsFillingPool(false);
      setPoolProgress(null);
    }
  };

  const handleCancelPoolFill = (): void => {
    poolAbortRef.current?.abort();
  };

  const handleClearPool = async (): Promise<void> => {
    const removed = await clearCasePool();
    onPoolCountChange(0);
    setPoolNotice(
      removed > 0
        ? `Havuzdaki ${removed} hazır vaka temizlendi (geçmiş oturumlar korundu).`
        : 'Havuz zaten boş.',
    );
  };

  const handleToggleNotifications = async (enabled: boolean): Promise<void> => {
    setNotifNotice(null);
    let nextSchedule = settings.scheduledTimestamps;
    if (enabled) {
      const now = Date.now();
      const hasFuture = nextSchedule.some((ts) => ts > now);
      if (!hasFuture) {
        nextSchedule = generateRandomSchedule(
          settings.activeHoursStart,
          settings.activeHoursEnd,
          settings.dailyCaseTarget,
          now,
        );
      }
    }
    const updated = await saveSettings({
      notificationsEnabled: enabled,
      scheduledTimestamps: nextSchedule,
    });
    onSettingsChange(updated);
  };

  const handleToggleAutoLaunch = async (enabled: boolean): Promise<void> => {
    if (!platformBridge.setAutoLaunch || isUpdatingAutoLaunch) return;
    setIsUpdatingAutoLaunch(true);
    try {
      await platformBridge.setAutoLaunch(enabled);
      setAutoLaunch(enabled);
    } finally {
      setIsUpdatingAutoLaunch(false);
    }
  };

  const handleRequestPermission = async (): Promise<void> => {
    const result = await platformBridge.requestNotificationPermission();
    setNotifPermission(result);
    if (result === 'granted') {
      setNotifNotice(`${isMobile ? 'Android' : 'Tarayıcı'} bildirim izni onaylandı.`);
    } else if (result === 'denied') {
      setNotifNotice(
        isMobile
          ? 'Bildirim engellendi. Android Ayarlar > Uygulamalar bölümünden bildirimlere izin ver.'
          : 'Tarayıcı bildirimi engellendi. Sekme açıkken uygulama içi bildirim bannerı yine de çalışacaktır.',
      );
    }
  };

  const handleScheduleParamsChange = async (patch: {
    activeHoursStart?: string;
    activeHoursEnd?: string;
    dailyCaseTarget?: number;
  }): Promise<void> => {
    const nextStart = patch.activeHoursStart ?? settings.activeHoursStart;
    const nextEnd = patch.activeHoursEnd ?? settings.activeHoursEnd;
    const nextTarget = patch.dailyCaseTarget ?? settings.dailyCaseTarget;

    const nextSchedule = settings.notificationsEnabled
      ? generateRandomSchedule(nextStart, nextEnd, nextTarget)
      : settings.scheduledTimestamps;

    const updated = await saveSettings({
      ...patch,
      scheduledTimestamps: nextSchedule,
    });
    onSettingsChange(updated);
  };

  const handleRegenerateSchedule = async (): Promise<void> => {
    const nextSchedule = generateRandomSchedule(
      settings.activeHoursStart,
      settings.activeHoursEnd,
      settings.dailyCaseTarget,
    );
    const updated = await saveSettings({ scheduledTimestamps: nextSchedule });
    onSettingsChange(updated);
    setNotifNotice(`${nextSchedule.length} rastgele bildirim zamanı yeniden planlandı.`);
  };

  const handleSendTestNotification = async (): Promise<void> => {
    if (isMobile) {
      const state = await platformBridge.requestNotificationPermission();
      setNotifPermission(state);
      if (state !== 'granted') {
        setNotifNotice('Test için önce Android bildirim izni ver.');
        return;
      }
    }
    platformBridge.sendNotification(
      'Yeni Hasta Geldi! (Test)',
      'Bildirim sistemi sorunsuz çalışıyor. Tıklayarak vakayı başlatabilirsin.',
    );
    onTestNotification?.();
    setNotifNotice('Test bildirimi gönderildi.');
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
  const permBadge = PERMISSION_LABELS[notifPermission];

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      {/* Mobil Segmented Pill Bar */}
      <div className="sticky top-0 z-20 flex gap-1 rounded-2xl bg-slate-900/90 p-1.5 backdrop-blur-md border border-slate-800 md:hidden shadow-lg">
        <button
          type="button"
          onClick={() => handleTabChange('slaytlar')}
          className={`flex-1 rounded-xl py-2 text-xs font-semibold transition ${
            mobileTab === 'slaytlar' ? 'bg-sky-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Slaytlar
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('brans_havuz')}
          className={`flex-1 rounded-xl py-2 text-xs font-semibold transition ${
            mobileTab === 'brans_havuz' ? 'bg-sky-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Branş & Havuz
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('sistem')}
          className={`flex-1 rounded-xl py-2 text-xs font-semibold transition ${
            mobileTab === 'sistem' ? 'bg-sky-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Sistem
        </button>
      </div>
      <div className="hidden md:flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-100">Ayarlar</h1>
          <p className="mt-1 text-sm text-slate-400">
            API anahtarını, ders notu klasörünü, vaka havuzunu ve bildirimleri yapılandır.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onOpenOnboarding && (
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
            >
              Kurulum Rehberini Aç
            </button>
          )}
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
      </div>

      {/* 1. Gemini API Anahtarı */}
      {(!isMobile || mobileTab === 'sistem') && (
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
              onClick={() => void handleSaveApiKeyWrapper()}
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
      )}

      {(!isMobile || mobileTab === 'slaytlar') && (
        <>
          <DocumentImportCard
            settings={settings}
            departments={departmentStats.map(([dept]) => dept)}
            onImported={handleDocumentsImported}
          />

          <LoadedSlidesCard notes={notes} onNotesChange={onNotesChange} />

          <OsceAndPriorityCard settings={settings} onSettingsChange={onSettingsChange} />

          {/* 2. Klasör İçe Aktar (Sadece masaüstünde, iOS ve Android'de gizli) */}
          {!isIOSWeb && !isMobile && (
            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-slate-100">
                  <FolderOpen className="h-5 w-5 text-emerald-400" />
                  <h2 className="text-base font-semibold">Klasör İçe Aktar</h2>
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
                    Klasör Seç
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
                İçinde ders klasörleri olan bir klasörü seç; tüm PDF, PowerPoint, Word ve metin dosyalarını alt klasör adlarıyla otomatik ekler (hızlı metin okuma). Üzerinde el yazısı/çarpı olan PDF&apos;ler için yukarıdaki Görsel AI seçeneğini kullan.
              </p>

              {folderProgress && (
                <div className="mt-3 text-xs text-sky-200" role="status">
                  {folderProgress}
                </div>
              )}

              {importNotice && (
                <div className="mt-3 rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-200">
                  {importNotice}
                </div>
              )}

              {folderSavedNotes && folderSavedNotes.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-800/60 bg-emerald-950/40 p-3.5 text-xs text-emerald-200">
                  <span>Uygulama hafızasına kaydedildi ({folderSavedNotes.length} dosya).</span>
                  <button
                    type="button"
                    onClick={() => setShowFolderPreview(true)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white transition hover:bg-emerald-500"
                  >
                    Çıkarılan Metni Gör
                  </button>
                </div>
              )}

              {showFolderPreview && folderSavedNotes && (
                <NotePreviewModal
                  notes={folderSavedNotes}
                  noticeText="Uygulama hafızasına ders notları başarıyla kaydedildi."
                  onClose={() => setShowFolderPreview(false)}
                />
              )}

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                  <p className="text-xs text-slate-400">Toplam Not</p>
                  <p className="mt-1 text-2xl font-semibold text-slate-100">{notes.length}</p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                  <p className="text-xs text-slate-400">Aktif Uygun Not</p>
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
                    Branş Dağılımı &amp; Vaka Modu Tercihi
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {departmentStats.map(([dept, stat]) => {
                      const currentMode: DepartmentModePreference =
                        settings.departmentModes[dept] ?? 'auto';
                      const isExcluded = currentMode === 'exclude';
                      return (
                        <div
                          key={dept}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                            isExcluded
                              ? 'border-slate-800/70 bg-slate-950/40 text-slate-500'
                              : 'border-slate-700/80 bg-slate-800/60 text-slate-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <span className={`block truncate font-medium ${isExcluded ? 'line-through' : ''}`}>
                              {dept}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              {stat.eligible}/{stat.total} uygun not
                            </span>
                          </div>
                          <select
                            aria-label={`${dept} vaka modu`}
                            value={currentMode}
                            onChange={(e) =>
                              void handleDepartmentModeChange(
                                dept,
                                e.target.value as DepartmentModePreference,
                              )
                            }
                            className="shrink-0 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-medium text-slate-200 focus:border-sky-500 focus:outline-none"
                          >
                            {MODE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* Veri Yedekleme & Geri Yükleme */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
        <div className="flex items-center gap-2.5 text-slate-100">
          <Database className="h-5 w-5 text-emerald-400" />
          <h2 className="text-base font-semibold">Veri Yedekleme &amp; Geri Yükleme (.json)</h2>
        </div>
        <p className="mt-1.5 text-sm text-slate-400">
          Cihaz değiştirirken veya iPhone tarayıcı temizliğine karşı notlarını sakla. Tüm ders notları, istatistikler ve ayarlar JSON formatında yedeklenir.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleDownloadBackup()}
            disabled={isBackingUp}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-800 border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-100 hover:bg-slate-700 transition disabled:opacity-50"
          >
            <ArrowDown className="h-4 w-4 text-emerald-400" />
            {isBackingUp ? 'Yedek İndiriliyor...' : 'Yedek İndir (.json)'}
          </button>

          <button
            type="button"
            onClick={() => void handleRestoreBackup()}
            disabled={isRestoring}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-800 border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-100 hover:bg-slate-700 transition disabled:opacity-50"
          >
            <ArrowUp className="h-4 w-4 text-sky-400" />
            {isRestoring ? 'Yükleniyor...' : 'Yedekten Geri Yükle'}
          </button>
        </div>

        {backupNotice && (
          <div className="mt-3 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-slate-200">
            {backupNotice}
          </div>
        )}
      </section>

      {/* 3. Vaka Havuzu */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-slate-100">
            <Database className="h-5 w-5 text-sky-400" />
            <h2 className="text-base font-semibold">Vaka Havuzu (Anında Başlatma)</h2>
          </div>
          <span className="rounded-lg border border-sky-800/60 bg-sky-950/50 px-2.5 py-1 text-xs font-semibold text-sky-300">
            Hazır: {poolCount} / {settings.poolTargetSize}
          </span>
        </div>

        <p className="mt-1.5 text-sm text-slate-400">
          Önceden üretilen vakalar yerel havuzda bekler; bildirim geldiğinde veya ana ekrandan tek tıkla beklemeden açılır.
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-1 items-center gap-3 min-w-[220px]">
            <label htmlFor="pool-target-slider" className="text-xs font-medium text-slate-300 whitespace-nowrap">
              Hedef Havuz: <strong className="text-sky-300">{settings.poolTargetSize}</strong>
            </label>
            <input
              id="pool-target-slider"
              type="range"
              min={1}
              max={10}
              step={1}
              value={settings.poolTargetSize}
              disabled={isFillingPool}
              onChange={(e) => void handlePoolTargetChange(Number(e.target.value))}
              className="h-2 flex-1 cursor-pointer appearance-none rounded-lg bg-slate-800 accent-sky-500 disabled:opacity-50"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isFillingPool ? (
              <button
                type="button"
                onClick={handleCancelPoolFill}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-700 bg-rose-950/60 px-4 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-900/60"
              >
                <X className="h-3.5 w-3.5" />
                Durdur
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleFillPool()}
                disabled={!isReady}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Havuzu Doldur
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleClearPool()}
              disabled={isFillingPool || poolCount === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-rose-700 hover:text-rose-300 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Havuzu Temizle
            </button>
          </div>
        </div>

        {isFillingPool && poolProgress && (
          <div className="mt-4 rounded-xl border border-sky-800/60 bg-sky-950/30 p-3.5 text-xs text-sky-200">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-medium">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                {poolProgress.currentNoteTitle
                  ? `Üretiliyor: ${poolProgress.currentNoteTitle}`
                  : 'Havuz dolduruluyor...'}
              </span>
              <span className="font-mono text-sky-300">
                {poolProgress.completed}/{poolProgress.total}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-sky-500 transition-all"
                style={{
                  width: `${Math.round(
                    (poolProgress.completed / Math.max(1, poolProgress.total)) * 100,
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {poolNotice && (
          <div className="mt-3 rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-xs text-slate-200">
            {poolNotice}
          </div>
        )}
      </section>

      {/* 4. Rastgele Vaka Bildirimleri */}
      {!isIOSWeb && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-slate-100">
              {settings.notificationsEnabled ? (
                <Bell className="h-5 w-5 text-emerald-400" />
              ) : (
                <BellOff className="h-5 w-5 text-slate-400" />
              )}
              <h2 className="text-base font-semibold">Rastgele Vaka Bildirimleri</h2>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.notificationsEnabled}
              onClick={() => void handleToggleNotifications(!settings.notificationsEnabled)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${
                settings.notificationsEnabled ? 'bg-emerald-600' : 'bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                  settings.notificationsEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <p className="mt-1.5 text-sm text-slate-400">
            Belirlediğin aktif saat aralığında, birbirine en az 60 dakika mesafeyle rastgele &ldquo;Yeni Hasta Geldi!&rdquo; bildirimleri planlanır.
          </p>

          {/* Platform İzin / Masaüstü Bildirim Durumu */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
            {isDesktop ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Monitor className="h-4 w-4 text-emerald-400" />
                <span className="rounded-md border border-emerald-800/60 bg-emerald-950/50 px-2.5 py-0.5 font-medium text-emerald-300">
                  Windows masaüstü bildirimleri ve sistem tepsisi aktif
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-400">{isMobile ? 'Android Bildirim İzni:' : 'Tarayıcı İzni:'}</span>
                <span className={`rounded-md border px-2 py-0.5 font-medium ${permBadge.classes}`}>
                  {permBadge.text}
                </span>
              </div>
            )}

            <div className="flex items-center gap-2">
              {!isDesktop && notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={() => void handleRequestPermission()}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-sky-500"
                >
                  İzin İste
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSendTestNotification()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
              >
                <Send className="h-3.5 w-3.5" />
                Test Bildirimi Gönder
              </button>
            </div>
          </div>

          {/* Yalnızca Masaüstünde: Windows Açılışında Başlat */}
          {isDesktop && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-3">
              <div>
                <p className="text-sm font-medium text-slate-100">Windows Açılışında Başlat</p>
                <p className="text-xs text-slate-400">
                  Bilgisayar açıldığında uygulama arka planda otomatik başlar ve planlı bildirimleri takip eder.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoLaunch}
                disabled={isUpdatingAutoLaunch}
                onClick={() => void handleToggleAutoLaunch(!autoLaunch)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50 ${
                  autoLaunch ? 'bg-sky-600' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                    autoLaunch ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}

          {/* Saat Aralığı & Günlük Hedef */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <label htmlFor="active-start" className="block text-xs text-slate-400">
                Aktif Başlangıç
              </label>
              <input
                id="active-start"
                type="time"
                value={settings.activeHoursStart}
                onChange={(e) =>
                  void handleScheduleParamsChange({ activeHoursStart: e.target.value })
                }
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <label htmlFor="active-end" className="block text-xs text-slate-400">
                Aktif Bitiş
              </label>
              <input
                id="active-end"
                type="time"
                value={settings.activeHoursEnd}
                onChange={(e) =>
                  void handleScheduleParamsChange({ activeHoursEnd: e.target.value })
                }
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <label htmlFor="daily-target" className="block text-xs text-slate-400">
                Günlük Hedef Vaka (1–5)
              </label>
              <select
                id="daily-target"
                value={settings.dailyCaseTarget}
                onChange={(e) =>
                  void handleScheduleParamsChange({ dailyCaseTarget: Number(e.target.value) })
                }
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    Günde {n} vaka
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Planlı Bildirim Listesi */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-slate-400">Sıradaki Bildirimler:</span>
              {upcomingSchedule.length > 0 ? (
                upcomingSchedule.map((ts) => (
                  <span
                    key={ts}
                    className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs font-mono text-sky-300"
                  >
                    {formatScheduleTime(ts)}
                  </span>
                ))
              ) : (
                <span className="text-xs text-slate-500">
                  {settings.notificationsEnabled
                    ? 'Henüz planlı zaman yok.'
                    : 'Bildirimler kapalı.'}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleRegenerateSchedule()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Planı Yenile
            </button>
          </div>

          {notifNotice && (
            <div className="mt-3 rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2 text-xs text-slate-200">
              {notifNotice}
            </div>
          )}
        </section>
      )}

      {/* 5. Acil Gizli Vaka Oranı */}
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

      {/* 6. Model Zincirleri */}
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

      {/* 7. Uygulama Sürümü ve Sistem */}
      <section className={`rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6 ${isMobile && mobileTab !== 'sistem' ? 'hidden md:block' : 'block'}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-slate-100">
            <Monitor className="h-5 w-5 text-sky-400" />
            <h2 className="text-base font-semibold">Uygulama Sürümü ve Sistem</h2>
          </div>
          <span className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1 font-mono text-xs font-semibold text-sky-300">
            v{__APP_VERSION__}
          </span>
        </div>

        <p className="mt-1.5 text-sm text-slate-400">
          Klinik Vaka Simülatörü sürüm kontrolü ve sistem durumu.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleCheckForUpdates()}
            disabled={isCheckingUpdate}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-sky-500 disabled:opacity-50"
          >
            {isCheckingUpdate ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            {isCheckingUpdate ? 'Kontrol Ediliyor...' : 'Güncellemeleri Kontrol Et'}
          </button>
        </div>

        {updateCheckResult && (
          <div className="mt-3 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-slate-200 break-all">
            {updateCheckResult.includes('http') ? (
              <span>
                {updateCheckResult.split('http')[0]}
                <a
                  href={'http' + updateCheckResult.split('http')[1]}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-400 underline hover:text-sky-300 font-medium"
                >
                  {'http' + updateCheckResult.split('http')[1]}
                </a>
              </span>
            ) : (
              updateCheckResult
            )}
          </div>
        )}
      </section>
    </div>
  );
}
