import { Vim } from '@replit/codemirror-vim';
import { EditorView } from '@codemirror/view';
import {
  DEFAULT_GEMINI_MODEL_ID,
  normalizeAiModelTier,
  getAiModelDisplayName,
  setActiveGeminiModel,
  fetchLiveGeminiModels,
  isDeprecatedGeminiModel,
  isValidCustomModelId,
} from '../utils/geminiClient';
import { withAuthorizedVimExecution } from './mobileVimEngine';

export interface SaveFileStateOptions {
  force?: boolean;
  closeAfterSave?: boolean;
}

export interface SaveFileStateResult {
  saved: boolean;
  conflict?: boolean;
  readOnly?: boolean;
  message?: string;
}

export interface OpenFileStateOptions {
  forceReload?: boolean;
}

export interface VimCommandsContext {
  lang: string;
  filename: string;
  content: string;
  onSaveFileState: (
    filename: string,
    content: string,
    options?: SaveFileStateOptions
  ) => void | SaveFileStateResult | Promise<void | SaveFileStateResult>;
  onReadFileState?: (name: string) => string | null | Promise<string | null>;
  onOpenFileState?: (
    targetName: string,
    options?: OpenFileStateOptions
  ) =>
    | { found: boolean; name: string; message?: string }
    | Promise<{ found: boolean; name: string; message?: string }>;
  onTearFileState?: (target: string) => { found: boolean; name: string; content?: string } | Promise<{ found: boolean; name: string; content?: string }>;
  onCloseFileState?: (
    force: boolean,
    options?: { afterWrite?: boolean; liveContent?: string }
  ) => { message: string } | void;
  onQuitAllState?: (
    force: boolean,
    options?: { saveAll?: boolean; liveContent?: string }
  ) => { message: string } | void | Promise<{ message: string } | void>;
  onCycleBufferState?: (
    direction: 'next' | 'prev',
    liveContent?: string
  ) => { message: string } | void;
  onShowHelp?: (cmd?: string) => void;
  onAiCommand?: (
    type: 'prompt' | 'translate' | 'latin',
    prompt: string,
    targetText: string,
    isSelection: boolean,
    onInsert: (text: string) => void
  ) => void;
  setLang?: (lang: 'it' | 'en') => void;
  showFlashMessage: (msg: string) => void;
  setShowLineNumbers?: (show: boolean) => void;
  onOpenAiAssistant?: () => void;
  insertBelowCursor?: (text: string) => void;
}

let _liviaCoreMappingsRegistered = false;

