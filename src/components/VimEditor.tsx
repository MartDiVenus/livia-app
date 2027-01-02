import React, { useEffect, useRef, useState, useMemo, useCallback, useDeferredValue } from 'react';
import CodeMirror, { ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { vim, Vim, getCM } from '@replit/codemirror-vim';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { EditorView, keymap } from '@codemirror/view';
import { Prec, EditorState, Transaction } from '@codemirror/state';
import { insertTab } from '@codemirror/commands';
import { foldService, foldCode, unfoldCode } from '@codemirror/language';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { sql } from '@codemirror/lang-sql';
import { rust } from '@codemirror/lang-rust';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { StreamLanguage } from '@codemirror/language';
import { copyToClipboard } from '../utils/clipboard';
import {
  generateGeminiContent,
  AiModelTier,
  DEFAULT_GEMINI_MODEL_ID,
  normalizeAiModelTier,
  getAvailableGeminiModels,
  getAiModelDisplayName,
  getAiModelShortName,
  setActiveGeminiModel,
} from '../utils/geminiClient';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { go } from '@codemirror/legacy-modes/mode/go';
import { kotlin } from '@codemirror/legacy-modes/mode/clike';

import { VimMode, FileFormat, AiProfile } from '../types';
import {
  registerVimCommands,
  VimCommandsContext,
  SaveFileStateOptions,
  SaveFileStateResult,
  OpenFileStateOptions,
} from '../lib/vimCommands';
import {
  MobileNormalCaptureController,
  PendingKeyInfo,
  VimEditorHandle,
  attachMobileNormalCaptureInput,
  createMobileVimExtension,
  executeVimExCommand,
  feedVimKeySequence,
  getPendingKeyInfo,
  insertSnippetAtCursor,
  pasteVimOrClipboard,
  withAuthorizedVimExecution,
  yankCurrentLineAndSync,
} from '../lib/mobileVimEngine';
import { Code, Sparkles, ListTree, Eye, Edit3, ZoomIn, ZoomOut, Check, X, FileText, Keyboard, Terminal, Maximize2, Minimize2, Info, ChevronUp, Copy, Table, Image as ImageIcon, HardDrive, Cloud, FilePlus, Link2, Unlink2 } from 'lucide-react';
import { renderRichPreviewContent } from '../utils/previewRenderer';
import { AiAssistantModal } from './AiAssistantModal';
import { Panel, Group as PanelGroup, Separator as PanelResizeHandle } from 'react-resizable-panels';
import { TableOfContents } from './TableOfContents';

const LATEX_FOLD_LEVELS = ['chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph'];
const MAX_FOLD_LOOKAHEAD = 400;

// Module-scoped fold service so CodeMirror never rebuilds it across renders and lookahead is bounded
const customFoldService = foldService.of((state, lineStart) => {
  const doc = state.doc;
  const line = doc.lineAt(lineStart);
  const text = line.text;
  const trimmed = text.trim();
  if (!trimmed) return null;

  const maxLine = Math.min(doc.lines, line.number + MAX_FOLD_LOOKAHEAD);

  // 1. LaTeX \begin ... \end
  if (trimmed.startsWith('\\begin{')) {
    const beginMatch = trimmed.match(/^\\begin\{([^}]+)\}/);
    if (beginMatch) {
      const envName = beginMatch[1];
      let endLine = line.number;
      let depth = 1;
      for (let i = line.number + 1; i <= maxLine; i++) {
        const lText = doc.line(i).text.trim();
        if (lText.startsWith(`\\begin{${envName}}`)) depth++;
        if (lText.startsWith(`\\end{${envName}}`)) depth--;
        endLine = i;
        if (depth === 0) break;
      }
      if (endLine > line.number) return { from: line.to, to: doc.line(endLine).to };
    }
  }

  // 2. LaTeX Headings
  if (trimmed.charCodeAt(0) === 92) { // '\\'
    const headingMatch = trimmed.match(/^\\(chapter|section|subsection|subsubsection|paragraph|subparagraph)/);
    if (headingMatch) {
      const levelIdx = LATEX_FOLD_LEVELS.indexOf(headingMatch[1]);
      let endLine = line.number;
      for (let i = line.number + 1; i <= maxLine; i++) {
        const lText = doc.line(i).text.trim();
        if (lText.charCodeAt(0) === 92) {
          const nextHeadingMatch = lText.match(/^\\(chapter|section|subsection|subsubsection|paragraph|subparagraph)/);
          if (nextHeadingMatch && LATEX_FOLD_LEVELS.indexOf(nextHeadingMatch[1]) <= levelIdx) break;
        }
        endLine = i;
      }
      if (endLine > line.number) return { from: line.to, to: doc.line(endLine).to };
    }
  }

  // 3. Markdown headings
  if (trimmed.charCodeAt(0) === 35) { // '#'
    const mdMatch = trimmed.match(/^(#{1,6})\s/);
    if (mdMatch) {
      const level = mdMatch[1].length;
      let endLine = line.number;
      for (let i = line.number + 1; i <= maxLine; i++) {
        const lText = doc.line(i).text.trim();
        if (lText.charCodeAt(0) === 35) {
          const nextMdMatch = lText.match(/^(#{1,6})\s/);
          if (nextMdMatch && nextMdMatch[1].length <= level) break;
        }
        endLine = i;
      }
      if (endLine > line.number) return { from: line.to, to: doc.line(endLine).to };
    }
  }

  // 4. Code Blocks (def/class/function)
  if (/^(def |class |function |\{)/.test(trimmed)) {
    let endLine = line.number;
    for (let i = line.number + 1; i <= maxLine; i++) {
      if (/^(def |class |function |\}|\\})/.test(doc.line(i).text.trim())) break;
      endLine = i;
    }
    if (endLine > line.number) return { from: line.to, to: doc.line(endLine).to };
  }

  // 5. Indent-based folding fallback (only for explicitly indented blocks, never plain col-0 prose!)
  const indent = text.search(/\S/);
  if (indent > 0) {
    let nextLineIndent = -1;
    let nextLineNum = line.number + 1;
    const probeMax = Math.min(doc.lines, line.number + 12);
    while (nextLineNum <= probeMax) {
      const nextText = doc.line(nextLineNum).text;
      if (nextText.trim().length > 0) {
        nextLineIndent = nextText.search(/\S/);
        break;
      }
      nextLineNum++;
    }

    if (nextLineIndent > indent) {
      let endLine = nextLineNum;
      for (let i = nextLineNum + 1; i <= maxLine; i++) {
        const lText = doc.line(i).text;
        if (lText.trim().length > 0 && lText.search(/\S/) <= indent) break;
        endLine = i;
      }
      return { from: line.to, to: doc.line(endLine).to };
    }
  }

  return null;
});

const RichPreviewPane = React.memo(function RichPreviewPane({
  content,
  format,
  theme,
  previewZoom,
}: {
  content: string;
  format: FileFormat;
  theme: 'light' | 'dark' | 'system';
  previewZoom: number;
}) {
  const rendered = useMemo(
    () => renderRichPreviewContent(content, format, theme),
    [content, format, theme]
  );
  return (
    <div style={{ zoom: `${previewZoom}%` }} className="transition-all duration-200 origin-top-left">
      {rendered}
    </div>
  );
});

interface VimEditorProps {
  content: string;
  setContent: (text: string) => void;
  format: FileFormat;
  filename: string;
  theme: 'light' | 'dark' | 'system';
  fileSessionId: number;
  onSyncClipboard: (yankText: string) => void;
  externalClipboardText: () => Promise<string>;
  showLineNumbers: boolean;
  setShowLineNumbers?: (val: boolean) => void;
  wordWrap: boolean;
  editorFontSize: number;
  setEditorFontSize?: (val: number) => void;
  syntaxHighlightOn: boolean;
  setSyntaxHighlightOn?: (val: boolean) => void;
  onSaveFileState: (
    name: string,
    content: string,
    options?: SaveFileStateOptions
  ) => void | SaveFileStateResult | Promise<void | SaveFileStateResult>;
  onReadFileState: (name: string) => string | null | Promise<string | null>;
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
  ) => { success: boolean; message: string; isEmptyHistory?: boolean };
  onQuitAllState?: (
    force: boolean,
    options?: { saveAll?: boolean; liveContent?: string }
  ) => { success: boolean; message: string } | Promise<{ success: boolean; message: string }>;
  onCycleBufferState?: (
    direction: 'next' | 'prev',
    liveContent?: string
  ) => { success: boolean; message: string };
  onShowHelp?: (topic?: string) => void;
  onAiCommand?: (action: 'prompt' | 'translate' | 'latin', arg: string, textToProcess: string, isSelection: boolean, onInsert: (newText: string, isUpdate?: boolean) => void) => Promise<void>;
  lang?: 'it' | 'en';
  setLang?: (lang: 'it' | 'en') => void;
  onOpenGoogleDocsModal?: () => void;
  onOpenSettingsModal?: () => void;
  onModeChange?: (mode: VimMode) => void;
  onCursorChange?: (line: number, col: number) => void;
  isSoftKeyboardOpen?: boolean;
  onSoftKeyboardChange?: (isOpen: boolean) => void;
  aiProfiles?: AiProfile[];
  activeAiProfileId?: string | null;
  setActiveAiProfileId?: (id: string | null) => void;
  onOpenAiProfilesModal?: () => void;
  editorHandleRef?: React.MutableRefObject<VimEditorHandle | null>;
}

export function VimEditor({
  content,
  setContent,
  format,
  filename,
  theme,
  fileSessionId,
  onSyncClipboard,
  externalClipboardText,
  showLineNumbers,
  setShowLineNumbers,
  wordWrap,
  editorFontSize,
  setEditorFontSize,
  syntaxHighlightOn,
  setSyntaxHighlightOn,
  onSaveFileState,
  onReadFileState,
  onOpenFileState,
  onTearFileState,
  onCloseFileState,
  onQuitAllState,
  onCycleBufferState,
  onShowHelp,
  onAiCommand,
  lang = 'en',
  setLang,
  onOpenGoogleDocsModal,
  onOpenSettingsModal,
  onModeChange,
  onCursorChange,
  isSoftKeyboardOpen,
  onSoftKeyboardChange,
  aiProfiles,
  activeAiProfileId,
  setActiveAiProfileId,
  onOpenAiProfilesModal,
  editorHandleRef
}: VimEditorProps) {
  const editorRef = useRef<ReactCodeMirrorRef>(null);
  const [cmView, setCmView] = useState<EditorView | null>(null);
  const handleCreateEditor = useCallback((view: EditorView) => {
    setCmView(view);
  }, []);
  const onCursorChangeRef = useRef(onCursorChange);
  useEffect(() => {
    onCursorChangeRef.current = onCursorChange;
  }, [onCursorChange]);

  const [activeGeminiModel, setActiveGeminiModelState] = useState<AiModelTier>(() => {
    if (typeof window !== 'undefined') {
      return normalizeAiModelTier(localStorage.getItem('livia_gemini_model'));
    }
    return DEFAULT_GEMINI_MODEL_ID;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncModel = (e?: Event) => {
      const ev = e as CustomEvent<{ model?: string }> | undefined;
      setActiveGeminiModelState(normalizeAiModelTier(ev?.detail?.model || localStorage.getItem('livia_gemini_model')));
    };
    window.addEventListener('livia-model-changed', syncModel);
    window.addEventListener('livia-models-updated', syncModel);
    return () => {
      window.removeEventListener('livia-model-changed', syncModel);
      window.removeEventListener('livia-models-updated', syncModel);
    };
  }, []);

  // Listen for custom jump events from Sidebar Outline and TableOfContents
  useEffect(() => {
    const handleGotoLine = (e: CustomEvent<{ line: number }>) => {
      if (editorRef.current?.view) {
        const view = editorRef.current.view;
        const targetLineNum = Math.max(1, Math.min(e.detail.line, view.state.doc.lines));
        const lineObj = view.state.doc.line(targetLineNum);
        const linePos = lineObj.from;
        view.dispatch({
          selection: { anchor: linePos, head: linePos },
          effects: EditorView.scrollIntoView(linePos, { y: 'center' })
        });
        activeSyncSourceRef.current = 'editor';
        setActiveSyncSource('editor');
        setCursorPos({ line: targetLineNum, col: 1 });
        onCursorChangeRef.current?.(targetLineNum, 1);
        focusEditorAppropriately(view);
      }
    };
    window.addEventListener('livia-goto-line', handleGotoLine as EventListener);
    return () => {
      window.removeEventListener('livia-goto-line', handleGotoLine as EventListener);
    };
  }, []);

  const insertBelowCursor = useCallback((textToInsert: string) => {
    if (!editorRef.current?.view) return;
    const view = editorRef.current.view;
    const head = view.state.selection.main.head;
    const lineObj = view.state.doc.lineAt(head);
    const prefix = view.state.doc.length > 0 ? '\n' : '';
    const insertStr = prefix + textToInsert;
    const insertPos = lineObj.to;
    withAuthorizedVimExecution(view, () => {
      view.dispatch({
        changes: { from: insertPos, to: insertPos, insert: insertStr },
        selection: { anchor: insertPos + (prefix ? 1 : 0), head: insertPos + (prefix ? 1 : 0) },
        effects: EditorView.scrollIntoView(insertPos + (prefix ? 1 : 0), { y: 'center' })
      });
    });
    const updatedDoc = view.state.doc.toString();
    setContentRef.current?.(updatedDoc);
    focusEditorAppropriately(view);
  }, []);

  useEffect(() => {
    const handleInsertBelow = (e: CustomEvent<{ text: string }>) => {
      if (typeof e.detail?.text === 'string') {
        insertBelowCursor(e.detail.text);
      }
    };
    window.addEventListener('livia-insert-below-cursor', handleInsertBelow as EventListener);
    return () => {
      window.removeEventListener('livia-insert-below-cursor', handleInsertBelow as EventListener);
    };
  }, [insertBelowCursor]);
  const isInsertModeRef = useRef(false);
  const [pendingKeyInfo, setPendingKeyInfo] = useState<PendingKeyInfo | null>(null);
  const normalCaptureInputRef = useRef<HTMLInputElement | null>(null);
  const normalCaptureControllerRef = useRef<MobileNormalCaptureController | null>(null);
  const [isNormalCaptureFocused, setIsNormalCaptureFocused] = useState(false);
  const isSoftKeyboardOpenRef = useRef<boolean>(Boolean(isSoftKeyboardOpen));
  isSoftKeyboardOpenRef.current = Boolean(isSoftKeyboardOpen);
  const focusEditorAppropriately = useCallback((view: EditorView | null | undefined) => {
    if (!view) return;
    const currentCm = getCM(view) as any;
    if (
      isTouchDeviceRef.current &&
      isSoftKeyboardOpenRef.current &&
      !currentCm?.state?.vim?.insertMode &&
      normalCaptureControllerRef.current
    ) {
      normalCaptureControllerRef.current.focus();
    } else {
      view.contentDOM.focus();
    }
  }, []);
  const setContentRef = useRef(setContent);
  useEffect(() => {
    setContentRef.current = setContent;
  }, [setContent]);

  // State for AI Assistant Modal (optimized for mobile touch screens)
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [aiModalContext, setAiModalContext] = useState<{
    selectionText: string;
    hasSelection: boolean;
    docLength: number;
    selFrom?: number;
    selTo?: number;
  }>({ selectionText: '', hasSelection: false, docLength: 0 });

  const handleOpenAiModal = useCallback(() => {
    const view = editorRef.current?.view;
    if (view) {
      const sel = view.state.selection.main;
      let hasSel = !sel.empty;
      let selText = hasSel ? view.state.sliceDoc(sel.from, sel.to) : '';
      let selFrom = sel.from;
      let selTo = sel.to;

      // If no CodeMirror selection, check Vim marks '<' and '>'
      const cm = getCM(view);
      if (!hasSel && (cm as any)?.state?.vim?.marks) {
        try {
          const mStart = (cm as any).state.vim.marks['<']?.find?.();
          const mEnd = (cm as any).state.vim.marks['>']?.find?.();
          if (mStart && mEnd) {
            let s = mStart;
            let e = mEnd;
            if (s.line > e.line || (s.line === e.line && s.ch > e.ch)) {
              s = mEnd;
              e = mStart;
            }
            const rangeText = (cm as any).getRange(s, { line: e.line, ch: e.ch + 1 });
            if (rangeText && rangeText.length > 0) {
              hasSel = true;
              selText = rangeText;
              const startLine = view.state.doc.line(s.line + 1);
              const endLine = view.state.doc.line(e.line + 1);
              selFrom = Math.min(startLine.from + s.ch, view.state.doc.length);
              selTo = Math.min(endLine.from + e.ch + 1, view.state.doc.length);
            }
          }
        } catch {}
      }

      setAiModalContext({
        selectionText: selText,
        hasSelection: hasSel,
        docLength: view.state.doc.length,
        selFrom,
        selTo
      });
    } else {
      setAiModalContext({
        selectionText: '',
        hasSelection: false,
        docLength: content.length
      });
    }
    setIsAiModalOpen(true);
  }, [content.length]);

  const handleExecuteAiModal = async (
    action: 'prompt' | 'translate' | 'latin',
    arg: string,
    targetMode: 'selection' | 'document' | 'cursor',
    modelTier?: AiModelTier
  ) => {
    const view = editorRef.current?.view;
    if (!view) throw new Error(lang === 'it' ? "Editor non pronto." : "Editor not ready.");

    const userApiKey = typeof window !== 'undefined' ? localStorage.getItem('livia_custom_gemini_key') || undefined : undefined;
    let systemInstruction: string | undefined = undefined;
    if (activeAiProfileId && aiProfiles) {
      const p = aiProfiles.find(x => x.id === activeAiProfileId);
      if (p) systemInstruction = p.instruction;
    }

    let textToProcess = "";
    if (targetMode === 'selection') {
      textToProcess = aiModalContext.selectionText || (aiModalContext.selFrom !== undefined && aiModalContext.selTo !== undefined ? view.state.sliceDoc(aiModalContext.selFrom, aiModalContext.selTo) : "");
      if (!textToProcess) {
        textToProcess = view.state.doc.toString();
      }
    } else if (targetMode === 'document') {
      textToProcess = view.state.doc.toString();
    } else {
      textToProcess = "";
    }

    const rawStored = typeof window !== 'undefined' ? localStorage.getItem('livia_gemini_model') : DEFAULT_GEMINI_MODEL_ID;
    const storedTier = normalizeAiModelTier(rawStored);
    if (typeof window !== 'undefined' && rawStored !== storedTier) {
      localStorage.setItem('livia_gemini_model', storedTier);
    }

    const finalTier = modelTier || storedTier;

    const payload: any = {
      action,
      text: textToProcess,
      userApiKey,
      systemInstruction,
      modelTier: finalTier
    };
    if (action === 'translate') payload.targetLanguage = arg;
    if (action === 'prompt') {
      payload.prompt = arg;
    }
    if (action === 'latin') payload.theme = arg;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);

    const data = await generateGeminiContent(payload, lang);
    clearTimeout(timeoutId);

    const resultText = data.result || "";

    if (!resultText) {
      showFlashMessage(lang === 'it' ? "L'IA non ha restituito alcun testo." : "AI returned empty response.");
      return true;
    }

    // Dispatch changes directly into CodeMirror 6 (authorized across touch guard)
    withAuthorizedVimExecution(view, () => {
      if (targetMode === 'selection' && aiModalContext.selFrom !== undefined && aiModalContext.selTo !== undefined && aiModalContext.selTo <= view.state.doc.length) {
        view.dispatch({
          changes: { from: aiModalContext.selFrom, to: aiModalContext.selTo, insert: resultText },
          selection: { anchor: aiModalContext.selFrom + resultText.length, head: aiModalContext.selFrom + resultText.length }
        });
      } else if (targetMode === 'document') {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: resultText },
          selection: { anchor: 0, head: 0 }
        });
      } else {
        const pos = aiModalContext.selTo !== undefined ? aiModalContext.selTo : view.state.selection.main.head;
        view.dispatch({
          changes: { from: pos, to: pos, insert: resultText },
          selection: { anchor: pos + resultText.length, head: pos + resultText.length }
        });
      }
    });

    // Exit Vim visual mode if active
    try {
      const cm = getCM(view);
      if (cm && (cm as any).state?.vim?.visualMode) {
        Vim.exitVisualMode(cm as any, false);
      }
    } catch {}

    const newDocStr = view.state.doc.toString();
    setContent(newDocStr);
    onSaveFileState(filename, newDocStr);

    setTimeout(() => {
      if (editorRef.current?.view) {
        const v = editorRef.current.view;
        v.requestMeasure();
        const head = v.state.selection.main.head;
        v.dispatch({
          effects: EditorView.scrollIntoView(head, { y: 'center' })
        });
        focusEditorAppropriately(v);
      }
    }, 60);

    showFlashMessage(lang === 'it' ? `IA: Inseriti ${resultText.length} caratteri con successo!` : `AI: Inserted ${resultText.length} characters successfully!`);
    return true;
  };

  const lastEmittedContentRef = useRef<string>(content);
  const lastSessionIdRef = useRef<number>(fileSessionId);

  // Synchronize CodeMirror internal document ONLY on real external content changes or :e session switches
  // (never calls view.state.doc.toString() on normal typing keystrokes!)
  useEffect(() => {
    const sessionChanged = fileSessionId !== lastSessionIdRef.current;
    if (!sessionChanged && content === lastEmittedContentRef.current) {
      return;
    }
    lastEmittedContentRef.current = content;
    lastSessionIdRef.current = fileSessionId;

    const view = editorRef.current?.view || cmView;
    if (!view) return;

    const currentDoc = view.state.doc.toString();
    if (currentDoc !== content || sessionChanged) {
      withAuthorizedVimExecution(view, () => {
        view.dispatch({
          changes: currentDoc !== content ? { from: 0, to: currentDoc.length, insert: content } : undefined,
          selection: sessionChanged ? { anchor: 0, head: 0 } : undefined,
          effects: sessionChanged ? EditorView.scrollIntoView(0, { y: 'start' }) : undefined,
        });
      });

      if (sessionChanged) {
        try {
          const cm = getCM(view);
          if (cm && Vim && ((cm as any).state?.vim?.insertMode || (cm as any).state?.vim?.visualMode)) {
            feedVimKeySequence(view, '<Esc>', { origin: 'user', onPendingChange: setPendingKeyInfo });
          }
        } catch {}
        setPendingKeyInfo(null);
        setCursorPos({ line: 1, col: 1 });
        onCursorChangeRef.current?.(1, 1);
        requestAnimationFrame(() => {
          if (
            isTouchDeviceRef.current &&
            isSoftKeyboardOpenRef.current &&
            normalCaptureControllerRef.current
          ) {
            normalCaptureControllerRef.current.focus();
          } else {
            view.contentDOM.focus();
          }
        });
      }
    }
  }, [content, fileSessionId, cmView]);

  const handleEditorChange = useCallback((val: string) => {
    lastEmittedContentRef.current = val;
    if (setContentRef.current) setContentRef.current(val);
  }, []);
  const isTouchDeviceRef = useRef(false);
  const [showModeMenu, setShowModeMenu] = useState(false);
  const [showTableMenu, setShowTableMenu] = useState(false);
  const [showImageMenu, setShowImageMenu] = useState(false);

  const fileInputRefTemp = useRef<HTMLInputElement>(null);
  const fileInputRefBase64 = useRef<HTMLInputElement>(null);

  const insertAtCursor = (text: string, offset?: number) => {
    if (!editorRef.current?.view) return;
    const view = editorRef.current.view;
    const pos = view.state.selection.main.head;
    withAuthorizedVimExecution(view, () => {
      view.dispatch({
        changes: { from: pos, to: pos, insert: text },
        selection: { anchor: pos + (offset !== undefined ? offset : text.length) }
      });
    });
    focusEditorAppropriately(view);
  };

  const appendToBottom = (text: string) => {
    if (!editorRef.current?.view) return;
    const view = editorRef.current.view;
    const end = view.state.doc.length;
    withAuthorizedVimExecution(view, () => {
      view.dispatch({
        changes: { from: end, to: end, insert: text }
      });
    });
  };

  const [currentMode, setCurrentMode] = useState<VimMode>('normal');
  const currentModeRef = useRef<VimMode>('normal');
  const flashMessageTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  
  const showFlashMessage = (msg: string, duration = 4000) => {
    setStatusMessage(msg);
    if (flashMessageTimeoutRef.current) clearTimeout(flashMessageTimeoutRef.current);
    flashMessageTimeoutRef.current = setTimeout(() => {
      flashMessageTimeoutRef.current = null;
      setStatusMessage(`-- ${currentModeRef.current.toUpperCase()} MODE --`);
    }, duration);
  };
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  const scrollCursorAboveKeyboard = useCallback((view?: EditorView | null) => {
    const activeView = view || editorRef.current?.view;
    if (!activeView) return;

    try {
      activeView.requestMeasure();
      const head = activeView.state.selection.main.head;
      const safetyMargin = isTouchDeviceRef.current ? 68 : 28;

      activeView.dispatch({
        effects: EditorView.scrollIntoView(head, { y: 'nearest', yMargin: safetyMargin })
      });

      // Fallback direct geometric check on .cm-scroller to guarantee cursor stays above virtual keyboard
      requestAnimationFrame(() => {
        if (!activeView.scrollDOM) return;
        const coords = activeView.coordsAtPos(head);
        if (!coords) return;

        const scrollerRect = activeView.scrollDOM.getBoundingClientRect();
        const vvBottom = typeof window !== 'undefined' && window.visualViewport
          ? window.visualViewport.offsetTop + window.visualViewport.height
          : (typeof window !== 'undefined' ? window.innerHeight : scrollerRect.bottom);

        const effectiveBottom = Math.min(scrollerRect.bottom, vvBottom);
        const maxAllowedCursorBottom = effectiveBottom - safetyMargin;
        const minAllowedCursorTop = scrollerRect.top + 24;

        if (coords.bottom > maxAllowedCursorBottom) {
          const delta = coords.bottom - maxAllowedCursorBottom;
          activeView.scrollDOM.scrollTop += delta;
        } else if (coords.top < minAllowedCursorTop) {
          const delta = minAllowedCursorTop - coords.top;
          activeView.scrollDOM.scrollTop = Math.max(0, activeView.scrollDOM.scrollTop - delta);
        }
      });
    } catch {
      // Ignore transient measurement errors during layout transitions
    }
  }, []);

  useEffect(() => {
    const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || /Mobi|Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
    setIsTouchDevice(isTouch);
    isTouchDeviceRef.current = isTouch;

    // Refresh CodeMirror metrics as soon as webfonts are loaded
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (editorRef.current?.view) {
          editorRef.current.view.requestMeasure();
        }
      });
    }

    // Keep cursor visible above keyboard whenever the mobile visualViewport shrinks/resizes
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;

    let timeout1: ReturnType<typeof setTimeout> | null = null;
    let timeout2: ReturnType<typeof setTimeout> | null = null;

    const handleViewportResize = () => {
      if (!editorRef.current?.view) return;
      scrollCursorAboveKeyboard(editorRef.current.view);
      if (timeout1) clearTimeout(timeout1);
      if (timeout2) clearTimeout(timeout2);
      timeout1 = setTimeout(() => scrollCursorAboveKeyboard(editorRef.current?.view), 80);
      timeout2 = setTimeout(() => scrollCursorAboveKeyboard(editorRef.current?.view), 220);
    };

    vv.addEventListener('resize', handleViewportResize);
    return () => {
      vv.removeEventListener('resize', handleViewportResize);
      if (timeout1) clearTimeout(timeout1);
      if (timeout2) clearTimeout(timeout2);
    };
  }, [scrollCursorAboveKeyboard]);

  const vimModesList: { key: VimMode; label: string; shortcut: string; descIt: string; descEn: string }[] = [
    { key: 'normal', label: 'NORMAL', shortcut: 'Esc', descIt: 'Comandi e movimenti Vim', descEn: 'Vim navigation & commands' },
    { key: 'insert', label: 'INSERT', shortcut: 'i', descIt: 'Scrittura e digitazione testo', descEn: 'Text typing & editing' },
    { key: 'visual', label: 'VISUAL', shortcut: 'v', descIt: 'Selezione per caratteri', descEn: 'Character-wise selection' },
    { key: 'visual-line', label: 'V-LINE', shortcut: 'V', descIt: 'Selezione intere righe', descEn: 'Line-wise selection' },
  ];

  const handleSelectMode = (newMode: VimMode) => {
    setShowModeMenu(false);
    const view = editorRef.current?.view;
    if (!view) return;

    // 1. Safe state reset to Normal mode
    feedVimKeySequence(view, '<Esc>', { origin: 'user', onPendingChange: setPendingKeyInfo });

    if (newMode === 'normal') return;

    // 2. Synchronous mode transition
    let key = '';
    if (newMode === 'insert') key = 'i';
    if (newMode === 'visual') key = 'v';
    if (newMode === 'visual-line') key = 'V';

    if (key) {
      feedVimKeySequence(view, key, { origin: 'user', onPendingChange: setPendingKeyInfo });
    }

    if (isTouchDeviceRef.current) {
      if (newMode === 'insert') {
        normalCaptureControllerRef.current?.reset();
        view.contentDOM.setAttribute('inputmode', 'text');
        onSoftKeyboardChange?.(true);
        view.contentDOM.focus();
      } else if (isSoftKeyboardOpenRef.current && normalCaptureControllerRef.current) {
        normalCaptureControllerRef.current.focus();
      } else {
        view.contentDOM.focus();
      }
    }
  };

  const [showPreview, setShowPreview] = useState(false);
  const [showToc, setShowToc] = useState(true);
  const [isPreviewFullScreen, setIsPreviewFullScreen] = useState(false);
  const [previewSyncEnabled, setPreviewSyncEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('livia_preview_sync_enabled');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [activeSyncSource, setActiveSyncSource] = useState<'editor' | 'preview'>('editor');
  const activeSyncSourceRef = useRef<'editor' | 'preview'>('editor');
  const [previewVisibleLine, setPreviewVisibleLine] = useState(1);
  const [frozenOutlineLine, setFrozenOutlineLine] = useState(1);

  const previewScrollRef = useRef<HTMLDivElement>(null);
  const programmaticPreviewScrollUntilRef = useRef<number>(0);
  const previewScrollRafRef = useRef<number | null>(null);
  const editorToPreviewTimerRef = useRef<number | null>(null);
  const wasShowPreviewRef = useRef<boolean>(false);

  const [isMasterCopied, setIsMasterCopied] = useState(false);

  const handleMasterCopy = () => {
    navigator.clipboard.writeText(content);
    setIsMasterCopied(true);
    setTimeout(() => setIsMasterCopied(false), 2000);
  };

  const [previewZoom, setPreviewZoom] = useState(100);
  const [statusMessage, setStatusMessage] = useState(
    lang === 'it' ? 'Benvenuto in LiViA. Premi "i" per scrivere, o :h per la guida.' : 'Welcome to LiViA. Press "i" to write, or :h for help.'
  );

  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const lastCursorRef = useRef({ line: 1, col: 1 });
  const cursorRafRef = useRef<number | null>(null);

  // Persist preview sync preference
  useEffect(() => {
    try {
      localStorage.setItem('livia_preview_sync_enabled', String(previewSyncEnabled));
    } catch {}
  }, [previewSyncEnabled]);

  // Debounced + deferred content for Markdown preview (keeps editor typing instant on 66 KB+ docs)
  const [debouncedPreviewContent, setDebouncedPreviewContent] = useState(content);
  // Fast content stream for lightweight Markdown Outline (updates headings live while writing)
  const [tocContent, setTocContent] = useState(content);
  const lastPreviewSessionRef = useRef(fileSessionId);
  useEffect(() => {
    const sessionChanged = lastPreviewSessionRef.current !== fileSessionId;
    if (sessionChanged) {
      lastPreviewSessionRef.current = fileSessionId;
      setDebouncedPreviewContent(content);
      setTocContent(content);
      activeSyncSourceRef.current = 'editor';
      setActiveSyncSource('editor');
      setPreviewVisibleLine(1);
      setFrozenOutlineLine(1);
      if (previewScrollRef.current) {
        programmaticPreviewScrollUntilRef.current = performance.now() + 250;
        previewScrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
      }
      return;
    }
    if (!showPreview && !showToc) return;
    if (content.length <= 12000) {
      setDebouncedPreviewContent(content);
    } else {
      const timer = setTimeout(() => {
        setDebouncedPreviewContent(content);
      }, 180);
      return () => clearTimeout(timer);
    }
  }, [content, showPreview, showToc, fileSessionId]);

  useEffect(() => {
    if (!showPreview || format !== 'md' || !showToc) return;
    if (content.length <= 40000) {
      setTocContent(content);
      return;
    }
    const timer = setTimeout(() => {
      setTocContent(content);
    }, 80);
    return () => clearTimeout(timer);
  }, [content, showPreview, showToc, format]);

  const deferredPreviewContent = useDeferredValue(debouncedPreviewContent);

  // Zoom-safe helper to scroll the formatted Markdown preview container to a 1-based source line or heading ID
  const scrollPreviewToSourceLine = useCallback(
    (
      targetLine: number,
      options?: { behavior?: ScrollBehavior; preferHeadingId?: string; force?: boolean }
    ) => {
      const container = previewScrollRef.current;
      if (!container) return;

      const behavior: ScrollBehavior = options?.behavior ?? 'smooth';
      const containerRect = container.getBoundingClientRect();
      if (containerRect.height <= 0) return;

      const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
      let nextScrollTop: number | null = null;

      if (options?.preferHeadingId) {
        const headingEl = container.querySelector(
          `#${CSS.escape(options.preferHeadingId)}`
        ) as HTMLElement | null;
        if (headingEl) {
          const elTop = headingEl.getBoundingClientRect().top - containerRect.top + container.scrollTop;
          nextScrollTop = Math.max(0, Math.min(maxScrollTop, elTop - 20));
        }
      }

      if (nextScrollTop === null) {
        const anchors = container.querySelectorAll<HTMLElement>('[data-source-line]');
        if (anchors.length === 0) return;

        let bestEl: HTMLElement | null = null;
        let bestLine = -1;
        let nextEl: HTMLElement | null = null;
        let nextLine = -1;

        for (let idx = 0; idx < anchors.length; idx++) {
          const el = anchors[idx];
          const lineNum = Number(el.dataset.sourceLine);
          if (!Number.isFinite(lineNum)) continue;
          if (lineNum <= targetLine) {
            bestEl = el;
            bestLine = lineNum;
          } else {
            nextEl = el;
            nextLine = lineNum;
            break;
          }
        }

        if (!bestEl) {
          nextScrollTop = 0;
        } else {
          const bestTop = bestEl.getBoundingClientRect().top - containerRect.top + container.scrollTop;
          let targetY = bestTop;
          if (nextEl && nextLine > bestLine && targetLine > bestLine) {
            const nextTop = nextEl.getBoundingClientRect().top - containerRect.top + container.scrollTop;
            const fraction = Math.min(1, Math.max(0, (targetLine - bestLine) / (nextLine - bestLine)));
            targetY = bestTop + (nextTop - bestTop) * fraction;
          }
          const anchorOffset = Math.min(180, Math.max(48, container.clientHeight * 0.28));
          nextScrollTop = Math.max(0, Math.min(maxScrollTop, targetY - anchorOffset));
        }
      }

      if (!options?.force && Math.abs(container.scrollTop - nextScrollTop) < 12) {
        return;
      }

      programmaticPreviewScrollUntilRef.current =
        performance.now() + (behavior === 'smooth' ? 600 : 140);
      container.scrollTo({ top: nextScrollTop, behavior });
    },
    []
  );

  // Detect the currently visible Markdown heading (1-based line) inside the preview scroll container
  const detectVisiblePreviewLine = useCallback((): number | null => {
    const container = previewScrollRef.current;
    if (!container) return null;

    const headings = container.querySelectorAll<HTMLElement>('[id^="heading-"][data-source-line]');
    const candidates =
      headings.length > 0
        ? headings
        : container.querySelectorAll<HTMLElement>('[data-source-line]');
    if (candidates.length === 0) return null;

    // If scrolled right to the bottom, highlight the final heading/section
    if (
      container.scrollHeight > container.clientHeight + 24 &&
      container.scrollTop + container.clientHeight >= container.scrollHeight - 24
    ) {
      const lastLine = Number(candidates[candidates.length - 1].dataset.sourceLine);
      return Number.isFinite(lastLine) ? lastLine : null;
    }

    const containerRect = container.getBoundingClientRect();
    const anchorY = containerRect.top + Math.min(140, Math.max(60, container.clientHeight * 0.22));
    let activeLine = Number(candidates[0].dataset.sourceLine) || 1;

    for (let idx = 0; idx < candidates.length; idx++) {
      const el = candidates[idx];
      const top = el.getBoundingClientRect().top;
      if (top <= anchorY) {
        const lineNum = Number(el.dataset.sourceLine);
        if (Number.isFinite(lineNum)) activeLine = lineNum;
      } else {
        break;
      }
    }

    return activeLine;
  }, []);

  // Scroll-spy handler for manual preview scrolling (split view & fullscreen reading mode)
  const handlePreviewScroll = useCallback(() => {
    if (!previewSyncEnabled || format !== 'md') return;
    if (performance.now() < programmaticPreviewScrollUntilRef.current) return;

    if (previewScrollRafRef.current !== null) return;
    previewScrollRafRef.current = requestAnimationFrame(() => {
      previewScrollRafRef.current = null;
      if (performance.now() < programmaticPreviewScrollUntilRef.current) return;
      const visibleLine = detectVisiblePreviewLine();
      if (visibleLine !== null) {
        if (activeSyncSourceRef.current !== 'preview') {
          activeSyncSourceRef.current = 'preview';
          setActiveSyncSource('preview');
        }
        setPreviewVisibleLine((prev) => (prev === visibleLine ? prev : visibleLine));
      }
    });
  }, [previewSyncEnabled, format, detectVisiblePreviewLine]);

  // Editor -> Preview scroll sync when cursor moves or text is edited in Markdown split view
  useEffect(() => {
    const justOpenedPreview = showPreview && !wasShowPreviewRef.current;
    wasShowPreviewRef.current = showPreview;

    if (!showPreview || format !== 'md' || !previewSyncEnabled || isPreviewFullScreen) {
      return;
    }
    if (activeSyncSource !== 'editor') return;

    if (editorToPreviewTimerRef.current !== null) {
      window.clearTimeout(editorToPreviewTimerRef.current);
      editorToPreviewTimerRef.current = null;
    }

    const delayMs = justOpenedPreview ? 0 : isInsertModeRef.current ? 105 : 30;
    const behavior: ScrollBehavior = justOpenedPreview ? 'auto' : 'smooth';

    editorToPreviewTimerRef.current = window.setTimeout(() => {
      editorToPreviewTimerRef.current = null;
      scrollPreviewToSourceLine(cursorPos.line, { behavior });
    }, delayMs);

    return () => {
      if (editorToPreviewTimerRef.current !== null) {
        window.clearTimeout(editorToPreviewTimerRef.current);
        editorToPreviewTimerRef.current = null;
      }
    };
  }, [
    cursorPos.line,
    showPreview,
    isPreviewFullScreen,
    previewSyncEnabled,
    format,
    activeSyncSource,
    deferredPreviewContent,
    scrollPreviewToSourceLine,
  ]);

  // Keep current section aligned when entering fullscreen preview
  useEffect(() => {
    if (!showPreview || format !== 'md' || !isPreviewFullScreen) return;
    const targetLine = activeSyncSourceRef.current === 'preview' ? previewVisibleLine : cursorPos.line;
    setPreviewVisibleLine(targetLine);
    const raf = requestAnimationFrame(() => {
      scrollPreviewToSourceLine(targetLine, { behavior: 'auto', force: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [isPreviewFullScreen]);

  // Track effective Outline line (freezes cleanly while sync is paused)
  const liveOutlineLine =
    isPreviewFullScreen || activeSyncSource === 'preview'
      ? previewVisibleLine
      : cursorPos.line;

  useEffect(() => {
    if (previewSyncEnabled) {
      setFrozenOutlineLine(liveOutlineLine);
    }
  }, [previewSyncEnabled, liveOutlineLine]);

  const effectiveOutlineLine = previewSyncEnabled ? liveOutlineLine : frozenOutlineLine;

  const handleTogglePreviewSync = useCallback(() => {
    setPreviewSyncEnabled((prev) => {
      const next = !prev;
      if (next) {
        if (isPreviewFullScreen) {
          requestAnimationFrame(() => {
            const visibleLine = detectVisiblePreviewLine();
            if (visibleLine !== null) {
              activeSyncSourceRef.current = 'preview';
              setActiveSyncSource('preview');
              setPreviewVisibleLine(visibleLine);
              setFrozenOutlineLine(visibleLine);
            }
          });
        } else {
          activeSyncSourceRef.current = 'editor';
          setActiveSyncSource('editor');
          setFrozenOutlineLine(cursorPos.line);
          requestAnimationFrame(() => {
            scrollPreviewToSourceLine(cursorPos.line, { behavior: 'smooth', force: true });
          });
        }
      }
      return next;
    });
  }, [isPreviewFullScreen, cursorPos.line, detectVisiblePreviewLine, scrollPreviewToSourceLine]);

  const handleTocNavigate = useCallback(
    (line: number, headingId: string) => {
      setPreviewVisibleLine(line);
      setFrozenOutlineLine(line);
      if (!isPreviewFullScreen) {
        activeSyncSourceRef.current = 'editor';
        setActiveSyncSource('editor');
        window.dispatchEvent(new CustomEvent('livia-goto-line', { detail: { line } }));
      } else {
        activeSyncSourceRef.current = 'preview';
        setActiveSyncSource('preview');
      }
      scrollPreviewToSourceLine(line, {
        behavior: 'smooth',
        preferHeadingId: headingId,
        force: true,
      });
    },
    [isPreviewFullScreen, scrollPreviewToSourceLine]
  );

  // Clean up pending preview sync rAF/timers on unmount
  useEffect(() => {
    return () => {
      if (previewScrollRafRef.current !== null) {
        cancelAnimationFrame(previewScrollRafRef.current);
      }
      if (editorToPreviewTimerRef.current !== null) {
        window.clearTimeout(editorToPreviewTimerRef.current);
      }
    };
  }, []);

  // Attach dedicated Layer-1 Normal-mode command capture controller on touch devices
  useEffect(() => {
    if (!isTouchDevice) return;
    const input = normalCaptureInputRef.current;
    if (!input) return;

    const controller = attachMobileNormalCaptureInput(input, {
      getView: () => editorRef.current?.view || cmView,
      isTouchDevice: () => isTouchDeviceRef.current,
      onPendingChange: setPendingKeyInfo,
      onEnteredInsertMode: (view) => {
        onSoftKeyboardChange?.(true);
        view.contentDOM.setAttribute('inputmode', 'text');
        view.contentDOM.focus();
      },
      onFocusChange: setIsNormalCaptureFocused,
      scrollCursorAboveKeyboard,
    });

    normalCaptureControllerRef.current = controller;
    return () => {
      controller.destroy();
      if (normalCaptureControllerRef.current === controller) {
        normalCaptureControllerRef.current = null;
      }
      setIsNormalCaptureFocused(false);
    };
  }, [isTouchDevice, cmView, onSoftKeyboardChange, scrollCursorAboveKeyboard]);

  const mobileVimExtension = useMemo(
    () =>
      createMobileVimExtension({
        isTouchDevice: () => isTouchDeviceRef.current,
        isSoftKeyboardOpen: () => isSoftKeyboardOpenRef.current,
        focusNormalCapture: () => {
          if (!normalCaptureControllerRef.current) return false;
          normalCaptureControllerRef.current.focus();
          return true;
        },
        onPendingChange: setPendingKeyInfo,
        scrollCursorAboveKeyboard,
      }),
    [scrollCursorAboveKeyboard]
  );

  const extensions = useMemo(() => {
    const exts = [
    vim({ status: true }),

    // Isolated mobile touch/Gboard IME input, tap-to-cursor, and Normal-mode transaction guard
    mobileVimExtension,

    EditorView.contentAttributes.of({
      inputmode: (isTouchDevice && isSoftKeyboardOpen === false) ? 'none' : 'text',
      autocorrect: 'off',
      autocapitalize: 'none',
      spellcheck: 'false',
      'data-gramm': 'false'
    }),

    EditorView.scrollMargins.of(() => ({
      top: 28,
      bottom: isTouchDevice ? 72 : 28
    })),

    EditorView.theme({
      "&": {
        fontFamily: 'var(--font-mono)'
      },
      ".cm-content": {
        fontFamily: 'var(--font-mono)',
        letterSpacing: '0px',
        paddingBottom: '45vh'
      },
      ".cm-line": {
        fontFamily: 'var(--font-mono)',
        letterSpacing: '0px'
      },
      ".cm-scroller": {
        fontFamily: 'var(--font-mono)',
        overscrollBehavior: 'contain'
      },
      ".cm-tooltip": {
        fontFamily: 'var(--font-mono)'
      }
    }),

    EditorView.updateListener.of((update) => {
      if (update.selectionSet || update.docChanged) {
        const head = update.state.selection.main.head;
        const line = update.state.doc.lineAt(head);
        const col = head - line.from + 1;
        const prev = lastCursorRef.current;
        if (prev.line !== line.number || prev.col !== col || (update.docChanged && activeSyncSourceRef.current !== 'editor')) {
          lastCursorRef.current = { line: line.number, col };
          if (cursorRafRef.current === null) {
            cursorRafRef.current = requestAnimationFrame(() => {
              cursorRafRef.current = null;
              const latest = lastCursorRef.current;
              if (activeSyncSourceRef.current !== 'editor') {
                activeSyncSourceRef.current = 'editor';
                setActiveSyncSource('editor');
              }
              setCursorPos(latest);
              onCursorChangeRef.current?.(latest.line, latest.col);
            });
          }
        }

        if (isTouchDeviceRef.current || (typeof window !== 'undefined' && window.innerWidth < 1024)) {
          requestAnimationFrame(() => {
            scrollCursorAboveKeyboard(update.view);
          });
        }
      }
    }),

    customFoldService,

    Prec.highest(keymap.of([
      {
        key: 'ArrowLeft',
        run: (view) => {
          if (!isInsertModeRef.current) {
            return feedVimKeySequence(view, 'h', { origin: 'user', onPendingChange: setPendingKeyInfo });
          }
          return false;
        }
      },
      {
        key: 'ArrowRight',
        run: (view) => {
          if (!isInsertModeRef.current) {
            return feedVimKeySequence(view, 'l', { origin: 'user', onPendingChange: setPendingKeyInfo });
          }
          return false;
        }
      },
      {
        key: 'ArrowUp',
        run: (view) => {
          if (!isInsertModeRef.current) {
            return feedVimKeySequence(view, 'k', { origin: 'user', onPendingChange: setPendingKeyInfo });
          }
          return false;
        }
      },
      {
        key: 'ArrowDown',
        run: (view) => {
          if (!isInsertModeRef.current) {
            return feedVimKeySequence(view, 'j', { origin: 'user', onPendingChange: setPendingKeyInfo });
          }
          return false;
        }
      },
      {
       key: 'Tab',
       run: (view) => {
        const cm = (view as any).cm;
        const isInsert = cm?.state?.vim?.insertMode || false;
        if (!isInsert) return false;
        
        // Handle Tab character properly via CodeMirror command
        insertTab(view);
        return true;
      }
    }]))
  ];

  if (syntaxHighlightOn) {
    if (format === 'md' || format === 'docx') exts.push(markdown({ base: markdownLanguage }));
    else if (format === 'js' || format === 'ts') exts.push(javascript());
    else if (format === 'py') exts.push(python());
    else if (format === 'c' || format === 'cpp') exts.push(cpp());
    else if (format === 'java') exts.push(java());
    else if (format === 'html') exts.push(html());
    else if (format === 'css') exts.push(css());
    else if (format === 'sql') exts.push(sql());
    else if (format === 'rs') exts.push(rust());
    else if (format === 'json') exts.push(json());
    else if (format === 'xml') exts.push(xml());
    else if (format === 'sh' || format === 'bash') exts.push(StreamLanguage.define(shell));
    else if (format === 'tex' || format === 'ly') exts.push(StreamLanguage.define(stex));
    else if (format === 'go') exts.push(StreamLanguage.define(go));
    else if (format === 'kt') exts.push(StreamLanguage.define(kotlin));
  }

  if (wordWrap) {
    exts.push(EditorView.lineWrapping);
  }
  return exts;
  }, [mobileVimExtension, isTouchDevice, isSoftKeyboardOpen, syntaxHighlightOn, format, wordWrap, scrollCursorAboveKeyboard]);

  // Handle Tab key overriding CodeMirror defaults in Insert mode
  // The `vim` extension handles Insert mode keymaps, so we let CodeMirror's basicSetup or custom extension handle it.

  // Keep a mutable ref to the latest Vim command callbacks & state so commands are registered ONCE
  const vimCtxRef = useRef<VimCommandsContext>({
    lang,
    filename,
    content,
    onSaveFileState,
    onReadFileState,
    onOpenFileState,
    onTearFileState,
    onCloseFileState,
    onQuitAllState,
    onCycleBufferState,
    onShowHelp,
    onAiCommand,
    setLang,
    showFlashMessage,
    setShowLineNumbers,
    onOpenAiAssistant: handleOpenAiModal,
    insertBelowCursor,
  });
  vimCtxRef.current = {
    lang,
    filename,
    content,
    onSaveFileState,
    onReadFileState,
    onOpenFileState,
    onTearFileState,
    onCloseFileState,
    onQuitAllState,
    onCycleBufferState,
    onShowHelp,
    onAiCommand,
    setLang,
    showFlashMessage,
    setShowLineNumbers,
    onOpenAiAssistant: handleOpenAiModal,
    insertBelowCursor,
  };

  useEffect(() => {
    // Register custom Vim motions, actions, and Ex commands ONCE on mount (zero keymap pollution!)
    Vim.defineMotion("gotoEndFull", (cm: any, head: any, motionArgs: any, vim: any) => {
      const firstLine = cm.firstLine ? cm.firstLine() : 0;
      const lastLine = cm.lastLine ? cm.lastLine() : cm.lineCount() - 1;
      const firstLineNum = cm.getOption ? (cm.getOption('firstLineNumber') || 1) : 1;

      const hasExplicitRepeat = Boolean(motionArgs?.repeatIsExplicit);
      const targetLine = hasExplicitRepeat
        ? Math.max(firstLine, Math.min(lastLine, (motionArgs.repeat || 1) - firstLineNum))
        : lastLine;

      const anchor = vim?.sel?.anchor || head;
      const isForward = targetLine >= anchor.line;
      const targetLineLen = cm.getLine(targetLine)?.length ?? 0;

      if (vim?.visualLine) {
        return { line: targetLine, ch: isForward ? targetLineLen : 0 };
      }

      const anchorLineLen = cm.getLine(anchor.line)?.length ?? 0;
      const headAtAnchorLineEnd =
        head.line === anchor.line &&
        anchorLineLen > 0 &&
        head.ch >= Math.max(0, anchorLineLen - 1);

      if (isForward) {
        const newAnchor = headAtAnchorLineEnd ? { line: anchor.line, ch: 0 } : anchor;
        const newHead = { line: targetLine, ch: targetLineLen };
        return [newAnchor, newHead];
      } else {
        const newAnchor = headAtAnchorLineEnd ? { line: anchor.line, ch: anchorLineLen } : anchor;
        const newHead = { line: targetLine, ch: 0 };
        return [newAnchor, newHead];
      }
    });
    if (!(Vim as any)._liviaGotoEndFullMapped) {
      Vim.mapCommand(
        "G",
        "motion",
        "gotoEndFull",
        { forward: true, explicitRepeat: true, linewise: true },
        { context: "visual" }
      );
      (Vim as any)._liviaGotoEndFullMapped = true;
    }
    if (!(Vim as any)._liviaFindKeyPatched) {
      const origFindKey = Vim.findKey;
      Vim.findKey = function(cm_: any, key: string, origin: string) {
        if (key === 'g' && cm_?.state?.vim?.inputState && !cm_.state.vim.expectLiteralNext) {
          const is = cm_.state.vim.inputState;
          if (is.keyBuffer && is.keyBuffer.length > 0) {
            const lastKey = is.keyBuffer[is.keyBuffer.length - 1];
            if (/^[0-9]$/.test(lastKey)) {
              key = 'G';
            }
          }
        }
        return origFindKey.call(this, cm_, key, origin);
      };
      (Vim as any)._liviaFindKeyPatched = true;
    }

    Vim.defineAction('fold', () => {
       if (editorRef.current?.view) foldCode(editorRef.current.view);
    });
    Vim.defineAction('unfold', () => {
       if (editorRef.current?.view) unfoldCode(editorRef.current.view);
    });

    registerVimCommands(() => vimCtxRef.current);

    return () => {
      if (cursorRafRef.current !== null) {
        cancelAnimationFrame(cursorRafRef.current);
        cursorRafRef.current = null;
      }
    };
  }, []);

  // Patch Vim's openDialog ONLY on mobile touch devices (zero polling on desktop!)
  useEffect(() => {
    if (!isTouchDevice) return;

    let interval: ReturnType<typeof setInterval> | null = null;
    const patchDialog = () => {
      const view = editorRef.current?.view || cmView;
      if (view && isTouchDeviceRef.current) {
        const cm = getCM(view);
        if (cm) {
          if ((cm as any)._dialogPatched) {
            if (interval) {
              clearInterval(interval);
              interval = null;
            }
            return;
          }
          (cm as any)._dialogPatched = true;
          cm.openDialog = (template: any, callback: any, options: any) => {
            let shortText = "";
            if (typeof options?.prefix === "string" && options.prefix) {
               shortText += options.prefix;
            } else if (options?.prefix?.textContent) {
               shortText += options.prefix.textContent;
            } else if (typeof template === 'string') {
               shortText += template.replace(/<[^>]+>/g, '');
            } else if (template?.textContent) {
               shortText += template.textContent;
            }
            if (options?.desc) shortText += " " + options.desc;
            
            shortText = shortText.replace(/\(.*?regexp.*?\)/i, '').replace(/javascript regexp/i, '').replace(/regexp/i, '').trim();
            if (!shortText) shortText = "Command/Search:";
            
            const isSearch = options?.prefix === '/' || options?.prefix === '?' || shortText.startsWith('/') || shortText.startsWith('?');
            
            let result = window.prompt(shortText, options?.value || "");
            if (result !== null) {
              if (callback) {
                 try {
                    withAuthorizedVimExecution(editorRef.current?.view || view, () => {
                      callback(result);
                    });
                 } catch(e: any) {
                    console.error("Dialog callback error", e);
                 }
              }
              
              if (isSearch) {
                const scrollToCurrentMatch = () => {
                  if (editorRef.current?.view) {
                    const v = editorRef.current.view;
                    v.requestMeasure();
                    const head = v.state.selection.main.head;
                    v.dispatch({
                      effects: EditorView.scrollIntoView(head, { y: 'center' })
                    });
                  }
                };
                scrollToCurrentMatch();
                setTimeout(scrollToCurrentMatch, 50);
                setTimeout(scrollToCurrentMatch, 150);
                setTimeout(scrollToCurrentMatch, 300);
              }
            } else {
              if (editorRef.current?.view || view) {
                try {
                  feedVimKeySequence(editorRef.current?.view || view, '<Esc>', {
                    origin: 'user',
                    onPendingChange: setPendingKeyInfo,
                  });
                } catch {}
              }
            }
            
            if (!result?.toLowerCase().startsWith('help') && !result?.toLowerCase().startsWith('h')) {
              setTimeout(() => {
                const v = editorRef.current?.view;
                if (!v) return;
                const currentCm = getCM(v) as any;
                if (
                  isTouchDeviceRef.current &&
                  isSoftKeyboardOpenRef.current &&
                  !currentCm?.state?.vim?.insertMode &&
                  normalCaptureControllerRef.current
                ) {
                  normalCaptureControllerRef.current.focus();
                } else {
                  v.contentDOM.focus();
                }
              }, 50);
            } else {
              setTimeout(() => {
                normalCaptureControllerRef.current?.blur();
                if (editorRef.current?.view) {
                  editorRef.current.view.contentDOM.blur();
                }
              }, 50);
            }
            
            return () => {};
          };
          if (interval) {
            clearInterval(interval);
            interval = null;
          }
        }
      }
    };
    
    patchDialog();
    interval = setInterval(patchDialog, 500);
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isTouchDevice, cmView]);

  // Track Vim mode and fix search panel UI (scoped, zero global querySelectorAll, always disconnects observer!)
  useEffect(() => {
    const view = cmView || editorRef.current?.view;
    if (!view) return;

    const patchPanelInputs = (root: ParentNode) => {
      const inputs = root.querySelectorAll('.cm-panel input, .cm-vim-panel input');
      inputs.forEach(input => {
        if (!input.hasAttribute('data-vim-fixed')) {
          input.setAttribute('autocomplete', 'off');
          input.setAttribute('autocorrect', 'off');
          input.setAttribute('autocapitalize', 'off');
          input.setAttribute('spellcheck', 'false');
          input.setAttribute('data-form-type', 'other');
          input.setAttribute('data-vim-fixed', 'true');

          input.addEventListener('keydown', (e: Event) => {
            const ke = e as KeyboardEvent;
            if (ke.key === 'Enter') {
              const scrollMatch = () => {
                if (editorRef.current?.view) {
                  const v = editorRef.current.view;
                  v.requestMeasure();
                  const head = v.state.selection.main.head;
                  v.dispatch({
                    effects: EditorView.scrollIntoView(head, { y: 'center' })
                  });
                }
              };
              scrollMatch();
              setTimeout(scrollMatch, 50);
              setTimeout(scrollMatch, 150);
            }
          });

          const parent = input.parentElement;
          if (parent) {
            const spans = parent.querySelectorAll('span');
            spans.forEach(span => {
              if (span.textContent?.toLowerCase().includes('regexp')) {
                span.style.display = 'none';
              }
            });
            parent.childNodes.forEach(node => {
              if (node.nodeType === 3) {
                const text = node.textContent || '';
                if (text.toLowerCase().includes('regexp')) {
                  node.textContent = text.replace(/\(.*?regexp.*?\)/i, '').replace(/javascript regexp/i, '').replace(/regexp/i, '');
                }
              }
            });
          }
        }
      });
    };

    let observer: MutationObserver | null = null;
    if (view.dom) {
      observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          for (let i = 0; i < mutation.addedNodes.length; i++) {
            const node = mutation.addedNodes[i];
            if (node instanceof HTMLElement && (node.classList.contains('cm-panels') || node.classList.contains('cm-panel') || node.classList.contains('cm-vim-panel'))) {
              patchPanelInputs(node);
            }
          }
        }
      });
      // Observe ONLY direct children of .cm-editor (where .cm-panels mount) — never subtree of .cm-content!
      observer.observe(view.dom, { childList: true, subtree: false });
      const existingPanels = view.dom.querySelector('.cm-panels');
      if (existingPanels) {
        patchPanelInputs(existingPanels);
      }
    }

    const syncPendingState = () => {
      const currentCm = getCM(view) as any;
      setPendingKeyInfo(currentCm ? getPendingKeyInfo(currentCm) : null);
    };

    const handleVimMode = (e: any) => {
      let m: VimMode = 'normal';
      if (e.mode === 'insert') {
        m = 'insert';
        isInsertModeRef.current = true;
        setPendingKeyInfo(null);
        normalCaptureControllerRef.current?.reset();
        onSoftKeyboardChange?.(true);
        if (isTouchDeviceRef.current) {
          view.contentDOM.setAttribute('inputmode', 'text');
        }
      } else {
        const wasInsert = isInsertModeRef.current;
        isInsertModeRef.current = false;
        // When exiting Insert mode while mobile keyboard stays open, immediately hand
        // focus to the clean Normal-mode capture input so dd / r work without EditContext!
        if (wasInsert && isTouchDeviceRef.current && isSoftKeyboardOpenRef.current) {
          normalCaptureControllerRef.current?.focus();
        }
      }
      if (e.mode === 'visual') {
        if (e.subMode === 'linewise') m = 'visual-line';
        else m = 'visual';
      }

      if (onModeChange) onModeChange(m);
      setCurrentMode(m);
      currentModeRef.current = m;
      if (!flashMessageTimeoutRef.current) {
        setStatusMessage(`-- ${m.toUpperCase()} MODE --`);
      }
      syncPendingState();
    };

    const handleVimKeyPress = (key: string) => {
      syncPendingState();
      if (key === 'n' || key === 'N') {
        const scrollToCurrentMatch = () => {
          if (editorRef.current?.view) {
            const v = editorRef.current.view;
            v.requestMeasure();
            const head = v.state.selection.main.head;
            v.dispatch({
              effects: EditorView.scrollIntoView(head, { y: 'center' })
            });
          }
        };
        scrollToCurrentMatch();
        setTimeout(scrollToCurrentMatch, 50);
        setTimeout(scrollToCurrentMatch, 150);
      }
    };

    const handleVimCommandDone = () => {
      syncPendingState();
    };

    const cm = getCM(view);
    if (cm && (cm as any).on) {
      (cm as any).on('vim-mode-change', handleVimMode);
      (cm as any).on('vim-keypress', handleVimKeyPress);
      (cm as any).on('vim-command-done', handleVimCommandDone);
    }

    return () => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (cm && (cm as any).off) {
        (cm as any).off('vim-mode-change', handleVimMode);
        (cm as any).off('vim-keypress', handleVimKeyPress);
        (cm as any).off('vim-command-done', handleVimCommandDone);
      }
    };
  }, [cmView, onModeChange]);

  // Expose a clean, typed imperative controller to App & AuxiliaryKeyboard (zero hidden DOM buttons!)
  const latestHandleDepsRef = useRef({
    lang,
    isSoftKeyboardOpen,
    onSoftKeyboardChange,
    onSyncClipboard,
    externalClipboardText,
    handleOpenAiModal,
    showFlashMessage,
  });
  latestHandleDepsRef.current = {
    lang,
    isSoftKeyboardOpen,
    onSoftKeyboardChange,
    onSyncClipboard,
    externalClipboardText,
    handleOpenAiModal,
    showFlashMessage,
  };

  useEffect(() => {
    if (!editorHandleRef) return;

    const scrollCurrentMatch = () => {
      const v = editorRef.current?.view;
      if (!v) return;
      v.requestMeasure();
      const head = v.state.selection.main.head;
      v.dispatch({
        effects: EditorView.scrollIntoView(head, { y: 'center' })
      });
    };

    const handle: VimEditorHandle = {
      simulateKey: (rawKey: string) => {
        const view = editorRef.current?.view;
        if (!view || !rawKey) return;
        const deps = latestHandleDepsRef.current;

        if (rawKey === ':') {
          const cmd = window.prompt(
            deps.lang === 'it'
              ? 'Inserisci comando Vim (es. w, q, %s/a/b/g, tear local)'
              : 'Enter Vim command (e.g. w, q, %s/a/b/g, tear local)'
          );
          if (cmd !== null) {
            const trimmed = cmd.trim().replace(/^:/, '').trim();
            if (trimmed) {
              try {
                executeVimExCommand(view, trimmed, setPendingKeyInfo);
              } catch (err: any) {
                console.error('Vim handleEx error', err);
                deps.showFlashMessage(
                  (deps.lang === 'it' ? 'Errore comando: ' : 'Command error: ') + (err?.message || String(err))
                );
              }
            }
            if (!trimmed.toLowerCase().startsWith('help') && !trimmed.toLowerCase().startsWith('h')) {
              setTimeout(() => {
                const v = editorRef.current?.view;
                if (!v) return;
                const currentCm = getCM(v) as any;
                if (
                  isTouchDeviceRef.current &&
                  isSoftKeyboardOpenRef.current &&
                  !currentCm?.state?.vim?.insertMode &&
                  normalCaptureControllerRef.current
                ) {
                  normalCaptureControllerRef.current.focus();
                } else {
                  v.contentDOM.focus();
                }
              }, 50);
            }
          }
          return;
        }

        const isAtomicMultiKey =
          rawKey.length > 1 && !rawKey.startsWith('<') && rawKey !== 'Escape';

        feedVimKeySequence(view, rawKey, {
          origin: 'user',
          resetStalePending: isAtomicMultiKey || rawKey === '/',
          onPendingChange: setPendingKeyInfo,
        });

        // Sync focus on touch devices immediately after any mode transition
        if (isTouchDeviceRef.current) {
          const currentCm = getCM(view) as any;
          if (currentCm?.state?.vim?.insertMode) {
            normalCaptureControllerRef.current?.reset();
            view.contentDOM.setAttribute('inputmode', 'text');
            deps.onSoftKeyboardChange?.(true);
            view.contentDOM.focus();
          } else if (isSoftKeyboardOpenRef.current && normalCaptureControllerRef.current) {
            normalCaptureControllerRef.current.focus();
          }
        }

        if (rawKey === 'n' || rawKey === 'N' || rawKey === 'G' || rawKey === 'gg') {
          scrollCurrentMatch();
          setTimeout(scrollCurrentMatch, 50);
          setTimeout(scrollCurrentMatch, 150);
        }
      },

      yankCurrentLine: () => {
        const view = editorRef.current?.view;
        if (!view) return;
        const deps = latestHandleDepsRef.current;
        const yanked = yankCurrentLineAndSync(view, deps.onSyncClipboard, setPendingKeyInfo);
        if (yanked) {
          deps.showFlashMessage(
            deps.lang === 'it' ? 'Riga copiata (yy)' : 'Line yanked (yy)',
            1800
          );
        }
      },

      pasteAtCursor: async () => {
        const view = editorRef.current?.view;
        if (!view) return;
        const deps = latestHandleDepsRef.current;
        await pasteVimOrClipboard(view, deps.externalClipboardText, setPendingKeyInfo);
      },

      insertSnippet: (text: string, offset: number) => {
        const view = editorRef.current?.view;
        if (!view) return;
        insertSnippetAtCursor(view, text, offset);
      },

      jumpToLine: (line0Based: number) => {
        const view = editorRef.current?.view;
        if (!view || isNaN(line0Based)) return;
        const targetLineNum = Math.max(1, Math.min(line0Based + 1, view.state.doc.lines));
        const linePos = view.state.doc.line(targetLineNum).from;
        view.dispatch({
          selection: { anchor: linePos, head: linePos },
          effects: EditorView.scrollIntoView(linePos, { y: 'center' })
        });
        activeSyncSourceRef.current = 'editor';
        setActiveSyncSource('editor');
        setCursorPos({ line: targetLineNum, col: 1 });
        onCursorChangeRef.current?.(targetLineNum, 1);
        focusEditorAppropriately(view);
      },

      openAiAssistant: () => {
        latestHandleDepsRef.current.handleOpenAiModal();
      },

      toggleSoftKeyboard: (forceState?: boolean) => {
        const deps = latestHandleDepsRef.current;
        const nextState = forceState !== undefined ? forceState : !deps.isSoftKeyboardOpen;
        isSoftKeyboardOpenRef.current = nextState;
        deps.onSoftKeyboardChange?.(nextState);
        const view = editorRef.current?.view;
        if (view) {
          const currentCm = getCM(view) as any;
          const inInsert = Boolean(currentCm?.state?.vim?.insertMode);
          if (nextState) {
            if (inInsert || !isTouchDeviceRef.current || !normalCaptureControllerRef.current) {
              view.contentDOM.setAttribute('inputmode', 'text');
              view.contentDOM.focus();
            } else {
              // Normal/Visual mode on touch devices: focus the dedicated clean capture input
              // so Android Chrome EditContext & Gboard word composition never hijack dd / r!
              normalCaptureControllerRef.current.focus();
            }
          } else {
            normalCaptureControllerRef.current?.blur();
            view.contentDOM.setAttribute('inputmode', 'none');
            view.contentDOM.blur();
          }
        }
      },
    };

    editorHandleRef.current = handle;
    return () => {
      if (editorHandleRef.current === handle) {
        editorHandleRef.current = null;
      }
    };
  }, [editorHandleRef]);

  const basicSetupOptions = useMemo(() => ({
    lineNumbers: showLineNumbers,
    foldGutter: true,
    highlightActiveLine: false,
    highlightSelectionMatches: !isTouchDevice,
  }), [showLineNumbers, isTouchDevice]);

  return (
    <div className="flex-1 flex flex-col bg-white dark:bg-[#0D0F12] text-gray-900 dark:text-[#E0E0E0] transition-colors duration-200 min-w-0 min-h-0 overflow-hidden">
      
      {/* Header Bar */}
      <div className="bg-gray-50 dark:bg-[#16181D] px-4 py-3 sm:px-4 sm:py-2 flex flex-wrap justify-between items-center gap-2 text-lg sm:text-xs text-gray-500 dark:text-zinc-400 border-b border-gray-200 dark:border-[#2D2D2D] font-sans">
        {showPreview && isPreviewFullScreen ? (
          /* PREVIEW FULLSCREEN REPLACEMENT TOOLBAR */
          <>
            <div className="flex items-center gap-2 sm:gap-3">
              <span className="flex items-center gap-1.5 font-bold text-gray-800 dark:text-zinc-100 font-sans text-sm sm:text-xs uppercase">
                <Sparkles size={16} className="text-[#8AB4F8]" />
                {lang === 'it' ? "Anteprima Formattata" : "Formatted Preview"} ({format.toUpperCase()})
              </span>
              <span className="text-[10px] font-sans px-2 py-0.5 rounded bg-gray-200/80 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 font-semibold">
                {lang === 'it' ? "Solo Lettura" : "Read Only"}
              </span>
            </div>

            <div className="flex items-center gap-2 font-sans">
              {/* Dedicated Preview Zoom Regulator */}
              <div className="flex items-center gap-0.5 bg-white dark:bg-[#0D0F12] border border-gray-200 dark:border-[#2D2D2D] rounded-xl sm:rounded-lg p-0.5 shadow-xs">
                <button
                  type="button"
                  onClick={() => setPreviewZoom(Math.max(50, previewZoom - 10))}
                  className="px-2.5 py-1.5 sm:p-1 text-gray-600 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded transition-colors cursor-pointer"
                  title={lang === 'it' ? 'Riduci zoom anteprima (-)' : 'Zoom out preview (-)'}
                >
                  <ZoomOut size={16} className="sm:size-[13px]" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewZoom(100)}
                  className="px-2 py-0.5 text-xs sm:text-[11px] font-mono font-bold text-gray-700 dark:text-zinc-200 hover:text-blue-500 rounded transition-colors cursor-pointer"
                  title={lang === 'it' ? 'Ripristina zoom 100%' : 'Reset zoom to 100%'}
                >
                  {previewZoom}%
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewZoom(Math.min(250, previewZoom + 10))}
                  className="px-2.5 py-1.5 sm:p-1 text-gray-600 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded transition-colors cursor-pointer"
                  title={lang === 'it' ? 'Aumenta zoom anteprima (+)' : 'Zoom in preview (+)'}
                >
                  <ZoomIn size={16} className="sm:size-[13px]" />
                </button>
              </div>

              {/* Sync & Outline / TOC Toggles in Fullscreen Preview (MD only) */}
              {format === 'md' && (
                <>
                  <button
                    type="button"
                    onClick={handleTogglePreviewSync}
                    className={`flex items-center gap-1.5 px-3 py-2 sm:px-2.5 sm:py-1 rounded-xl sm:rounded-lg text-sm sm:text-xs font-bold border transition-all cursor-pointer shadow-xs ${
                      previewSyncEnabled
                        ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-[#8AB4F8] dark:border-blue-900'
                        : 'bg-white dark:bg-[#0D0F12] text-gray-500 dark:text-zinc-400 border-gray-200 dark:border-[#2D2D2D] hover:bg-gray-100 dark:hover:bg-zinc-800'
                    }`}
                    title={
                      previewSyncEnabled
                        ? lang === 'it'
                          ? 'Sincronizzazione Indice/Anteprima attiva (clicca per mettere in pausa)'
                          : 'Outline/Preview sync active (click to pause)'
                        : lang === 'it'
                          ? 'Sincronizzazione in pausa (clicca per riattivare)'
                          : 'Sync paused (click to resume)'
                    }
                    aria-pressed={previewSyncEnabled}
                  >
                    {previewSyncEnabled ? (
                      <Link2 size={16} className="sm:size-[13px]" />
                    ) : (
                      <Unlink2 size={16} className="sm:size-[13px]" />
                    )}
                    <span className="hidden sm:inline">
                      {lang === 'it' ? 'Sync' : 'Sync'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowToc(!showToc)}
                    className={`flex items-center gap-1.5 px-3 py-2 sm:px-2.5 sm:py-1 rounded-xl sm:rounded-lg text-sm sm:text-xs font-bold border transition-all cursor-pointer shadow-xs ${
                      showToc
                        ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-[#8AB4F8] dark:border-blue-900'
                        : 'bg-white dark:bg-[#0D0F12] text-gray-600 dark:text-zinc-300 border-gray-200 dark:border-[#2D2D2D] hover:bg-gray-100 dark:hover:bg-zinc-800'
                    }`}
                    title={lang === 'it' ? 'Mostra/Nascondi Indice' : 'Toggle Outline'}
                  >
                    <ListTree size={16} className="sm:size-[13px]" />
                    <span className="hidden sm:inline">{lang === 'it' ? 'Indice' : 'Outline'}</span>
                  </button>
                </>
              )}

              {/* Split View Toggle */}
              <button
                type="button"
                onClick={() => setIsPreviewFullScreen(false)}
                className="hidden lg:flex items-center gap-1.5 px-3 py-2 sm:px-2.5 sm:py-1 rounded-xl sm:rounded-lg text-sm sm:text-xs font-bold border transition-all cursor-pointer bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/40 dark:text-[#8AB4F8] dark:border-blue-900 shadow-xs"
                title={lang === 'it' ? 'Torna a vista affiancata' : 'Switch to split view'}
              >
                <Minimize2 size={16} className="sm:size-[13px]" />
                <span>{lang === 'it' ? 'Vista Affiancata' : 'Split View'}</span>
              </button>

              {/* Close Preview Button */}
              <button
                type="button"
                onClick={() => {
                  setShowPreview(false);
                  setIsPreviewFullScreen(false);
                }}
                className="p-2 sm:p-1.5 text-gray-500 hover:text-red-600 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-xl sm:rounded-lg transition-colors cursor-pointer"
                title={lang === 'it' ? 'Chiudi anteprima' : 'Close preview'}
              >
                <X size={20} className="sm:size-[16px]" />
              </button>
            </div>
          </>
        ) : (
          /* STANDARD EDITING TOOLBAR */
          <>
            <div className="flex items-center gap-3">
              <span className="font-mono text-gray-800 dark:text-zinc-200 font-bold truncate max-w-[200px] text-base sm:text-xs">
                {filename}
              </span>
            </div>

            <div className="flex items-center gap-2">
              
              {/* Table & Image Inserts (MD/DOCX only) */}
              {(format === 'md' || format === 'docx') && (
                <div className="flex items-center gap-1 bg-white dark:bg-[#0D0F12] border border-gray-200 dark:border-[#2D2D2D] rounded-xl sm:rounded-lg p-0.5 mr-1 relative">
                  
                  {/* Table Dropdown */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => { setShowTableMenu(!showTableMenu); setShowImageMenu(false); }}
                      className={`p-1.5 sm:p-1 rounded-lg transition-colors ${showTableMenu ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400' : 'text-gray-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800'}`}
                      title={lang === 'it' ? 'Inserisci Tabella' : 'Insert Table'}
                    >
                      <Table size={20} className="sm:size-[14px]" />
                    </button>
                    {showTableMenu && (
                      <div className="absolute top-full left-0 mt-1 w-48 bg-white dark:bg-[#16181D] border border-gray-200 dark:border-[#2D2D2D] rounded-lg shadow-xl z-50 overflow-hidden font-sans">
                        <button onClick={() => { 
                          const content = lang === 'it' ? `\n| Colonna 1 | Colonna 2 |\n|---|---|\n| Dato 1 | Dato 2 |\n` : `\n| Column 1 | Column 2 |\n|---|---|\n| Data 1 | Data 2 |\n`;
                          insertAtCursor(content); 
                          setShowTableMenu(false); 
                        }} className="w-full text-left px-3 py-2 text-xs hover:bg-gray-100 dark:hover:bg-zinc-800 text-gray-700 dark:text-zinc-300">{lang === 'it' ? 'Tabella Semplice (2x2)' : 'Simple Table (2x2)'}</button>
                        
                        <button onClick={() => { 
                          const content = lang === 'it' ? `\n| Colonna 1 | Colonna 2 | Colonna 3 |\n|---|---|---|\n| Dato 1 | Dato 2 | Dato 3 |\n| Dato 4 | Dato 5 | Dato 6 |\n` : `\n| Column 1 | Column 2 | Column 3 |\n|---|---|---|\n| Data 1 | Data 2 | Data 3 |\n| Data 4 | Data 5 | Data 6 |\n`;
                          insertAtCursor(content); 
                          setShowTableMenu(false); 
                        }} className="w-full text-left px-3 py-2 text-xs hover:bg-gray-100 dark:hover:bg-zinc-800 text-gray-700 dark:text-zinc-300">{lang === 'it' ? 'Tabella Media (3x3)' : 'Medium Table (3x3)'}</button>
                        
                        <button onClick={() => { 
                          const content = lang === 'it' ? `\n| Allineata a Sinistra | Centrata | Allineata a Destra |\n| :--- | :---: | ---: |\n| Testo | Testo | Testo |\n` : `\n| Left Aligned | Centered | Right Aligned |\n| :--- | :---: | ---: |\n| Text | Text | Text |\n`;
                          insertAtCursor(content); 
                          setShowTableMenu(false); 
                        }} className="w-full text-left px-3 py-2 text-xs hover:bg-gray-100 dark:hover:bg-zinc-800 text-gray-700 dark:text-zinc-300">{lang === 'it' ? 'Tabella con Allineamenti' : 'Table with Alignments'}</button>
                      </div>
                    )}
                  </div>

                  {/* Image Dropdown */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => { setShowImageMenu(!showImageMenu); setShowTableMenu(false); }}
                      className={`p-1.5 sm:p-1 rounded-lg transition-colors ${showImageMenu ? 'bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400' : 'text-gray-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800'}`}
                      title={lang === 'it' ? 'Inserisci Immagine' : 'Insert Image'}
                    >
                      <ImageIcon size={20} className="sm:size-[14px]" />
                    </button>
                    {showImageMenu && (
                      <div className="absolute top-full right-0 mt-1 w-64 bg-white dark:bg-[#16181D] border border-gray-200 dark:border-[#2D2D2D] rounded-lg shadow-xl z-50 overflow-hidden font-sans flex flex-col">
                            <button onClick={() => { 
                               fileInputRefTemp.current?.click();
                              setShowImageMenu(false);
                            }} className="w-full text-left px-3 py-2 text-xs hover:bg-gray-100 dark:hover:bg-zinc-800 text-gray-700 dark:text-zinc-300 flex items-center gap-2">
                              <FilePlus size={12} className="text-emerald-500" /> {lang === 'it' ? 'File Locale (Rapido/Temporaneo Blob)' : 'Local File (Quick/Temp Blob)'}
                            </button>
                            <button onClick={() => { 
                               fileInputRefBase64.current?.click();
                              setShowImageMenu(false);
                            }} className="w-full text-left px-3 py-2 text-xs hover:bg-gray-100 dark:hover:bg-zinc-800 text-gray-700 dark:text-zinc-300 flex items-center gap-2">
                              <HardDrive size={12} className="text-amber-500" /> {lang === 'it' ? 'File Locale (Incorporato Base64)' : 'Local File (Embedded Base64)'}
                            </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Quick Font Size Adjusters (A- / A+) */}
              {setEditorFontSize && (
                <div className="flex items-center gap-1 bg-white dark:bg-[#0D0F12] border border-gray-200 dark:border-[#2D2D2D] rounded-xl sm:rounded-lg p-0.5 sm:p-0.5">
                  <button
                    type="button"
                    onClick={() => setEditorFontSize(Math.max(12, editorFontSize - 2))}
                    className="px-4 py-3 min-h-[48px] sm:min-h-0 sm:px-1.5 sm:py-0.5 text-lg sm:text-xs font-black text-gray-700 dark:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded transition-colors cursor-pointer"
                    title={lang === 'it' ? 'Riduci dimensione testo' : 'Decrease text size'}
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const sizes = [12, 14, 18, 24, 30, 32, 36, 40, 48];
                      const currentIdx = sizes.indexOf(editorFontSize);
                      const nextSize = sizes[(currentIdx + 1) % sizes.length];
                      setEditorFontSize(nextSize);
                    }}
                    className="text-xs sm:text-sm sm:text-[10px] font-mono px-2 sm:px-1 font-bold text-gray-700 dark:text-zinc-300 hover:text-blue-500 cursor-pointer"
                    title={lang === 'it' ? 'Tocca per scorrere dimensioni (12, 14, 18, 24, 30, 32, 36, 40, 48px)' : 'Tap to cycle preset font sizes'}
                  >
                    {editorFontSize}px
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorFontSize(Math.min(48, editorFontSize + 2))}
                    className="px-4 py-3 min-h-[48px] sm:min-h-0 sm:px-1.5 sm:py-0.5 text-lg sm:text-xs font-black text-gray-700 dark:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded transition-colors cursor-pointer"
                    title={lang === 'it' ? 'Aumenta dimensione testo fino a 48px' : 'Increase text size up to 48px'}
                  >
                    A+
                  </button>
                </div>
              )}


              {setSyntaxHighlightOn && (
                <button
                  onClick={() => setSyntaxHighlightOn(!syntaxHighlightOn)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-xl sm:rounded-lg font-bold transition-all shadow-xs active:scale-95 cursor-pointer text-sm sm:text-[10px] uppercase tracking-wide border ${
                    syntaxHighlightOn
                      ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:border-amber-800/50 dark:text-amber-400 hover:bg-amber-100'
                      : 'bg-white dark:bg-[#0D0F12] text-gray-600 dark:text-zinc-400 border-gray-200 dark:border-[#2D2D2D] hover:bg-gray-50 dark:hover:bg-zinc-800 hover:text-gray-900 dark:hover:text-zinc-200'
                  }`}
                  title={lang === 'it' ? "Attiva/Disattiva Evidenziazione Sintassi (:set syntax=on|off)" : "Toggle Syntax Highlighting (:set syntax=on|off)"}
                  id="toggle-syntax-btn"
                >
                  <Code size={24} className="sm:size-[13px]" />
                  <span className="hidden sm:inline">{lang === 'it' ? `Sintassi: ${syntaxHighlightOn ? 'ON' : 'OFF'}` : `Syntax: ${syntaxHighlightOn ? 'ON' : 'OFF'}`}</span>
                </button>
              )}

              <button
                onClick={() => {
                  const willShow = !showPreview;
                  setShowPreview(willShow);
                  if (willShow) {
                    // Se siamo su schermi piccoli (< 1024px, lg breakpoint Tailwind), attiva automaticamente il full screen e nascondi la TOC per lasciare spazio all'anteprima
                    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                      setIsPreviewFullScreen(true);
                      setShowToc(false);
                    }
                  } else {
                    setIsPreviewFullScreen(false);
                  }
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-xl sm:rounded-lg font-bold transition-all shadow-xs active:scale-95 cursor-pointer text-sm sm:text-[10px] uppercase tracking-wide border ${
                  showPreview 
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:border-emerald-800/50 dark:text-emerald-400 hover:bg-emerald-100' 
                    : 'bg-white dark:bg-[#0D0F12] text-gray-600 dark:text-zinc-400 border-gray-200 dark:border-[#2D2D2D] hover:bg-gray-50 dark:hover:bg-zinc-800 hover:text-gray-900 dark:hover:text-zinc-200'
                }`}
                title={lang === 'it' ? "Affianca anteprima ad albero" : "Side-by-side preview"}
                id="toggle-preview-btn"
              >
                {showPreview ? <Edit3 size={24} className="sm:size-[13px]" /> : <Eye size={24} className="sm:size-[13px]" />}
                <span className="hidden sm:inline">{showPreview ? (lang === 'it' ? "Chiudi Anteprima" : "Close Preview") : (lang === 'it' ? "Anteprima" : "Preview")}</span>
              </button>

              {/* Gboard Soft Keyboard Status & Toggle Indicator - moved to top right */}
              {isTouchDevice && onSoftKeyboardChange && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (editorHandleRef?.current) {
                      editorHandleRef.current.toggleSoftKeyboard();
                      return;
                    }
                    const nextState = !isSoftKeyboardOpen;
                    isSoftKeyboardOpenRef.current = nextState;
                    onSoftKeyboardChange(nextState);
                    const view = editorRef.current?.view;
                    if (view) {
                      const currentCm = getCM(view) as any;
                      const inInsert = Boolean(currentCm?.state?.vim?.insertMode);
                      if (nextState) {
                        if (inInsert || !normalCaptureControllerRef.current) {
                          view.contentDOM.setAttribute('inputmode', 'text');
                          view.contentDOM.focus();
                        } else {
                          normalCaptureControllerRef.current.focus();
                        }
                      } else {
                        normalCaptureControllerRef.current?.blur();
                        view.contentDOM.setAttribute('inputmode', 'none');
                        view.contentDOM.blur();
                      }
                    }
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-xl sm:rounded-lg font-bold transition-all shadow-xs cursor-pointer text-sm sm:text-[10px] uppercase tracking-wide border ${
                    isSoftKeyboardOpen
                      ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:border-blue-800/50 dark:text-blue-400 hover:bg-blue-100'
                      : 'bg-white dark:bg-[#0D0F12] text-gray-600 dark:text-zinc-400 border-gray-200 dark:border-[#2D2D2D] hover:bg-gray-50 dark:hover:bg-zinc-800 hover:text-gray-900 dark:hover:text-zinc-200'
                  }`}
                  title={
                    isSoftKeyboardOpen
                      ? (lang === 'it' ? 'Tastiera Gboard attiva: tocca per nascondere' : 'Gboard keyboard active: tap to hide')
                      : (lang === 'it' ? 'Tastiera Gboard nascosta: tocca per aprire' : 'Gboard keyboard hidden: tap to open')
                  }
                  id="header-gboard-toggle-btn"
                >
                  <Keyboard size={24} className="sm:size-[13px]" />
                  <span className="hidden sm:inline">
                    {lang === 'it' ? 'Tastiera' : 'Keyboard'}: {isSoftKeyboardOpen ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}
            </div>
          </>
        )}
      </div>

      <div className="flex-1 flex overflow-hidden min-h-0 min-w-0">
        {(() => {
          const isEditorVisible = !showPreview || !isPreviewFullScreen;
          const isTocVisible = showPreview && format === 'md' && showToc;
          const editorDefaultSize = !showPreview ? '100%' : isTocVisible ? '40%' : '50%';
          const previewDefaultSize = !isEditorVisible
            ? (isTocVisible ? '78%' : '100%')
            : (isTocVisible ? '42%' : '50%');
          const tocDefaultSize = isEditorVisible ? '18%' : '22%';

          return (
            <PanelGroup orientation="horizontal" id="livia-layout" className="w-full h-full">
              {/* Code Editor Panel */}
              {isEditorVisible && (
                <Panel
                  id="editor-panel"
                  defaultSize={editorDefaultSize}
                  minSize="20%"
                  className="flex relative overflow-hidden bg-gray-50 dark:bg-[#16181D] transition-colors duration-200 min-w-0 min-h-0 h-full"
                >
                  <div className={`flex-1 overflow-hidden ${currentMode === 'insert' ? 'cm-mode-insert' : 'cm-mode-' + currentMode} ${isNormalCaptureFocused ? 'livia-normal-capture-focused' : ''}`} style={{ fontSize: `${editorFontSize}px` }}>
                    {isTouchDevice && (
                      <input
                        ref={normalCaptureInputRef}
                        id="livia-mobile-normal-capture"
                        type="text"
                        inputMode="text"
                        enterKeyHint="done"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        data-gramm="false"
                        tabIndex={-1}
                        aria-label={lang === 'it' ? 'Input comandi Vim modalità normale' : 'Vim Normal Mode command input'}
                        className="fixed top-0 left-0 w-px h-px opacity-0 pointer-events-none -z-10 border-0 p-0 m-0 text-[16px] caret-transparent"
                      />
                    )}
                    <CodeMirror
                      ref={editorRef}
                      value={content}
                      height="100%"
                      theme={
                        theme === 'dark'
                          ? 'dark'
                          : theme === 'light'
                            ? 'light'
                            : (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
                      }
                      extensions={extensions}
                      basicSetup={basicSetupOptions}
                      onCreateEditor={handleCreateEditor}
                      onChange={handleEditorChange}
                      className="h-full"
                    />
                  </div>
                </Panel>
              )}

              {showPreview && isEditorVisible && (
                <PanelResizeHandle className="w-1.5 sm:w-2 bg-gray-200 dark:bg-[#2D2D2D] hover:bg-blue-400 dark:hover:bg-blue-500 active:bg-blue-600 cursor-col-resize transition-colors z-10 flex-shrink-0" />
              )}

              {/* Rich Preview Content Panel */}
              {showPreview && (
                <Panel
                  id="preview-panel"
                  defaultSize={previewDefaultSize}
                  minSize="25%"
                  className="h-full min-h-0 min-w-0 overflow-hidden bg-gray-50 dark:bg-[#0D0F12] transition-colors duration-200"
                >
                  <div className="h-full w-full flex flex-col min-h-0 min-w-0 overflow-hidden">
                  {!isPreviewFullScreen && (
                    <div className="shrink-0 flex flex-wrap justify-between items-center border-b border-gray-200 dark:border-[#2D2D2D] px-4 sm:px-6 py-3 bg-gray-50/95 dark:bg-[#0D0F12]/95 gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-gray-700 dark:text-zinc-200 uppercase flex items-center gap-1.5 font-sans">
                          <Sparkles size={13} className="text-[#8AB4F8]" /> {lang === 'it' ? "Anteprima Formattata" : "Formatted Preview"} ({format.toUpperCase()})
                        </span>
                        <span className="text-[10px] font-sans px-1.5 py-0.5 rounded bg-gray-200/60 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400">
                          {lang === 'it' ? "Solo Lettura" : "Read Only"}
                        </span>
                      </div>

                      {/* Preview Zoom, Sync, Outline & Fullscreen Controls */}
                      <div className="flex items-center gap-1.5 font-sans">
                        <div className="flex items-center gap-0.5 bg-white dark:bg-[#16181D] border border-gray-200 dark:border-[#2D2D2D] rounded-lg p-0.5 shadow-xs">
                          <button
                            type="button"
                            onClick={() => setPreviewZoom(Math.max(50, previewZoom - 10))}
                            className="p-1 text-gray-500 hover:text-gray-900 dark:hover:text-white rounded hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                          >
                            <ZoomOut size={13} />
                          </button>
                          <span className="text-[9px] font-mono font-bold px-1 py-0.5 w-9 text-center text-gray-600 dark:text-zinc-400">
                            {previewZoom}%
                          </span>
                          <button
                            type="button"
                            onClick={() => setPreviewZoom(Math.min(200, previewZoom + 10))}
                            className="p-1 text-gray-500 hover:text-gray-900 dark:hover:text-white rounded hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                          >
                            <ZoomIn size={13} />
                          </button>
                        </div>

                        {format === 'md' && (
                          <>
                            <button
                              type="button"
                              onClick={handleTogglePreviewSync}
                              className={`flex p-1.5 bg-white dark:bg-[#16181D] border rounded-lg transition-all items-center justify-center shadow-xs cursor-pointer ${
                                previewSyncEnabled
                                  ? 'border-blue-300 dark:border-blue-800/80 text-blue-600 dark:text-[#8AB4F8] hover:bg-blue-50 dark:hover:bg-blue-900/30'
                                  : 'border-gray-200 dark:border-[#2D2D2D] text-gray-500 hover:text-gray-900 dark:text-zinc-500 dark:hover:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-800'
                              }`}
                              title={
                                previewSyncEnabled
                                  ? lang === 'it'
                                    ? 'Sincronizzazione Cursore/Anteprima/Indice attiva (clicca per mettere in pausa)'
                                    : 'Cursor/Preview/Outline sync active (click to pause)'
                                  : lang === 'it'
                                    ? 'Sincronizzazione in pausa (clicca per riattivare)'
                                    : 'Sync paused (click to resume)'
                              }
                              aria-pressed={previewSyncEnabled}
                            >
                              {previewSyncEnabled ? <Link2 size={13} /> : <Unlink2 size={13} />}
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowToc(!showToc)}
                              className={`flex p-1.5 bg-white dark:bg-[#16181D] border border-gray-200 dark:border-[#2D2D2D] rounded-lg transition-all items-center justify-center shadow-xs cursor-pointer ${showToc ? 'text-blue-600 dark:text-[#8AB4F8] hover:bg-blue-50 dark:hover:bg-blue-900/30' : 'text-gray-600 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800'}`}
                              title={lang === 'it' ? "Mostra/Nascondi Indice" : "Toggle Outline"}
                            >
                              <ListTree size={13} />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setIsPreviewFullScreen(true)}
                          className="hidden lg:flex p-1.5 bg-white dark:bg-[#16181D] border border-gray-200 dark:border-[#2D2D2D] text-gray-600 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-zinc-800 transition-all items-center justify-center shadow-xs cursor-pointer"
                          title={lang === 'it' ? 'A tutto schermo' : 'Fullscreen'}
                        >
                          <Maximize2 size={13} />
                        </button>

                        <button
                          type="button"
                          onClick={() => setShowPreview(false)}
                          className="p-1.5 bg-white dark:bg-[#16181D] border border-gray-200 dark:border-[#2D2D2D] text-gray-600 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 transition-all flex items-center justify-center shadow-xs ml-1 cursor-pointer"
                          title={lang === 'it' ? 'Chiudi anteprima' : 'Close preview'}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  )}
                  <div
                    ref={previewScrollRef}
                    onScroll={handlePreviewScroll}
                    className={`flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 leading-6 select-text custom-scrollbar ${
                      format === 'md' || format === 'docx' || format === 'txt'
                        ? 'font-sans text-sm'
                        : 'font-mono text-xs'
                    }`}
                    style={
                      format === 'md' || format === 'docx' || format === 'txt'
                        ? undefined
                        : { fontFamily: '"DejaVu Sans Mono", "Courier New", Courier, monospace' }
                    }
                  >
                    <RichPreviewPane
                      content={deferredPreviewContent}
                      format={format}
                      theme={theme}
                      previewZoom={previewZoom}
                    />
                  </div>
                  </div>
                </Panel>
              )}

              {/* TOC / Outline Panel */}
              {isTocVisible && (
                <>
                  <PanelResizeHandle className="w-1.5 sm:w-2 bg-gray-200 dark:bg-[#2D2D2D] hover:bg-blue-400 dark:hover:bg-blue-500 active:bg-blue-600 cursor-col-resize transition-colors z-10 flex-shrink-0" />
                  <Panel
                    id="toc-panel"
                    defaultSize={tocDefaultSize}
                    minSize="12%"
                    maxSize="35%"
                    className="h-full min-h-0 min-w-0 bg-white dark:bg-[#16181D] overflow-hidden"
                  >
                    <TableOfContents
                      content={tocContent}
                      lang={lang}
                      activeLine={effectiveOutlineLine}
                      syncPaused={!previewSyncEnabled}
                      onNavigate={handleTocNavigate}
                    />
                  </Panel>
                </>
              )}
            </PanelGroup>
          );
        })()}
      </div>
      {/* Mode Selection Popover Menu */}
          {showModeMenu && (
            <>
              <div className="fixed inset-0 z-40 bg-black/10 dark:bg-black/40" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setShowModeMenu(false); }} />
              <div className="absolute bottom-16 sm:bottom-6 left-0 z-50 min-w-[210px] bg-white dark:bg-[#1E2127] border border-gray-200 dark:border-[#2C313C] rounded-lg shadow-2xl py-1 text-gray-800 dark:text-[#ABB2BF] text-xs font-sans normal-case animate-in fade-in slide-in-from-bottom-2 duration-150" id="footer-mode-dropdown-menu">
                <div className="px-3 py-1.5 text-[10px] uppercase font-bold text-gray-400 dark:text-zinc-500 tracking-wider border-b border-gray-100 dark:border-[#2C313C] flex items-center justify-between">
                  <span>{lang === 'it' ? 'Cambia Modalità' : 'Switch Mode'}</span>
                  <span className="text-[9px] font-mono text-emerald-600 dark:text-[#8AB4F8]">Vim</span>
                </div>
                <div className="py-1">
                  {vimModesList.map((m) => {
                    const isSelected = currentMode === m.key;
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleSelectMode(m.key); }}
                        className={`w-full px-3 py-2 flex items-center justify-between text-left hover:bg-emerald-50 dark:hover:bg-[#2C313C] cursor-pointer transition-colors ${isSelected ? 'text-emerald-700 dark:text-[#8AB4F8] font-bold bg-emerald-50/80 dark:bg-[#2C313C]/80' : 'text-gray-700 dark:text-zinc-300'}`}
                      >
                        <div className="flex flex-col">
                          <span className="font-mono text-xs font-bold tracking-wide flex items-center gap-1.5">
                            {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-[#8AB4F8]"></span>}
                            {m.label}
                          </span>
                          <span className="text-[10px] text-gray-500 dark:text-zinc-400 font-normal">
                            {lang === 'it' ? m.descIt : m.descEn}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono font-semibold text-gray-500 dark:text-zinc-400 bg-gray-100 dark:bg-[#0D0F12] border border-gray-200 dark:border-[#3E4451] px-1.5 py-0.5 rounded ml-2">
                          {m.shortcut}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

      <footer className="relative bg-emerald-600 dark:bg-[#21252B] h-6 flex text-[10px] items-center text-white dark:text-[#9DA5B4] font-sans font-medium tracking-wide uppercase shrink-0 w-full overflow-x-auto overflow-y-hidden transition-colors duration-200">
        <div className="relative flex items-center h-full px-2">
          {/* Direct Tap Mode Selector Button */}
          <button
            type="button"
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); setShowModeMenu(prev => !prev); }}
            className="bg-white/20 hover:bg-white/30 active:bg-white/40 dark:bg-[#0D0F12] dark:hover:bg-[#1E2127] text-white dark:text-[#8AB4F8] px-2 h-[18px] my-auto flex items-center gap-1 rounded tracking-wider font-mono cursor-pointer transition-all border border-white/25 dark:border-[#8AB4F8]/40 shadow-xs mr-1.5"
            title={lang === 'it' ? 'Tocca per cambiare modalità (NORMAL, INSERT, VISUAL, V-LINE)' : 'Tap to switch mode (NORMAL, INSERT, VISUAL, V-LINE)'}
            id="footer-mode-selector-btn"
          >
            <span>{currentMode === 'normal' ? 'NORMAL' : currentMode === 'visual' ? 'VISUAL' : currentMode === 'visual-line' ? 'V-LINE' : currentMode.toUpperCase()}</span>
            <ChevronUp size={11} className={`transition-transform duration-200 ${showModeMenu ? 'rotate-180' : ''}`} />
          </button>

          {/* Pending Multi-Key Feedback Indicator (d…, r…, y…, g…, 5…) */}
          {pendingKeyInfo && (
            <span
              id="footer-pending-key-badge"
              className="bg-amber-400 text-zinc-950 dark:bg-amber-500/25 dark:text-amber-300 border border-amber-500/60 px-1.5 h-[18px] my-auto flex items-center gap-1 rounded font-mono font-bold text-[10px] normal-case tracking-normal mr-1.5 shrink-0"
              title={
                pendingKeyInfo.awaitingChar
                  ? (lang === 'it' ? 'In attesa di un carattere letterale (Esc per annullare)' : 'Awaiting literal character (Esc to cancel)')
                  : (lang === 'it' ? 'Comando Vim in attesa di completamento (Esc per annullare)' : 'Pending Vim command (Esc to cancel)')
              }
            >
              <span>{pendingKeyInfo.sequence}…</span>
              {pendingKeyInfo.awaitingChar && (
                <span className="text-[9px] opacity-80">
                  {lang === 'it' ? '1 car.' : '1 char'}
                </span>
              )}
            </span>
          )}

          {/* Direct CMD (:) Button for Mobile */}
          {isTouchDevice && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (editorRef.current?.view) {
                  const view = editorRef.current.view;
                  const cmd = window.prompt(
                    lang === 'it'
                      ? 'Inserisci comando Vim (es. w, q, %s/a/b/g, tear local)'
                      : 'Enter Vim command (e.g. w, q, %s/a/b/g, tear local)'
                  );
                  if (cmd !== null) {
                    const trimmed = cmd.trim().replace(/^:/, '').trim();
                    if (trimmed) {
                      try {
                        executeVimExCommand(view, trimmed, setPendingKeyInfo);
                      } catch (err: any) {
                        console.error('Vim handleEx error', err);
                        showFlashMessage(
                          (lang === 'it' ? 'Errore comando: ' : 'Command error: ') + (err?.message || String(err))
                        );
                      }
                    }
                    if (!trimmed.toLowerCase().startsWith('help') && !trimmed.toLowerCase().startsWith('h')) {
                      setTimeout(() => {
                        const v = editorRef.current?.view;
                        if (!v) return;
                        const currentCm = getCM(v) as any;
                        if (
                          isTouchDeviceRef.current &&
                          isSoftKeyboardOpenRef.current &&
                          !currentCm?.state?.vim?.insertMode &&
                          normalCaptureControllerRef.current
                        ) {
                          normalCaptureControllerRef.current.focus();
                        } else {
                          v.contentDOM.focus();
                        }
                      }, 50);
                    }
                  }
                }
              }}
              className="bg-white/20 hover:bg-white/30 active:bg-white/40 dark:bg-[#0D0F12] dark:hover:bg-[#1E2127] text-white dark:text-[#8AB4F8] px-2 h-[18px] my-auto flex items-center gap-1 rounded tracking-wider font-mono cursor-pointer transition-all border border-white/25 dark:border-[#8AB4F8]/40 shadow-xs mr-1.5"
              title={lang === 'it' ? 'Apri riga di comando (:)' : 'Open command line (:)'}
            >
              <span className="font-bold">:</span>
              <span>CMD</span>
            </button>
          )}
          
          
        </div>

        <div className="px-2 text-white dark:text-[#0D0F12] font-semibold tracking-tight truncate hidden sm:block min-w-0">
          {filename}
        </div>
        
        <div className="flex-1 text-white/80 dark:text-zinc-300 italic text-[11px] lowercase normal-case px-2.5 truncate min-w-0">
          {statusMessage}
        </div>
        
        <div className="px-2 font-mono tabular-nums">Ln {cursorPos.line}, Col {cursorPos.col}</div>
        
        {/* Gemini Model Indicator & Quick Switcher in Status Bar */}
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const current = normalizeAiModelTier(
              typeof window !== 'undefined' ? localStorage.getItem('livia_gemini_model') : DEFAULT_GEMINI_MODEL_ID
            );
            const catalog = getAvailableGeminiModels(current);
            const idx = catalog.findIndex((m) => m.id === current);
            const nextModel = catalog[(idx + 1) % catalog.length]?.id || DEFAULT_GEMINI_MODEL_ID;
            const applied = setActiveGeminiModel(nextModel, false);
            setActiveGeminiModelState(applied);
            const display = getAiModelDisplayName(applied);
            setStatusMessage(lang === 'it' ? `Modello IA: ${display}` : `AI Model: ${display}`);
          }}
          className="px-1.5 py-0.5 my-auto mx-1 bg-white/20 hover:bg-white/30 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/80 text-white dark:text-emerald-300 rounded text-[9px] font-mono font-bold flex items-center gap-1 cursor-pointer transition-all border border-white/30 dark:border-emerald-700/50 shadow-xs"
          title={
            lang === 'it'
              ? `Modello Gemini attivo: ${getAiModelDisplayName(activeGeminiModel)}. Clicca per cambiare modello.`
              : `Active Gemini Model: ${getAiModelDisplayName(activeGeminiModel)}. Click to cycle models.`
          }
          id="footer-gemini-model-btn"
        >
          <Sparkles size={10} className="text-amber-300 shrink-0" />
          <span>{getAiModelShortName(activeGeminiModel)}</span>
        </button>

        <div className="px-2 hidden sm:block font-mono">UTF-8</div>
        <div className="px-2 font-mono">{format}</div>

      {/* Hidden File Inputs for Image Upload */}
      <input 
        type="file" 
        accept="image/*" 
        ref={fileInputRefTemp} 
        className="hidden" 
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            const url = URL.createObjectURL(file);
            insertAtCursor(`![${file.name}](${url})`);
          }
          if (fileInputRefTemp.current) fileInputRefTemp.current.value = '';
          setShowImageMenu(false);
        }}
       />
      <input 
        type="file" 
        accept="image/*" 
        ref={fileInputRefBase64} 
        className="hidden" 
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            const reader = new FileReader();
            reader.onload = () => {
              const base64 = reader.result as string;
              const refName = `img-${Date.now()}`;
              insertAtCursor(`![${file.name}][${refName}]`);
              appendToBottom(`

[${refName}]: ${base64}`);
            };
            reader.readAsDataURL(file);
          }
          if (fileInputRefBase64.current) fileInputRefBase64.current.value = '';
          setShowImageMenu(false);
        }}
       />
      </footer>

      {/* Mobile-Friendly AI Assistant Modal */}
      <AiAssistantModal
        isOpen={isAiModalOpen}
        onClose={() => setIsAiModalOpen(false)}
        lang={lang}
        selectionText={aiModalContext.selectionText}
        hasSelection={aiModalContext.hasSelection}
        docLength={aiModalContext.docLength}
        aiProfiles={aiProfiles || []}
        activeProfileId={activeAiProfileId || null}
        onSelectProfile={(id) => {
          if (setActiveAiProfileId) setActiveAiProfileId(id);
        }}
        onOpenSettingsModal={() => {
          if (onOpenSettingsModal) onOpenSettingsModal();
        }}
        onOpenAiProfilesModal={() => {
          if (onOpenAiProfilesModal) onOpenAiProfilesModal();
        }}
        onExecute={handleExecuteAiModal}
      />
    </div>
  );
}
