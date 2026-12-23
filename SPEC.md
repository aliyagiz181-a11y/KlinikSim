# Klinik Vaka Simülatörü — Mimari ve Teknik Şartname (SPEC.md)

## 1. Proje Özeti
Kullanıcının kendi ders notlarından (Faz 1: `.md`, Faz 4: `.pdf/.docx/.txt`) gerçekçi klinik vakalar üreten, yarı-otomatik anamnez ve muayene/tetkik akışı sunan, vaka sonunda kullanıcının klinik muhakemesini kendi ders notuna göre değerlendiren ve günün rastgele saatlerinde vaka bildirimi gönderen uygulama.

## 2. Teknoloji Yığını ve Taşınabilirlik Stratejisi
- **Çekirdek Uygulama (Faz 1 & 2):** React + TypeScript + Vite + Tailwind CSS
- **Yerel Veritabanı:** IndexedDB (`Dexie.js`) — Notlar, ön üretilmiş vaka havuzu, aktif/tamamlanmış vakalar ve zayıf konu geçmişi cihazda saklanır.
- **Platform Köprüsü (`src/platform/`):** Dosya okuma ve bildirim fonksiyonları soyut arayüz arkasında tutulur:
  - Faz 1–2: Web/Tarayıcı adaptörü (File System Access API / klasör yükleme + Web Notifications)
  - Faz 3: Electron (Windows sistem tepsisi + arka planda rastgele masaüstü bildirimi)
  - Faz 4: Capacitor (Android APK + yerel bildirimler + BYOK GitHub Releases dağıtımı)

## 3. Yapay Zeka Motoru ve Otomatik Yedekleme (Fallback) Zinciri
Tüm API çağrıları doğrudan Google Gemini REST / `@google/genai` SDK üzerinden yapılır. API anahtarı kullanıcı ayarlarında yerel olarak saklanır (BYOK).

### Görev Bazlı Model Zincirleri
- **HOCA_ZINCIRI** *(Vaka Kartı JSON Üretimi + Vaka Sonu Değerlendirme)*:
  1. `gemini-4-helium`
  2. `gemini-4-hydrogen`
  3. `gemini-3.8-flash`
  4. `gemini-3.7-flash`
  5. `gemini-3.6-flash`
  6. `gemini-3.5-flash`

- **HASTA_ZINCIRI** *(Anamnez Sohbeti + Serbest Tetkik/Muayene Eşleştirme)*:
  1. `gemma-4-31b-it`
  2. `gemma-4-26b-a4b-it`
  3. `gemini-3.5-flash-lite`
  4. `gemini-3.1-flash-lite`

### Hata ve Kota Yönetimi Kuralları
- `429` (kota), `503` (yoğunluk), `404` veya şema uyumsuzluğu alındığında istek anında zincirdeki sıradaki modele aktarılır.
- Hata veren model bellek içinde **5 dakika soğumaya (cooldown)** alınır; bu sürede doğrudan sonraki sağlıklı model denenir.
- Gemma modellerine `systemInstruction` ayrı alan yerine kullanıcı mesajı ön eki olarak da güvenli biçimde iletilebilir (uyumluluk koruması).
- **Google Search Grounding:** Vaka kartı üretilirken Hoca zincirinde `tools: [{ google_search: {} }]` opsiyonel olarak aktif edilir. Grounding desteklenmezse veya hata verirse otomatik olarak aramasız üretimle devam edilir.
- **Not Önceliği Kuralı:** Arama sonucu notta eksik olan semptom, fizik muayene detayı ve lab referanslarını gerçekçi biçimde doldurmak içindir. Not ile çelişen herhangi bir tanı/tedavi/eşik bilgisi varsa **ders notu mutlak önceliklidir**.

## 4. Klasör Yapısı
```text
src/
├── ai/
│   ├── modelRouter.ts       # Zincir yönetimi, cooldown, 429/503 fallback
│   ├── caseGenerator.ts     # Ders notu + opsiyonel search -> Gizli Vaka Kartı (JSON)
│   ├── patientEngine.ts     # Hasta rolü sohbeti + serbest muayene/tetkik yanıtı
│   └── evaluator.ts         # Vaka sonu hoca karnesi (not referanslı)
├── parsers/
│   ├── noteParser.ts        # Soyut not arayüzü
│   └── markdownParser.ts    # .md temizleyici (Obsidian wikilink, frontmatter, branş algılama)
├── db/
│   └── database.ts          # Dexie (IndexedDB): notes, casePool, sessions, stats
├── platform/
│   ├── bridge.ts            # Platform arayüzü (dosya seçici, bildirim zamanlayıcı)
│   └── webBridge.ts         # Faz 1 tarayıcı implementasyonu
├── components/
│   ├── TriageHeader.tsx     # Yaş, cinsiyet, başvuru şikayeti, vitaller, Poliklinik/Acil rozeti
│   ├── CaseWorkspace.tsx    # Anamnez sohbeti + Muayene/Tetkik modu + Vaka Defteri çekmecesi
│   ├── DiagnosisModal.tsx   # Kesin tanı, ayırıcı tanı, tedavi/yönetim formu
│   ├── EvaluationReport.tsx # 4 başlıklı Hoca Karnesi + kaynak not özeti
│   └── SettingsView.tsx     # API anahtarı, klasör yönetimi, Acil oranı, model zinciri
└── App.tsx
```

