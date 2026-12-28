/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { FileFormat } from '../types';

/**
 * Renders rich preview for Markdown (MD), XML, HTML, JSON, and DOCX files.
 */

const CopyButton = ({ text }: { text: string }) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
      className="flex items-center gap-1 hover:text-white transition-colors p-1 rounded hover:bg-zinc-700 text-zinc-400 cursor-pointer"
      title="Copia"
    >
      {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
      {copied ? <span className="text-[9px] uppercase tracking-wider text-emerald-400">Copiato</span> : <span className="text-[9px] uppercase tracking-wider">Copia</span>}
    </button>
  );
};

const NAMED_HTML_ENTITIES: Record<string, string> = {
  euro: '€',
  gt: '>',
  lt: '<',
  ge: '≥',
  geq: '≥',
  le: '≤',
  leq: '≤',
  ne: '≠',
  neq: '≠',
  amp: '&',
  nbsp: '\u00A0',
  quot: '"',
  apos: "'",
  mdash: '—',
  ndash: '–',
  hellip: '…',
  times: '×',
  divide: '÷',
  plusmn: '±',
  deg: '°',
  copy: '©',
  reg: '®',
  trade: '™',
  laquo: '«',
  raquo: '»',
  rarr: '→',
  larr: '←',
  harr: '↔',
  approx: '≈',
  infin: '∞',
  pound: '£',
  yen: '¥',
  cent: '¢',
  sect: '§',
  middot: '·',
  bull: '•',
};

/**
 * Decodes HTML entities (&euro;, &gt;, &lt;, &ge;, &le;, numeric/hex refs),
 * unescapes Markdown backslash escapes (\>, \<, \€, \|, etc.), and repairs
 * common UTF-8/Latin-1 Euro mojibake while keeping literal €, >, <, =<, >= intact.
 */
