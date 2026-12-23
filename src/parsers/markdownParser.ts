// src/parsers/markdownParser.ts
import type { NoteParser, NoteSource, ParsedNote } from './noteParser';

export const MIN_MEANINGFUL_LENGTH = 250;

function stripBlocks(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/^---[ \t]*\n(?:[\s\S]*?\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/, '') // YAML frontmatter
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/%%[\s\S]*?%%/g, '') // Obsidian yorumu
    .replace(/^```(?:dataview|dataviewjs)[^\n]*\n[\s\S]*?^```[ \t]*$/gm, '');
}

function cleanInline(text: string): string {
  return (
    text
      // Resimler ve gömmeler
      .replace(/!\[\[[^\]]*\]\]/g, '')
      .replace(/!\[[^\]]*\](?:\((?:[^()]|\([^()]*\))*\)|\[[^\]]*\])/g, '')
      // [[Hedef|Görünen]] (tablodaki \| dahil), [[Hedef#Başlık]], [[Hedef]]
      .replace(/\[\[[^\]|]*?\\?\|([^\]]+)\]\]/g, '$1')
      .replace(/\[\[#?([^\]#^]+)(?:[#^][^\]]*)?\]\]/g, '$1')
      .replace(/\[\^[^\]]+\]:?/g, '') // dipnot
      .replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
      // Yalnızca bilinen HTML etiketleri; "<140" gibi eşik değerlerine dokunma
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/?(?:div|span|p|u|sub|sup|mark|b|i|em|strong|font|center|img|a|details|summary|kbd)\b[^<>]*>/gi, '')
      .replace(/\*\*|__|==|~~|`/g, '')
      .replace(/(^|[^\p{L}\p{N}*])\*(?=\S)([^*\n]*?[^\s*])\*(?![\p{L}\p{N}*])/gu, '$1$2')
      .replace(/(^|[^\p{L}\p{N}_])_(?=\S)([^_\n]*?[^\s_])_(?![\p{L}\p{N}_])/gu, '$1$2')
  );
}

export function cleanMarkdown(raw: string): string {
  return cleanInline(stripBlocks(raw))
    .replace(/^[ \t]*(?:```|~~~)[^\n]*$/gm, '')
    .replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-*:?[ \t]*)*$/gm, '') // tablo ayırıcı
    .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, '') // yatay çizgi
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    // Alıntı işareti; "> 140" gibi karşılaştırmaları korur
    .replace(/^[ \t]*(?:>[ \t]?)+(?![ \t]*[\d=])(?:\[![\w-]+\][+-]?[ \t]*)?/gm, '')
    .replace(/(^|[ \t])#(?=[\p{L}_])[\p{L}\p{N}_/-]+/gmu, '$1') // #etiket
    .replace(/^([ \t]*)[*+][ \t]+/gm, '$1- ')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Başlıklar ve yalnızca linkten oluşan satırlar sayılmaz (MOC/indeks tespiti). */
function meaningfulLength(raw: string): number {
  const prose = stripBlocks(raw)
    .split('\n')
    .filter((line) => {
      if (/^\s*#{1,6}\s/.test(line)) return false;
      const rest = line
        .replace(/!?\[\[[^\]]*\]\]/g, '')
        .replace(/!?\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/https?:\/\/\S+/g, '');
      const hadLink = rest !== line;
      return !(hadLink && !/[\p{L}\p{N}]{3,}/u.test(rest));
    })
    .join('\n');
  return cleanMarkdown(prose).replace(/\s+/g, ' ').trim().length;
}

function departmentFromPath(relativePath: string): string {
  const parts = relativePath.replace(/\\/g, '/').split('/').filter((p) => p && p !== '.');
  return parts.at(-2)?.trim() || 'Genel';
}

export function isEligibleNote(note: ParsedNote): boolean {
  return note.isEligible;
}

export const markdownParser: NoteParser = {
  extensions: ['.md', '.markdown'],

  parse({ fileName, relativePath, rawContent, updatedAt }: NoteSource): ParsedNote {
    const path = relativePath.replace(/\\/g, '/');
    return {
      id: path, // aynı dosya yeniden içe aktarılınca üzerine yazılır
      title: fileName.replace(/\.(md|markdown)$/i, ''),
      content: cleanMarkdown(rawContent),
      department: departmentFromPath(path),
      file_path: path,
      updated_at: updatedAt ?? Date.now(),
      isEligible: meaningfulLength(rawContent) >= MIN_MEANINGFUL_LENGTH,
    };
  },
};
