// src/parsers/pdfVisualImporter.ts
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { generateWithFallback } from '../ai/modelRouter';
import type { StoredSettings } from '../db/database';
import { createDocumentNote, normalizeDepartment } from './documentParser';
import type { ParsedNote } from './noteParser';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const BATCH_SIZE = 8;
const MAX_EDGE = 1280;
const JPEG_QUALITY = 0.72;
const BATCH_TIMEOUT_MS = 180_000;
const EMPTY_MARKER = '[BOŞ PAKET]';

const SYSTEM_PROMPT = `Sen tıp fakültesi ders slaytlarını okuyan dikkatli bir asistansın. Görüntüler, öğrencinin üzerine el yazısı ve işaret eklediği slayt sayfalarıdır. Temiz, sınavlık bir ders notu çıkar.

Kurallar:
1. Üzerine kalemle çarpı (X) atılmış, üstü çizilmiş ya da karalanmış, yanına "sormam", "çıkmaz" veya "geç" yazılmış slayt ve maddeleri KESİNLİKLE dahil etme; tamamen atla ve atladığından söz etme.
2. Yıldızlanmış, daire/kutu içine alınmış, altı çizilmiş veya fosforlu kalemle vurgulanmış kısımların başına [SINAV VURGUSU] yaz. Altını çizmek vurgudur, üstünü çizmek iptaldir.
3. Kenar boşluklarındaki el yazısı hoca notlarını ilgili konunun altına madde olarak ekle. Okuyamadığın kelimeyi tahmin etme, [okunamadı] yaz.
4. Sayfalarda olmayan bilgi ekleme. İlaç dozlarını, sayıları ve birimleri aynen aktar.
5. Tekrar etmeyen, temiz Türkçe Markdown döndür; giriş ya da kapanış cümlesi ve kod bloğu kullanma.
6. Paketteki her şey iptal edilmiş ya da içeriksizse yalnızca ${EMPTY_MARKER} yaz.`;

export interface VisualImportProgress {
  currentBatch: number;
  totalBatches: number;
  processedPages: number;
  totalPages: number;
}

export interface VisualImportResult {
  markdown: string;
  note: ParsedNote;
  /** Okunamayan sayfa aralıkları (ör. "9–16"). */
  failedRanges: string[];
}

type PdfDocument = Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>;

async function renderPage(pdf: PdfDocument, pageNumber: number): Promise<string> {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: MAX_EDGE / Math.max(base.width, base.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas oluşturulamadı.');
    // Ayrı değişken: pdfjs 4 ve 5 parametre tipleriyle uyumlu.
    const params = { canvas, canvasContext: context, viewport };
    await page.render(params).promise;
    return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
}

export async function extractPdfVisually(
  file: File,
  department: string,
  settings: StoredSettings,
  onProgress?: (progress: VisualImportProgress) => void,
  signal?: AbortSignal,
): Promise<VisualImportResult> {
  if (!settings.geminiApiKey.trim()) {
    throw new Error('Görsel okuma için önce Gemini API anahtarını kaydet.');
  }

  const task = pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const pdf = await task.promise;
    const totalPages = pdf.numPages;
    const totalBatches = Math.ceil(totalPages / BATCH_SIZE);
    const chunks: string[] = [];
    const failedRanges: string[] = [];
    let succeeded = 0;
    onProgress?.({ currentBatch: 0, totalBatches, processedPages: 0, totalPages });

    for (let batch = 0; batch < totalBatches; batch += 1) {
      const first = batch * BATCH_SIZE + 1;
      const last = Math.min(first + BATCH_SIZE - 1, totalPages);
      const images: { mimeType: string; base64Data: string }[] = [];
      for (let p = first; p <= last; p += 1) {
        signal?.throwIfAborted();
        images.push({ mimeType: 'image/jpeg', base64Data: await renderPage(pdf, p) });
      }

      try {
        const result = await generateWithFallback({
          apiKey: settings.geminiApiKey,
          chain: 'teacher',
          models: settings.teacherChain,
          useSearch: false,
          temperature: 0.2,
          timeoutMs: BATCH_TIMEOUT_MS,
          systemInstruction: SYSTEM_PROMPT,
          prompt: `Ders: ${normalizeDepartment(department)}. Dosya: ${file.name}. Sayfalar ${first}–${last} / ${totalPages} sırayla ektedir.`,
          images,
          ...(signal && { signal }),
        });
        succeeded += 1;
        const text = result.text.replace(/^```(?:markdown|md)?\s*\n|\n```\s*$/g, '').trim();
        if (text !== EMPTY_MARKER) chunks.push(text);
      } catch (error) {
        // İlk paket de başarısızsa dur; sonrakilerde okunanları kaybetme.
        if (signal?.aborted || succeeded === 0) throw error;
        failedRanges.push(`${first}–${last}`);
      }

      onProgress?.({ currentBatch: batch + 1, totalBatches, processedPages: last, totalPages });
    }

    const markdown = chunks.join('\n\n').trim();
    if (!markdown) throw new Error('Sayfalardan not çıkarılamadı (hepsi iptal edilmiş olabilir).');
    return { markdown, note: createDocumentNote(file.name, department, markdown), failedRanges };
  } finally {
    await task.destroy();
  }
}
