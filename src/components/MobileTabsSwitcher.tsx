import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Plus,
  Cloud,
  Terminal,
  BookOpen,
  FileText,
  FileCode,
  Check,
  LogOut,
  AlertTriangle,
} from 'lucide-react';
import { MobileOpenTab, isMobileTabDirty } from '../utils/mobileTabs';

interface MobileTabsSwitcherProps {
  tabs: MobileOpenTab[];
  activeTabId: string | null;
  lang: 'it' | 'en';
  compact?: boolean;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string, force?: boolean) => { closed: boolean; blockedDirty?: boolean };
  onNewTab: () => void;
  onQuitAll: (force?: boolean) => Promise<{ success: boolean; message: string }> | void;
}

export function MobileTabsSwitcher({
  tabs,
  activeTabId,
  lang,
  compact = false,
  onSelectTab,
  onCloseTab,
  onNewTab,
  onQuitAll,
}: MobileTabsSwitcherProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [confirmDirtyTabId, setConfirmDirtyTabId] = useState<string | null>(null);
  const [confirmForceQuitAll, setConfirmForceQuitAll] = useState(false);
  const [quitAllHint, setQuitAllHint] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const dirtyCount = tabs.filter(isMobileTabDirty).length;
  const tabCountLabel = tabs.length > 99 ? '99+' : String(Math.max(tabs.length, 0));

  useEffect(() => {
    if (!isOpen) {
      setConfirmDirtyTabId(null);
      setConfirmForceQuitAll(false);
      setQuitAllHint(null);
      return;
    }
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  const renderSourceIcon = (tab: MobileOpenTab, isActive: boolean) => {
    const colorClass = isActive
      ? 'text-blue-600 dark:text-[#8AB4F8]'
      : 'text-gray-400 dark:text-zinc-500';
    if (tab.source === 'drive') return <Cloud size={14} className={colorClass} />;
    if (tab.source === 'posix') return <Terminal size={14} className={colorClass} />;
    if (tab.source === 'help') return <BookOpen size={14} className={colorClass} />;
    if (['py', 'js', 'ts', 'kt', 'c', 'cpp', 'java', 'rs', 'go', 'bash', 'tex'].includes(tab.format)) {
      return <FileCode size={14} className={colorClass} />;
    }
    return <FileText size={14} className={colorClass} />;
  };

  const getSourceLabel = (tab: MobileOpenTab) => {
    if (tab.source === 'drive') return 'Drive';
    if (tab.source === 'posix') return 'POSIX';
    if (tab.source === 'help') return lang === 'it' ? 'Manuale' : 'Manual';
    if (tab.source === 'local') return lang === 'it' ? 'Locale' : 'Local';
    return 'Workspace';
  };

  const handleCloseClick = (e: React.MouseEvent, tab: MobileOpenTab) => {
    e.stopPropagation();
    const isDirty = isMobileTabDirty(tab);
    if (isDirty && confirmDirtyTabId !== tab.id) {
      setConfirmDirtyTabId(tab.id);
      return;
    }
    const res = onCloseTab(tab.id, isDirty);
    if (res.closed) {
      setConfirmDirtyTabId(null);
      if (tabs.length <= 1) {
        setIsOpen(false);
      }
    }
  };

  const handleQuitAllClick = async () => {
    const result = await onQuitAll(confirmForceQuitAll);
    if (result && !result.success) {
      setConfirmForceQuitAll(true);
      setQuitAllHint(result.message);
      return;
    }
    setIsOpen(false);
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        id={compact ? 'mobile-tabs-counter-btn-compact' : 'mobile-tabs-counter-btn'}
        onClick={() => setIsOpen((prev) => !prev)}
        className={`relative flex items-center justify-center rounded-lg border transition-all active:scale-95 cursor-pointer ${
          compact ? 'px-1.5 py-0.5 h-7' : 'px-1.5 py-1 h-8'
        } ${
          isOpen
            ? 'border-blue-500 dark:border-[#8AB4F8] bg-blue-50 dark:bg-[#2C313C] text-blue-700 dark:text-[#8AB4F8]'
            : 'border-gray-300 dark:border-[#2D2D2D] bg-gray-100 dark:bg-[#16181D] text-gray-800 dark:text-zinc-200 hover:bg-gray-200 dark:hover:bg-[#242832]'
        }`}
        title={
          lang === 'it'
            ? `Schede aperte (${tabs.length}) — tocca per cambiare file o chiudere schede`
            : `Open tabs (${tabs.length}) — tap to switch files or close tabs`
        }
        aria-expanded={isOpen}
        aria-label={
          lang === 'it'
            ? `${tabs.length} schede aperte`
            : `${tabs.length} open tabs`
        }
      >
        <span
          className={`inline-flex items-center justify-center min-w-[20px] h-[20px] px-1 rounded-[5px] border-[1.75px] font-mono font-bold text-[11px] leading-none ${
            isOpen
              ? 'border-blue-600 dark:border-[#8AB4F8]'
              : 'border-gray-600 dark:border-zinc-300'
          }`}
        >
          {tabCountLabel}
        </span>
        {dirtyCount > 0 && (
          <span
            className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-white dark:ring-[#0D0F12]"
            title={
              lang === 'it'
                ? `${dirtyCount} scheda/e con modifiche non salvate`
                : `${dirtyCount} tab(s) with unsaved changes`
            }
          />
        )}
      </button>

      {isOpen && (
        <div
          id="mobile-tabs-switcher-menu"
          className="fixed sm:absolute right-2 sm:right-0 top-12 sm:top-full sm:mt-1.5 z-[120] w-[min(92vw,330px)] rounded-2xl border border-gray-200 dark:border-[#2D2D2D] bg-white dark:bg-[#16181D] shadow-2xl overflow-hidden flex flex-col font-sans"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-3 py-2.5 border-b border-gray-100 dark:border-[#2D2D2D] bg-gray-50/80 dark:bg-[#0D0F12]/80">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-bold text-gray-800 dark:text-zinc-100 truncate">
                {lang === 'it' ? `Schede aperte (${tabs.length})` : `Open Tabs (${tabs.length})`}
              </span>
              <span className="text-[10px] font-mono text-gray-400 dark:text-zinc-500">
                :bn / :bp / :q
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-zinc-200 cursor-pointer"
              aria-label={lang === 'it' ? 'Chiudi elenco schede' : 'Close tabs menu'}
            >
              <X size={14} />
            </button>
          </div>

          {/* Open Tabs List */}
          <div className="overflow-y-auto max-h-[50dvh] p-2 space-y-1">
            {tabs.length === 0 ? (
              <p className="text-xs text-center text-gray-400 dark:text-zinc-500 py-4">
                {lang === 'it' ? 'Nessuna scheda aperta.' : 'No open tabs.'}
              </p>
            ) : (
              tabs.map((tab) => {
                const isActive = tab.id === activeTabId;
                const isDirty = isMobileTabDirty(tab);
                const isConfirmingDiscard = confirmDirtyTabId === tab.id;

                return (
                  <div
                    key={tab.id}
                    onClick={() => {
                      onSelectTab(tab.id);
                      setIsOpen(false);
                    }}
                    className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border transition-all cursor-pointer ${
                      isActive
                        ? 'bg-blue-50 dark:bg-[#8AB4F8]/15 border-blue-200 dark:border-[#8AB4F8]/40 text-blue-900 dark:text-[#E8F0FE]'
                        : 'bg-transparent border-transparent hover:bg-gray-100 dark:hover:bg-[#232732] text-gray-700 dark:text-zinc-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="shrink-0">{renderSourceIcon(tab, isActive)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`text-xs font-mono truncate ${isActive ? 'font-bold' : 'font-medium'}`}>
                            {tab.filename}
                          </span>
                          {isDirty && (
                            <span
                              className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                              title={lang === 'it' ? 'Modifiche non salvate' : 'Unsaved changes'}
                            />
                          )}
                          {isActive && (
                            <Check size={12} className="text-blue-600 dark:text-[#8AB4F8] shrink-0" />
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-gray-400 dark:text-zinc-500 mt-0.5">
                          <span className="uppercase font-mono">{tab.format}</span>
                          <span>•</span>
                          <span>{getSourceLabel(tab)}</span>
                          {isDirty && (
                            <>
                              <span>•</span>
                              <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                {lang === 'it' ? 'modificato' : 'unsaved'}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handleCloseClick(e, tab)}
                      className={`shrink-0 rounded-lg transition-all cursor-pointer ${
                        isConfirmingDiscard
                          ? 'px-2 py-1 bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold flex items-center gap-1'
                          : 'p-1.5 text-gray-400 hover:text-red-500 hover:bg-gray-200/70 dark:hover:bg-[#2C313C]'
                      }`}
                      title={
                        isConfirmingDiscard
                          ? lang === 'it'
                            ? 'Tocca di nuovo per scartare le modifiche e chiudere'
                            : 'Tap again to discard changes and close'
                          : lang === 'it'
                          ? `Chiudi "${tab.filename}"`
                          : `Close "${tab.filename}"`
                      }
                    >
                      {isConfirmingDiscard ? (
                        <>
                          <AlertTriangle size={11} />
                          <span>{lang === 'it' ? 'Scarta' : 'Discard'}</span>
                        </>
                      ) : (
                        <X size={14} />
                      )}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {quitAllHint && (
            <div className="px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 border-t border-amber-200 dark:border-amber-800/40 text-[10.5px] text-amber-800 dark:text-amber-300 leading-snug">
              {quitAllHint}
            </div>
          )}

          {/* Footer Quick Actions */}
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 border-t border-gray-100 dark:border-[#2D2D2D] bg-gray-50/70 dark:bg-[#0D0F12]/70">
            <button
              type="button"
              onClick={() => {
                onNewTab();
                setIsOpen(false);
              }}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all active:scale-95 cursor-pointer"
            >
              <Plus size={14} />
              <span>{lang === 'it' ? 'Nuova scheda' : 'New tab'}</span>
            </button>

            <button
              type="button"
              onClick={handleQuitAllClick}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl border text-xs font-bold transition-all active:scale-95 cursor-pointer ${
                confirmForceQuitAll
                  ? 'border-red-600 bg-red-600 text-white hover:bg-red-700'
                  : 'border-gray-200 dark:border-[#2D2D2D] bg-white dark:bg-[#16181D] text-gray-700 dark:text-zinc-300 hover:text-red-600 dark:hover:text-red-400'
              }`}
              title={lang === 'it' ? 'Chiudi tutte le schede ed esci (:q all)' : 'Close all tabs and exit (:q all)'}
            >
              <LogOut size={13} />
              <span>
                {confirmForceQuitAll
                  ? lang === 'it'
                    ? 'Forza (:qa!)'
                    : 'Force (:qa!)'
                  : lang === 'it'
                  ? 'Chiudi tutte'
                  : 'Close all'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
