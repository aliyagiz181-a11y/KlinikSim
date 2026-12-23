// src/parsers/noteParser.ts
import type { NoteDocument } from '../types/case';
import { markdownParser } from './markdownParser';

/** NoteDocument + vaka üretimine uygunluk işareti. */
export interface ParsedNote extends NoteDocument {
  isEligible: boolean;
}

export interface NoteSource {
  fileName: string;
  /** Seçilen not klasörüne göre yol (kök klasör adı hariç). */
  relativePath: string;
  rawContent: string;
  updatedAt?: number;
}

export interface NoteParser {
  /** Küçük harfli, noktalı uzantılar: ['.md'] */
  readonly extensions: readonly string[];
  parse(source: NoteSource): ParsedNote;
}

const parsers: readonly NoteParser[] = [markdownParser];

/** Desteklenmeyen uzantıda null döner. */
export function parseNoteFile(
  fileName: string,
  relativePath: string,
  rawContent: string,
  updatedAt?: number,
): ParsedNote | null {
  const lower = fileName.toLowerCase();
  const parser = parsers.find((p) => p.extensions.some((ext) => lower.endsWith(ext)));
  if (!parser) return null;
  return parser.parse({
    fileName,
    relativePath,
    rawContent,
    ...(updatedAt !== undefined && { updatedAt }),
  });
}