## 5. Gizli Vaka Kartı JSON Şeması (`CaseCard`)
Vaka başlamadan önce üretilir ve yerel DB'de saklanır. Kullanıcı vaka bitene kadar bu kartı görmez.

```json
{
  "id": "uuid",
  "source_note_id": "string",
  "source_note_title": "string",
  "department": "Kardiyoloji",
  "setting": "poliklinik | acil_gizli",
  "grounding_used": true,
  "triage": {
    "age": 54,
    "sex": "Erkek",
    "chief_complaint": "2 saattir göğsümde baskı hissi var.",
    "vitals": {
      "bp": "145/90 mmHg",
      "hr": "104/dk",
      "temp": "36.7 °C",
      "rr": "20/dk",
      "spo2": "%96"
    },
    "general_appearance": "Huzursuz, hafif terli"
  },
  "persona": {
    "speaker": "hasta | refakatci_ebeveyn",
    "archetype": "gecistiren | panik | detayci | halk_dili | unutkan | isbirlikci",
    "tone_instructions": "Tıbbi terim kullanma, kısa ve hafif isteksiz cevap ver; ancak doktor özellikle üstelerse açıl.",
    "background": "Taksi şoförü, günde 1 paket sigara"
  },
  "hidden_anamnesis": {
    "history_of_present_illness": ["Sadece doktor sorarsa verilecek detaylar..."],
    "associated_symptoms": ["Pozitif ve kritik negatif bulgular..."],
    "past_medical_history": "...",
    "medications_and_allergies": "...",
    "family_and_social_history": "..."
  },
  "physical_exam": {
    "genel": "...",
    "kardiyovaskuler": "...",
    "solunum": "...",
    "abdomen": "...",
    "norolojik": "...",
    "diger_ozel_bulgular": {}
  },
  "diagnostics": {
    "ekg": "...",
    "hemogram": "...",
    "biyokimya": "...",
    "ozel_tetkikler": {
      "troponin": "...",
      "akciger_grafisi": "..."
    },
    "default_unspecified_result": "İstenen bu tetkik/muayene normal sınırlar içindedir ve ayırıcı tanıya ek katkı sağlamamaktadır."
  },
  "gold_standard": {
    "primary_diagnosis": "string (ders notundaki kesin tanı)",
    "acceptable_differentials": ["string"],
    "must_ask_questions": ["Notta vurgulanan kritik anamnez soruları"],
    "must_order_tests": ["Tanı için kritik tetkikler"],
    "must_do_management": ["Nottaki zorunlu tedavi/yönetim adımları"],
    "note_key_excerpts": ["Değerlendirmede referans verilecek kısa not alıntıları"],
    "web_enrichment_notes": ["İnternet doğrulamasından eklenen, notta olmayan gerçekçi detaylar"]
  }
}
```

## 6. Faz 1 (MVP) Uygulama Kapsamı
1. Proje iskeletini kur (Vite + React + TS + Tailwind + Dexie + `@google/genai`).
2. Ayarlar ekranı: Gemini API anahtarı girişi, test butonu, `.md` klasörü seçimi (alt klasör adından branş çıkarma), Acil gizli vaka oranı (%25 varsayılan).
3. `modelRouter.ts`: Hoca ve Hasta zincirleri + otomatik fallback + cooldown + hangi modelin cevap verdiğini ufak rozetle gösterme.
4. `caseGenerator.ts`: Rastgele not seçimi -> Poliklinik / Gizli Acil kararı -> `CaseCard` JSON üretimi (arama destekli + güvenli JSON parser).
5. Vaka Ekranı:
   - Üstte sabit `TriageHeader`
   - Alt mod seçici: **[Hastayla Konuş]** / **[Muayene & Tetkik İste]** (+ 5 temel spoiler'sız kısayol: *Fizik Muayene, Hemogram, Biyokimya, EKG, TİT*)
   - Sağda/çekmecede **Vaka Defteri** (istenen tüm muayene ve tetkiklerin kronolojik listesi)
   - Her mesaj anında IndexedDB'ye kaydedilir (sayfa yenilense bile vaka kaybolmaz).
6. Karar ve Değerlendirme: `DiagnosisModal` -> `evaluator.ts` -> 4 başlıklı Hoca Karnesi (Puanlama not öncelikli, internet eklemeleri bilgi notu olarak ayrı).