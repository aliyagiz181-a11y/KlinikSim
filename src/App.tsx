import { Stethoscope, ShieldCheck, FolderTree } from 'lucide-react';

export default function App() {
  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col items-center justify-center p-6">
      <div className="max-w-xl w-full bg-slate-800 border border-slate-700 rounded-2xl p-8 shadow-2xl text-center space-y-6">
        <div className="flex justify-center">
          <div className="p-4 bg-teal-500/10 border border-teal-500/20 rounded-full text-teal-400">
            <Stethoscope className="w-12 h-12 animate-pulse" />
          </div>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Klinik Vaka Simülatörü — İskelet Hazır
          </h1>
          <p className="text-slate-400 text-sm">
            Faz 1 mimari altyapısı, TypeScript tipleri, Dexie DB köprüsü ve Vite + Tailwind CSS kurulumu başarıyla tamamlandı.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left pt-4 border-t border-slate-700/60">
          <div className="flex items-center space-x-3 p-3 bg-slate-900/50 rounded-xl border border-slate-700/40">
            <ShieldCheck className="w-5 h-5 text-teal-400 shrink-0" />
            <span className="text-xs font-medium text-slate-300">TypeScript & Dexie Hazır</span>
          </div>
          <div className="flex items-center space-x-3 p-3 bg-slate-900/50 rounded-xl border border-slate-700/40">
            <FolderTree className="w-5 h-5 text-teal-400 shrink-0" />
            <span className="text-xs font-medium text-slate-300">Klasör Yapısı Oluşturuldu</span>
          </div>
        </div>
      </div>
    </div>
  );
}
