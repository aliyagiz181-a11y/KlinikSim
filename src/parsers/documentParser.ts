// src/parsers/documentParser.ts
import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { MIN_MEANINGFUL_LENGTH } from './markdownParser';
import { parseNoteFile, type ParsedNote } from './noteParser';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const DOCUMENT_EXTENSIONS: readonly string[] = ['.md', '.txt', '.docx', '.pptx', '.pdf'];

export interface DocumentParseResult {
  /** needsVisualOcr true ise ya da dosyada metin yoksa null. */
  note: ParsedNote | null;
  needsVisualOcr: boolean;
}

export function isPdfFile(file: File): boolean {
  return file.name.toLowerCase().endsWith('.pdf');
}

export function normalizeDepartment(department: string): string {
  return department.replace(/[\\/]+/g, '-').trim() || 'Genel';
}

function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Markdown dışı kaynaklardan (ve görsel okumadan) not oluşturur. */
export function createDocumentNote(
  fileName: string,
  department: string,
  content: string,
  updatedAt: number = Date.now(),
): ParsedNote {
  const dept = normalizeDepartment(department);
  const path = `${dept}/${fileName}`;
  const clean = content.trim();
  return {
    id: path, // aynı dosya yeniden yüklenince üzerine yazılır
    title: fileName.replace(/\.[^.]+$/, ''),
    content: clean,
    department: dept,
    file_path: path,
    updated_at: updatedAt,
    isEligible: clean.replace(/\s+/g, ' ').length >= MIN_MEANINGFUL_LENGTH,
  };
}

function parseXml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Dosyanın XML içeriği okunamadı.');
  }
  return doc;
}

async function readZipText(zip: JSZip, path: string): Promise<string | null> {
  const entry = zip.file(path);
  return entry ? entry.async('string') : null;
}

/** İç içe paragraflara (metin kutuları) girmez; onlar ayrıca işlenir. */
function wordParagraphText(node: Element): string {
  let out = '';
  for (const child of Array.from(node.children)) {
    if (child.tagName === 'w:p') continue;
    if (child.tagName === 'w:t') out += child.textContent ?? '';
    else if (child.tagName === 'w:tab') out += ' ';
    else if (child.tagName === 'w:br' || child.tagName === 'w:cr') out += '\n';
    else out += wordParagraphText(child);
  }
  return out;
}

async function extractDocx(data: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(data);
  const xml = await readZipText(zip, 'word/document.xml');
  if (!xml) throw new Error('Geçerli bir .docx dosyası değil.');
  const doc = parseXml(xml);
  // Metin kutularının yedek kopyaları metni iki kez üretmesin.
  for (const node of Array.from(doc.getElementsByTagName('mc:Fallback'))) node.remove();
  return tidy(Array.from(doc.getElementsByTagName('w:p')).map(wordParagraphText).join('\n'));
}

function slideParagraphs(root: Document | Element, skipFields: boolean): string[] {
  return Array.from(root.getElementsByTagName('a:p'))
    .map((p) =>
      Array.from(p.getElementsByTagName('a:t'))
        .filter((t) => !(skipFields && t.parentElement?.tagName === 'a:fld'))
        .map((t) => t.textContent ?? '')
        .join('')
        .trim(),
    )
    .filter(Boolean);
}

function slideTitle(doc: Document): string {
  for (const shape of Array.from(doc.getElementsByTagName('p:sp'))) {
    const type = shape.getElementsByTagName('p:ph')[0]?.getAttribute('type');
    if (type === 'title' || type === 'ctrTitle') return slideParagraphs(shape, false).join(' ');
  }
  return '';
}

/** Not dosyasının numarası slayt numarasıyla aynı olmayabilir; ilişki dosyasından bulunur. */
async function slideNotes(zip: JSZip, slideNumber: number): Promise<string[]> {
  const rels = await readZipText(zip, `ppt/slides/_rels/slide${slideNumber}.xml.rels`);
  if (!rels) return [];
  const target = Array.from(parseXml(rels).getElementsByTagName('Relationship'))
    .find((r) => r.getAttribute('Type')?.endsWith('/notesSlide'))
    ?.getAttribute('Target');
  const name = target?.split('/').pop();
  if (!name) return [];
  const xml = await readZipText(zip, `ppt/notesSlides/${name}`);
  return xml ? slideParagraphs(parseXml(xml), true) : [];
}

async function extractPptx(data: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(data);
  const slideNumbers = Object.keys(zip.files)
    .map((path) => /^ppt\/slides\/slide(\d+)\.xml$/.exec(path)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
  if (slideNumbers.length === 0) throw new Error('Sunumda slayt bulunamadı.');

  const sections: string[] = [];
  for (const n of slideNumbers) {
    const xml = await readZipText(zip, `ppt/slides/slide${n}.xml`);
    if (!xml) continue;
    const doc = parseXml(xml);
    const title = slideTitle(doc);
    const body = slideParagraphs(doc, true);
    const notes = await slideNotes(zip, n);
    if (!title && body.length === 0 && notes.length === 0) continue;
    const lines = body.filter((line) => line !== title);
    if (notes.length > 0) lines.push('Konuşmacı notu:', ...notes);
    sections.push(`## Slayt ${n}${title ? `: ${title}` : ''}\n${lines.join('\n')}`);
  }
  return tidy(sections.join('\n\n'));
}

async function extractPdfText(data: ArrayBuffer): Promise<string> {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(data) });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i += 1) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '');
      }
      pages.push(text);
      page.cleanup();
    }
    return tidy(pages.join('\n\n'));
  } finally {
    await task.destroy();
  }
}

/** Tamamen cihaz üzerinde çalışır; API çağrısı yapmaz. */
export async function parseDocumentFile(
  file: File,
  department: string,
): Promise<DocumentParseResult> {
  const name = file.name.toLowerCase();
  const dept = normalizeDepartment(department);

  if (name.endsWith('.md')) {
    const note = parseNoteFile(file.name, `${dept}/${file.name}`, await file.text(), file.lastModified);
    return { note: note?.content ? note : null, needsVisualOcr: false };
  }

  let content: string;
  if (name.endsWith('.txt')) content = tidy(await file.text());
  else if (name.endsWith('.docx')) content = await extractDocx(await file.arrayBuffer());
  else if (name.endsWith('.pptx')) content = await extractPptx(await file.arrayBuffer());
  else if (name.endsWith('.pdf')) content = await extractPdfText(await file.arrayBuffer());
  else throw new Error('Desteklenmeyen dosya türü (.pdf, .pptx, .docx, .md, .txt).');

  if (isPdfFile(file) && content.replace(/\s+/g, ' ').length < MIN_MEANINGFUL_LENGTH) {
    return { note: null, needsVisualOcr: true };
  }
  return {
    note: content ? createDocumentNote(file.name, dept, content, file.lastModified) : null,
    needsVisualOcr: false,
  };
}
