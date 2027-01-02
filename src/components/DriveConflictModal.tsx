import React, { useEffect, useState } from 'react';
import { AlertTriangle, Cloud, RefreshCw, CopyPlus, UploadCloud, X } from 'lucide-react';
import { DriveConflictInfo, buildConflictCopyFilename } from '../utils/googleDrive';

export interface ActiveDriveConflictState extends DriveConflictInfo {
  localContent: string;
  closeAfterSave: boolean;
}

interface DriveConflictModalProps {
  conflict: ActiveDriveConflictState | null;
  lang: 'it' | 'en';
  isBusy: boolean;
  onCancel: () => void;
  onReloadFromDrive: () => Promise<void> | void;
  onForceOverwrite: () => Promise<void> | void;
  onSaveAsNewFile: (newFilename: string) => Promise<void> | void;
}

function formatIsoTimestamp(iso: string | null | undefined, lang: 'it' | 'en'): string {
  if (!iso) return lang === 'it' ? 'Sconosciuta' : 'Unknown';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(lang === 'it' ? 'it-IT' : 'en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const DriveConflictModal: React.FC<DriveConflictModalProps> = ({
  conflict,
  lang,
  isBusy,
  onCancel,
  onReloadFromDrive,
  onForceOverwrite,
  onSaveAsNewFile,
}) => {
  const [copyName, setCopyName] = useState('');
  const [showCopyInput, setShowCopyInput] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  useEffect(() => {
    if (conflict) {
      setCopyName(buildConflictCopyFilename(conflict.filename, lang));
      setShowCopyInput(false);
      setCopyError(null);
    }
  }, [conflict, lang]);

  useEffect(() => {
    if (!conflict) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [conflict, isBusy, onCancel]);

  if (!conflict) return null;

  const isIt = lang === 'it';
  const remoteAuthor =
    conflict.remoteAuthorName && conflict.remoteAuthorEmail
      ? `${conflict.remoteAuthorName} (${conflict.remoteAuthorEmail})`
      : conflict.remoteAuthorName || conflict.remoteAuthorEmail || null;

  const handleConfirmCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = copyName.trim();
    if (!trimmed) {
      setCopyError(isIt ? 'Inserisci un nome file valido.' : 'Please enter a valid filename.');
      return;
    }
    if (trimmed.toLowerCase().endsWith('.docx')) {
      setCopyError(
        isIt
          ? 'Usa un formato di testo/codice (es. .md, .txt), non .docx.'
          : 'Use a text/code extension (e.g. .md, .txt), not .docx.'
      );
      return;
    }
    setCopyError(null);
    await onSaveAsNewFile(trimmed);
  };

  return (
    <div
      id="drive-conflict-modal"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/65 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drive-conflict-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-amber-500/40 bg-white dark:bg-[#14171D] text-gray-900 dark:text-zinc-100 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 py-3.5 bg-amber-50 dark:bg-amber-950/35 border-b border-amber-200 dark:border-amber-800/40">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="p-1.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">
              <AlertTriangle size={18} />
            </div>
            <div className="min-w-0">
              <h2
                id="drive-conflict-title"
                className="text-sm font-bold text-amber-950 dark:text-amber-200 leading-tight"
              >
                {isIt
                  ? 'Conflitto di modifica su Google Drive'
                  : 'Google Drive Modification Conflict'}
              </h2>
              <p className="text-[11px] text-amber-900/80 dark:text-amber-300/80 mt-0.5 truncate font-mono">
                {conflict.filename}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="p-1 rounded-lg text-gray-500 hover:text-gray-800 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer disabled:opacity-40"
            title={isIt ? 'Annulla (Esc)' : 'Cancel (Esc)'}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="px-4 py-4 space-y-3.5">
          <p className="text-xs text-gray-700 dark:text-zinc-300 leading-relaxed">
            {isIt
              ? 'Questo file è stato modificato su Google Drive (ad esempio da valed o da un altro dispositivo) dopo che lo hai aperto in LiViA. Il salvataggio è stato bloccato per evitare di perdere le modifiche esterne.'
              : 'This file was modified on Google Drive (for example from valed or another device) after you opened it in LiViA. Saving was stopped to prevent overwriting external changes.'}
          </p>

          {/* Timestamp comparison */}
          <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950/70 p-3 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-500 dark:text-zinc-400">
                {isIt ? 'Versione aperta in LiViA:' : 'Version opened in LiViA:'}
              </span>
              <span className="font-mono font-medium text-gray-800 dark:text-zinc-200">
                {formatIsoTimestamp(conflict.baseModifiedTime, lang)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-amber-700 dark:text-amber-400 font-medium flex items-center gap-1">
                <Cloud size={12} />
                {isIt ? 'Ultima modifica su Drive:' : 'Latest change on Drive:'}
              </span>
              <span className="font-mono font-semibold text-amber-800 dark:text-amber-300">
                {formatIsoTimestamp(conflict.remoteModifiedTime, lang)}
              </span>
            </div>
            {remoteAuthor && (
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-gray-200/80 dark:border-zinc-800/80">
                <span className="text-gray-500 dark:text-zinc-400">
                  {isIt ? 'Modificato da:' : 'Modified by:'}
                </span>
                <span className="font-mono text-gray-700 dark:text-zinc-300 truncate max-w-[260px]">
                  {remoteAuthor}
                </span>
              </div>
            )}
          </div>

          {/* Optional "Save with new name" form */}
          {showCopyInput && (
            <form
              onSubmit={handleConfirmCopy}
              className="rounded-xl border border-emerald-500/35 bg-emerald-50/60 dark:bg-emerald-950/25 p-3 space-y-2"
            >
              <label className="block text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
                {isIt
                  ? 'Nome della nuova copia su Google Drive (stessa cartella):'
                  : 'New copy filename on Google Drive (same folder):'}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="drive-conflict-copy-name-input"
                  type="text"
                  value={copyName}
                  onChange={(e) => setCopyName(e.target.value)}
                  disabled={isBusy}
                  autoFocus
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700/60 bg-white dark:bg-zinc-900 text-xs font-mono text-gray-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                />
                <button
                  id="drive-conflict-confirm-copy-btn"
                  type="submit"
                  disabled={isBusy}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {isBusy ? (isIt ? 'Salvataggio...' : 'Saving...') : isIt ? 'Salva copia' : 'Save copy'}
                </button>
              </div>
              {copyError && (
                <p className="text-[11px] text-red-600 dark:text-red-400">{copyError}</p>
              )}
            </form>
          )}

          {/* Action buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            <button
              id="drive-conflict-reload-btn"
              type="button"
              disabled={isBusy}
              onClick={() => onReloadFromDrive()}
              className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-blue-300 dark:border-blue-700/60 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-900/50 text-blue-800 dark:text-blue-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              title={isIt ? 'Equivalente Vim: :e!' : 'Vim equivalent: :e!'}
            >
              <RefreshCw size={14} className={isBusy ? 'animate-spin' : ''} />
              <span>{isIt ? 'Ricarica da Drive' : 'Reload from Drive'}</span>
            </button>

            <button
              id="drive-conflict-save-copy-btn"
              type="button"
              disabled={isBusy}
              onClick={() => setShowCopyInput((prev) => !prev)}
              className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700/60 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              <CopyPlus size={14} />
              <span>{isIt ? 'Salva nuovo nome' : 'Save with new name'}</span>
            </button>

            <button
              id="drive-conflict-force-btn"
              type="button"
              disabled={isBusy}
              onClick={() => onForceOverwrite()}
              className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-red-300 dark:border-red-700/60 bg-red-50 hover:bg-red-100 dark:bg-red-950/45 dark:hover:bg-red-900/55 text-red-800 dark:text-red-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              title={isIt ? 'Equivalente Vim: :w!' : 'Vim equivalent: :w!'}
            >
              <UploadCloud size={14} />
              <span>{isIt ? 'Sovrascrivi (:w!)' : 'Overwrite (:w!)'}</span>
            </button>
          </div>

          <div className="flex items-center justify-between pt-1 text-[10px] text-gray-500 dark:text-zinc-400">
            <span className="font-mono">
              {isIt ? 'Scorciatoie Vim: :w! forza · :e! ricarica' : 'Vim shortcuts: :w! force · :e! reload'}
            </span>
            <button
              type="button"
              disabled={isBusy}
              onClick={onCancel}
              className="underline hover:text-gray-800 dark:hover:text-zinc-200 cursor-pointer disabled:opacity-40"
            >
              {isIt ? 'Torna all’editor' : 'Back to editor'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