export function registerVimCommands(ctxOrGetter: VimCommandsContext | (() => VimCommandsContext)) {
  const getCtx: () => VimCommandsContext =
    typeof ctxOrGetter === 'function' ? ctxOrGetter : () => ctxOrGetter;

  if (!_liviaCoreMappingsRegistered) {
    Vim.mapCommand('zc', 'action', 'fold', {}, {});
    Vim.mapCommand('zo', 'action', 'unfold', {}, {});
    Vim.map('ZZ', ':wq<CR>', 'normal');
    _liviaCoreMappingsRegistered = true;
  }

  Vim.defineEx('write', 'w', async (cm: any, params: any) => {
    const { lang, filename, content, onSaveFileState, showFlashMessage } = getCtx();
    const rawArg = (params?.argString || '').trim();
    const force = Boolean(params?.bang) || rawArg === '!' || rawArg.startsWith('! ');
    const cleanedArg = rawArg.replace(/^!\s*/, '');
    const rawTarget = cleanedArg || filename;
    const currentText = cm?.getValue ? cm.getValue() : content;
    const saveRes = await onSaveFileState(rawTarget, currentText, { force, closeAfterSave: false });
    if (saveRes && saveRes.saved === false) {
      if (saveRes.message) {
        showFlashMessage(saveRes.message);
      }
      return;
    }
    const savedMsg = saveRes && typeof saveRes === 'object' && saveRes.message
      ? saveRes.message
      : (lang === 'it' ? `"${rawTarget}" salvato.` : `"${rawTarget}" written.`);
    showFlashMessage(savedMsg);
  });

  Vim.defineEx('edit', 'e', async (cm: any, params: any) => {
    const { lang, onOpenFileState, onSaveFileState, showFlashMessage } = getCtx();
    const rawArg = (params?.argString || '').trim();
    const forceReload = Boolean(params?.bang) || rawArg === '!' || rawArg.startsWith('! ');
    const cleanedArg = rawArg.replace(/^!\s*/, '');
    const rawTarget = cleanedArg || params?.args?.[0]?.trim() || '';
    if (!rawTarget && forceReload && onOpenFileState) {
      const res = await onOpenFileState('', { forceReload: true });
      if (res?.message) {
        showFlashMessage(res.message);
      } else if (res?.found) {
        showFlashMessage(lang === 'it' ? `Ricaricato "${res.name}"` : `Reloaded "${res.name}"`);
      }
      return;
    }
    if (!rawTarget) {
      showFlashMessage(
        lang === 'it'
          ? 'Specificare un nome file o percorso POSIX (es. :e /percorso/file.md) oppure :e! per ricaricare.'
          : 'Specify a filename or POSIX path (e.g. :e /path/to/file.md), or :e! to reload.'
      );
      return;
    }
    if (onOpenFileState) {
      const res = await onOpenFileState(rawTarget, { forceReload });
      if (res?.message) {
        showFlashMessage(res.message);
      } else if (res?.found) {
        showFlashMessage(lang === 'it' ? `Aperto "${res.name}"` : `Opened "${res.name}"`);
      }
      return;
    }
    if (typeof window !== 'undefined' && onSaveFileState) {
      await onSaveFileState(rawTarget, '', { force: forceReload });
      showFlashMessage(lang === 'it' ? `Nuovo file "${rawTarget}"` : `New file "${rawTarget}"`);
    }
  });

  Vim.defineEx('read', 'r', async (cm: any, params: any) => {
    const { lang, onReadFileState, insertBelowCursor, showFlashMessage } = getCtx();
    const rawTarget = params?.argString?.trim() || params?.args?.[0]?.trim() || '';
    if (!rawTarget) {
      showFlashMessage(
        lang === 'it'
          ? 'Specificare un file o percorso POSIX da inserire (es. :r /percorso/file.md).'
          : 'Specify a file or POSIX path to read (e.g. :r /path/to/file.md).'
      );
      return;
    }
    if (onReadFileState) {
      const readContent = await onReadFileState(rawTarget);
      if (readContent !== null && readContent !== undefined) {
        if (insertBelowCursor) {
          insertBelowCursor(readContent);
        } else if (cm?.replaceRange && cm?.getCursor) {
          withAuthorizedVimExecution(cm.cm6, () => {
            const cur = cm.getCursor();
            const lineText = cm.getLine ? cm.getLine(cur.line) || '' : '';
            cm.replaceRange('\n' + readContent, { line: cur.line, ch: lineText.length });
          });
        }
        showFlashMessage(
          lang === 'it'
            ? `Inserito contenuto da "${rawTarget}"`
            : `Inserted content from "${rawTarget}"`
        );
      } else {
        showFlashMessage(
          lang === 'it'
            ? `File "${rawTarget}" non trovato.`
            : `File "${rawTarget}" not found.`
        );
      }
    }
  });

  Vim.defineEx('quit', 'q', async (cm: any, params: any) => {
    const { lang, content, onCloseFileState, onQuitAllState, showFlashMessage } = getCtx();
    const rawArg = (params?.argString || '').trim().toLowerCase();
    const liveContent = cm?.getValue ? cm.getValue() : content;

    // Support ":q all" and ":q all!" (and ":q! all") to close all mobile tabs / quit LiViA
    if (rawArg === 'all' || rawArg === 'all!') {
      const forceAll = Boolean(params?.bang) || rawArg === 'all!';
      if (onQuitAllState) {
        const res = await onQuitAllState(forceAll, { saveAll: false, liveContent });
        if (res && res.message) {
          showFlashMessage(res.message);
        }
        return;
      }
    }

    const force = Boolean(params?.bang) || rawArg === '!';
    if (onCloseFileState) {
      const res = onCloseFileState(force, { afterWrite: false, liveContent });
      if (res && res.message) {
        showFlashMessage(res.message);
      } else {
        showFlashMessage(lang === 'it' ? 'Ultimo file chiuso' : 'Last file closed');
      }
    }
  });

  Vim.defineEx('qall', 'qa', async (cm: any, params: any) => {
    const { lang, content, onQuitAllState, onCloseFileState, showFlashMessage } = getCtx();
    const rawArg = (params?.argString || '').trim();
    const force = Boolean(params?.bang) || rawArg === '!';
    const liveContent = cm?.getValue ? cm.getValue() : content;
    if (onQuitAllState) {
      const res = await onQuitAllState(force, { saveAll: false, liveContent });
      if (res && res.message) {
        showFlashMessage(res.message);
      }
      return;
    }
    if (onCloseFileState) {
      const res = onCloseFileState(force, { afterWrite: false, liveContent });
      if (res && res.message) showFlashMessage(res.message);
      else showFlashMessage(lang === 'it' ? 'Chiusura LiViA...' : 'Closing LiViA...');
    }
  });

  Vim.defineEx('wqall', 'wqa', async (cm: any, params: any) => {
    const { lang, filename, content, onSaveFileState, onQuitAllState, onCloseFileState, showFlashMessage } = getCtx();
    const rawArg = (params?.argString || '').trim();
    const force = Boolean(params?.bang) || rawArg === '!';
    const liveContent = cm?.getValue ? cm.getValue() : content;
    if (onQuitAllState) {
      const res = await onQuitAllState(force, { saveAll: true, liveContent });
      if (res && res.message) {
        showFlashMessage(res.message);
      }
      return;
    }
    const saveRes = await onSaveFileState(filename, liveContent, { force, closeAfterSave: true });
    if (saveRes && saveRes.saved === false) {
      if (saveRes.message) showFlashMessage(saveRes.message);
      return;
    }
    if (onCloseFileState) {
      const res = onCloseFileState(true, { afterWrite: true, liveContent });
      if (res && res.message) showFlashMessage(res.message);
      else showFlashMessage(lang === 'it' ? 'Salvato e chiuso' : 'Saved and closed');
    }
  });

  Vim.defineEx('wq', 'wq', async (cm: any, params: any) => {
    const { lang, filename, content, onSaveFileState, onCloseFileState, showFlashMessage } = getCtx();
    const rawArg = (params?.argString || '').trim();
    const force = Boolean(params?.bang) || rawArg === '!' || rawArg.startsWith('! ');
    const cleanedArg = rawArg.replace(/^!\s*/, '');
    const rawTarget = cleanedArg || filename;
    const currentText = cm?.getValue ? cm.getValue() : content;
    const saveRes = await onSaveFileState(rawTarget, currentText, { force, closeAfterSave: true });
    if (saveRes && saveRes.saved === false) {
      if (saveRes.message) {
        showFlashMessage(saveRes.message);
      }
      return;
    }
    if (onCloseFileState) {
      const res = onCloseFileState(true, { afterWrite: true, liveContent: currentText });
      if (res && res.message) {
        showFlashMessage(res.message);
      } else {
        showFlashMessage(lang === 'it' ? 'Salvato e chiuso' : 'Saved and closed');
      }
    }
  });

  Vim.defineEx('bnext', 'bn', (cm: any) => {
    const { content, onCycleBufferState, showFlashMessage } = getCtx();
    const liveContent = cm?.getValue ? cm.getValue() : content;
    if (onCycleBufferState) {
      const res = onCycleBufferState('next', liveContent);
      if (res && res.message) showFlashMessage(res.message);
    }
  });

  const handlePrevBuffer = (cm: any) => {
    const { content, onCycleBufferState, showFlashMessage } = getCtx();
    const liveContent = cm?.getValue ? cm.getValue() : content;
    if (onCycleBufferState) {
      const res = onCycleBufferState('prev', liveContent);
      if (res && res.message) showFlashMessage(res.message);
    }
  };
  Vim.defineEx('bprevious', 'bp', handlePrevBuffer);
  Vim.defineEx('bprev', 'bprev', handlePrevBuffer);

  const showModelInfo = () => {
    const { lang, showFlashMessage } = getCtx();
    const currentModel = normalizeAiModelTier(
      typeof window !== 'undefined' ? localStorage.getItem('livia_gemini_model') : DEFAULT_GEMINI_MODEL_ID
    );
    const modelLabel = getAiModelDisplayName(currentModel);
    showFlashMessage(lang === 'it' ? `Modello AI in uso: ${modelLabel}` : `Current AI Model: ${modelLabel}`);
  };

  Vim.defineEx('model', 'model', showModelInfo);
  Vim.defineEx('tier', 'tier', showModelInfo);

  const setLanguage = (_cm: any, params: any) => {
    const { lang, setLang, showFlashMessage } = getCtx();
    const arg = params?.argString?.trim()?.replace('?', '');
    if (arg === 'it') {
      if (setLang) setLang('it');
      showFlashMessage('✓ Lingua impostata su Italiano (IT).');
    } else if (arg === 'en') {
      if (setLang) setLang('en');
      showFlashMessage('✓ Language set to English (EN).');
    } else {
      const currLangName = lang === 'it' ? 'Italiano (IT)' : 'English (EN)';
      showFlashMessage(lang === 'it' ? `Lingua attiva: ${currLangName}` : `Active Language: ${currLangName}`);
    }
  };

  Vim.defineEx('lang', 'lang', setLanguage);
  Vim.defineEx('language', 'language', setLanguage);

  const showCreditsInfo = () => {
    const { lang, showFlashMessage } = getCtx();
    const customKey = typeof window !== 'undefined' ? localStorage.getItem('livia_custom_gemini_key') : null;
    if (customKey) {
      showFlashMessage(
        lang === 'it'
          ? '✓ Chiave API personale attiva. Controlla il consumo esatto su AI Studio.'
          : '✓ Personal API key active. Check exact usage & quotas on AI Studio.'
      );
    } else {
      showFlashMessage(
        lang === 'it'
          ? '✓ Stai usando la chiave di sistema dei Secret della piattaforma (Gratuita).'
          : '✓ You are using the shared platform Secret API key (Free tier).'
      );
    }
  };

  Vim.defineEx('credits', 'credits', showCreditsInfo);
  Vim.defineEx('quota', 'quota', showCreditsInfo);

  Vim.defineEx('set', 'set', (_cm: any, params: any) => {
    const { lang, setLang, setShowLineNumbers, showFlashMessage } = getCtx();
    const param = params?.argString?.trim();
    if (!param) return;
    const setModelMatch = param.match(/(?:^|\s)model=(\S+)/i);
    if (setModelMatch && setModelMatch[1]) {
      const rawModelVal = setModelMatch[1].trim();
      if (isDeprecatedGeminiModel(rawModelVal)) {
        const applied = setActiveGeminiModel(DEFAULT_GEMINI_MODEL_ID, false);
        const label = getAiModelDisplayName(applied);
        showFlashMessage(
          lang === 'it'
            ? `Modello deprecato sostituito con ${label}.`
            : `Deprecated model upgraded to ${label}.`
        );
      } else if (isValidCustomModelId(rawModelVal)) {
        const applied = setActiveGeminiModel(rawModelVal, true);
        const label = getAiModelDisplayName(applied);
        showFlashMessage(lang === 'it' ? `✓ Modello impostato su ${label}.` : `✓ Model set to ${label}.`);
      } else {
        showFlashMessage(lang === 'it' ? `ID modello non valido: ${rawModelVal}` : `Invalid model ID: ${rawModelVal}`);
      }
    } else if (param.includes('lang=it')) {
      if (setLang) setLang('it');
      showFlashMessage('✓ Lingua impostata su Italiano (IT).');
    } else if (param.includes('lang=en')) {
      if (setLang) setLang('en');
      showFlashMessage('✓ Language set to English (EN).');
    } else if (param === 'nu' || param === 'number') {
      if (setShowLineNumbers) setShowLineNumbers(true);
      showFlashMessage('✓ Line numbers enabled');
    } else if (param === 'nonu' || param === 'nonumber') {
      if (setShowLineNumbers) setShowLineNumbers(false);
      showFlashMessage('✓ Line numbers disabled');
    }
  });

  Vim.defineEx('tear', 'tear', async (_cm: any, params: any) => {
    const { lang, onTearFileState, showFlashMessage } = getCtx();
    const rawTarget = params?.argString?.trim() || params?.args?.[0]?.trim() || '';
    if (!rawTarget) {
      showFlashMessage(lang === 'it' ? 'Specificare un nome file o percorso POSIX.' : 'Specify a filename or POSIX path.');
      return;
    }
    if (onTearFileState) {
      const res = await onTearFileState(rawTarget);
      if (res.found && res.content !== undefined) {
        try {
          await navigator.clipboard.writeText(res.content);
          showFlashMessage(lang === 'it' ? `Contenuto di "${res.name}" copiato negli appunti.` : `Content of "${res.name}" copied to clipboard.`);
        } catch {
          showFlashMessage(lang === 'it' ? 'Errore durante la copia negli appunti.' : 'Error copying to clipboard.');
        }
      } else {
        showFlashMessage(lang === 'it' ? `File "${rawTarget}" non trovato.` : `File "${rawTarget}" not found.`);
      }
      return;
    }
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('livia_files');
      if (saved) {
        try {
          const files = JSON.parse(saved);
          if (files[rawTarget] !== undefined) {
            try {
              await navigator.clipboard.writeText(files[rawTarget]);
              showFlashMessage(lang === 'it' ? `Contenuto di "${rawTarget}" copiato.` : `Content of "${rawTarget}" copied.`);
            } catch {
              showFlashMessage(lang === 'it' ? 'Errore durante la copia.' : 'Error copying.');
            }
            return;
          }
        } catch {}
      }
      showFlashMessage(lang === 'it' ? `File "${rawTarget}" non trovato.` : `File "${rawTarget}" not found.`);
    }
  });

  Vim.defineEx('help', 'h', (_cm: any, params: any) => {
    const { onShowHelp } = getCtx();
    if (onShowHelp) onShowHelp(params?.args?.[0]);
  });

  const handleAiCommand = (type: 'prompt' | 'translate' | 'latin', cm: any, arg: string) => {
    const { lang, onAiCommand, showFlashMessage } = getCtx();
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showFlashMessage(
        lang === 'it'
          ? 'Modalità offline: Gemini AI richiede una connessione internet.'
          : 'Offline mode: Gemini AI requires an internet connection.'
      );
      return;
    }
    if (onAiCommand) {
      let isSelection = cm.somethingSelected();
      let textToProcess = '';
      let fromPos = cm.getCursor('start');
      let toPos = cm.getCursor('end');

      if (isSelection) {
        textToProcess = cm.getSelection();
      } else if (cm.state?.vim?.marks) {
        try {
          const mStart = cm.state.vim.marks['<']?.find?.();
          const mEnd = cm.state.vim.marks['>']?.find?.();
          if (mStart && mEnd) {
            let s = mStart;
            let e = mEnd;
            if (s.line > e.line || (s.line === e.line && s.ch > e.ch)) {
              s = mEnd;
              e = mStart;
            }
            const rangeText = cm.getRange(s, { line: e.line, ch: e.ch + 1 });
            if (rangeText && rangeText.length > 0) {
              isSelection = true;
              textToProcess = rangeText;
              fromPos = s;
              toPos = { line: e.line, ch: e.ch + 1 };
            }
          }
        } catch {}
      }

      if (!isSelection) {
        textToProcess = cm.getValue();
      }

      let placeholderLength = 0;
      let insertedPlaceholder = '';

      const onInsert = (newText: string, isUpdate?: boolean) => {
        try {
          const finalStr = newText || '';

          withAuthorizedVimExecution(cm.cm6, () => {
            if (isUpdate) {
              let replacedViaStringMatch = false;
              if (cm.cm6 && insertedPlaceholder) {
                const view = cm.cm6;
                const docText = view.state.doc.toString();
                const idx = docText.indexOf(insertedPlaceholder);
                if (idx !== -1) {
                  view.dispatch({
                    changes: { from: idx, to: idx + insertedPlaceholder.length, insert: finalStr + (isSelection ? '' : '\n') }
                  });
                  replacedViaStringMatch = true;
                }
              }

              if (!replacedViaStringMatch) {
                const pFrom = isSelection ? fromPos : toPos;
                const pTo = { line: pFrom.line, ch: pFrom.ch + placeholderLength };
                try {
                  cm.replaceRange(finalStr + (isSelection ? '' : '\n'), pFrom, pTo);
                } catch (err: any) {
                  console.error('Errore replaceRange:', err.message);
                }
              }
            } else {
              insertedPlaceholder = finalStr;
              if (isSelection) {
                cm.replaceRange(finalStr, fromPos, toPos);
              } else {
                cm.replaceRange(finalStr, toPos);
              }
              placeholderLength = finalStr.length;
            }
          });

          setTimeout(() => {
            if (cm.cm6) {
              const view = cm.cm6;
              view.contentDOM.focus();
              view.requestMeasure();

              const mainSel = view.state.selection.main;
              if (mainSel) {
                view.dispatch({
                  effects: EditorView.scrollIntoView(mainSel.head, { y: 'center' })
                });
              }
            }
          }, 50);
        } catch (e: any) {
          console.error('Vim AI insert error', e);
          showFlashMessage('Errore insert: ' + e.message);
        }
      };
      onAiCommand(type, arg, textToProcess, isSelection, onInsert);
    }
  };

  Vim.defineEx('gemini', 'gem', (cm: any, params: any) => {
    const { lang, onOpenAiAssistant, showFlashMessage } = getCtx();
    let arg = params?.argString?.trim();
    if (!arg) {
      if (onOpenAiAssistant) {
        onOpenAiAssistant();
        return;
      }
      showFlashMessage(lang === 'it' ? 'Specifica un prompt (es. :gem correggi).' : 'Specify a prompt (e.g. :gem fix errors).');
      return;
    }
    if (arg.startsWith('ini ')) {
      arg = arg.substring(4).trim();
    }
    const lowerArg = arg.toLowerCase();
    if (lowerArg === 'which model' || lowerArg === 'model' || lowerArg === 'model?') {
      showModelInfo();
      return;
    }
    if (
      lowerArg === 'models' ||
      lowerArg === 'models refresh' ||
      lowerArg === 'models sync' ||
      lowerArg === 'models update'
    ) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        showFlashMessage(
          lang === 'it'
            ? 'Modalità offline: aggiornamento catalogo modelli da API non disponibile.'
            : 'Offline mode: API model catalog refresh unavailable.'
        );
        return;
      }
      showFlashMessage(
        lang === 'it' ? '⏳ Aggiornamento modelli da Gemini API...' : '⏳ Syncing models from Gemini API...'
      );
      fetchLiveGeminiModels(undefined, lang).then((res) => {
        if (res.ok) {
          showFlashMessage(
            lang === 'it'
              ? `✓ Catalogo aggiornato da Gemini API: ${res.apiCount} modelli trovati.`
              : `✓ Catalog refreshed from Gemini API: ${res.apiCount} models found.`
          );
        } else {
          showFlashMessage(
            res.error || (lang === 'it' ? 'Impossibile aggiornare i modelli.' : 'Failed to refresh models.')
          );
        }
      });
      return;
    }
    if (lowerArg.startsWith('model ') || lowerArg.startsWith('model=')) {
      const mVal = arg.replace(/^model[\s=]+/i, '').trim();
      if (!mVal) {
        showModelInfo();
        return;
      }
      if (isDeprecatedGeminiModel(mVal)) {
        const applied = setActiveGeminiModel(DEFAULT_GEMINI_MODEL_ID, false);
        const label = getAiModelDisplayName(applied);
        showFlashMessage(
          lang === 'it'
            ? `Modello deprecato sostituito con ${label}.`
            : `Deprecated model upgraded to ${label}.`
        );
        return;
      }
      if (isValidCustomModelId(mVal)) {
        const applied = setActiveGeminiModel(mVal, true);
        const label = getAiModelDisplayName(applied);
        showFlashMessage(lang === 'it' ? `✓ Modello impostato su ${label}.` : `✓ Model set to ${label}.`);
        return;
      }
      showFlashMessage(lang === 'it' ? `ID modello non valido: ${mVal}` : `Invalid model ID: ${mVal}`);
      return;
    }
    handleAiCommand('prompt', cm, arg);
  });

  Vim.defineEx('ai', 'ai', (cm: any, params: any) => {
    const { lang, onOpenAiAssistant, showFlashMessage } = getCtx();
    let arg = params?.argString?.trim();
    if (!arg) {
      if (onOpenAiAssistant) {
        onOpenAiAssistant();
        return;
      }
      showFlashMessage(lang === 'it' ? 'Specifica un prompt.' : 'Specify a prompt.');
      return;
    }
    handleAiCommand('prompt', cm, arg);
  });

  Vim.defineEx('translate', 'tr', (cm: any, params: any) => {
    const { onOpenAiAssistant } = getCtx();
    const arg = params?.argString?.trim();
    if (!arg && onOpenAiAssistant) {
      onOpenAiAssistant();
      return;
    }
    handleAiCommand('translate', cm, arg || 'Italian');
  });

  Vim.defineEx('latin', 'lat', (cm: any, params: any) => {
    const { onOpenAiAssistant } = getCtx();
    const arg = params?.argString?.trim();
    if (!arg && onOpenAiAssistant) {
      onOpenAiAssistant();
      return;
    }
    handleAiCommand('latin', cm, arg || 'random');
  });
}