export function decodeMarkdownText(raw: string): string {
  if (!raw) return '';
  let out = raw;

  // Repair common Euro mojibake if present
  if (out.includes('â‚¬')) {
    out = out.replace(/â‚¬/g, '€');
  }

  // Decode named and numeric HTML entities
  if (out.includes('&')) {
    out = out.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity: string) => {
      if (entity[0] === '#') {
        const isHex = entity[1] === 'x' || entity[1] === 'X';
        const codePoint = parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
        if (!Number.isNaN(codePoint) && codePoint > 0 && codePoint <= 0x10ffff) {
          try {
            return String.fromCodePoint(codePoint);
          } catch {
            return full;
          }
        }
        return full;
      }
      const mapped = NAMED_HTML_ENTITIES[entity.toLowerCase()];
      return mapped !== undefined ? mapped : full;
    });
  }

  // Unescape standard Markdown backslash escapes (including \€, \>, \<, \=, \|)
  if (out.includes('\\')) {
    out = out.replace(/\\([\\`*_{}[\]()#+\-.!|<>~=€$])/g, '$1');
  }

  return out;
}

const LATEX_INLINE_SYMBOLS: Array<[RegExp, string]> = [
  [/\\(?:geq|ge)\b/g, '≥'],
  [/\\(?:leq|le)\b/g, '≤'],
  [/\\(?:neq|ne)\b/g, '≠'],
  [/\\lt\b/g, '<'],
  [/\\gt\b/g, '>'],
  [/\\euro\b/g, '€'],
  [/\\pm\b/g, '±'],
  [/\\times\b/g, '×'],
  [/\\div\b/g, '÷'],
  [/\\approx\b/g, '≈'],
  [/\\(?:rightarrow|to)\b/g, '→'],
  [/\\leftarrow\b/g, '←'],
  [/\\leftrightarrow\b/g, '↔'],
  [/\\infty\b/g, '∞'],
  [/\\cdot\b/g, '·'],
  [/\\degree\b/g, '°'],
];

function renderInlineLatex(expr: string): string {
  let out = expr.trim();
  for (const [re, replacement] of LATEX_INLINE_SYMBOLS) {
    out = out.replace(re, replacement);
  }
  return out;
}

type ColumnAlign = 'left' | 'center' | 'right';

/**
 * Splits a Markdown table row into cells while respecting escaped pipes (\|)
 * and pipes inside backtick inline code spans (`a | b`).
 */
export function splitTableRow(rowLine: string): string[] {
  const trimmed = rowLine.trim();
  if (!trimmed) return [];

  let start = 0;
  let end = trimmed.length;
  if (trimmed[0] === '|') start = 1;
  if (end > start && trimmed[end - 1] === '|') {
    // Only strip trailing pipe if it is NOT escaped (counting consecutive preceding backslashes)
    let backslashes = 0;
    for (let k = end - 2; k >= start && trimmed[k] === '\\'; k--) {
      backslashes++;
    }
    if (backslashes % 2 === 0) {
      end--;
    }
  }

  const cells: string[] = [];
  let current = '';
  let inCode = false;

  for (let i = start; i < end; i++) {
    const ch = trimmed[i];
    if (ch === '\\' && !inCode && i + 1 < end) {
      if (trimmed[i + 1] === '|') {
        current += '|';
        i++;
        continue;
      }
      current += ch + trimmed[i + 1];
      i++;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseTableSeparatorRow(rowLine: string): ColumnAlign[] | null {
  if (!rowLine || !rowLine.includes('-')) return null;
  const trimmed = rowLine.trim();
  if (!trimmed.includes('|') && !/^:?-+:?$/.test(trimmed)) return null;

  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return null;

  const alignments: ColumnAlign[] = [];
  for (const cell of cells) {
    const c = cell.trim();
    if (!/^:?-{1,}:?$/.test(c)) {
      return null;
    }
    const startsColon = c.startsWith(':');
    const endsColon = c.endsWith(':');
    if (startsColon && endsColon) {
      alignments.push('center');
    } else if (endsColon) {
      alignments.push('right');
    } else {
      alignments.push('left');
    }
  }
  return alignments;
}

function isPotentialTableRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^```|^~~~/.test(trimmed)) return false;
  return trimmed.includes('|');
}

const ALIGN_CLASS: Record<ColumnAlign, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};

export function renderRichPreviewContent(content: string, format: FileFormat, _theme: 'light' | 'dark' | 'system'): React.ReactNode {
  if (!content || !content.trim()) {
    return (
      <div className="p-8 text-center text-gray-400 dark:text-zinc-500 italic text-sm font-sans">
        Nessun contenuto da mostrare nell'anteprima.
      </div>
    );
  }

  // 1. MARKDOWN / DOCX / TXT Rich Preview
  if (format === 'md' || format === 'docx' || format === 'txt') {
    const normalizedContent = content.replace(/\r\n?/g, '\n');
    const lines = normalizedContent.split('\n');

    // Pass 1: Extract all reference links [refName]: url
    const references: Record<string, string> = {};
    for (const line of lines) {
      const refMatch = line.match(/^\[([^\]]+)\]:\s*(.+)$/);
      if (refMatch) {
        references[refMatch[1].toLowerCase()] = refMatch[2].trim();
      }
    }

    let inCodeBlock = false;
    let codeBlockFence = '```';
    let codeBlockLang = '';
    let codeBuffer: string[] = [];
    const elements: React.ReactNode[] = [];

    // Single-pass O(N) inline Markdown + LiViA <color> + safe HTML formatting + LaTeX symbol scanner.
    // Explicitly does NOT match arbitrary `<` / `>` / `=<` / `>=` comparisons so they always render verbatim!
    const INLINE_TOKEN_RE = new RegExp(
      [
        // 1,2: LiViA <color:#HEX>...</color>
        '<color:(#?[a-zA-Z0-9_]+)>([\\s\\S]*?)<\\/color>',
        // 3: <br> / <br/>
        '(<br\\s*\\/?>)',
        // 4,5: Safe inline HTML formatting tags only
        '<(b|strong|i|em|u|s|del|code|sub|sup)>([\\s\\S]*?)<\\/\\1>',
        // 6,7: Inline image ![alt](url)
        '!\\[([^\\]]*)\\]\\(([^)\\n]+)\\)',
        // 8,9: Reference image ![alt][ref]
        '!\\[([^\\]]*)\\]\\[([^\\]]+)\\]',
        // 10,11: Inline link [text](url)
        '\\[([^\\]]+)\\]\\(([^)\\n]+)\\)',
        // 12,13: Reference link [text][ref]
        '\\[([^\\]]+)\\]\\[([^\\]]+)\\]',
        // 14: Inline code `code`
        '`([^`\\n]+)`',
        // 15: Inline LaTeX math containing a backslash command (e.g. $\ge$, $\le$, $\euro$)
        '\\$([^$\\n]*\\\\[a-zA-Z]+[^$\\n]*)\\$',
        // 16: Bold + Italic ***text***
        '\\*\\*\\*(?!\\s)([^\\n]+?)(?<!\\s)\\*\\*\\*',
        // 17: Bold **text**
        '\\*\\*(?!\\s)([^\\n]+?)(?<!\\s)\\*\\*',
        // 18: Bold __text__
        '__(?!\\s)([^\\n]+?)(?<!\\s)__',
        // 19: Strikethrough ~~text~~
        '~~(?!\\s)([^\\n]+?)(?<!\\s)~~',
        // 20: Italic *text* (never matches spaced multiplication like 5 € * 2)
        '(?<!\\\\)\\*(?!\\s)([^\\*\\n]+?)(?<!\\s)\\*',
      ].join('|'),
      'gi'
    );

    const parseInline = (str: string, depth = 0): React.ReactNode[] => {
      if (!str) return [];
      if (depth > 6) return [decodeMarkdownText(str)];

      const parts: React.ReactNode[] = [];
      let lastIdx = 0;
      let keyCounter = 0;
      const re = new RegExp(INLINE_TOKEN_RE.source, INLINE_TOKEN_RE.flags);
      let match: RegExpExecArray | null;

      while ((match = re.exec(str)) !== null) {
        if (match.index > lastIdx) {
          parts.push(decodeMarkdownText(str.slice(lastIdx, match.index)));
        }

        if (match[1] !== undefined) {
          // <color:#HEX>text</color>
          const rawColor = match[1];
          const colorVal = rawColor.startsWith('#') || /^[a-zA-Z]+$/.test(rawColor) ? rawColor : `#${rawColor}`;
          parts.push(
            <span key={keyCounter++} style={{ color: colorVal, fontWeight: 600 }}>
              {parseInline(match[2], depth + 1)}
            </span>
          );
        } else if (match[3] !== undefined) {
          // <br> / <br/>
          parts.push(<br key={keyCounter++} />);
        } else if (match[4] !== undefined) {
          // Safe HTML formatting tag
          const tag = match[4].toLowerCase();
          const inner = match[5];
          if (tag === 'code') {
            parts.push(
              <code
                key={keyCounter++}
                className="bg-gray-100 dark:bg-zinc-800 text-pink-600 dark:text-pink-400 px-1.5 py-0.5 rounded text-[12px] font-mono border border-gray-200 dark:border-zinc-700"
              >
                {decodeMarkdownText(inner)}
              </code>
            );
          } else if (tag === 'b' || tag === 'strong') {
            parts.push(
              <strong key={keyCounter++} className="font-semibold text-gray-900 dark:text-white">
                {parseInline(inner, depth + 1)}
              </strong>
            );
          } else if (tag === 'i' || tag === 'em') {
            parts.push(
              <em key={keyCounter++} className="italic text-gray-800 dark:text-zinc-200">
                {parseInline(inner, depth + 1)}
              </em>
            );
          } else if (tag === 'u') {
            parts.push(
              <u key={keyCounter++} className="underline underline-offset-2">
                {parseInline(inner, depth + 1)}
              </u>
            );
          } else if (tag === 's' || tag === 'del') {
            parts.push(
              <del key={keyCounter++} className="line-through text-gray-500 dark:text-zinc-400">
                {parseInline(inner, depth + 1)}
              </del>
            );
          } else if (tag === 'sub') {
            parts.push(<sub key={keyCounter++}>{parseInline(inner, depth + 1)}</sub>);
          } else if (tag === 'sup') {
            parts.push(<sup key={keyCounter++}>{parseInline(inner, depth + 1)}</sup>);
          }
        } else if (match[6] !== undefined || match[8] !== undefined) {
          // Image ![alt](url) or ![alt][ref]
          const isRef = match[8] !== undefined;
          const altText = decodeMarkdownText(isRef ? match[8] : match[6]);
          let url = isRef ? references[match[9].toLowerCase()] || '' : match[7];

          if (url) {
            if (url.includes('drive.google.com')) {
              const driveIdMatch = url.match(/\/d\/([^/]+)/) || url.match(/[?&]id=([^&]+)/);
              if (driveIdMatch && driveIdMatch[1]) {
                url = `https://drive.google.com/thumbnail?id=${driveIdMatch[1]}&sz=w1000`;
              }
            }
            parts.push(
              <img
                key={keyCounter++}
                src={url}
                alt={altText || 'Immagine'}
                loading="lazy"
                className="max-w-full h-auto my-3 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-800"
                referrerPolicy="no-referrer"
              />
            );
          } else {
            parts.push(decodeMarkdownText(match[0]));
          }
        } else if (match[10] !== undefined || match[12] !== undefined) {
          // Link [text](url) or [text][ref]
          const isRef = match[12] !== undefined;
          const label = isRef ? match[12] : match[10];
          const url = isRef ? references[match[13].toLowerCase()] || '' : match[11];
          if (url) {
            parts.push(
              <a
                key={keyCounter++}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 dark:text-[#8AB4F8] underline underline-offset-2 font-medium hover:text-blue-800 dark:hover:text-blue-300"
              >
                {parseInline(label, depth + 1)}
              </a>
            );
          } else {
            parts.push(decodeMarkdownText(match[0]));
          }
        } else if (match[14] !== undefined) {
          // Inline Code `code` — keep literal content untouched
          parts.push(
            <code
              key={keyCounter++}
              className="bg-gray-100 dark:bg-zinc-800 text-pink-600 dark:text-pink-400 px-1.5 py-0.5 rounded text-[12px] font-mono border border-gray-200 dark:border-zinc-700"
            >
              {match[14]}
            </code>
          );
        } else if (match[15] !== undefined) {
          // Inline LaTeX expression
          parts.push(
            <span key={keyCounter++} className="font-mono text-[13px] px-0.5 text-gray-900 dark:text-zinc-100">
              {renderInlineLatex(match[15])}
            </span>
          );
        } else if (match[16] !== undefined) {
          // Bold + Italic
          parts.push(
            <strong key={keyCounter++} className="font-bold italic text-gray-900 dark:text-white">
              {parseInline(match[16], depth + 1)}
            </strong>
          );
        } else if (match[17] !== undefined || match[18] !== undefined) {
          // Bold **text** or __text__
          const inner = match[17] !== undefined ? match[17] : match[18];
          parts.push(
            <strong key={keyCounter++} className="font-semibold text-gray-900 dark:text-white">
              {parseInline(inner, depth + 1)}
            </strong>
          );
        } else if (match[19] !== undefined) {
          // Strikethrough ~~text~~
          parts.push(
            <del key={keyCounter++} className="line-through text-gray-500 dark:text-zinc-400">
              {parseInline(match[19], depth + 1)}
            </del>
          );
        } else if (match[20] !== undefined) {
          // Italic *text*
          parts.push(
            <em key={keyCounter++} className="italic text-gray-800 dark:text-zinc-200">
              {parseInline(match[20], depth + 1)}
            </em>
          );
        }

        lastIdx = re.lastIndex;
      }

      if (lastIdx < str.length) {
        parts.push(decodeMarkdownText(str.slice(lastIdx)));
      }

      return parts;
    };

    let i = 0;
    let codeBlockStartLine = 1;
    while (i < lines.length) {
      const line = lines[i];

      // Hide reference link definitions from rendered prose
      if (!inCodeBlock && /^\[([^\]]+)\]:\s*(.+)$/.test(line)) {
        i++;
        continue;
      }

      // Fenced Code Blocks (``` or ~~~)
      const fenceMatch = line.trim().match(/^(```+|~~~+)(.*)$/);
      if (fenceMatch) {
        const marker = fenceMatch[1].slice(0, 3);
        if (inCodeBlock && marker === codeBlockFence) {
          inCodeBlock = false;
          elements.push(
            <div key={`code-${i}`} data-source-line={codeBlockStartLine} className="my-4 rounded-xl overflow-hidden border border-gray-200 dark:border-zinc-800 bg-[#1E2127] text-[#ABB2BF] text-xs font-mono p-3.5 relative group shadow-xs">
              <div className="text-[10px] uppercase text-zinc-400 font-bold mb-2 border-b border-zinc-800 pb-1.5 flex justify-between items-center">
                <span>{codeBlockLang || 'code'}</span>
                <CopyButton text={codeBuffer.join('\n')} />
              </div>
              <pre className="whitespace-pre overflow-x-auto leading-5">{codeBuffer.join('\n')}</pre>
            </div>
          );
          codeBuffer = [];
          i++;
          continue;
        } else if (!inCodeBlock) {
          inCodeBlock = true;
          codeBlockStartLine = i + 1;
          codeBlockFence = marker;
          codeBlockLang = fenceMatch[2].trim();
          codeBuffer = [];
          i++;
          continue;
        }
      }

      if (inCodeBlock) {
        codeBuffer.push(line);
        i++;
        continue;
      }

      // GFM Tables: supports outer pipes (`| a | b |`) AND pipe-separated (`a | b` + `--- | ---`)
      const nextLine = i + 1 < lines.length ? lines[i + 1] : '';
      const nextAlignments = isPotentialTableRow(line) ? parseTableSeparatorRow(nextLine) : null;
      const isOuterPipedFallback =
        !nextAlignments &&
        /^\s*\|.*\|\s*$/.test(line) &&
        i + 1 < lines.length &&
        /^\s*\|.*\|\s*$/.test(nextLine);

      if (nextAlignments || isOuterPipedFallback) {
        const headerCells = splitTableRow(line);
        const colCount = Math.max(headerCells.length, nextAlignments ? nextAlignments.length : 0);
        const alignments: ColumnAlign[] = Array.from(
          { length: colCount },
          (_, idx) => nextAlignments?.[idx] ?? 'left'
        );

        const bodyRows: string[][] = [];
        let j = nextAlignments ? i + 2 : i + 1;
        while (j < lines.length && isPotentialTableRow(lines[j])) {
          // Skip any repeated separator lines gracefully
          if (parseTableSeparatorRow(lines[j])) {
            j++;
            continue;
          }
          const cells = splitTableRow(lines[j]);
          while (cells.length < colCount) cells.push('');
          bodyRows.push(cells.slice(0, colCount));
          j++;
        }

        const paddedHeader = [...headerCells];
        while (paddedHeader.length < colCount) paddedHeader.push('');

        const tableStartLine = i + 1;
        const tableKey = `table-${i}`;
        i = j;

        elements.push(
          <div
            key={tableKey}
            data-source-line={tableStartLine}
            className="my-5 overflow-x-auto rounded-xl border border-gray-200 dark:border-zinc-700/80 shadow-xs bg-white dark:bg-[#12151B]"
          >
            <table className="w-full border-collapse font-sans text-[13px] leading-relaxed tabular-nums">
              <thead className="bg-gray-100/95 dark:bg-zinc-800/90 text-gray-900 dark:text-zinc-100 border-b-2 border-gray-200 dark:border-zinc-700">
                <tr>
                  {paddedHeader.map((cell, cIdx) => (
                    <th
                      key={cIdx}
                      className={`px-3.5 py-2.5 font-semibold tracking-tight align-top border-r last:border-r-0 border-gray-200/90 dark:border-zinc-700/80 whitespace-normal ${ALIGN_CLASS[alignments[cIdx]]}`}
                    >
                      {parseInline(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200/80 dark:divide-zinc-800 text-gray-800 dark:text-zinc-200">
                {bodyRows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    className="even:bg-gray-50/75 dark:even:bg-zinc-900/45 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition-colors"
                  >
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={`px-3.5 py-2.5 align-top border-r last:border-r-0 border-gray-200/70 dark:border-zinc-800/80 whitespace-normal break-words ${ALIGN_CLASS[alignments[cIdx]]}`}
                      >
                        {parseInline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      // Headings (H1 - H6) preserving exact `heading-${i}` IDs for TableOfContents navigation
      const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const headingText = headingMatch[2].replace(/\s+#+\s*$/, '');
        const headingId = `heading-${i}`;
        const sourceLine = i + 1;
        if (level === 1) {
          elements.push(
            <h1 key={i} id={headingId} data-source-line={sourceLine} className="text-2xl font-bold text-blue-600 dark:text-[#8AB4F8] mt-6 mb-3 border-b border-gray-200 dark:border-zinc-800 pb-2 tracking-tight">
              {parseInline(headingText)}
            </h1>
          );
        } else if (level === 2) {
          elements.push(
            <h2 key={i} id={headingId} data-source-line={sourceLine} className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-5 mb-2.5 border-b border-gray-100 dark:border-zinc-800/70 pb-1.5 tracking-tight">
              {parseInline(headingText)}
            </h2>
          );
        } else if (level === 3) {
          elements.push(
            <h3 key={i} id={headingId} data-source-line={sourceLine} className="text-lg font-bold text-purple-600 dark:text-purple-400 mt-4 mb-2 tracking-tight">
              {parseInline(headingText)}
            </h3>
          );
        } else if (level === 4) {
          elements.push(
            <h4 key={i} id={headingId} data-source-line={sourceLine} className="text-base font-bold text-gray-800 dark:text-zinc-100 mt-3.5 mb-1.5">
              {parseInline(headingText)}
            </h4>
          );
        } else if (level === 5) {
          elements.push(
            <h5 key={i} id={headingId} data-source-line={sourceLine} className="text-sm font-bold text-gray-700 dark:text-zinc-200 mt-3 mb-1">
              {parseInline(headingText)}
            </h5>
          );
        } else {
          elements.push(
            <h6 key={i} id={headingId} data-source-line={sourceLine} className="text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-zinc-400 mt-3 mb-1">
              {parseInline(headingText)}
            </h6>
          );
        }
        i++;
        continue;
      }

      // Blockquotes (only `>` followed by space or end-of-line — never matches `>= 10` or `>100`)
      if (/^>(?:\s|$)/.test(line)) {
        const quoteStart = i;
        const quoteLines: string[] = [];
        while (i < lines.length && /^>(?:\s|$)/.test(lines[i])) {
          quoteLines.push(lines[i].replace(/^>\s?/, ''));
          i++;
        }
        elements.push(
          <blockquote
            key={`quote-${quoteStart}`}
            data-source-line={quoteStart + 1}
            className="border-l-4 border-blue-500 bg-blue-50/50 dark:bg-blue-950/20 px-4 py-2.5 my-3 rounded-r-lg text-gray-700 dark:text-zinc-300 italic text-[13px] leading-relaxed space-y-1"
          >
            {quoteLines.map((qLine, qIdx) =>
              qLine.trim() === '' ? (
                <div key={qIdx} className="h-1.5" />
              ) : (
                <p key={qIdx} data-source-line={quoteStart + 1 + qIdx}>{parseInline(qLine)}</p>
              )
            )}
          </blockquote>
        );
        continue;
      }

      // Unordered & Task Lists
      const unorderedListMatch = line.match(/^(\s*)([-*+])\s+(.*)$/);
      if (unorderedListMatch) {
        const listStart = i;
        const items: React.ReactNode[] = [];
        while (i < lines.length) {
          const m = lines[i].match(/^(\s*)([-*+])\s+(.*)$/);
          if (!m) break;
          const indentSpaces = m[1].length;
          const level = Math.min(Math.floor(indentSpaces / 2), 4);
          const marginClasses = ['ml-5', 'ml-10', 'ml-14', 'ml-18', 'ml-22'];
          const bulletStyles = ['list-disc', 'list-[circle]', 'list-[square]'];
          const rawItem = m[3];
          const taskMatch = rawItem.match(/^\[( |x|X)\]\s+(.*)$/);
          if (taskMatch) {
            const checked = taskMatch[1].toLowerCase() === 'x';
            items.push(
              <li
                key={i}
                data-source-line={i + 1}
                className={`${marginClasses[level]} list-none my-1 text-gray-800 dark:text-zinc-200 text-[13.5px] leading-relaxed flex items-start gap-2`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  readOnly
                  className="mt-1 rounded border-gray-300 dark:border-zinc-600 accent-emerald-600 pointer-events-none"
                />
                <span className={checked ? 'line-through text-gray-500 dark:text-zinc-400' : ''}>
                  {parseInline(taskMatch[2])}
                </span>
              </li>
            );
          } else {
            items.push(
              <li
                key={i}
                data-source-line={i + 1}
                className={`${marginClasses[level]} ${bulletStyles[level % 3]} my-1 text-gray-800 dark:text-zinc-200 text-[13.5px] leading-relaxed`}
              >
                {parseInline(rawItem)}
              </li>
            );
          }
          i++;
        }
        elements.push(
          <ul key={`ul-${listStart}`} className="my-2">
            {items}
          </ul>
        );
        continue;
      }

      // Ordered Lists
      const orderedListMatch = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
      if (orderedListMatch) {
        const listStart = i;
        const startNum = parseInt(orderedListMatch[2], 10);
        const items: React.ReactNode[] = [];
        while (i < lines.length) {
          const m = lines[i].match(/^(\s*)(\d+)\.\s+(.*)$/);
          if (!m) break;
          const indentSpaces = m[1].length;
          const level = Math.min(Math.floor(indentSpaces / 2), 4);
          const marginClasses = ['ml-5', 'ml-10', 'ml-14', 'ml-18', 'ml-22'];
          items.push(
            <li
              key={i}
              data-source-line={i + 1}
              className={`${marginClasses[level]} list-decimal my-1 text-gray-800 dark:text-zinc-200 text-[13.5px] leading-relaxed`}
            >
              {parseInline(m[3])}
            </li>
          );
          i++;
        }
        elements.push(
          <ol key={`ol-${listStart}`} start={Number.isFinite(startNum) ? startNum : 1} className="my-2">
            {items}
          </ol>
        );
        continue;
      }

      // Horizontal Rule
      if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
        elements.push(<hr key={i} data-source-line={i + 1} className="my-5 border-gray-200 dark:border-zinc-800" />);
        i++;
        continue;
      }

      // Paragraph / Spacer
      if (line.trim() === '') {
        elements.push(<div key={i} className="h-2.5" />);
      } else {
        elements.push(
          <p key={i} data-source-line={i + 1} className="my-2 text-gray-800 dark:text-zinc-200 text-[13.5px] leading-relaxed">
            {parseInline(line)}
          </p>
        );
      }
      i++;
    }

    // Flush unclosed fenced code block gracefully
    if (inCodeBlock && codeBuffer.length > 0) {
      elements.push(
        <div key="code-eof" data-source-line={codeBlockStartLine} className="my-4 rounded-xl overflow-hidden border border-gray-200 dark:border-zinc-800 bg-[#1E2127] text-[#ABB2BF] text-xs font-mono p-3.5 relative group shadow-xs">
          <div className="text-[10px] uppercase text-zinc-400 font-bold mb-2 border-b border-zinc-800 pb-1.5 flex justify-between items-center">
            <span>{codeBlockLang || 'code'}</span>
            <CopyButton text={codeBuffer.join('\n')} />
          </div>
          <pre className="whitespace-pre overflow-x-auto leading-5">{codeBuffer.join('\n')}</pre>
        </div>
      );
    }

    return (
      <div className="p-4 sm:p-6 bg-white dark:bg-[#0D0F12] rounded-xl shadow-xs max-w-4xl mx-auto border border-gray-200/80 dark:border-zinc-800/80 font-sans">
        <div className="flex items-center gap-2 mb-4 pb-2 border-b border-gray-100 dark:border-zinc-800 text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-[#8AB4F8]">
          <span>📄 ANTEPRIMA DOCUMENTO FORMATTATO</span>
        </div>
        {elements}
      </div>
    );
  }

  // 2. XML / HTML Structured View
  if (format === 'xml' || format === 'html') {
    return (
      <div className="p-4 bg-zinc-900 text-zinc-100 font-mono text-xs rounded-lg border border-zinc-800 overflow-x-auto relative group">
        <div className="text-[10px] uppercase font-bold text-amber-400 mb-3 flex items-center justify-between pb-2 border-b border-zinc-800">
          <span>⚙️ {format === 'xml' ? 'ANTEPRIMA STRUTTURA XML' : 'ANTEPRIMA CODICE HTML'}</span>
          <CopyButton text={content} />
        </div>
        <div className="whitespace-pre leading-6">
          {content.split('\n').map((line, idx) => {
            const isComment = /<!--.*?-->/.test(line);

            let lineContent: React.ReactNode = line;
            if (isComment) {
              lineContent = <span className="text-zinc-500 italic">{line}</span>;
            } else if (/<[^>]+>/.test(line)) {
              const parts = line.split(/(<\/?[a-zA-Z0-9_:-]+|"[^"]*"|'[^']*'|\/?>|=)/g);
              lineContent = parts.map((part, pIdx) => {
                if (part.startsWith('</') || part.startsWith('<')) {
                  return <span key={pIdx} className="text-rose-400 font-bold">{part}</span>;
                }
                if (part === '>' || part === '/>') {
                  return <span key={pIdx} className="text-rose-400 font-bold">{part}</span>;
                }
                if ((part.startsWith('"') && part.endsWith('"')) || (part.startsWith("'") && part.endsWith("'"))) {
                  return <span key={pIdx} className="text-emerald-300">{part}</span>;
                }
                if (/^[a-zA-Z0-9_:-]+$/.test(part.trim()) && parts[pIdx + 1] === '=') {
                  return <span key={pIdx} className="text-amber-300 font-medium">{part}</span>;
                }
                return <span key={pIdx} className="text-zinc-200">{part}</span>;
              });
            }

            return (
              <div key={idx} className="flex hover:bg-zinc-800/40 px-1 rounded">
                <span className="w-10 text-right pr-3 text-zinc-600 select-none shrink-0">{idx + 1}</span>
                <span className="overflow-x-auto">{lineContent}</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 3. JSON Pretty View
  if (format === 'json') {
    let prettyJson = content;
    try {
      const parsed = JSON.parse(content);
      prettyJson = JSON.stringify(parsed, null, 2);
    } catch {
      // Keep original if invalid JSON
    }

    return (
      <div className="p-4 bg-[#1E2127] text-[#98C379] font-mono text-xs rounded-lg border border-zinc-800 overflow-x-auto relative group">
        <div className="text-[10px] uppercase font-bold text-[#61AFEF] mb-3 flex items-center justify-between pb-2 border-b border-zinc-800">
          <span>📊 ANTEPRIMA STRUTTURATA JSON</span>
          <CopyButton text={prettyJson} />
        </div>
        <pre className="whitespace-pre leading-5 text-zinc-200">{prettyJson}</pre>
      </div>
    );
  }

  // 4. Default Code / Text View
  return (
    <div className="p-4 font-mono text-xs whitespace-pre bg-gray-50 dark:bg-[#0D0F12] text-gray-800 dark:text-zinc-200 rounded-lg relative group">
      <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
        <CopyButton text={content} />
      </div>
      {content}
    </div>
  );
}
