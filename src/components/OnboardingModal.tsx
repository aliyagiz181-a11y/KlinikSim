// src/components/OnboardingModal.tsx
import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { platformBridge } from '../platform';

export interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onGoToSettings: () => void;
}

export function OnboardingModal({ isOpen, onClose, onGoToSettings }: OnboardingModalProps) {
  const [step, setStep] = useState<number>(1);
  if (!isOpen) return null;

  const isIOSWeb = Boolean(platformBridge.isIOSWeb);
  const isStandalonePWA = Boolean(platformBridge.isStandalonePWA);
  const isNativeMobile = Boolean(platformBridge.isNativeMobile);

  const totalSteps = 5;

  const handleNext = () => {
    if (step < totalSteps) setStep(step + 1);
  };

  const handlePrev = () => {
    if (step > 1) setStep(step - 1);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm max-md:items-end max-md:p-0">
      <div className="relative w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl sm:p-8 text-slate-100 max-h-[90vh] flex flex-col max-md:rounded-t-3xl max-md:rounded-b-none max-md:max-h-[90dvh] max-md:p-5 max-md:border-x-0 max-md:border-b-0 max-md:pb-safe">
        {/* Mobile Handle Bar */}
        <div className="mx-auto mb-2 h-1.5 w-12 rounded-full bg-slate-700 md:hidden shrink-0" />
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-600/20 text-sky-400">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold">İlk Açılış Rehberi</h2>
              <p className="text-xs text-slate-400">Adım {step} / {totalSteps}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Progress Bar */}
        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full bg-sky-500 transition-all duration-300"
            style={{ width: `${(step / totalSteps) * 100}%` }}
          />
        </div>

        {/* Content */}
        <div className="my-6 flex-1 overflow-y-auto pr-1 space-y-4">
          {step === 1 && (
            <div className="space-y-4">
              <h3 className="text-base font-medium text-slate-100">Adım 1 — Cihazına Özel Başlangıç</h3>
              {isIOSWeb && !isStandalonePWA && (
                <div className="rounded-xl border border-amber-500/50 bg-amber-950/40 p-4 text-amber-200">
                  <p className="font-semibold text-amber-300 flex items-center gap-2">
                    <span>⚠️</span> Önce Ana Ekrana Ekle!
                  </p>
                  <p className="mt-2 text-xs leading-relaxed">
                    iPhone veya iPad kullanıyorsun. Safari altındaki <strong>Paylaş</strong> simgesine dokunup <strong>Ana Ekrana Ekle</strong> seçeneğini seç. Kurulumu tamamladıktan sonra uygulamayı ana ekrandaki atom ikonundan aç. Aksi halde verilerin Safari belleğinde kalabilir ve 7 gün boyunca girilmezse silinebilir.
                  </p>
                </div>
              )}

              {isIOSWeb && isStandalonePWA && (
                <div className="rounded-xl border border-emerald-500/50 bg-emerald-950/40 p-4 text-emerald-200 flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400 mt-0.5" />
                  <p className="text-xs leading-relaxed">
                    Harika! Uygulamayı Ana Ekrandan açtın, verilerin cihazında güvenle saklanır.
                  </p>
                </div>
              )}

              {isNativeMobile && (
                <div className="rounded-xl border border-sky-500/50 bg-sky-950/40 p-4 text-sky-200 flex items-start gap-3">
                  <Smartphone className="h-5 w-5 shrink-0 text-sky-400 mt-0.5" />
                  <p className="text-xs leading-relaxed">
                    Android uygulaması hazır; ders notların ve API anahtarın telefonunda tamamen güvenle saklanır.
                  </p>
                </div>
              )}

              {!isIOSWeb && !isNativeMobile && (
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-slate-300 flex items-start gap-3">
                  <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400 mt-0.5" />
                  <p className="text-xs leading-relaxed">
                    Klinik Vaka Simülatörü, tüm verileri ve notları doğrudan senin tarayıcında (IndexedDB) saklar. Sunucuya hiçbir kişisel verin gitmez.
                  </p>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h3 className="text-base font-medium text-slate-100">Adım 2 — Ücretsiz Gemini API Anahtarı Al</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Yapay zeka vaka üretimi ve simülasyonu için Google Gemini API anahtarı gereklidir (Tamamen ücretsizdir).
              </p>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
                <ol className="list-decimal list-inside text-xs space-y-2 text-slate-300">
                  <li>
                    Aşağıdaki bağlantıya tıklayarak Google AI Studio&apos;ya git:{' '}
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-sky-400 hover:underline"
                    >
                      aistudio.google.com/apikey <ExternalLink className="h-3 w-3" />
                    </a>
                  </li>
                  <li>Google hesabınla giriş yap ve <strong>&quot;Create API key&quot;</strong> butonuna bas.</li>
                  <li>Oluşan <code className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-sky-300">AIza...</code> kodunu kopyala.</li>
                  <li>Uygulamada <strong>Ayarlar → API Anahtarı</strong> kutusuna yapıştırıp <strong>Kaydet</strong> butonuna bas.</li>
                </ol>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h3 className="text-base font-medium text-slate-100">Adım 3 — Ders Notu ve Slayt Yükle</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                {isNativeMobile || isIOSWeb
                  ? 'Ayarlar bölümündeki "Ders Notu / Slayt Yükle" alanından ders/branş adı yazıp birden fazla PDF, PowerPoint, Word, metin veya ders dosyasını aynı anda seçebilirsin.'
                  : 'Doğrudan çoklu PDF, PowerPoint, Word, metin dosyası yükleyebilir veya ders klasörlerini toplu içe aktarabilirsin.'}
              </p>
              <div className="rounded-xl border border-sky-800/60 bg-sky-950/30 p-4 text-xs text-sky-200 space-y-2">
                <p className="font-semibold text-sky-300 flex items-center gap-2">
                  <span>💡</span> İpucu: El Yazısı &amp; Çarpı Algılama
                </p>
                <p className="leading-relaxed">
                  Üzerinde el yazısı, fosforlu çizim veya hocanın çarpı (<code className="text-rose-300 font-mono">X</code>) attığı yerler varsa PDF yüklerken <strong>&quot;El Yazısı &amp; Çarpı Algıla (Görsel AI)&quot;</strong> modunu seç. <span className="text-slate-300">(Samsung Notes / Goodnotes kullananlar önce PDF olarak dışa aktarmalıdır).</span>
                </p>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <h3 className="text-base font-medium text-slate-100">Adım 4 — Hız İpucu: Vaka Havuzu</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Her seferinde sıfırdan vaka üretilmesini 10–15 saniye beklemek yerine, önceden birkaç vakayı arka planda hazırlayıp havuza doldurabilirsin.
              </p>
              <div className="rounded-xl border border-sky-800/60 bg-sky-950/30 p-4 text-xs text-sky-200 space-y-2">
                <p className="font-semibold text-sky-300 flex items-center gap-2">
                  <span>⚡</span> Ne Kazandırır?
                </p>
                <p className="leading-relaxed">
                  Havuzda hazır vaka varken yeni vakaya bastığında beklemeden <strong>anında</strong> başlarsın; ders aralarında veya seri tekrar yaparken çok hızlandırır. Ayarlar&apos;daki <strong>Vaka Havuzu</strong> bölümünden (mobilde <strong>Branş &amp; Havuz</strong> sekmesinden) tek tıkla doldurabilirsin.
                </p>
              </div>
              <p className="text-[11px] text-slate-400">
                💡 İlk denemede doğrudan vaka başlatabilirsin; alıştıktan sonra havuzu doldurmak ciddi zaman kazandırır.
              </p>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <h3 className="text-base font-medium text-slate-100">Adım 5 — Rastgele Bildirimler &amp; Hazırsın!</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Notların yüklendikten ve vaka havuzun dolduktan sonra 3 farklı modda (Tanı / Müdahale / Hoca Sözlüsü) kliniğe hazır ol!
              </p>
              {!isIOSWeb && (
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-300 space-y-1">
                  <p className="font-medium text-slate-100">🔔 Rastgele Hasta Bildirimleri</p>
                  <p className="text-slate-400">
                    Ayarlar&apos;dan bildirimleri açarak gün içinde rastgele saatlerde &quot;Yeni Hasta Geldi&quot; uyarısı alabilir, kliniği canlı tutabilirsin.
                  </p>
                </div>
              )}
              <div className="rounded-xl border border-emerald-800/60 bg-emerald-950/30 p-4 text-xs text-emerald-200">
                <p className="font-semibold text-emerald-300">Tebrikler, Hazırsın!</p>
                <p className="mt-1">API anahtarını ekleyip notlarını yüklemek için Ayarlara gidebilirsin.</p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Buttons */}
        <div className="flex items-center justify-between border-t border-slate-800 pt-4">
          <div>
            {step > 1 ? (
              <button
                type="button"
                onClick={handlePrev}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
              >
                <ArrowLeft className="h-4 w-4" /> Geri
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="text-xs text-slate-400 hover:text-slate-200 transition"
              >
                Atla
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < totalSteps ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 transition"
              >
                İleri <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGoToSettings();
                  }}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
                >
                  Ayarlara Git
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition"
                >
                  Rehberi Kapat
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
