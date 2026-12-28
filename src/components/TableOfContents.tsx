import React, { useMemo, useEffect, useRef } from 'react';
import { ListTree, Unlink2 } from 'lucide-react';

interface TOCItem {
  id: string;
  text: string;
  level: number;
  line: number;
}

interface TableOfContentsProps {
  content: string;
  onNavigate: (line: number, headingId: string) => void;
  lang: 'it' | 'en';
  activeLine?: number;
  syncPaused?: boolean;
}

export function TableOfContents({
  content,
  onNavigate,
  lang,
  activeLine = 1,
  syncPaused = false,
}: TableOfContentsProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const toc = useMemo(() => {
    const lines = content.split('\n');
    const items: TOCItem[] = [];
    let inFence = false;

    const headerRegex = /^(#{1,6})\s+(.*)$/;

    lines.forEach((rawLine, index) => {
      const line = rawLine.replace(/\r$/, '');
      const trimmed = line.trim();
      if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
        inFence = !inFence;
        return;
      }
      if (inFence) return;
      const match = line.match(headerRegex);
      if (match) {
        const cleanText = match[2].replace(/\s+#+\s*$/, '').trim();
        items.push({
          id: `heading-${index}`,
          text: cleanText,
          level: match[1].length,
          line: index + 1, // CodeMirror lines are 1-based
        });
      }
    });

    return items;
  }, [content]);

  const activeItemId = useMemo(() => {
    if (!toc.length || !activeLine) return null;
    let active: TOCItem | null = null;
    for (const item of toc) {
      if (item.line <= activeLine) {
        active = item;
      } else {
        break;
      }
    }
    return active ? active.id : toc[0].id;
  }, [toc, activeLine]);

  // Auto-scroll ONLY within the TOC scroll container so ancestor panels never shift
  useEffect(() => {
    if (!activeItemId || !containerRef.current) return;
    const container = containerRef.current;
    const itemEl = container.querySelector(`[data-toc-id="${activeItemId}"]`) as HTMLElement | null;
    if (!itemEl) return;

    const containerRect = container.getBoundingClientRect();
    const itemRect = itemEl.getBoundingClientRect();
    const padding = 24;

    if (itemRect.top < containerRect.top + padding) {
      const targetTop = Math.max(0, container.scrollTop + (itemRect.top - containerRect.top) - padding);
      container.scrollTo({ top: targetTop, behavior: 'smooth' });
    } else if (itemRect.bottom > containerRect.bottom - padding) {
      const targetTop = container.scrollTop + (itemRect.bottom - containerRect.bottom) + padding;
      container.scrollTo({ top: targetTop, behavior: 'smooth' });
    }
  }, [activeItemId]);

  if (toc.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-4 text-gray-400 dark:text-zinc-600 space-y-2">
        <ListTree size={24} className="opacity-50" />
        <span className="text-xs text-center">
          {lang === 'it' ? 'Nessun titolo trovato' : 'No headings found'}
        </span>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="h-full overflow-y-auto p-4 custom-scrollbar">
      <div className="flex items-center justify-between gap-1.5 mb-4">
        <h3 className="font-bold text-xs text-gray-700 dark:text-zinc-300 flex items-center gap-1.5 uppercase tracking-wider">
          <ListTree size={14} />
          {lang === 'it' ? 'Indice' : 'Outline'}
        </h3>
        {syncPaused && (
          <span
            className="inline-flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400 border border-gray-200 dark:border-zinc-700"
            title={
              lang === 'it'
                ? 'Sincronizzazione automatica in pausa'
                : 'Auto-sync paused'
            }
          >
            <Unlink2 size={10} />
            {lang === 'it' ? 'Pausa' : 'Paused'}
          </span>
        )}
      </div>
      <ul className="space-y-1.5">
        {toc.map((item) => {
          const isActive = item.id === activeItemId;
          return (
            <li
              key={item.id}
              data-toc-id={item.id}
              style={{ paddingLeft: `${(item.level - 1) * 12 + 6}px` }}
              className={`text-[11px] py-1 px-1.5 rounded cursor-pointer truncate transition-colors ${
                isActive
                  ? 'text-blue-600 dark:text-[#8AB4F8] bg-blue-50 dark:bg-[#8AB4F8]/15 font-bold border-l-2 border-blue-500 dark:border-[#8AB4F8]'
                  : 'text-gray-600 dark:text-zinc-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20'
              }`}
              onClick={() => onNavigate(item.line, item.id)}
              title={item.text}
            >
              {item.text}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
