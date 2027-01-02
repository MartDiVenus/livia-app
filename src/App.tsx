/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue } from 'react';
import { Toolbar } from './components/Toolbar';
import { VimEditor } from './components/VimEditor';
import type { VimEditorHandle } from './lib/mobileVimEngine';
import { GoogleDocsModal } from './components/GoogleDocsModal';
import { GoogleDriveIconsModal } from './components/GoogleDriveIconsModal';
import { PrivacyModal } from './components/PrivacyModal';
import { SupportModal } from './components/SupportModal';
import { TermsModal } from './components/TermsModal';
import { InfoModal } from './components/InfoModal';
import { SettingsModal } from './components/SettingsModal';
import { AiProfilesModal } from './components/AiProfilesModal';
import { AuxiliaryKeyboard } from './components/AuxiliaryKeyboard';
import { exportToPDF } from './utils/pdfExport';
import { downloadBlob } from './utils/downloadHelper';
import { copyToClipboard } from './utils/clipboard';
import { convertToLaTeX } from './utils/latexExport';
import {
  generateGeminiContent,
  AiModelTier,
  DEFAULT_GEMINI_MODEL_ID,
  GeminiModelOption,
  normalizeAiModelTier,
  getAvailableGeminiModels,
  getAiModelDisplayName,
  setActiveGeminiModel,
  fetchLiveGeminiModels,
} from './utils/geminiClient';
import { VimMode, FileFormat, TEMPLATES, getTemplates, getLvarcTemplate, getHelpTemplate, getHelpColorsTemplate, getHelpFiguresTemplate, getHelpTablesTemplate, getHelpAiTemplate, HELP_TEMPLATE, HELP_COLORS_TEMPLATE, HELP_FIGURES_TEMPLATE, HELP_TABLES_TEMPLATE, HELP_AI_TEMPLATE, HELP_FIGURES_TABLES_TEMPLATE, FileData, sanitizeText, AiProfile } from './types';
import { parseOutline, OutlineElement } from './utils/outlineParser';
import { parseKeyFromVimCommand } from './utils/vimEngine';
import JSZip from 'jszip';
import { 
  Keyboard, 
  Sparkles, 
  HelpCircle, 
  BookOpen,
  Copy,
  X,
  Check, 
  FileCode, 
  Settings, 
  Eye, 
  ArrowRightLeft,
  Network,
  ListCollapse,
  FileText,
  ChevronRight,
  FolderOpen,
  Plus,
  Trash2,
  Upload,
  Folder,
  FileJson,
  Archive,
  Search,
  Download,
  Terminal,
  Cpu,
  Cloud,
  Maximize2,
  Minimize2,
  LogOut,
  RefreshCw,
  ExternalLink,
  Wrench,
  ChevronUp,
  WifiOff } from 'lucide-react';
import { useOnlineStatus, useOfflineCacheStatus } from './hooks/useOfflinePwa';
import {
  initAuth,
  googleSignIn,
  trySilentDriveSignIn,
  ensureFreshDriveToken,
  getDriveTokenMeta,
  invalidateStoredDriveToken,
  getAccessToken,
  logout,
  listDriveFiles,
  readFromDrive,
  saveToDrive,
  createDriveFolder,
  getMimeTypeForFilename,
  extractDriveFileId,
  isDriveReferenceLike,
  resolveAndReadDriveReference,
  getActiveDriveInfoForFilename,
  getActiveDriveInfoById,
  registerActiveDriveFile,
  addRecentDriveRef,
  fetchDriveFileMetadata,
  isBlockedDriveFile,
  assertSupportedDriveFile,
  detectFormatFromDriveMeta,
  DriveFile,
  DriveConflictInfo,
} from './utils/googleDrive';
import { DriveConflictModal, ActiveDriveConflictState } from './components/DriveConflictModal';

import {
  PlatformMode,
  MobileOpenTab,
  MobileTabDraft,
  MobileTabSource,
  detectPlatformMode,
  createMobileTab,
  syncActiveTabDraft,
  markMobileTabSaved,
  openOrActivateMobileTab,
  switchToMobileTab,
  closeMobileTabById,
  cycleMobileTab,
  isMobileTabDirty,
  getDirtyMobileTabs,
} from './utils/mobileTabs';

interface LvaConfig {
  showLineNumbers: boolean;
  wordWrap: boolean;
  theme: 'light' | 'dark' | 'system';
  fontSize: number;
  syntaxHighlight: boolean;
  lang?: 'it' | 'en';
  apiKey?: string;
  model?: AiModelTier;
}

export function checkIsMobile(): boolean {
  return detectPlatformMode() === 'mobile';
}

function parseLvarc(content: string, isMobileOverride?: boolean): LvaConfig {
  const isMobile = isMobileOverride ?? checkIsMobile();
  const defaultFont = isMobile ? 20 : 16;

  const config: LvaConfig = {
    showLineNumbers: true,
    wordWrap: true,
    theme: 'dark',
    fontSize: defaultFont,
    syntaxHighlight: true
  };

  const lines = content.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('"')) {
      continue;
    }

    if (trimmed === 'set number' || trimmed === 'set nu') {
      config.showLineNumbers = true;
    } else if (trimmed === 'set nonumber' || trimmed === 'set nonu') {
      config.showLineNumbers = false;
    }

    if (trimmed === 'set wrap') {
      config.wordWrap = true;
    } else if (trimmed === 'set nowrap') {
      config.wordWrap = false;
    }

    if (trimmed === 'set syntax=on' || trimmed === 'syntax on') {
      config.syntaxHighlight = true;
    } else if (trimmed === 'set syntax=off' || trimmed === 'syntax off') {
      config.syntaxHighlight = false;
    }

    if (trimmed.startsWith('set theme=')) {
      const val = trimmed.replace('set theme=', '').trim();
      if (val === 'light' || val === 'dark' || val === 'system') {
        config.theme = val;
      }
    }

    if (trimmed.startsWith('set fontsize=')) {
      const val = parseInt(trimmed.replace('set fontsize=', '').trim(), 10);
      if (!isNaN(val) && val >= 10 && val <= 60) {
        config.fontSize = val;
      }
    }

    if (trimmed === 'set lang=it' || trimmed === 'set language=it' || trimmed === 'set it') {
      config.lang = 'it';
    } else if (trimmed === 'set lang=en' || trimmed === 'set language=en' || trimmed === 'set en') {
      config.lang = 'en';
    }

    const modelMatch = trimmed.match(/^(?:gem\s+model[\s=]+|set\s+model=)(\S+)$/i);
    if (modelMatch && modelMatch[1]) {
      config.model = normalizeAiModelTier(modelMatch[1]);
    }

    const keyMatch = parseKeyFromVimCommand(trimmed);
    if (keyMatch.isKeyCmd) {
      if (keyMatch.action === 'set' && keyMatch.value) {
        config.apiKey = keyMatch.value;
      } else if (keyMatch.action === 'clear') {
        config.apiKey = '';
      }
    }
  }

  return config;
}

import { UrlImportModal } from './components/UrlImportModal';
import { PosixPathModal, PosixActionType } from './components/PosixPathModal';
import {
  resolveAndReadPosixFile,
  writePosixFile,
  getActivePosixInfoForFilename,
  hasAnyPosixAuthorization,
  warmUpPosixHandlesCache,
  reauthorizeMountedDirectory,
  mountLiveDirectoryForPath,
  promptAndBindSinglePosixFile,
  classifyPosixTargetPath,
  setDetectedHomePrefix,
  openLaunchedFileHandle,
  detectFileFormatFromName,
  PosixResolvedFile,
} from './utils/posixFileSystem';
import { isLocalBridgeEnabled, pingLocalBridge, saveLocalBridgeConfig, notifySudoSessionClose, bootstrapLocalBridgeFromUrlHash } from './utils/localPosixBridge';
import { MarkdownPreview } from './components/MarkdownPreview';
import { TableOfContents } from './components/TableOfContents';

const isPosixPathLike = (raw: string): boolean => {
  const c = (raw || '').replace(/^["']|["']$/g, '').trim();
  return (
    c.includes('/') ||
    c.includes('\\') ||
    c.startsWith('~') ||
    c.startsWith('$HOME') ||
    c.startsWith('${HOME}') ||
    c.startsWith('file://')
  );
};

// Extract Google Drive ID/ref passed via URL query/hash (?drive=<id>, #drive=<id>, or ?file=gdrive:<id> / Drive URL)
const extractLaunchDriveRefFromUrl = (rawUrl: string): string | null => {
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const parsed = new URL(rawUrl, base);

    let driveTarget = parsed.searchParams.get('drive') || parsed.searchParams.get('gdrive');
    if (!driveTarget && parsed.hash) {
      const hashClean = parsed.hash.replace(/^#\/?/, '');
      if (hashClean.includes('=')) {
        const hashParams = new URLSearchParams(hashClean);
        driveTarget = hashParams.get('drive') || hashParams.get('gdrive');
      }
    }
    if (driveTarget && driveTarget.trim()) {
      return driveTarget.trim();
    }

    // Also detect explicit Drive refs passed in ?file= / ?open= / ?path= / ?e=
    const genericTarget =
      parsed.searchParams.get('file') ||
      parsed.searchParams.get('path') ||
      parsed.searchParams.get('open') ||
      parsed.searchParams.get('e');
    if (genericTarget && genericTarget.trim() && isDriveReferenceLike(genericTarget.trim())) {
      return genericTarget.trim();
    }
    return null;
  } catch {
    return null;
  }
};

// Extract file path passed via URL query/hash (?file=, ?path=, ?open=, ?e= or #file=...)
const extractLaunchFilePathFromUrl = (rawUrl: string): string | null => {
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const parsed = new URL(rawUrl, base);
    let target =
      parsed.searchParams.get('file') ||
      parsed.searchParams.get('path') ||
      parsed.searchParams.get('open') ||
      parsed.searchParams.get('e');

    if (!target && parsed.hash) {
      const hashClean = parsed.hash.replace(/^#\/?/, '');
      if (hashClean.includes('=')) {
        const hashParams = new URLSearchParams(hashClean);
        target =
          hashParams.get('file') ||
          hashParams.get('path') ||
          hashParams.get('open') ||
          hashParams.get('e');
      }
    }

    if (!target || !target.trim()) return null;
    let cleaned = target.trim();
    if (isDriveReferenceLike(cleaned)) return null;
    if (cleaned.startsWith('file://')) {
      try {
        cleaned = decodeURIComponent(cleaned.replace(/^file:\/\//i, ''));
      } catch {
        cleaned = cleaned.replace(/^file:\/\//i, '');
      }
    }
    return cleaned || null;
  } catch {
    return null;
  }
};

const extractSudoTargetFromUrl = (rawUrl: string): string | null => {
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const parsed = new URL(rawUrl, base);
    const target = parsed.searchParams.get('sudoTarget');
    if (target && target.trim()) return target.trim();
    if (parsed.hash) {
      const hashClean = parsed.hash.replace(/^#\/?/, '');
      if (hashClean.includes('=')) {
        const hp = new URLSearchParams(hashClean);
        const hTarget = hp.get('sudoTarget');
        if (hTarget && hTarget.trim()) return hTarget.trim();
      }
    }
    return null;
  } catch {
    return null;
  }
};

export default function App() {
  // Config States (determined by .lvarc and device type)
  const [showLineNumbers, setShowLineNumbers] = useState<boolean>(true);
  const [wordWrap, setWordWrap] = useState<boolean>(true);
  const [editorFontSize, setEditorFontSize] = useState<number>(() => {
    return checkIsMobile() ? 20 : 16;
  });
  const [syntaxHighlightOn, setSyntaxHighlightOn] = useState<boolean>(true);

  // Markdown & Import Modals States
  const [showMdPreview, setShowMdPreview] = useState<boolean>(false);
  const [isUrlImportModalOpen, setIsUrlImportModalOpen] = useState<boolean>(false);
  const [isPosixModalOpen, setIsPosixModalOpen] = useState<boolean>(false);
  const [initialPosixModalPath, setInitialPosixModalPath] = useState<string>('');
  const [initialPosixModalAction, setInitialPosixModalAction] = useState<PosixActionType>('open');
  const [activePosixPath, setActivePosixPath] = useState<string | null>(null);
  const [activeSudoTarget, setActiveSudoTarget] = useState<string | null>(null);
  const activeSudoStagingRef = useRef<string | null>(null);
  const lastSavedSnapshotRef = useRef<{ filename: string; content: string } | null>(null);
  const [pendingPosixBar, setPendingPosixBar] = useState<{
    path: string;
    action: PosixActionType;
    kind: 'reauth' | 'mount' | 'universal_mount' | 'stale_snapshot';
    mountId?: string;
    mountName?: string;
  } | null>(null);
  const [pendingDriveBar, setPendingDriveBar] = useState<{
    kind: 'open' | 'save';
    fileId: string;
    rawRef: string;
    reason: 'auth_required' | 'expired';
    isConnecting?: boolean;
    savePayload?: {
      filename: string;
      content: string;
      fileId: string | null;
      parentFolderId: string | null;
      mimeType?: string | null;
      force: boolean;
      closeAfterSave: boolean;
    };
  } | null>(null);
  const [driveConflict, setDriveConflict] = useState<ActiveDriveConflictState | null>(null);
  const [isResolvingDriveConflict, setIsResolvingDriveConflict] = useState<boolean>(false);
  const [activeDriveReadOnly, setActiveDriveReadOnly] = useState<boolean>(false);
  const [driveSessionRemainingMin, setDriveSessionRemainingMin] = useState<number | null>(null);

  // Virtual File System State
  const [fileHistory, setFileHistory] = useState<string[]>([]);
  const [virtualFiles, setVirtualFiles] = useState<FileData[]>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('livia_virtual_files');
      if (saved) {
        try { return JSON.parse(saved); } catch (e) {}
      }
    }
    const initialLang: 'it' | 'en' = (() => {
      if (typeof window !== 'undefined') {
        const saved = localStorage.getItem('livia_lang');
        if (saved === 'it' || saved === 'en') return saved;
      }
      return 'en';
    })();

    const initial = Object.values(getTemplates(initialLang));
    initial.push(getLvarcTemplate(initialLang, checkIsMobile()));
    return initial;
  });



  const [isAiProfilesModalOpen, setIsAiProfilesModalOpen] = useState(false);
  const [aiProfiles, setAiProfiles] = useState<AiProfile[]>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('livia_ai_profiles');
      if (saved) {
        try { return JSON.parse(saved); } catch (e) {}
      }
    }
    return [];
  });
  const [activeAiProfileId, setActiveAiProfileId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('livia_ai_profiles', JSON.stringify(aiProfiles));
    }
  }, [aiProfiles]);

  const isOnline = useOnlineStatus();
  const { isOfflineReady, needRefresh: needPwaRefresh, applyUpdate: applyPwaUpdate } = useOfflineCacheStatus();
  const prevOnlineRef = useRef<boolean>(isOnline);

  const handleAiCommand = async (action: 'prompt' | 'translate' | 'latin', arg: string, textToProcess: string, isSelection: boolean, onInsert: (newText: string, isUpdate?: boolean) => void) => {
    if (!isOnline) {
      showToast(
        lang === 'it'
          ? 'Modalità offline: Gemini AI richiede una connessione internet.'
          : 'Offline mode: Gemini AI requires an internet connection.',
        'error'
      );
      return;
    }
    try {
      const userApiKey = typeof window !== 'undefined' ? localStorage.getItem('livia_custom_gemini_key') || undefined : undefined;
      let systemInstruction: string | undefined = undefined;
      
      if (activeAiProfileId) {
        const profile = aiProfiles.find(p => p.id === activeAiProfileId);
        if (profile) systemInstruction = profile.instruction;
      }
      
      const payload: any = { action, text: textToProcess, userApiKey, systemInstruction };
      const rawStoredTier = typeof window !== 'undefined' ? localStorage.getItem('livia_gemini_model') : DEFAULT_GEMINI_MODEL_ID;
      const storedTier = normalizeAiModelTier(rawStoredTier);
      if (typeof window !== 'undefined' && rawStoredTier !== storedTier) {
        localStorage.setItem('livia_gemini_model', storedTier);
      }
      payload.modelTier = storedTier;
      if (action === 'translate') payload.targetLanguage = arg;
      if (action === 'prompt') { 
        payload.prompt = arg; 
      }
      if (action === 'latin') payload.theme = arg;
      
      showToast(lang === 'it' ? 'Elaborazione IA in corso...' : 'AI processing...', 'info');
      
      // Insert placeholder
      const placeholder = lang === 'it' ? '⏳ Elaborazione in corso...' : '⏳ Processing...';
      onInsert(placeholder, false);
      let replaced = false;

      try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 60000); // 60s timeout
          
          const data = await generateGeminiContent(payload, lang);
          clearTimeout(timeoutId);
          
          onInsert(data.result || (lang === 'it' ? '⚠️ Nessun risultato.' : '⚠️ No result.'), true);
          replaced = true;
          showToast(lang === 'it' ? 'Fatto!' : 'Done!', 'success');
      } catch (innerE: any) {
          console.error("Fetch Error:", innerE);
          if (!replaced) {
             onInsert("❌ Errore di connessione o timeout: " + innerE.message, true);
          }
          throw innerE;
      }
    } catch (e: any) {
      showToast(e.message || 'Errore AI', 'error');
    }
  };
  const initialUrlLaunchDriveRef = useRef<string | null>(
    typeof window !== 'undefined' ? extractLaunchDriveRefFromUrl(window.location.href) : null
  );
  const initialUrlLaunchPathRef = useRef<string | null>(
    typeof window !== 'undefined' ? extractLaunchFilePathFromUrl(window.location.href) : null
  );
  const isInitialUrlLaunchPendingRef = useRef<boolean>(
    Boolean(initialUrlLaunchPathRef.current || initialUrlLaunchDriveRef.current)
  );

  const [content, setContent] = useState<string>(() => {
    if (initialUrlLaunchPathRef.current || initialUrlLaunchDriveRef.current) {
      return '';
    }
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('livia_editor_content');
      if (saved !== null) return saved;
    }
    const initialLang: 'it' | 'en' = (() => {
      if (typeof window !== 'undefined') {
        const saved = localStorage.getItem('livia_lang');
        if (saved === 'it' || saved === 'en') return saved;
      }
      return 'en';
    })();
    return getTemplates(initialLang)['txt'].content;
  });
  const [filename, setFilename] = useState<string>(() => {
    if (initialUrlLaunchDriveRef.current) {
      return 'Google Drive...';
    }
    if (initialUrlLaunchPathRef.current) {
      const base = initialUrlLaunchPathRef.current.split('/').filter(Boolean).pop();
      if (base) return base;
    }
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('livia_editor_filename');
      if (saved) return saved;
    }
    const initialLang: 'it' | 'en' = (() => {
      if (typeof window !== 'undefined') {
        const saved = localStorage.getItem('livia_lang');
        if (saved === 'it' || saved === 'en') return saved;
      }
      return 'en';
    })();
    return getTemplates(initialLang)['txt'].name;
  });
  const [fileSessionId, setFileSessionId] = useState<number>(0);
  const [format, setFormat] = useState<FileFormat>(() => detectFileFormatFromName(filename));
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>('dark');
  const [activeMode, setActiveMode] = useState<VimMode>('normal');
  const [lang, setLangState] = useState<'it' | 'en'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('livia_lang');
      if (saved === 'it' || saved === 'en') return saved;
    }
    return 'en';
  });

  const setLang = (newLang: 'it' | 'en') => {
    setLangState(newLang);
    if (typeof window !== 'undefined') {
      localStorage.setItem('livia_lang', newLang);
    }
    // Automatically update default help templates, example.txt & .lvarc to match selected language
    const helpFile = getHelpTemplate(newLang);
    const colorsFile = getHelpColorsTemplate(newLang);
    const figuresFile = getHelpFiguresTemplate(newLang);
    const tablesFile = getHelpTablesTemplate(newLang);
    const lvarcFile = getLvarcTemplate(newLang, checkIsMobile());
    const txtFile = getTemplates(newLang)['txt'];

    setVirtualFiles(prev => prev.map(f => {
      if (f.name === 'help.md' || f.name === 'help.txt') return helpFile;
      if (f.name === 'help_colors.md') return colorsFile;
      if (f.name === 'help_figures.md') return figuresFile;
      if (f.name === 'help_tables.md') return tablesFile;
      if (f.name === 'help_ai.md') return getHelpAiTemplate(newLang);
      if (f.name === '.lvarc') return lvarcFile;
      if (f.name === 'example.txt') {
        const oldTxtIt = getTemplates('it')['txt'].content;
        const oldTxtEn = getTemplates('en')['txt'].content;
        if (f.content === oldTxtIt || f.content === oldTxtEn) {
          return txtFile;
        }
      }
      return f;
    }));

    if (filename === 'help.md' || filename === 'help.txt') {
      setFilename('help.md');
      setFormat('md');
      setContent(helpFile.content);
    }
    if (filename === 'help_colors.md') setContent(colorsFile.content);
    if (filename === 'help_figures.md') setContent(figuresFile.content);
    if (filename === 'help_tables.md') setContent(tablesFile.content);
    if (filename === 'help_ai.md') setContent(getHelpAiTemplate(newLang).content);
    if (filename === '.lvarc') setContent(lvarcFile.content);
    if (filename === 'example.txt') {
      const oldTxtIt = getTemplates('it')['txt'].content;
      const oldTxtEn = getTemplates('en')['txt'].content;
      if (content === oldTxtIt || content === oldTxtEn) {
        setContent(txtFile.content);
      }
    }
    setFileSessionId(prev => prev + 1);
  };

  // Self-heal templates & migrate legacy help.txt -> help.md (Markdown for Outline navigation)
  useEffect(() => {
    setVirtualFiles(prev => {
      const templates = getTemplates(lang);
      const helpFile = getHelpTemplate(lang);
      const exampleIt = getTemplates('it')['txt'].content;
      const exampleEn = getTemplates('en')['txt'].content;
      let changed = false;
      let hasHelpMd = prev.some(f => f.name === 'help.md');
      const healed: FileData[] = [];
      for (const f of prev) {
        if (f.name === 'help.txt') {
          changed = true;
          if (!hasHelpMd) {
            healed.push(helpFile);
            hasHelpMd = true;
          }
          continue;
        }
        if (f.name === 'help.md') {
          if (f.content !== helpFile.content || f.format !== 'md') {
            changed = true;
            healed.push(helpFile);
            continue;
          }
          healed.push(f);
          continue;
        }
        let replaced = false;
        for (const [, tmpl] of Object.entries(templates)) {
          if (f.name === tmpl.name && f.name !== 'example.txt' && f.name !== 'esempio.txt') {
            if (f.content === exampleIt || f.content === exampleEn) {
              changed = true;
              healed.push({ ...f, content: tmpl.content, format: tmpl.format });
              replaced = true;
              break;
            }
          }
        }
        if (!replaced) healed.push(f);
      }
      return changed ? healed : prev;
    });
  }, [lang]);

  // Migrate active help.txt -> help.md or heal corrupted help.md
  useEffect(() => {
    if (filename === 'help.txt') {
      const helpFile = getHelpTemplate(lang);
      setFilename('help.md');
      setFormat('md');
      setContent(helpFile.content);
      setFileSessionId(prev => prev + 1);
      return;
    }
    if (filename !== 'help.md') return;
    const exampleIt = getTemplates('it')['txt'].content;
    const exampleEn = getTemplates('en')['txt'].content;
    if (content === exampleIt || content === exampleEn) {
      setContent(getHelpTemplate(lang).content);
      setFormat('md');
      setFileSessionId(prev => prev + 1);
    }
  }, [filename, content, lang]);

  // Snapshot the cleanly loaded buffer content on every file switch so :q accurately detects unsaved edits
  useEffect(() => {
    if (isRestoringMobileTabRef.current) {
      isRestoringMobileTabRef.current = false;
      return;
    }
    lastSavedSnapshotRef.current = { filename, content };
  }, [fileSessionId]);

  // Debounced localStorage persistence (never blocks keystrokes on 66 KB+ documents)
  useEffect(() => {
    if (typeof window === 'undefined' || isInitialUrlLaunchPendingRef.current) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem('livia_editor_content', content);
        localStorage.setItem('livia_editor_filename', filename);
      } catch {}
    }, 650);
    return () => clearTimeout(timer);
  }, [content, filename]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem('livia_virtual_files', JSON.stringify(virtualFiles));
      } catch {}
    }, 850);
    return () => clearTimeout(timer);
  }, [virtualFiles]);

  // Self-heal stale/deprecated AI model settings in localStorage and pre-warm POSIX IndexedDB handles
  useEffect(() => {
    if (typeof window !== 'undefined') {
      warmUpPosixHandlesCache().catch(() => {});
      if (isLocalBridgeEnabled()) {
        pingLocalBridge(800)
          .then((res) => {
            if (res.ok && res.homeDir) {
              setDetectedHomePrefix(res.homeDir);
            }
          })
          .catch(() => {});
      }
      const savedModel = localStorage.getItem('livia_gemini_model');
      const normalizedModel = normalizeAiModelTier(savedModel);
      if (savedModel !== normalizedModel) {
        localStorage.setItem('livia_gemini_model', normalizedModel);
      }
      const savedDef = localStorage.getItem('livia_default_model');
      if (savedDef) {
        const normalizedDef = normalizeAiModelTier(savedDef);
        if (savedDef !== normalizedDef) {
          localStorage.setItem('livia_default_model', normalizedDef);
        }
      }
    }
  }, []);

  const [activeAiModel, setActiveAiModel] = useState<AiModelTier>(() => {
    if (typeof window !== 'undefined') {
      return normalizeAiModelTier(localStorage.getItem('livia_gemini_model'));
    }
    return DEFAULT_GEMINI_MODEL_ID;
  });
  const [availableAiModels, setAvailableAiModels] = useState<GeminiModelOption[]>(() =>
    getAvailableGeminiModels(
      typeof window !== 'undefined' ? localStorage.getItem('livia_gemini_model') || undefined : undefined
    )
  );
  const [isSyncingTopModels, setIsSyncingTopModels] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onModelChanged = (e: Event) => {
      const customEvent = e as CustomEvent<{ model?: string }>;
      const m = normalizeAiModelTier(customEvent.detail?.model || localStorage.getItem('livia_gemini_model'));
      setActiveAiModel(m);
      setAvailableAiModels(getAvailableGeminiModels(m));
    };
    const onModelsUpdated = () => {
      const current = normalizeAiModelTier(localStorage.getItem('livia_gemini_model'));
      setAvailableAiModels(getAvailableGeminiModels(current));
    };
    window.addEventListener('livia-model-changed', onModelChanged);
    window.addEventListener('livia-models-updated', onModelsUpdated);
    return () => {
      window.removeEventListener('livia-model-changed', onModelChanged);
      window.removeEventListener('livia-models-updated', onModelsUpdated);
    };
  }, []);

  const handleSelectAiModel = (m: AiModelTier) => {
    const normalized = setActiveGeminiModel(m, true);
    setActiveAiModel(normalized);
    setAvailableAiModels(getAvailableGeminiModels(normalized));
    const display = getAiModelDisplayName(normalized);
    showToast(
      lang === 'it' ? `Modello impostato: ${display}` : `Model set: ${display}`,
      'info'
    );
  };

  const handleQuickSyncAiModels = async () => {
    if (!isOnline) {
      showToast(
        lang === 'it'
          ? 'Modalità offline: aggiornamento modelli da API non disponibile.'
          : 'Offline mode: API model sync unavailable.',
        'error'
      );
      return;
    }
    setIsSyncingTopModels(true);
    try {
      const res = await fetchLiveGeminiModels(undefined, lang);
      if (res.ok) {
        setAvailableAiModels(res.models);
        showToast(
          lang === 'it'
            ? `Modelli Gemini aggiornati (${res.apiCount} rilevati via API).`
            : `Gemini models updated (${res.apiCount} discovered via API).`,
          'success'
        );
      } else {
        showToast(
          res.error || (lang === 'it' ? 'Impossibile aggiornare i modelli.' : 'Failed to refresh models.'),
          'error'
        );
      }
    } finally {
      setIsSyncingTopModels(false);
    }
  };

  const [includePdfHeader, setIncludePdfHeader] = useState<boolean>(true);
  
  // Header collapse state (persisted in localStorage for focus/zen editor mode)
  const [isHeaderCollapsed, setIsHeaderCollapsedState] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('livia_header_collapsed') === 'true';
    }
    return false;
  });

  const setIsHeaderCollapsed = (val: boolean | ((prev: boolean) => boolean)) => {
    setIsHeaderCollapsedState(prev => {
      const next = typeof val === 'function' ? val(prev) : val;
      if (typeof window !== 'undefined') {
        localStorage.setItem('livia_header_collapsed', String(next));
      }
      return next;
    });
  };

  // Sidebar / panel toggles & multidirectional resizing
  const [showCheatsheet, setShowCheatsheet] = useState<boolean>(false);
  const [showAuxiliaryKeyboard, setShowAuxiliaryKeyboard] = useState<boolean>(false);
  const [isSidebarWide, setIsSidebarWide] = useState<boolean>(false);
  const [sidebarTab, setSidebarTab] = useState<'files' | 'outline' | 'drive' | 'guide'>('files');
  const [openGuideSection, setOpenGuideSection] = useState<string>("presentation");
  const [copiedOpenUrl, setCopiedOpenUrl] = useState<boolean>(false);
  
  // Dimensions state for panels
  const [sidebarWidth, setSidebarWidth] = useState<number>(340);
  const [sidebarHeight, setSidebarHeight] = useState<number>(450);
  const [keyboardHeight, setKeyboardHeight] = useState<number>(140);

  // Resize Dragging states
  const [isResizingSidebarWidth, setIsResizingSidebarWidth] = useState<boolean>(false);
  const [isResizingSidebarHeight, setIsResizingSidebarHeight] = useState<boolean>(false);
  const [isResizingKeyboardHeight, setIsResizingKeyboardHeight] = useState<boolean>(false);

  // Drag start position trackers
  const [dragStartY, setDragStartY] = useState<number>(0);
  const [dragStartHeight, setDragStartHeight] = useState<number>(450);
  const [dragStartX, setDragStartX] = useState<number>(0);
  const [dragStartWidth, setDragStartWidth] = useState<number>(340);


  useEffect(() => {
    const handleMove = (e: MouseEvent | TouchEvent) => {
      const clientX = 'touches' in e ? (e.touches[0] ? e.touches[0].clientX : 0) : e.clientX;
      const clientY = 'touches' in e ? (e.touches[0] ? e.touches[0].clientY : 0) : e.clientY;

      if (isResizingSidebarWidth) {
        const deltaX = dragStartX - clientX;
        const newWidth = Math.min(Math.max(220, dragStartWidth + deltaX), window.innerWidth - 200);
        setSidebarWidth(newWidth);
      }
      if (isResizingSidebarHeight) {
        const deltaY = dragStartY - clientY;
        const newHeight = Math.min(Math.max(160, dragStartHeight + deltaY), window.innerHeight - 100);
        setSidebarHeight(newHeight);
      }
      if (isResizingKeyboardHeight) {
        const deltaY = dragStartY - clientY;
        const newHeight = Math.min(Math.max(80, dragStartHeight + deltaY), 450);
        setKeyboardHeight(newHeight);
      }
    };

    const handleEnd = () => {
      setIsResizingSidebarWidth(false);
      setIsResizingSidebarHeight(false);
      setIsResizingKeyboardHeight(false);
    };

    if (isResizingSidebarWidth || isResizingSidebarHeight || isResizingKeyboardHeight) {
      window.addEventListener('mousemove', handleMove);
      window.addEventListener('mouseup', handleEnd);
      window.addEventListener('touchmove', handleMove);
      window.addEventListener('touchend', handleEnd);
    }

    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleEnd);
      window.removeEventListener('touchmove', handleMove);
      window.removeEventListener('touchend', handleEnd);
    };
  }, [isResizingSidebarWidth, isResizingSidebarHeight, isResizingKeyboardHeight, dragStartY, dragStartHeight, dragStartX, dragStartWidth]);

  // Google Drive Integration States
  const [driveUser, setDriveUser] = useState<any>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveFile[]>([]);
  const [activeDriveFileId, setActiveDriveFileId] = useState<string | null>(null);

  useEffect(() => {
    const info = getActivePosixInfoForFilename(filename);
    setActivePosixPath(info ? info.posixPath : null);
    const driveInfo = getActiveDriveInfoForFilename(filename);
    setActiveDriveFileId(driveInfo ? driveInfo.fileId : null);
  }, [filename]);

  const [isLoadingDrive, setIsLoadingDrive] = useState<boolean>(false);
  const [driveSearch, setDriveSearch] = useState<string>('');
  const [currentDriveFolderId, setCurrentDriveFolderId] = useState<string>('root');
  const [driveFolderHistory, setDriveFolderHistory] = useState<{ id: string; name: string }[]>([]);
  const [currentDriveFolderName, setCurrentDriveFolderName] = useState<string>('Il mio Drive');
  const [newDriveFolderName, setNewDriveFolderName] = useState<string>('');
  const [driveQuickRefInput, setDriveQuickRefInput] = useState<string>('');
  const [isDriveFullScreen, setIsDriveFullScreen] = useState<boolean>(false);
  const [drivePickerFilter, setDrivePickerFilter] = useState<'all' | 'docs'>('all');
  const [pendingFileAction, setPendingFileAction] = useState<{
    source: 'local' | 'drive';
    name: string;
    localContent?: string;
    localFormat?: any;
    driveFile?: any;
  } | null>(null);
  
  // Custom Toast state
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);

  // Google Docs Modal State
  const [isGoogleDocsModalOpen, setIsGoogleDocsModalOpen] = useState<boolean>(false);

  // Google Drive API Icons Modal State
  const [isDriveIconsModalOpen, setIsDriveIconsModalOpen] = useState<boolean>(false);

  // Privacy Policy Modal State
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState<boolean>(false);

  // Support & Help Center Modal State
  const [isSupportModalOpen, setIsSupportModalOpen] = useState<boolean>(false);

  // Terms of Service Modal State
  const [isTermsModalOpen, setIsTermsModalOpen] = useState<boolean>(false);

  // Info Modal State ('i' button)
  const [isInfoModalOpen, setIsInfoModalOpen] = useState<boolean>(false);

  // Settings Modal State
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState<boolean>(false);

  // Auto-open Privacy, Support or Terms Modals if requested via URL
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.has('privacy') || window.location.pathname === '/privacy') {
        setIsPrivacyModalOpen(true);
      }
      if (params.has('support') || params.has('help') || window.location.pathname === '/support' || window.location.pathname === '/help') {
        setIsSupportModalOpen(true);
      }
      if (params.has('terms') || window.location.pathname === '/terms') {
        setIsTermsModalOpen(true);
      }
    }
  }, []);

  // File Manager State & Handler
  const [newFileName, setNewFileName] = useState<string>('');
  const [fileSearch, setFileSearch] = useState<string>('');

  const handleZipUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploadedFiles = e.target.files;
    if (!uploadedFiles) return;

    for (let i = 0; i < uploadedFiles.length; i++) {
      const file = uploadedFiles[i];
      if (file.name.endsWith('.zip')) {
        showToast(`Decompressione archivio ${file.name}...`, 'info');
        try {
          const zip = new JSZip();
          const contents = await zip.loadAsync(file);
          let count = 0;
          const extractedList: FileData[] = [];
          
          for (const [relativePath, zipEntry] of Object.entries(contents.files)) {
            if (!zipEntry.dir) {
              const text = await zipEntry.async('string');
              const ext = relativePath.split('.').pop() || 'txt';
              const formatMap: Record<string, FileFormat> = {
                txt: 'txt', md: 'md', docx: 'docx', json: 'json', xml: 'xml', py: 'py', kt: 'kt', js: 'js', ts: 'ts', sh: 'bash', bash: 'bash', tex: 'tex', java: 'java', c: 'c', cpp: 'cpp', ly: 'ly', lilypond: 'ly', html: 'html', htm: 'html', css: 'css', sql: 'sql', rs: 'rs', go: 'go'
              };
              extractedList.push({
                name: relativePath,
                format: formatMap[ext] || 'txt',
                content: text
              });
              count++;
            }
          }

          if (extractedList.length > 0) {
            setVirtualFiles(prev => {
              const filteredPrev = prev.filter(p => !extractedList.some(e => e.name === p.name));
              return [...filteredPrev, ...extractedList];
            });
            const first = extractedList[0];
            setContent(first.content);
            setFilename(first.name);
            setFormat(first.format);
            showToast(`Estratti ${count} file dall'archivio ZIP.`, 'success');
          }
        } catch (err) {
          showToast('Errore durante la lettura dell\'archivio ZIP.', 'error');
        }
      } else {
        const reader = new FileReader();
        reader.onload = (event) => {
          const text = event.target?.result as string || '';
          const ext = file.name.split('.').pop() || 'txt';
          const formatMap: Record<string, FileFormat> = {
            txt: 'txt', md: 'md', docx: 'docx', json: 'json', xml: 'xml', py: 'py', kt: 'kt', js: 'js', ts: 'ts', sh: 'bash', bash: 'bash', tex: 'tex', java: 'java', c: 'c', cpp: 'cpp', ly: 'ly', lilypond: 'ly', html: 'html', htm: 'html', css: 'css', sql: 'sql', rs: 'rs', go: 'go'
          };
          const newFile: FileData = {
            name: file.name,
            format: formatMap[ext] || 'txt',
            content: text
          };
          setVirtualFiles(prev => {
            const filtered = prev.filter(p => p.name !== file.name);
            return [...filtered, newFile];
          });
          setContent(newFile.content);
          setFilename(newFile.name);
          setFormat(newFile.format);
          showToast(`File "${file.name}" importato con successo.`, 'success');
        };
        reader.readAsText(file);
      }
    }
  };

  // Show customized transient toasts
  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 3500);
  };

  // =========================================================================
  // EXPLICIT PLATFORM SEPARATION: Desktop (Single-Window) vs Mobile (Multi-Tab)
  // =========================================================================
  const [platformMode, setPlatformMode] = useState<PlatformMode>(() => detectPlatformMode());
  const isMobilePlatform = platformMode === 'mobile';
  const isMobilePlatformRef = useRef<boolean>(isMobilePlatform);
  isMobilePlatformRef.current = isMobilePlatform;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePlatformResize = () => {
      setPlatformMode(detectPlatformMode());
    };
    window.addEventListener('resize', handlePlatformResize);
    window.addEventListener('orientationchange', handlePlatformResize);
    return () => {
      window.removeEventListener('resize', handlePlatformResize);
      window.removeEventListener('orientationchange', handlePlatformResize);
    };
  }, []);

  // Sidebar container ref & focus tracking (prevents mobile keyboard from closing workspace search)
  const sidebarContainerRef = useRef<HTMLDivElement | null>(null);
  const [isSidebarInputFocused, setIsSidebarInputFocused] = useState<boolean>(false);

  // Live refs for synchronous Vim command & Mobile Tab callbacks (zero stale closures)
  const filenameRef = useRef<string>(filename);
  const contentRef = useRef<string>(content);
  const formatRef = useRef<FileFormat>(format);
  const activeDriveFileIdRef = useRef<string | null>(activeDriveFileId);
  const activePosixPathRef = useRef<string | null>(activePosixPath);
  filenameRef.current = filename;
  contentRef.current = content;
  formatRef.current = format;
  activeDriveFileIdRef.current = activeDriveFileId;
  activePosixPathRef.current = activePosixPath;

  const isRestoringMobileTabRef = useRef<boolean>(false);
  const initialMobileTabRef = useRef<MobileOpenTab | null>(null);
  if (!initialMobileTabRef.current) {
    initialMobileTabRef.current = createMobileTab({
      filename,
      format,
      content,
      savedContent: content,
      driveFileId: activeDriveFileId,
      posixPath: activePosixPath,
    });
  }

  const [mobileTabs, setMobileTabs] = useState<MobileOpenTab[]>(() =>
    initialMobileTabRef.current ? [initialMobileTabRef.current] : []
  );
  const [activeMobileTabId, setActiveMobileTabId] = useState<string | null>(
    () => initialMobileTabRef.current?.id || null
  );
  const mobileTabsRef = useRef<MobileOpenTab[]>(mobileTabs);
  const activeMobileTabIdRef = useRef<string | null>(activeMobileTabId);
  mobileTabsRef.current = mobileTabs;
  activeMobileTabIdRef.current = activeMobileTabId;

  // Keep active mobile tab's live draft synchronized as the user edits, renames, or switches format
  useEffect(() => {
    if (!isMobilePlatform) return;
    setMobileTabs((prev) => {
      const currentId = activeMobileTabIdRef.current;
      if (prev.length === 0 && filename.trim() !== '') {
        const bootTab = createMobileTab({
          filename,
          format,
          content,
          savedContent: lastSavedSnapshotRef.current?.filename === filename
            ? lastSavedSnapshotRef.current.content
            : content,
          driveFileId: activeDriveFileId,
          posixPath: activePosixPath,
        });
        activeMobileTabIdRef.current = bootTab.id;
        setActiveMobileTabId(bootTab.id);
        mobileTabsRef.current = [bootTab];
        return [bootTab];
      }
      const next = syncActiveTabDraft(prev, currentId, {
        filename,
        format,
        content,
        driveFileId: activeDriveFileId,
        posixPath: activePosixPath,
      });
      mobileTabsRef.current = next;
      return next;
    });
  }, [isMobilePlatform, content, filename, format, activeDriveFileId, activePosixPath]);

  // Safety sync when a buffer loads outside openBuffer (e.g. URL ?file= launch or legacy migration)
  useEffect(() => {
    if (!isMobilePlatformRef.current) return;
    if (isRestoringMobileTabRef.current) return;
    if (!filename.trim()) return;
    const currentTabs = mobileTabsRef.current;
    const activeTab = currentTabs.find((t) => t.id === activeMobileTabIdRef.current);
    const sameActive =
      activeTab &&
      activeTab.filename.toLowerCase() === filename.toLowerCase() &&
      activeTab.driveFileId === activeDriveFileId &&
      activeTab.posixPath === activePosixPath;
    if (sameActive) return;

    const result = openOrActivateMobileTab(
      currentTabs,
      activeMobileTabIdRef.current,
      null,
      {
        filename,
        format,
        content,
        savedContent: content,
        driveFileId: activeDriveFileId,
        posixPath: activePosixPath,
      }
    );
    mobileTabsRef.current = result.tabs;
    activeMobileTabIdRef.current = result.activeTabId;
    setMobileTabs(result.tabs);
    setActiveMobileTabId(result.activeTabId);
  }, [fileSessionId]);

  const applyRestoredMobileTab = useCallback((target: MobileOpenTab) => {
    isRestoringMobileTabRef.current = true;
    lastSavedSnapshotRef.current = {
      filename: target.filename,
      content: target.savedContent,
    };
    setContent(target.content);
    setFilename(target.filename);
    setFormat(target.format);
    setActiveDriveFileId(target.driveFileId);
    setActivePosixPath(target.posixPath);
    setFileSessionId((prev) => prev + 1);
  }, []);

  /**
   * Unified file opener enforcing strict Desktop vs Mobile separation:
   * - Mobile: preserves live draft of current tab and opens/activates a tab in the multi-tab session.
   * - Desktop: replaces the single window buffer directly (no mobile tab stack).
   */
  const openBuffer = useCallback(
    (incoming: {
      filename: string;
      content: string;
      format: FileFormat;
      source?: MobileTabSource;
      driveFileId?: string | null;
      posixPath?: string | null;
      preserveDraftIfExists?: boolean;
    }) => {
      const cleanIncoming = sanitizeText(incoming.content);
      const nextDriveId = incoming.driveFileId !== undefined ? incoming.driveFileId : null;
      const nextPosixPath = incoming.posixPath !== undefined ? incoming.posixPath : null;

      if (isMobilePlatformRef.current) {
        const currentDraft: MobileTabDraft | null = filenameRef.current.trim()
          ? {
              filename: filenameRef.current,
              format: formatRef.current,
              content: contentRef.current,
              driveFileId: activeDriveFileIdRef.current,
              posixPath: activePosixPathRef.current,
            }
          : null;

        const res = openOrActivateMobileTab(
          mobileTabsRef.current,
          activeMobileTabIdRef.current,
          currentDraft,
          {
            filename: incoming.filename,
            format: incoming.format,
            content: cleanIncoming,
            savedContent: cleanIncoming,
            source: incoming.source,
            driveFileId: nextDriveId,
            posixPath: nextPosixPath,
            preserveDraftIfExists: incoming.preserveDraftIfExists,
          }
        );

        mobileTabsRef.current = res.tabs;
        activeMobileTabIdRef.current = res.activeTabId;
        setMobileTabs(res.tabs);
        setActiveMobileTabId(res.activeTabId);
        applyRestoredMobileTab(res.activeTab);
        return res.activeTab;
      }

      // Desktop single-window mode
      setContent(cleanIncoming);
      setFilename(incoming.filename);
      setFormat(incoming.format);
      setActiveDriveFileId(nextDriveId);
      setActivePosixPath(nextPosixPath);
      setFileSessionId((prev) => prev + 1);
      return null;
    },
    [applyRestoredMobileTab]
  );

  // Shared clean window-close sequence (used on Desktop :q and Mobile last-tab :q / :q all / :qa / :wqa)
  const closeLiviaWindow = useCallback(
    (options?: { afterWrite?: boolean }) => {
      const stagingToClose = activeSudoStagingRef.current;
      const closeDelayMs = stagingToClose && options?.afterWrite ? 420 : 40;

      window.setTimeout(() => {
        if (stagingToClose) {
          activeSudoStagingRef.current = null;
          setActiveSudoTarget(null);
          void notifySudoSessionClose(stagingToClose);
        }

        try {
          window.close();
        } catch {}

        // If browser security blocked window.close() (regular manually-opened browser tab),
        // fall back cleanly by clearing the buffer and reminding how to close.
        window.setTimeout(() => {
          if (!window.closed) {
            mobileTabsRef.current = [];
            activeMobileTabIdRef.current = null;
            setMobileTabs([]);
            setActiveMobileTabId(null);
            setFilename('');
            setContent('');
            setFormat('txt');
            setActivePosixPath(null);
            setActiveDriveFileId(null);
            setFileSessionId((prev) => prev + 1);
            showToast(
              isMobilePlatformRef.current
                ? lang === 'it'
                  ? 'Tutte le schede chiuse. Puoi chiudere la scheda del browser o aprire un nuovo file.'
                  : 'All tabs closed. You can close the browser tab or open a new file.'
                : lang === 'it'
                ? 'Buffer chiuso. In una scheda browser normale premi Ctrl+W o Alt+F4 per chiudere la finestra.'
                : 'Buffer closed. In a regular browser tab press Ctrl+W or Alt+F4 to close the window.',
              'info'
            );
          }
        }, 180);
      }, closeDelayMs);
    },
    [lang]
  );

  const handleSelectMobileTab = useCallback(
    (targetTabId: string) => {
      if (!isMobilePlatformRef.current) return;
      if (targetTabId === activeMobileTabIdRef.current) return;
      const currentDraft: MobileTabDraft | null = filenameRef.current.trim()
        ? {
            filename: filenameRef.current,
            format: formatRef.current,
            content: contentRef.current,
            driveFileId: activeDriveFileIdRef.current,
            posixPath: activePosixPathRef.current,
          }
        : null;

      const res = switchToMobileTab(
        mobileTabsRef.current,
        activeMobileTabIdRef.current,
        currentDraft,
        targetTabId
      );
      if (!res.targetTab) return;
      mobileTabsRef.current = res.tabs;
      activeMobileTabIdRef.current = res.activeTabId;
      setMobileTabs(res.tabs);
      setActiveMobileTabId(res.activeTabId);
      applyRestoredMobileTab(res.targetTab);
    },
    [applyRestoredMobileTab]
  );

  const handleNewMobileTab = useCallback(() => {
    const ext: FileFormat = formatRef.current || 'txt';
    const existingNames = new Set([
      ...virtualFiles.map((f) => f.name.toLowerCase()),
      ...mobileTabsRef.current.map((t) => t.filename.toLowerCase()),
    ]);
    const base = lang === 'it' ? 'documento' : 'document';
    let idx = 1;
    let candidate = `${base}_${idx}.${ext}`;
    while (existingNames.has(candidate.toLowerCase())) {
      idx += 1;
      candidate = `${base}_${idx}.${ext}`;
    }
    setVirtualFiles((prev) => [...prev, { name: candidate, format: ext, content: '' }]);
    openBuffer({
      filename: candidate,
      content: '',
      format: ext,
      source: 'workspace',
    });
    showToast(
      lang === 'it' ? `Nuova scheda "${candidate}" aperta.` : `Opened new tab "${candidate}".`,
      'info'
    );
  }, [lang, virtualFiles, openBuffer]);

  const handleCloseMobileTab = useCallback(
    (targetTabId: string, force = false): { closed: boolean; blockedDirty?: boolean } => {
      const currentDraft: MobileTabDraft | null = filenameRef.current.trim()
        ? {
            filename: filenameRef.current,
            format: formatRef.current,
            content: contentRef.current,
            driveFileId: activeDriveFileIdRef.current,
            posixPath: activePosixPathRef.current,
          }
        : null;

      const syncedTabs = syncActiveTabDraft(
        mobileTabsRef.current,
        activeMobileTabIdRef.current,
        currentDraft || {}
      );
      const target = syncedTabs.find((t) => t.id === targetTabId);
      if (!target) return { closed: false };

      if (!force && isMobileTabDirty(target)) {
        showToast(
          lang === 'it'
            ? `"${target.filename}" ha modifiche non salvate. Salva prima o conferma la chiusura.`
            : `"${target.filename}" has unsaved changes. Save first or force close.`,
          'error'
        );
        return { closed: false, blockedDirty: true };
      }

      const res = closeMobileTabById(
        syncedTabs,
        activeMobileTabIdRef.current,
        null,
        targetTabId
      );

      if (!res.nextActiveTab) {
        mobileTabsRef.current = [];
        activeMobileTabIdRef.current = null;
        setMobileTabs([]);
        setActiveMobileTabId(null);
        closeLiviaWindow({ afterWrite: false });
        return { closed: true };
      }

      const switchedActive = targetTabId === activeMobileTabIdRef.current;
      mobileTabsRef.current = res.tabs;
      activeMobileTabIdRef.current = res.nextActiveTab.id;
      setMobileTabs(res.tabs);
      setActiveMobileTabId(res.nextActiveTab.id);

      if (switchedActive) {
        applyRestoredMobileTab(res.nextActiveTab);
        showToast(
          lang === 'it'
            ? `Chiuso "${target.filename}" — tornato a "${res.nextActiveTab.filename}".`
            : `Closed "${target.filename}" — returned to "${res.nextActiveTab.filename}".`,
          'info'
        );
      } else {
        showToast(
          lang === 'it' ? `Scheda "${target.filename}" chiusa.` : `Closed tab "${target.filename}".`,
          'info'
        );
      }
      return { closed: true };
    },
    [lang, closeLiviaWindow, applyRestoredMobileTab]
  );

  // Save an arbitrary open tab (used by :wqa on Mobile)
  // Unified Google Drive auth wrapper: uses shared Chrome cache immediately (0 clicks),
  // attempts single-flight silent refresh if missing/expired, and transparently retries once on 401.
  const runWithDriveAuth = useCallback(
    async <T,>(
      operation: (token: string) => Promise<T>,
      options?: { tokenOverride?: string | null }
    ): Promise<T> => {
      let tok = options?.tokenOverride || getAccessToken() || driveToken;

      if (!tok) {
        const fresh = await ensureFreshDriveToken();
        if (fresh?.accessToken) {
          tok = fresh.accessToken;
          setDriveUser(fresh.user);
          setDriveToken(fresh.accessToken);
        }
      }

      if (!tok) {
        const err = new Error(
          lang === 'it'
            ? 'Sessione Google Drive richiesta o scaduta.'
            : 'Google Drive sign-in required or session expired.'
        );
        (err as any).code = 'NO_DRIVE_AUTH';
        throw err;
      }

      try {
        return await operation(tok);
      } catch (err: any) {
        if (err?.code === 'NO_DRIVE_AUTH') {
          invalidateStoredDriveToken(false, false);
          setDriveToken(null);
          const refreshed = await ensureFreshDriveToken({ forceRefresh: true });
          if (refreshed?.accessToken) {
            setDriveUser(refreshed.user);
            setDriveToken(refreshed.accessToken);
            return await operation(refreshed.accessToken);
          }
          setDriveUser(null);
          throw err;
        }
        throw err;
      }
    },
    [driveToken, lang]
  );

  const persistTabContent = useCallback(
    async (tab: MobileOpenTab) => {
      const val = sanitizeText(tab.content);
      setVirtualFiles((prev) => {
        const exists = prev.some((f) => f.name.toLowerCase() === tab.filename.toLowerCase());
        if (exists) {
          return prev.map((f) =>
            f.name.toLowerCase() === tab.filename.toLowerCase()
              ? { ...f, content: val, format: tab.format }
              : f
          );
        }
        return [...prev, { name: tab.filename, format: tab.format, content: val }];
      });

      if (tab.driveFileId) {
        const driveInfo =
          getActiveDriveInfoById(tab.driveFileId) || getActiveDriveInfoForFilename(tab.filename);
        await runWithDriveAuth((tok) =>
          saveToDrive(
            tok,
            tab.filename,
            val,
            tab.driveFileId,
            driveInfo?.parentFolderId || (currentDriveFolderId === 'root' ? null : currentDriveFolderId),
            driveInfo?.mimeType,
            { force: false, lang }
          )
        );
      }

      if (tab.posixPath) {
        try {
          await writePosixFile(tab.posixPath, val);
        } catch (err) {
          console.warn('Mobile :wqa POSIX write fallback to workspace:', err);
        }
      }
    },
    [runWithDriveAuth, currentDriveFolderId, lang]
  );

  // Global quit handler (:q all, :q all!, :qa, :qa!, :wqa, :wqa!) — cleanly separated Desktop vs Mobile
  const handleQuitAllBuffers = useCallback(
    async (
      force: boolean,
      options?: { saveAll?: boolean; liveContent?: string }
    ): Promise<{ success: boolean; message: string }> => {
      const liveText = options?.liveContent !== undefined ? options.liveContent : contentRef.current;

      // DESKTOP MODE: single-window quit (with optional save)
      if (!isMobilePlatformRef.current) {
        const savedSnap = lastSavedSnapshotRef.current;
        const currentSaved = virtualFiles.find(
          (f) => f.name.toLowerCase() === filenameRef.current.toLowerCase()
        );
        const isModified =
          savedSnap && savedSnap.filename.toLowerCase() === filenameRef.current.toLowerCase()
            ? sanitizeText(savedSnap.content) !== sanitizeText(liveText)
            : currentSaved
            ? sanitizeText(currentSaved.content) !== sanitizeText(liveText)
            : liveText.length > 0;

        if (options?.saveAll) {
          const cleanVal = sanitizeText(liveText);
          if (activeDriveFileIdRef.current) {
            try {
              const targetId = activeDriveFileIdRef.current;
              const driveInfo =
                getActiveDriveInfoById(targetId) ||
                getActiveDriveInfoForFilename(filenameRef.current);
              await runWithDriveAuth((tok) =>
                saveToDrive(
                  tok,
                  filenameRef.current,
                  cleanVal,
                  targetId,
                  driveInfo?.parentFolderId || (currentDriveFolderId === 'root' ? null : currentDriveFolderId),
                  driveInfo?.mimeType,
                  { force, lang }
                )
              );
            } catch (err: any) {
              if (err?.code === 'DRIVE_CONFLICT' && err?.conflict) {
                setDriveConflict({
                  ...(err.conflict as DriveConflictInfo),
                  localContent: cleanVal,
                  closeAfterSave: true,
                });
                return { success: false, message: err.message };
              }
              if (err?.code === 'DRIVE_READ_ONLY') {
                setActiveDriveReadOnly(true);
                showToast(err.message, 'error');
                return { success: false, message: err.message };
              }
              if (err?.code === 'NO_DRIVE_AUTH') {
                const targetId = activeDriveFileIdRef.current;
                const driveInfo =
                  getActiveDriveInfoById(targetId) || getActiveDriveInfoForFilename(filenameRef.current);
                setPendingDriveBar({
                  kind: 'save',
                  fileId: targetId,
                  rawRef: filenameRef.current,
                  reason: 'expired',
                  isConnecting: false,
                  savePayload: {
                    filename: filenameRef.current,
                    content: cleanVal,
                    fileId: targetId,
                    parentFolderId:
                      driveInfo?.parentFolderId || (currentDriveFolderId === 'root' ? null : currentDriveFolderId),
                    mimeType: driveInfo?.mimeType,
                    force,
                    closeAfterSave: true,
                  },
                });
                showToast(err.message, 'info');
                return { success: false, message: err.message };
              }
              if (err?.code === 'UNSUPPORTED_DRIVE_DOCX' || err?.code === 'UNSUPPORTED_GOOGLE_MIME') {
                showToast(err.message, 'error');
                return { success: false, message: err.message };
              }
            }
          }
          setVirtualFiles((prev) =>
            prev.map((f) =>
              f.name.toLowerCase() === filenameRef.current.toLowerCase() ? { ...f, content: cleanVal } : f
            )
          );
          if (activePosixPathRef.current) {
            try {
              await writePosixFile(activePosixPathRef.current, cleanVal);
            } catch {}
          }
          lastSavedSnapshotRef.current = { filename: filenameRef.current, content: cleanVal };
          closeLiviaWindow({ afterWrite: true });
          return {
            success: true,
            message: lang === 'it' ? 'Salvato — chiusura finestra...' : 'Saved — closing window...',
          };
        }

        if (!force && isModified) {
          return {
            success: false,
            message:
              lang === 'it'
                ? 'Errore: Modifiche non salvate (usa :qa! per scartare o :wqa per salvare e uscire)'
                : 'Error: No write since last change (use :qa! to discard or :wqa to save and quit)',
          };
        }

        closeLiviaWindow({ afterWrite: false });
        return {
          success: true,
          message: lang === 'it' ? 'Chiusura finestra...' : 'Closing window...',
        };
      }

      // MOBILE MODE: multi-tab global quit (:q all / :qa / :qa! / :wqa / :wqa!)
      const syncedTabs = syncActiveTabDraft(mobileTabsRef.current, activeMobileTabIdRef.current, {
        filename: filenameRef.current,
        format: formatRef.current,
        content: liveText,
        driveFileId: activeDriveFileIdRef.current,
        posixPath: activePosixPathRef.current,
      });
      mobileTabsRef.current = syncedTabs;
      setMobileTabs(syncedTabs);

      const dirtyTabs = getDirtyMobileTabs(syncedTabs);

      if (options?.saveAll) {
        for (const dirtyTab of dirtyTabs) {
          try {
            if (dirtyTab.driveFileId && force) {
              const driveInfo =
                getActiveDriveInfoById(dirtyTab.driveFileId) || getActiveDriveInfoForFilename(dirtyTab.filename);
              await runWithDriveAuth((tok) =>
                saveToDrive(
                  tok,
                  dirtyTab.filename,
                  sanitizeText(dirtyTab.content),
                  dirtyTab.driveFileId,
                  driveInfo?.parentFolderId || (currentDriveFolderId === 'root' ? null : currentDriveFolderId),
                  driveInfo?.mimeType,
                  { force: true, lang }
                )
              );
            } else {
              await persistTabContent(dirtyTab);
            }
          } catch (err: any) {
            if (err?.code === 'DRIVE_CONFLICT' && err?.conflict) {
              setDriveConflict({
                ...(err.conflict as DriveConflictInfo),
                localContent: sanitizeText(dirtyTab.content),
                closeAfterSave: true,
              });
              return { success: false, message: err.message };
            }
            if (err?.code === 'DRIVE_READ_ONLY' || err?.code === 'UNSUPPORTED_DRIVE_DOCX' || err?.code === 'NO_DRIVE_AUTH') {
              if (err?.code === 'DRIVE_READ_ONLY') setActiveDriveReadOnly(true);
              showToast(err.message, 'error');
              return { success: false, message: err.message };
            }
          }
        }
        const cleanTabs = syncedTabs.map((t) => ({ ...t, savedContent: t.content }));
        mobileTabsRef.current = cleanTabs;
        setMobileTabs(cleanTabs);
        lastSavedSnapshotRef.current = { filename: filenameRef.current, content: sanitizeText(liveText) };
        closeLiviaWindow({ afterWrite: true });
        return {
          success: true,
          message:
            lang === 'it'
              ? `Salvate ${dirtyTabs.length || syncedTabs.length} schede — chiusura LiViA...`
              : `Saved ${dirtyTabs.length || syncedTabs.length} tab(s) — closing LiViA...`,
        };
      }

      if (!force && dirtyTabs.length > 0) {
        const names = dirtyTabs
          .slice(0, 3)
          .map((t) => t.filename)
          .join(', ');
        const extra = dirtyTabs.length > 3 ? ` +${dirtyTabs.length - 3}` : '';
        return {
          success: false,
          message:
            lang === 'it'
              ? `Modifiche non salvate in ${dirtyTabs.length} scheda/e (${names}${extra}). Usa :q all! / :qa! per forzare o :wqa per salvare tutto.`
              : `Unsaved changes in ${dirtyTabs.length} tab(s) (${names}${extra}). Use :q all! / :qa! to discard or :wqa to save all.`,
        };
      }

      closeLiviaWindow({ afterWrite: false });
      return {
        success: true,
        message: lang === 'it' ? 'Chiusura di tutte le schede LiViA...' : 'Closing all LiViA tabs...',
      };
    },
    [lang, virtualFiles, driveToken, currentDriveFolderId, persistTabContent, closeLiviaWindow]
  );

  // Buffer switcher (:bn / :bnext and :bp / :bprev) — Mobile multi-tab cycling
  const handleCycleMobileBuffer = useCallback(
    (direction: 'next' | 'prev', liveContent?: string): { success: boolean; message: string } => {
      if (!isMobilePlatformRef.current) {
        return {
          success: false,
          message:
            lang === 'it'
              ? 'Su Desktop ogni file si apre in una finestra separata (:bn/:bp è attivo nella modalità multi-scheda Mobile).'
              : 'On Desktop each file opens in its own window (:bn/:bp is active in Mobile multi-tab mode).',
        };
      }

      const currentDraft: MobileTabDraft | null = filenameRef.current.trim()
        ? {
            filename: filenameRef.current,
            format: formatRef.current,
            content: liveContent !== undefined ? liveContent : contentRef.current,
            driveFileId: activeDriveFileIdRef.current,
            posixPath: activePosixPathRef.current,
          }
        : null;

      const res = cycleMobileTab(
        mobileTabsRef.current,
        activeMobileTabIdRef.current,
        currentDraft,
        direction
      );

      if (!res.targetTab || res.total <= 1) {
        return {
          success: true,
          message:
            lang === 'it'
              ? `Unica scheda aperta: "${filenameRef.current}"`
              : `Only open tab: "${filenameRef.current}"`,
        };
      }

      mobileTabsRef.current = res.tabs;
      activeMobileTabIdRef.current = res.targetTab.id;
      setMobileTabs(res.tabs);
      setActiveMobileTabId(res.targetTab.id);
      applyRestoredMobileTab(res.targetTab);

      return {
        success: true,
        message: `[${res.index}/${res.total}] ${res.targetTab.filename}`,
      };
    },
    [lang, applyRestoredMobileTab]
  );

  // Notify user cleanly when network transitions between online and offline
  useEffect(() => {
    if (prevOnlineRef.current === isOnline) return;
    prevOnlineRef.current = isOnline;
    if (!isOnline) {
      showToast(
        lang === 'it'
          ? 'Modalità offline attiva: editor, anteprime, export e POSIX Bridge restano operativi.'
          : 'Offline mode active: editor, previews, exports and POSIX Bridge remain available.',
        'info'
      );
    } else {
      showToast(
        lang === 'it'
          ? 'Connessione ripristinata: servizi cloud (Gemini AI, Drive, URL) riattivati.'
          : 'Connection restored: cloud services (Gemini AI, Drive, URL) re-enabled.',
        'success'
      );
    }
  }, [isOnline, lang]);

  // Setup configuration reloader for .lvarc (bi-directional synchronization)
  const reloadLvarc = (contentStr: string) => {
    const isMob = checkIsMobile();
    const config = parseLvarc(contentStr, isMob);
    setShowLineNumbers(config.showLineNumbers);
    setWordWrap(config.wordWrap);
    setEditorFontSize(config.fontSize);
    setSyntaxHighlightOn(config.syntaxHighlight);
    if (config.theme !== theme) {
      setTheme(config.theme);
    }
    if (config.lang && config.lang !== lang) {
      setLang(config.lang);
    }
    if (config.apiKey) {
      localStorage.setItem('livia_custom_gemini_key', config.apiKey);
    }
    if (config.model) {
      const normalized = setActiveGeminiModel(config.model, true);
      setActiveAiModel(normalized);
      setAvailableAiModels(getAvailableGeminiModels(normalized));
    }
  };

  // --- Google Drive Handlers ---

  const fetchDriveFiles = async (token?: string | null, folderId: string = 'root') => {
    setIsLoadingDrive(true);
    try {
      const files = await runWithDriveAuth((tok) => listDriveFiles(tok, folderId), { tokenOverride: token });
      setDriveFiles(files);
    } catch (err: any) {
      if (err?.code !== 'NO_DRIVE_AUTH') {
        console.error(err);
      }
    } finally {
      setIsLoadingDrive(false);
    }
  };

  // Track estimated remaining lifetime of the active Google Drive OAuth token
  useEffect(() => {
    const syncRemaining = () => {
      const meta = getDriveTokenMeta();
      setDriveSessionRemainingMin(meta ? meta.remainingMinutes : null);
    };
    syncRemaining();
    const timer = window.setInterval(syncRemaining, 30_000);
    return () => window.clearInterval(timer);
  }, [driveToken]);

  useEffect(() => {
    // Initialize Google Auth state listener
    const unsubscribe = initAuth(
      (user, token) => {
        setDriveUser(user);
        setDriveToken(token);
        fetchDriveFiles(token, 'root');
        if (typeof window !== 'undefined') {
          const wasOpen = sessionStorage.getItem('livia_was_drive_modal_open');
          if (wasOpen === 'true') {
            setIsDriveFullScreen(true);
          }
          const wasSidebarOpen = sessionStorage.getItem('livia_was_sidebar_open');
          if (wasSidebarOpen === 'true') {
            setShowCheatsheet(true);
          }
          const savedTab = sessionStorage.getItem('livia_sidebar_tab');
          if (savedTab) {
            setSidebarTab(savedTab as any);
          }
          
          sessionStorage.removeItem('livia_was_drive_modal_open');
          sessionStorage.removeItem('livia_was_sidebar_open');
          sessionStorage.removeItem('livia_sidebar_tab');
        }
      },
      () => {
        setDriveUser(null);
        setDriveToken(null);
      }
    );
    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, []);

  // Listen for Google Drive incoming 'state' (Open with...) parameter
  useEffect(() => {
    const handleUrlState = async () => {
      const urlParams = new URLSearchParams(window.location.search);
      const stateStr = urlParams.get('state');
      if (stateStr && driveToken) {
        try {
          const stateObj = JSON.parse(stateStr);
          if (stateObj.action === 'open' && Array.isArray(stateObj.ids) && stateObj.ids.length > 0) {
            const fileId = stateObj.ids[0];
            setIsLoadingDrive(true);
            const resolved = await resolveAndReadDriveReference(fileId, driveToken, { lang, allowRawId: true });
            openBuffer({
              filename: resolved.filename,
              content: resolved.content,
              format: resolved.format,
              source: 'drive',
              driveFileId: resolved.fileId,
              posixPath: null,
            });
            setActiveDriveReadOnly(resolved.canEdit === false);
            showToast(
              resolved.canEdit === false
                ? lang === 'it'
                  ? `Aperto "${resolved.filename}" da Google Drive in sola lettura (account senza permessi di modifica).`
                  : `Opened "${resolved.filename}" from Google Drive in read-only mode (account cannot edit).`
                : lang === 'it'
                ? `Aperto file da Google Drive: ${resolved.filename}`
                : `Opened file from Google Drive: ${resolved.filename}`,
              resolved.canEdit === false ? 'info' : 'success'
            );
          }
        } catch (err: any) {
          console.error('Errore nel parsing del parametro state:', err);
          if (err?.message) {
            showToast(err.message, 'error');
          }
        } finally {
          setIsLoadingDrive(false);
        }
      }
    };

    if (driveToken) {
      handleUrlState();
      // If a CLI/file-manager Drive open or deferred save was waiting for sign-in (or synced from another window), resume it now
      const savedPending = (() => {
        try {
          return sessionStorage.getItem('livia_pending_drive_launch');
        } catch {
          return null;
        }
      })();
      if (pendingDriveBar?.kind === 'save' && pendingDriveBar.savePayload && !pendingDriveBar.isConnecting) {
        const snap = pendingDriveBar.savePayload;
        setPendingDriveBar(null);
        void (async () => {
          try {
            const saved = await saveToDrive(
              driveToken,
              snap.filename,
              snap.content,
              snap.fileId,
              snap.parentFolderId,
              snap.mimeType,
              { force: snap.force, lang }
            );
            setActiveDriveFileId(saved.id);
            setActiveDriveReadOnly(saved.canEdit === false);
            lastSavedSnapshotRef.current = { filename: saved.name, content: snap.content };
            if (isMobilePlatformRef.current) {
              setMobileTabs((prev) => {
                const next = markMobileTabSaved(prev, activeMobileTabIdRef.current || saved.name, snap.content, {
                  driveFileId: saved.id,
                });
                mobileTabsRef.current = next;
                return next;
              });
            }
            showToast(
              lang === 'it'
                ? `File "${saved.name}" salvato su Google Drive!`
                : `File "${saved.name}" saved to Google Drive!`,
              'success'
            );
            if (snap.closeAfterSave) {
              closeLiviaWindow({ afterWrite: true });
            }
          } catch (err: any) {
            if (err?.code === 'DRIVE_CONFLICT' && err?.conflict) {
              setDriveConflict({
                ...(err.conflict as DriveConflictInfo),
                localContent: snap.content,
                closeAfterSave: snap.closeAfterSave,
              });
            } else {
              if (err?.code === 'DRIVE_READ_ONLY') setActiveDriveReadOnly(true);
              showToast(err?.message || (lang === 'it' ? 'Errore salvataggio Drive.' : 'Drive save error.'), 'error');
            }
          }
        })();
        return;
      }

      const resumeRef = (pendingDriveBar?.kind === 'open' ? pendingDriveBar.rawRef : null) || savedPending;
      if (resumeRef && !pendingDriveBar?.isConnecting) {
        try {
          sessionStorage.removeItem('livia_pending_drive_launch');
        } catch {}
        void launchHandlersRef.current.openUrlDrive(resumeRef, driveToken);
      }
    }
  }, [driveToken]);

  const handleDriveSignIn = async (): Promise<boolean> => {
    if (!isOnline) {
      showToast(
        lang === 'it'
          ? 'Modalità offline: Google Drive richiede una connessione internet.'
          : 'Offline mode: Google Drive requires an internet connection.',
        'error'
      );
      return false;
    }
    try {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('livia_was_drive_modal_open', isDriveFullScreen ? 'true' : 'false');
        sessionStorage.setItem('livia_was_sidebar_open', showCheatsheet ? 'true' : 'false');
        sessionStorage.setItem('livia_sidebar_tab', sidebarTab);
      }
      const result = await googleSignIn();
      if (result) {
        setDriveUser(result.user);
        setDriveToken(result.accessToken);
        const meta = getDriveTokenMeta();
        setDriveSessionRemainingMin(meta ? meta.remainingMinutes : 60);
        showToast(
          lang === 'it' 
            ? `Accesso Google Drive eseguito: ${result.user.displayName}` 
            : `Logged in to Google Drive: ${result.user.displayName}`, 
          'success'
        );
        setCurrentDriveFolderId('root');
        setCurrentDriveFolderName('Il mio Drive');
        setDriveFolderHistory([]);
        fetchDriveFiles(result.accessToken, 'root');
        return true;
      }
      return false;
    } catch (err: any) {
      showToast(lang === 'it' ? 'Accesso fallito.' : 'Login failed.', 'error');
      return false;
    }
  };

  const handleDriveSignOut = async () => {
    try {
      await logout();
      setDriveUser(null);
      setDriveToken(null);
      setDriveFiles([]);
      setActiveDriveFileId(null);
      setCurrentDriveFolderId('root');
      setCurrentDriveFolderName('Il mio Drive');
      setDriveFolderHistory([]);
      showToast(lang === 'it' ? 'Disconnesso da Google Drive.' : 'Disconnected from Google Drive.', 'success');
    } catch (err: any) {
      showToast(lang === 'it' ? 'Errore durante la disconnessione.' : 'Error during logout.', 'error');
    }
  };

  // Keep header Read-Only badge synced whenever active Drive file changes (including Mobile tab switches)
  useEffect(() => {
    if (!activeDriveFileId) {
      setActiveDriveReadOnly(false);
      return;
    }
    const info = getActiveDriveInfoById(activeDriveFileId) || getActiveDriveInfoForFilename(filename);
    setActiveDriveReadOnly(info?.canEdit === false);
  }, [activeDriveFileId, filename]);

  const handleSaveToDrive = async () => {
    setIsLoadingDrive(true);
    try {
      const targetId = activeDriveFileId || getActiveDriveInfoForFilename(filename)?.fileId || null;
      const driveInfo = (targetId ? getActiveDriveInfoById(targetId) : null) || getActiveDriveInfoForFilename(filename);
      const targetParent = driveInfo?.parentFolderId || (currentDriveFolderId === 'root' ? null : currentDriveFolderId);
      const res = await runWithDriveAuth((tok) =>
        saveToDrive(
          tok,
          filename,
          content,
          targetId,
          targetParent,
          driveInfo?.mimeType,
          { force: false, lang }
        )
      );
      setActiveDriveFileId(res.id);
      setActiveDriveReadOnly(res.canEdit === false);
      lastSavedSnapshotRef.current = { filename: res.name, content: sanitizeText(content) };
      if (isMobilePlatformRef.current) {
        setMobileTabs((prev) => {
          const next = markMobileTabSaved(prev, activeMobileTabIdRef.current || filename, content, {
            driveFileId: res.id,
          });
          mobileTabsRef.current = next;
          return next;
        });
      }
      showToast(
        lang === 'it'
          ? `File "${res.name}" salvato con successo su Google Drive!`
          : `File "${res.name}" successfully saved to Google Drive!`,
        'success'
      );
      fetchDriveFiles(null, currentDriveFolderId);
    } catch (err: any) {
      if (err?.code === 'DRIVE_CONFLICT' && err?.conflict) {
        setDriveConflict({
          ...(err.conflict as DriveConflictInfo),
          localContent: sanitizeText(content),
          closeAfterSave: false,
        });
        return;
      }
      if (err?.code === 'DRIVE_READ_ONLY') {
        setActiveDriveReadOnly(true);
      }
      if (err?.code === 'NO_DRIVE_AUTH') {
        const targetId = activeDriveFileId || getActiveDriveInfoForFilename(filename)?.fileId || null;
        const driveInfo = (targetId ? getActiveDriveInfoById(targetId) : null) || getActiveDriveInfoForFilename(filename);
        setPendingDriveBar({
          kind: 'save',
          fileId: targetId || filename,
          rawRef: filename,
          reason: 'expired',
          isConnecting: false,
          savePayload: {
            filename,
            content: sanitizeText(content),
            fileId: targetId,
            parentFolderId: driveInfo?.parentFolderId || (currentDriveFolderId === 'root' ? null : currentDriveFolderId),
            mimeType: driveInfo?.mimeType,
            force: false,
            closeAfterSave: false,
          },
        });
        showToast(
          lang === 'it'
            ? 'Sessione Google Drive scaduta: clicca "Riconnetti e salva" nella barra in alto.'
            : 'Google Drive session expired: click "Reconnect & save" in the top banner.',
          'info'
        );
        return;
      }
      showToast(
        err?.message ||
          (lang === 'it'
            ? 'Errore durante il salvataggio su Google Drive.'
            : 'Error saving to Google Drive.'),
        'error'
      );
    } finally {
      setIsLoadingDrive(false);
    }
  };

  const handleNavigateIntoFolder = async (folderId: string, folderName: string) => {
    if (isLoadingDrive || folderId === currentDriveFolderId) return;
    setIsLoadingDrive(true);
    try {
      if (currentDriveFolderId !== 'root') {
        setDriveFolderHistory(prev => {
          if (prev.length > 0 && prev[prev.length - 1].id === currentDriveFolderId) {
            return prev;
          }
          return [...prev, { id: currentDriveFolderId, name: currentDriveFolderName }];
        });
      } else {
        setDriveFolderHistory([]);
      }
      setCurrentDriveFolderId(folderId);
      setCurrentDriveFolderName(folderName);
      await fetchDriveFiles(null, folderId);
    } catch (err: any) {
      showToast(lang === 'it' ? 'Errore durante la navigazione della cartella.' : 'Error navigating folder.', 'error');
    } finally {
      setIsLoadingDrive(false);
    }
  };

  const handleNavigateBack = async () => {
    if (isLoadingDrive) return;
    if (driveFolderHistory.length === 0) {
      if (currentDriveFolderId !== 'root') {
        await handleNavigateToRoot();
      }
      return;
    }
    setIsLoadingDrive(true);
    try {
      const parent = driveFolderHistory[driveFolderHistory.length - 1];
      setDriveFolderHistory(prev => prev.slice(0, -1));
      setCurrentDriveFolderId(parent.id);
      setCurrentDriveFolderName(parent.name);
      await fetchDriveFiles(null, parent.id);
    } catch (err: any) {
      showToast(lang === 'it' ? 'Errore durante il ritorno alla cartella precedente.' : 'Error navigating back.', 'error');
    } finally {
      setIsLoadingDrive(false);
    }
  };

  const handleNavigateToHistoryFolder = async (index: number) => {
    setIsLoadingDrive(true);
    try {
      const targetFolder = driveFolderHistory[index];
      const newHistory = driveFolderHistory.slice(0, index);
      setDriveFolderHistory(newHistory);
      setCurrentDriveFolderId(targetFolder.id);
      setCurrentDriveFolderName(targetFolder.name);
      await fetchDriveFiles(null, targetFolder.id);
    } catch (err: any) {
      showToast(lang === 'it' ? 'Errore durante la navigazione della cartella.' : 'Error navigating folder.', 'error');
    } finally {
      setIsLoadingDrive(false);
    }
  };

  const handleNavigateToRoot = async () => {
    setIsLoadingDrive(true);
    try {
      setDriveFolderHistory([]);
      setCurrentDriveFolderId('root');
      setCurrentDriveFolderName('Il mio Drive');
      await fetchDriveFiles(null, 'root');
    } catch (err: any) {
      showToast(lang === 'it' ? 'Errore durante il ritorno alla cartella radice.' : 'Error navigating to root.', 'error');
    } finally {
      setIsLoadingDrive(false);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDriveFolderName.trim()) return;
    const fName = newDriveFolderName.trim();
    setIsLoadingDrive(true);
    try {
      await runWithDriveAuth((tok) =>
        createDriveFolder(tok, fName, currentDriveFolderId === 'root' ? null : currentDriveFolderId)
      );
      setNewDriveFolderName('');
      showToast(lang === 'it' ? `Cartella "${fName}" creata con successo!` : `Folder "${fName}" created successfully!`, 'success');
      await fetchDriveFiles(null, currentDriveFolderId);
    } catch (err: any) {
      showToast(
        err?.message || (lang === 'it' ? 'Errore nella creazione della cartella.' : 'Error creating folder.'),
        'error'
      );
    } finally {
      setIsLoadingDrive(false);
    }
  };

  const handleOpenDriveFile = async (file: DriveFile) => {
    setIsLoadingDrive(true);
    try {
      // Immediately block .docx and proprietary non-text Google formats (Sheets, Slides, Forms, etc.)
      assertSupportedDriveFile(file.mimeType, file.name, lang);

      // Fetch fresh remote metadata & content with transparent silent refresh + 401 retry
      const { meta, fileContent } = await runWithDriveAuth(async (tok) => {
        const fetchedMeta = await fetchDriveFileMetadata(tok, file.id, lang);
        assertSupportedDriveFile(fetchedMeta.mimeType, fetchedMeta.name || file.name, lang);
        const resolvedName = fetchedMeta.name || file.name;
        const resolvedMime = fetchedMeta.mimeType || file.mimeType;
        const contentStr = await readFromDrive(tok, fetchedMeta.id, resolvedMime, resolvedName, lang);
        return { meta: fetchedMeta, fileContent: contentStr };
      });

      const resolvedName = meta.name || file.name;
      const resolvedMime = meta.mimeType || file.mimeType;
      const targetFormat: FileFormat = detectFormatFromDriveMeta(resolvedName, resolvedMime);
      const parentFolderId =
        (meta.parents && meta.parents[0]) ||
        (file.parents && file.parents[0]) ||
        (currentDriveFolderId === 'root' ? null : currentDriveFolderId);

      registerActiveDriveFile({
        fileId: meta.id,
        filename: resolvedName,
        mimeType: resolvedMime,
        rawInput: `gdrive:${meta.id}`,
        baseModifiedTime: meta.modifiedTime || file.modifiedTime || null,
        baseVersion: meta.version || file.version || null,
        headRevisionId: meta.headRevisionId || file.headRevisionId || null,
        canEdit: meta.canEdit,
        parentFolderId,
      });
      addRecentDriveRef({
        fileId: meta.id,
        filename: resolvedName,
        mimeType: resolvedMime,
        rawInput: `gdrive:${meta.id}`,
      });

      openBuffer({
        filename: resolvedName,
        content: fileContent,
        format: targetFormat,
        source: 'drive',
        driveFileId: meta.id,
        posixPath: null,
      });
      setActiveDriveReadOnly(meta.canEdit === false);

      // Add to virtualFiles and sync lvarc if applicable
      const isLvarcFile =
        resolvedName === '.lvarc' || resolvedName.endsWith('.lvarc') || resolvedName.endsWith('.lvarc.txt');
      const targetVirtualName = isLvarcFile ? '.lvarc' : resolvedName;

      if (isLvarcFile) {
        reloadLvarc(fileContent);
      }

      setVirtualFiles(prev => {
        const existing = prev.find(f => f.name === targetVirtualName);
        if (existing) {
          return prev.map(f => f.name === targetVirtualName ? { ...f, content: fileContent, format: targetFormat } : f);
        } else {
          return [...prev, { name: targetVirtualName, format: targetFormat, content: fileContent }];
        }
      });

      showToast(
        meta.canEdit === false
          ? lang === 'it'
            ? `Aperto "${resolvedName}" da Google Drive in sola lettura (account senza permessi di modifica).`
            : `Opened "${resolvedName}" from Google Drive in read-only mode (account cannot edit).`
          : lang === 'it'
          ? `File "${resolvedName}" caricato da Google Drive (ID: ${meta.id}).`
          : `File "${resolvedName}" loaded from Google Drive (ID: ${meta.id}).`,
        meta.canEdit === false ? 'info' : 'success'
      );
    } catch (err: any) {
      showToast(
        err?.message ||
          (lang === 'it'
            ? "Errore durante l'apertura del file da Google Drive."
            : 'Error opening file from Google Drive.'),
        'error'
      );
    } finally {
      setIsLoadingDrive(false);
    }
  };

  // Load initial .lvarc once on mount
  useEffect(() => {
    const lvarc = virtualFiles.find(f => f.name === '.lvarc');
    if (lvarc) {
      reloadLvarc(lvarc.content);
    }
  }, []);

  // Auto-detect API key from URL query or hash (e.g. ?key=AIzaSy... or #key=AIzaSy...) for Live OS / clean browser sessions
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const urlParams = new URLSearchParams(window.location.search);
      let key = urlParams.get('key') || urlParams.get('apiKey') || urlParams.get('gemini_key');
      
      if (!key && window.location.hash) {
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#\/?/, ''));
        key = hashParams.get('key') || hashParams.get('apiKey') || hashParams.get('gemini_key');
      }

      if (key && key.trim() !== '') {
        const cleanKey = key.trim();
        localStorage.setItem('livia_custom_gemini_key', cleanKey);
        
        // Clean key from address bar for security
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
        
        showToast(
          lang === 'it' 
            ? '🔑 API Key Gemini caricata dall\'URL e salvata con successo!' 
            : '🔑 Gemini API Key loaded from URL and saved successfully!', 
          'info'
        );
      }
    } catch (e) {
      console.warn('Unable to parse key from URL', e);
    }
  }, []);

  // Manage application visual theme
  useEffect(() => {
    const handleThemeChange = () => {
      const root = document.documentElement;
      if (theme === 'dark') {
        root.classList.add('dark');
      } else if (theme === 'light') {
        root.classList.remove('dark');
      } else {
        // 'system' theme detection
        const isSystemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        if (isSystemDark) {
          root.classList.add('dark');
        } else {
          root.classList.remove('dark');
        }
      }
    };

    handleThemeChange();

    // Listen to changes in system theme preferences if set to system
    if (theme === 'system') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const listener = () => handleThemeChange();
      mediaQuery.addEventListener('change', listener);
      return () => mediaQuery.removeEventListener('change', listener);
    }
  }, [theme]);

  // Active Vim mode is synchronized directly via VimEditor's onModeChange callback

  const handleUrlImport = (importedContent: string, suggestedFilename: string) => {
    // Generate unique name if it exists
    let newName = suggestedFilename;
    let counter = 1;
    while (virtualFiles.some(f => f.name.toLowerCase() === newName.toLowerCase())) {
      const parts = suggestedFilename.split('.');
      const ext = parts.length > 1 ? `.${parts.pop()}` : '';
      newName = `${parts.join('.')}-${counter}${ext}`;
      counter++;
    }
    
    // Add to virtual files and open it
    const val = sanitizeText(importedContent);
    const targetFmt: FileFormat = newName.toLowerCase().endsWith('.md') ? 'md' : 'txt';
    setVirtualFiles(prev => [...prev, {
      name: newName,
      content: val,
      format: targetFmt
    }]);

    openBuffer({
      filename: newName,
      content: val,
      format: targetFmt,
      source: 'local',
    });
    showToast(lang === 'it' ? `File importato come ${newName}` : `File imported as ${newName}`, 'success');
  };

  // Sync internal yank buffer to Android / Debian physical clipboard
  const handleSyncClipboard = (textToYank: string) => {
    if (!textToYank) return;
    navigator.clipboard.writeText(textToYank)
      .then(() => {
        showToast('Testo strappato (yank) e copiato negli appunti di sistema.', 'success');
      })
      .catch(() => {
        showToast('Yank eseguito localmente (consenti permessi clipboard nel browser).', 'info');
      });
  };

  // Copy all content to clipboard helper
  const handleCopyAll = () => {
    navigator.clipboard.writeText(content)
      .then(() => {
        showToast('Intero documento copiato negli appunti!', 'success');
      })
      .catch(() => {
        showToast('Impossibile copiare. Riprova o seleziona manualmente.', 'error');
      });
  };

  // Paste helper from external clipboard (prompts user for permissions)
  const handleReadClipboard = async (): Promise<string> => {
    try {
      const text = await navigator.clipboard.readText();
      return text;
    } catch {
      return '';
    }
  };

  // Typed imperative bridge to VimEditor's isolated mobile Vim controller (zero hidden DOM triggers)
  const vimEditorHandleRef = useRef<VimEditorHandle | null>(null);

  // Trigger simulated keys from auxiliary keyboard
  const handleSimulateKey = (key: string) => {
    vimEditorHandleRef.current?.simulateKey(key);
  };

  // Trigger atomic line yank (yy) + clipboard sync from auxiliary keyboard
  const handleYankCurrentLine = () => {
    vimEditorHandleRef.current?.yankCurrentLine();
  };

  // Trigger Vim paste (p) with external clipboard fallback from auxiliary keyboard
  const handlePasteCurrent = () => {
    void vimEditorHandleRef.current?.pasteAtCursor();
  };

  // Trigger insertion of smart code snippets with safe cursor offset
  const handleInsertSnippet = (text: string, offset: number) => {
    vimEditorHandleRef.current?.insertSnippet(text, offset);
  };

  // Active cursor line (1-based) synchronized with VimEditor ONLY when Outline panel is visible
  const [activeCursorLine, setActiveCursorLine] = useState<number>(1);
  const isOutlineVisible = showCheatsheet && sidebarTab === 'outline';
  const isOutlineVisibleRef = useRef(isOutlineVisible);
  isOutlineVisibleRef.current = isOutlineVisible;

  const handleEditorCursorChange = useCallback((line: number) => {
    if (isOutlineVisibleRef.current) {
      setActiveCursorLine(line);
    }
  }, []);

  const deferredOutlineContent = useDeferredValue(content);
  const outlineElements = useMemo(() => {
    if (!isOutlineVisible) return [];
    return parseOutline(deferredOutlineContent, format);
  }, [isOutlineVisible, deferredOutlineContent, format]);

  const activeOutlineElement = useMemo(() => {
    if (!outlineElements.length) return null;
    const cursorLine0Based = Math.max(0, activeCursorLine - 1);
    let current = outlineElements[0];
    for (const el of outlineElements) {
      if (el.line <= cursorLine0Based) {
        current = el;
      } else {
        break;
      }
    }
    return current;
  }, [outlineElements, activeCursorLine]);

  // Debounced sync of active editor content back into virtualFiles buffer list
  const virtualFileSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleEditorContentChange = useCallback((val: string) => {
    setContent(val);
    if (virtualFileSyncTimerRef.current) clearTimeout(virtualFileSyncTimerRef.current);
    const targetName = filename;
    virtualFileSyncTimerRef.current = setTimeout(() => {
      setVirtualFiles(prev => prev.map(f => f.name === targetName ? { ...f, content: val } : f));
    }, 450);
    if (targetName === '.lvarc') {
      reloadLvarc(val);
    }
  }, [filename]);

  useEffect(() => {
    if (sidebarTab !== 'outline' || !showCheatsheet || !activeOutlineElement) return;
    const itemEl = document.getElementById(`outline-item-${activeOutlineElement.line}`);
    if (itemEl) {
      itemEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeOutlineElement?.id, activeOutlineElement?.line, sidebarTab, showCheatsheet]);

  // Trigger jump-to-line inside VimEditor (line is 0-based from parseOutline)
  const handleJumpToLine = (line: number) => {
    const targetLine1Based = line + 1;
    setActiveCursorLine(targetLine1Based);
    if (vimEditorHandleRef.current) {
      vimEditorHandleRef.current.jumpToLine(line);
    } else {
      window.dispatchEvent(new CustomEvent('livia-goto-line', { detail: { line: targetLine1Based } }));
    }
  };

  // Trigger opening the LiViA AI Assistant Modal
  const handleOpenAiAssistant = () => {
    if (!isOnline) {
      showToast(
        lang === 'it'
          ? 'Modalità offline: Gemini AI non disponibile senza connessione internet.'
          : 'Offline mode: Gemini AI unavailable without an internet connection.',
        'error'
      );
      return;
    }
    vimEditorHandleRef.current?.openAiAssistant();
  };

  // State & handler for Gboard / System Keyboard Toggle & VisualViewport tracking
  const [isSoftKeyboardOpen, setIsSoftKeyboardOpen] = useState<boolean>(false);
  const [isVisualKeyboardOpen, setIsVisualKeyboardOpen] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let baselineHeight = window.innerHeight;

    const updateVisualViewport = () => {
      const vv = window.visualViewport;
      const currentInnerHeight = window.innerHeight;
      if (currentInnerHeight > baselineHeight) {
        baselineHeight = currentInnerHeight;
      }

      const visibleHeight = vv ? vv.height : currentInnerHeight;
      document.documentElement.style.setProperty('--visual-viewport-height', `${Math.round(visibleHeight)}px`);

      if (vv && vv.offsetTop > 0) {
        window.scrollTo(0, 0);
      }

      const isMobileScreen = window.innerWidth < 1024;
      const heightDiff = Math.max(baselineHeight, currentInnerHeight) - visibleHeight;
      const keyboardDetected = isMobileScreen && heightDiff > 110;

      // Never auto-close Strumenti LiViA when the mobile keyboard opened because the user
      // tapped an input inside the sidebar (e.g. Workspace "Filtra file...", Create file, Cloud search)
      // or a non-editor input (toolbar/modal). Only auto-hide when typing inside the Vim editor.
      const activeEl = document.activeElement as HTMLElement | null;
      const isFocusInsideSidebar = Boolean(
        activeEl &&
          (sidebarContainerRef.current?.contains(activeEl) || activeEl.closest('#livia-sidebar'))
      );
      const isFocusInNonEditorInput = Boolean(
        activeEl &&
          !activeEl.closest('.cm-editor') &&
          (activeEl.tagName === 'INPUT' ||
            activeEl.tagName === 'TEXTAREA' ||
            activeEl.tagName === 'SELECT')
      );

      setIsVisualKeyboardOpen(prev => {
        if (keyboardDetected && !prev && !isFocusInsideSidebar && !isFocusInNonEditorInput) {
          setShowCheatsheet(false);
        }
        return keyboardDetected;
      });
    };

    updateVisualViewport();

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', updateVisualViewport);
      vv.addEventListener('scroll', updateVisualViewport);
    }
    window.addEventListener('resize', updateVisualViewport);

    return () => {
      if (vv) {
        vv.removeEventListener('resize', updateVisualViewport);
        vv.removeEventListener('scroll', updateVisualViewport);
      }
      window.removeEventListener('resize', updateVisualViewport);
    };
  }, []);

  // Automatically close side/bottom tools panel on mobile when soft keyboard is toggled open for the editor
  useEffect(() => {
    if (isSoftKeyboardOpen && typeof window !== 'undefined' && window.innerWidth < 1024) {
      const activeEl = document.activeElement as HTMLElement | null;
      const isFocusInsideSidebar = Boolean(
        activeEl &&
          (sidebarContainerRef.current?.contains(activeEl) || activeEl.closest('#livia-sidebar'))
      );
      if (!isFocusInsideSidebar) {
        setShowCheatsheet(false);
      }
    }
  }, [isSoftKeyboardOpen]);

  const handleToggleSoftKeyboard = (forceState?: boolean) => {
    if (vimEditorHandleRef.current) {
      vimEditorHandleRef.current.toggleSoftKeyboard(forceState);
    } else {
      setIsSoftKeyboardOpen(prev => (forceState !== undefined ? forceState : !prev));
    }
  };

  // Export content to raw text or code file (or overwrite POSIX / Google Drive file if linked)
  const handleSaveFile = async () => {
    try {
      // 1. Check if current file is linked to Google Drive
      const effectiveDriveId = activeDriveFileId || getActiveDriveInfoForFilename(filename)?.fileId;
      const driveInfo =
        (effectiveDriveId ? getActiveDriveInfoById(effectiveDriveId) : null) ||
        getActiveDriveInfoForFilename(filename);
      if (effectiveDriveId) {
        const targetParent =
          driveInfo?.parentFolderId || (currentDriveFolderId === 'root' ? null : currentDriveFolderId);
        try {
          const saved = await runWithDriveAuth((tok) =>
            saveToDrive(
              tok,
              filename,
              content,
              effectiveDriveId,
              targetParent,
              driveInfo?.mimeType,
              { force: false, lang }
            )
          );
          setActiveDriveFileId(saved.id);
          setActiveDriveReadOnly(saved.canEdit === false);
          lastSavedSnapshotRef.current = { filename, content };
          if (isMobilePlatformRef.current) {
            setMobileTabs((prev) => {
              const next = markMobileTabSaved(prev, activeMobileTabIdRef.current || filename, content, {
                driveFileId: saved.id,
              });
              mobileTabsRef.current = next;
              return next;
            });
          }
          showToast(
            lang === 'it'
              ? `File "${saved.name}" sovrascritto direttamente su Google Drive (ID: ${saved.id}).`
              : `File "${saved.name}" overwritten directly on Google Drive (ID: ${saved.id}).`,
            'success'
          );
          return;
        } catch (err: any) {
          if (err?.code === 'DRIVE_CONFLICT' && err?.conflict) {
            setDriveConflict({
              ...(err.conflict as DriveConflictInfo),
              localContent: sanitizeText(content),
              closeAfterSave: false,
            });
            return;
          }
          if (err?.code === 'DRIVE_READ_ONLY') {
            setActiveDriveReadOnly(true);
            showToast(err.message, 'error');
            return;
          }
          if (err?.code === 'NO_DRIVE_AUTH') {
            setPendingDriveBar({
              kind: 'save',
              fileId: effectiveDriveId,
              rawRef: filename,
              reason: 'expired',
              isConnecting: false,
              savePayload: {
                filename,
                content: sanitizeText(content),
                fileId: effectiveDriveId,
                parentFolderId: targetParent,
                mimeType: driveInfo?.mimeType,
                force: false,
                closeAfterSave: false,
              },
            });
            showToast(
              lang === 'it'
                ? 'Sessione Google Drive scaduta: clicca "Riconnetti e salva" nella barra in alto.'
                : 'Google Drive session expired: click "Reconnect & save" in the top banner.',
              'info'
            );
            return;
          }
          if (err?.code === 'UNSUPPORTED_DRIVE_DOCX' || err?.code === 'UNSUPPORTED_GOOGLE_MIME') {
            showToast(err.message, 'error');
            return;
          }
          throw err;
        }
      }

      // 2. Check if current file is linked to a writable local POSIX file
      const posixInfo = getActivePosixInfoForFilename(filename);
      if (posixInfo?.canWriteDisk) {
        const diskRes = await writePosixFile(filename, content);
        if (diskRes.writtenToDisk) {
          lastSavedSnapshotRef.current = { filename, content };
          if (isMobilePlatformRef.current) {
            setMobileTabs((prev) => {
              const next = markMobileTabSaved(prev, activeMobileTabIdRef.current || filename, content, {
                posixPath: diskRes.posixPath,
              });
              mobileTabsRef.current = next;
              return next;
            });
          }
          showToast(
            lang === 'it'
              ? `File "${filename}" sovrascritto direttamente in ${diskRes.posixPath}.`
              : `File "${filename}" overwritten directly at ${diskRes.posixPath}.`,
            'success'
          );
          return;
        }
      }

      const isDocx = format === 'docx' || filename.toLowerCase().endsWith('.docx');
      if (isDocx) {
        const { exportToDocx } = await import('./utils/docxExport');
        const effectiveName = filename.toLowerCase().endsWith('.docx')
          ? filename
          : `${filename.replace(/\.[^/.]+$/, "")}.docx`;
        await exportToDocx(effectiveName, content);
        lastSavedSnapshotRef.current = { filename, content };
        if (isMobilePlatformRef.current) {
          setMobileTabs((prev) => {
            const next = markMobileTabSaved(prev, activeMobileTabIdRef.current || filename, content);
            mobileTabsRef.current = next;
            return next;
          });
        }
        showToast(
          lang === 'it' 
            ? `File "${effectiveName}" salvato e scaricato come DOCX.` 
            : `File "${effectiveName}" saved and downloaded as DOCX.`, 
          'success'
        );
        return;
      }
      
      const mimeType = getMimeTypeForFilename(filename);
      const blob = new Blob([new TextEncoder().encode(content)], { type: `${mimeType};charset=utf-8` });
      downloadBlob(blob, filename);
      lastSavedSnapshotRef.current = { filename, content };
      if (isMobilePlatformRef.current) {
        setMobileTabs((prev) => {
          const next = markMobileTabSaved(prev, activeMobileTabIdRef.current || filename, content);
          mobileTabsRef.current = next;
          return next;
        });
      }
      showToast(lang === 'it' ? `File "${filename}" salvato e scaricato.` : `File "${filename}" saved and downloaded.`, 'success');
    } catch (err: any) {
      console.error('Errore durante il salvataggio del file:', err);
      showToast(
        lang === 'it' 
          ? `Errore durante il salvataggio del file: ${err?.message || ''}` 
          : `Error saving file: ${err?.message || ''}`, 
        'error'
      );
    }
  };

  const applyResolvedPosixFile = async (resolved: PosixResolvedFile, action: PosixActionType) => {
    if (action === 'open') {
      setFileHistory(prev => [...prev, filename]);
      setVirtualFiles(prev => {
        const updatedCurr = prev.map(f =>
          f.name.toLowerCase() === filename.toLowerCase() ? { ...f, content } : f
        );
        const exists = updatedCurr.some(f => f.name.toLowerCase() === resolved.filename.toLowerCase());
        if (exists) {
          return updatedCurr.map(f =>
            f.name.toLowerCase() === resolved.filename.toLowerCase()
              ? { ...f, content: resolved.content, format: resolved.format }
              : f
          );
        }
        return [...updatedCurr, { name: resolved.filename, format: resolved.format, content: resolved.content }];
      });
      openBuffer({
        filename: resolved.filename,
        content: resolved.content,
        format: resolved.format,
        source: 'posix',
        posixPath: resolved.posixPath,
        driveFileId: null,
      });
      try {
        localStorage.setItem('livia_editor_content', resolved.content);
        localStorage.setItem('livia_editor_filename', resolved.filename);
      } catch {}
      showToast(
        resolved.isNewFile
          ? lang === 'it'
            ? `Nuovo file "${resolved.filename}" (${resolved.posixPath}) — usa :w per salvarlo su disco.`
            : `New file "${resolved.filename}" (${resolved.posixPath}) — use :w to save to disk.`
          : lang === 'it'
          ? resolved.mountedDirName
            ? `Aperto "${resolved.filename}" (${resolved.posixPath}) — ${resolved.mountedDirName}.`
            : `Aperto "${resolved.filename}" (${resolved.posixPath}).`
          : resolved.mountedDirName
          ? `Opened "${resolved.filename}" (${resolved.posixPath}) — ${resolved.mountedDirName}.`
          : `Opened "${resolved.filename}" (${resolved.posixPath}).`,
        'success'
      );
    } else if (action === 'read') {
      window.dispatchEvent(new CustomEvent('livia-insert-below-cursor', { detail: { text: resolved.content } }));
      showToast(
        lang === 'it'
          ? `Inserito contenuto di "${resolved.filename}" (${resolved.posixPath}) al cursore.`
          : `Inserted content of "${resolved.filename}" (${resolved.posixPath}) at cursor.`,
        'success'
      );
    } else if (action === 'tear') {
      await copyToClipboard(resolved.content);
      showToast(
        lang === 'it'
          ? `Contenuto di "${resolved.filename}" (${resolved.posixPath}) copiato negli appunti.`
          : `Content of "${resolved.filename}" (${resolved.posixPath}) copied to clipboard.`,
        'success'
      );
    }
  };

  const handleExecutePosixAction = async (posixPathOrDriveRef: string, action: PosixActionType) => {
    if (isDriveReferenceLike(posixPathOrDriveRef)) {
      const resolved = await runWithDriveAuth((tok) =>
        resolveAndReadDriveReference(posixPathOrDriveRef, tok, { lang })
      );
      if (action === 'open') {
        setFileHistory(prev => [...prev, filename]);
        setVirtualFiles(prev => {
          const updatedCurr = prev.map(f =>
            f.name.toLowerCase() === filename.toLowerCase() ? { ...f, content } : f
          );
          const exists = updatedCurr.some(f => f.name.toLowerCase() === resolved.filename.toLowerCase());
          if (exists) {
            return updatedCurr.map(f =>
              f.name.toLowerCase() === resolved.filename.toLowerCase()
                ? { ...f, content: resolved.content, format: resolved.format }
                : f
            );
          }
          return [...updatedCurr, { name: resolved.filename, format: resolved.format, content: resolved.content }];
        });
        openBuffer({
          filename: resolved.filename,
          content: resolved.content,
          format: resolved.format,
          source: 'drive',
          driveFileId: resolved.fileId,
          posixPath: null,
        });
        setActiveDriveReadOnly(resolved.canEdit === false);
        showToast(
          resolved.canEdit === false
            ? lang === 'it'
              ? `Aperto "${resolved.filename}" da Google Drive in sola lettura (account senza permessi di modifica).`
              : `Opened "${resolved.filename}" from Google Drive in read-only mode (account cannot edit).`
            : lang === 'it'
            ? `Aperto "${resolved.filename}" da Google Drive (ID: ${resolved.fileId}).`
            : `Opened "${resolved.filename}" from Google Drive (ID: ${resolved.fileId}).`,
          resolved.canEdit === false ? 'info' : 'success'
        );
      } else if (action === 'read') {
        window.dispatchEvent(new CustomEvent('livia-insert-below-cursor', { detail: { text: resolved.content } }));
        showToast(
          lang === 'it'
            ? `Inserito contenuto di "${resolved.filename}" (Drive ID: ${resolved.fileId}) al cursore.`
            : `Inserted content of "${resolved.filename}" (Drive ID: ${resolved.fileId}) at cursor.`,
          'success'
        );
      } else if (action === 'tear') {
        await copyToClipboard(resolved.content);
        showToast(
          lang === 'it'
            ? `Contenuto di "${resolved.filename}" (Drive ID: ${resolved.fileId}) copiato negli appunti.`
            : `Content of "${resolved.filename}" (Drive ID: ${resolved.fileId}) copied to clipboard.`,
          'success'
        );
      }
      return;
    }

    const resolved = await resolveAndReadPosixFile(posixPathOrDriveRef);
    await applyResolvedPosixFile(resolved, action);
  };

  // Open file(s) delivered by OS / File Manager via PWA File Handling API (window.launchQueue)
  const openLaunchedFileHandles = async (handles: ReadonlyArray<any>) => {
    const fileHandles = handles.filter((h) => h && typeof h.getFile === 'function');
    if (fileHandles.length === 0) return;

    const resolvedList: PosixResolvedFile[] = [];
    for (const handle of fileHandles) {
      try {
        const resolved = await openLaunchedFileHandle(handle);
        resolvedList.push(resolved);
      } catch (err: any) {
        console.error('Error reading launched file handle:', err);
        showToast(
          lang === 'it'
            ? `Impossibile aprire "${handle?.name || 'file'}": ${err?.message || 'accesso negato'}`
            : `Cannot open "${handle?.name || 'file'}": ${err?.message || 'access denied'}`,
          'error'
        );
      }
    }

    if (resolvedList.length === 0) return;
    const primary = resolvedList[0];

    setFileHistory((prev) => [...prev, filename]);
    setVirtualFiles((prev) => {
      let updated = prev.map((f) =>
        f.name.toLowerCase() === filename.toLowerCase() ? { ...f, content } : f
      );
      for (const item of resolvedList) {
        const exists = updated.some((f) => f.name.toLowerCase() === item.filename.toLowerCase());
        if (exists) {
          updated = updated.map((f) =>
            f.name.toLowerCase() === item.filename.toLowerCase()
              ? { ...f, content: item.content, format: item.format }
              : f
          );
        } else {
          updated = [...updated, { name: item.filename, format: item.format, content: item.content }];
        }
      }
      return updated;
    });

    setPendingPosixBar(null);
    isInitialUrlLaunchPendingRef.current = false;
    openBuffer({
      filename: primary.filename,
      content: primary.content,
      format: primary.format,
      source: 'posix',
      posixPath: primary.posixPath,
      driveFileId: null,
    });
    try {
      localStorage.setItem('livia_editor_content', primary.content);
      localStorage.setItem('livia_editor_filename', primary.filename);
    } catch {}

    showToast(
      resolvedList.length > 1
        ? lang === 'it'
          ? `Aperti ${resolvedList.length} file dal file manager (attivo: "${primary.filename}").`
          : `Opened ${resolvedList.length} files from file manager (active: "${primary.filename}").`
        : primary.canWriteDisk
        ? lang === 'it'
          ? `Aperto "${primary.filename}" dal file manager (:w salva direttamente su disco).`
          : `Opened "${primary.filename}" from file manager (:w saves directly to disk).`
        : lang === 'it'
        ? `Aperto "${primary.filename}" dal file manager.`
        : `Opened "${primary.filename}" from file manager.`,
      'success'
    );
  };

  // Open a POSIX file path passed via URL query/hash (?file=/path/to/doc.md&sudoTarget=/etc/fstab)
  const openExternalFilePath = async (rawPath: string, sudoTarget?: string | null) => {
    try {
      if (!isLocalBridgeEnabled()) {
        const probe = await pingLocalBridge(500);
        if (probe.ok) {
          saveLocalBridgeConfig({ enabled: true });
          if (probe.homeDir) setDetectedHomePrefix(probe.homeDir);
        }
      }
      const resolved = await resolveAndReadPosixFile(rawPath);
      isInitialUrlLaunchPendingRef.current = false;
      await applyResolvedPosixFile(resolved, 'open');
      setPendingPosixBar(null);
      if (sudoTarget) {
        activeSudoStagingRef.current = resolved.posixPath;
        setActiveSudoTarget(sudoTarget);
        showToast(
          lang === 'it'
            ? `SUDO live-sync attivo su "${sudoTarget}" — ogni :w aggiorna il file originale come root.`
            : `SUDO live-sync active on "${sudoTarget}" — every :w updates the original file as root.`,
          'info'
        );
      } else {
        if (activeSudoStagingRef.current && activeSudoStagingRef.current !== resolved.posixPath) {
          notifySudoSessionClose(activeSudoStagingRef.current);
          activeSudoStagingRef.current = null;
        }
        setActiveSudoTarget(null);
      }
    } catch (err: any) {
      isInitialUrlLaunchPendingRef.current = false;
      const code = err?.code;
      const normPath = err?.posixPath || rawPath;
      if (code === 'MOUNT_PERMISSION_NEEDED' && err?.mountId) {
        setPendingPosixBar({
          path: normPath,
          action: 'open',
          kind: 'reauth',
          mountId: err.mountId,
          mountName: err.mountName,
        });
      } else if (code === 'PATH_OUTSIDE_MOUNTS' || code === 'NO_ROOT_AUTHORIZED') {
        const cls = classifyPosixTargetPath(normPath);
        setPendingPosixBar({
          path: normPath,
          action: 'open',
          kind: cls.isSystemBlockedDirectoryMount ? 'universal_mount' : 'mount',
          mountName: cls.parentDirName,
        });
      }
      showToast(
        err?.message ||
          (lang === 'it'
            ? `Impossibile aprire "${normPath}". Attiva il POSIX Bridge o autorizza la cartella.`
            : `Cannot open "${normPath}". Enable POSIX Bridge or authorize the folder.`),
        'error'
      );
    }
  };

  // Open a Google Drive file passed via CLI / Drive File Manager URL (?drive=<id> or ?file=gdrive:<id>)
  const openExternalDriveFile = async (rawDriveRef: string, tokenOverride?: string | null) => {
    const cleanedRef = (rawDriveRef || '').trim();
    const parsedId = extractDriveFileId(cleanedRef) || cleanedRef;
    if (!parsedId) {
      isInitialUrlLaunchPendingRef.current = false;
      return;
    }

    if (!navigator.onLine) {
      isInitialUrlLaunchPendingRef.current = false;
      showToast(
        lang === 'it'
          ? 'Modalità offline: impossibile aprire file Google Drive senza connessione internet.'
          : 'Offline mode: cannot open Google Drive files without an internet connection.',
        'error'
      );
      return;
    }

    setIsLoadingDrive(true);
    try {
      let resolved;
      try {
        resolved = await runWithDriveAuth(
          (tok) => resolveAndReadDriveReference(cleanedRef, tok, { lang, allowRawId: true }),
          { tokenOverride }
        );
      } catch (err: any) {
        if (err?.code === 'NO_DRIVE_AUTH') {
          isInitialUrlLaunchPendingRef.current = false;
          setPendingDriveBar({
            kind: 'open',
            fileId: parsedId,
            rawRef: cleanedRef,
            reason: driveUser ? 'expired' : 'auth_required',
            isConnecting: false,
          });
          showToast(
            lang === 'it'
              ? 'Sessione Google Drive richiesta: clicca "Accedi e apri" nella barra in alto.'
              : 'Google Drive sign-in required: click "Sign in & open" in the top banner.',
            'info'
          );
          return;
        }
        throw err;
      }

      setPendingDriveBar(null);
      setPendingPosixBar(null);
      try {
        sessionStorage.removeItem('livia_pending_drive_launch');
      } catch {}

      setVirtualFiles((prev) => {
        const exists = prev.some((f) => f.name.toLowerCase() === resolved.filename.toLowerCase());
        if (exists) {
          return prev.map((f) =>
            f.name.toLowerCase() === resolved.filename.toLowerCase()
              ? { ...f, content: resolved.content, format: resolved.format }
              : f
          );
        }
        return [...prev, { name: resolved.filename, format: resolved.format, content: resolved.content }];
      });

      isInitialUrlLaunchPendingRef.current = false;
      openBuffer({
        filename: resolved.filename,
        content: resolved.content,
        format: resolved.format,
        source: 'drive',
        driveFileId: resolved.fileId,
        posixPath: null,
      });
      setActiveDriveReadOnly(resolved.canEdit === false);

      if (
        resolved.filename === '.lvarc' ||
        resolved.filename.endsWith('.lvarc') ||
        resolved.filename.endsWith('.lvarc.txt')
      ) {
        reloadLvarc(resolved.content);
      }

      showToast(
        resolved.canEdit === false
          ? lang === 'it'
            ? `Aperto "${resolved.filename}" da Google Drive in sola lettura (account senza permessi di modifica).`
            : `Opened "${resolved.filename}" from Google Drive in read-only mode (account cannot edit).`
          : lang === 'it'
          ? `Aperto "${resolved.filename}" da Google Drive (:w salva direttamente su Drive).`
          : `Opened "${resolved.filename}" from Google Drive (:w saves directly to Drive).`,
        resolved.canEdit === false ? 'info' : 'success'
      );
    } catch (err: any) {
      isInitialUrlLaunchPendingRef.current = false;
      setPendingDriveBar(null);
      showToast(
        err?.message ||
          (lang === 'it'
            ? `Impossibile aprire il file Google Drive (ID: ${parsedId}).`
            : `Cannot open Google Drive file (ID: ${parsedId}).`),
        'error'
      );
    } finally {
      setIsLoadingDrive(false);
    }
  };

  // Always keep fresh callbacks for window.launchQueue
  const launchHandlersRef = useRef({
    openHandles: openLaunchedFileHandles,
    openUrlPath: openExternalFilePath,
    openUrlDrive: openExternalDriveFile,
  });
  launchHandlersRef.current = {
    openHandles: openLaunchedFileHandles,
    openUrlPath: openExternalFilePath,
    openUrlDrive: openExternalDriveFile,
  };
  const lastHandledUrlLaunchRef = useRef<string | null>(null);

  const cleanFileParamsFromAddressBar = () => {
    try {
      const url = new URL(window.location.href);
      let changed = false;
      for (const k of ['file', 'path', 'open', 'e', 'drive', 'gdrive', 'win', 'sudoTarget']) {
        if (url.searchParams.has(k)) {
          url.searchParams.delete(k);
          changed = true;
        }
      }
      if (url.hash) {
        const hashClean = url.hash.replace(/^#\/?/, '');
        if (hashClean.includes('=')) {
          const hp = new URLSearchParams(hashClean);
          let hashChanged = false;
          for (const k of ['file', 'path', 'open', 'e', 'drive', 'gdrive', 'win', 'sudoTarget', 'bridgePort', 'bridgeToken', 'bridgeFullFs']) {
            if (hp.has(k)) {
              hp.delete(k);
              hashChanged = true;
            }
          }
          if (hashChanged) {
            const rest = hp.toString();
            url.hash = rest ? `#${rest}` : '';
            changed = true;
          }
        }
      }
      if (changed) {
        const nextUrl = `${url.pathname}${url.search}${url.hash}`;
        window.history.replaceState({}, document.title, nextUrl || '/');
      }
    } catch {}
  };

  // Clean up detached sudo live-sync staging directory when switching files or closing the window
  useEffect(() => {
    if (activeSudoStagingRef.current && activePosixPath !== activeSudoStagingRef.current) {
      notifySudoSessionClose(activeSudoStagingRef.current);
      activeSudoStagingRef.current = null;
      setActiveSudoTarget(null);
    }
  }, [activePosixPath]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleUnload = () => {
      if (activeSudoStagingRef.current) {
        notifySudoSessionClose(activeSudoStagingRef.current);
      }
    };
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
    };
  }, []);

  // PWA File Handling API (launchQueue) + URL ?file= / ?drive= launch support
  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Bootstrap POSIX Bridge credentials passed via client-side URL hash (e.g., livia-open -f isolated profile)
    bootstrapLocalBridgeFromUrlHash();

    const triggerUrlPath = (rawUrl: string) => {
      if (rawUrl && rawUrl !== window.location.href) {
        bootstrapLocalBridgeFromUrlHash(rawUrl);
      }

      // 1. Check for Google Drive launch (?drive=<id>, #drive=<id>, or ?file=gdrive:<id>)
      const driveRef = extractLaunchDriveRefFromUrl(rawUrl);
      if (driveRef) {
        const launchKey = `drive|${driveRef}`;
        if (lastHandledUrlLaunchRef.current === launchKey) return true;
        lastHandledUrlLaunchRef.current = launchKey;
        cleanFileParamsFromAddressBar();
        launchHandlersRef.current.openUrlDrive(driveRef).finally(() => {
          setTimeout(() => {
            if (lastHandledUrlLaunchRef.current === launchKey) {
              lastHandledUrlLaunchRef.current = null;
            }
          }, 1200);
        });
        return true;
      }

      // 2. Local POSIX file launch (?file=/path/to/file)
      const targetPath = extractLaunchFilePathFromUrl(rawUrl);
      if (!targetPath) return false;
      const sudoTarget = extractSudoTargetFromUrl(rawUrl);
      const launchKey = `${targetPath}|${sudoTarget || ''}`;
      if (lastHandledUrlLaunchRef.current === launchKey) return true;
      lastHandledUrlLaunchRef.current = launchKey;
      cleanFileParamsFromAddressBar();
      launchHandlersRef.current.openUrlPath(targetPath, sudoTarget).finally(() => {
        setTimeout(() => {
          if (lastHandledUrlLaunchRef.current === launchKey) {
            lastHandledUrlLaunchRef.current = null;
          }
        }, 1200);
      });
      return true;
    };

    if (window.launchQueue && typeof window.launchQueue.setConsumer === 'function') {
      window.launchQueue.setConsumer(async (launchParams) => {
        if (launchParams?.files && launchParams.files.length > 0) {
          await launchHandlersRef.current.openHandles(launchParams.files);
          return;
        }
        if (launchParams?.targetURL) {
          triggerUrlPath(launchParams.targetURL);
        }
      });
    }

    // Also handle direct URL launches (?drive=, ?file=, ?path=, ?open=, ?e=) outside launchQueue
    triggerUrlPath(window.location.href);

    const onHashChange = () => {
      bootstrapLocalBridgeFromUrlHash();
      triggerUrlPath(window.location.href);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Export to Microsoft Word (.docx) helper
  const handleExportDocx = async () => {
    try {
      showToast(lang === 'it' ? 'Generazione documento Word (.docx)...' : 'Generating Word document (.docx)...', 'info');
      const { exportToDocx } = await import('./utils/docxExport');
      const baseName = filename.includes('.') ? filename.substring(0, filename.lastIndexOf('.')) : filename;
      const docxName = `${baseName || 'documento'}.docx`;
      await exportToDocx(docxName, content);
      showToast(
        lang === 'it' 
          ? `Documento esportato in Word ("${docxName}") con successo!` 
          : `Document exported to Word ("${docxName}") successfully!`, 
        'success'
      );
    } catch (err: any) {
      console.error('DOCX export error:', err);
      showToast(
        lang === 'it' 
          ? `Impossibile esportare in DOCX: ${err?.message || ''}` 
          : `Failed to export to DOCX: ${err?.message || ''}`, 
        'error'
      );
    }
  };

  // Export to PDF helper
  const handleExportPDF = async () => {
    try {
      showToast(lang === 'it' ? 'Generazione PDF formattato...' : 'Generating formatted PDF...', 'info');
      await exportToPDF(filename, content, includePdfHeader);
      showToast(lang === 'it' ? 'Documento esportato in PDF con successo!' : 'Document exported to PDF successfully!', 'success');
    } catch (err) {
      console.error('PDF export error:', err);
      showToast(lang === 'it' ? 'Impossibile esportare in PDF.' : 'Failed to export to PDF.', 'error');
    }
  };

  // Export to LaTeX (.tex) helper
  const handleExportTex = () => {
    try {
      const baseName = filename.substring(0, filename.lastIndexOf('.')) || filename;
      const texFilename = `${baseName}.tex`;
      const texContent = convertToLaTeX(filename, content, format);
      const blob = new Blob([texContent], { type: 'text/plain;charset=utf-8' });
      downloadBlob(blob, texFilename);
      showToast(lang === 'it' ? `Documento esportato in LaTeX ("${texFilename}") con successo!` : `Document exported to LaTeX ("${texFilename}") successfully!`, 'success');
    } catch (err) {
      showToast(lang === 'it' ? 'Impossibile esportare in LaTeX.' : 'Failed to export to LaTeX.', 'error');
    }
  };

  // Export to Markdown (.md) helper
  const handleExportMd = () => {
    try {
      const baseName = filename.substring(0, filename.lastIndexOf('.')) || filename;
      const mdFilename = `${baseName}.md`;
      const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
      downloadBlob(blob, mdFilename);
      showToast(lang === 'it' ? `Documento esportato in Markdown ("${mdFilename}") con successo!` : `Document exported to Markdown ("${mdFilename}") successfully!`, 'success');
    } catch (err) {
      showToast(lang === 'it' ? 'Impossibile esportare in Markdown.' : 'Failed to export to Markdown.', 'error');
    }
  };

  // Callback when user loads raw text, code template or custom file
  const handleLoadContent = (newContent: string, newName: string, newFormat: FileFormat) => {
    setVirtualFiles(prev => {
      const existing = prev.find(f => f.name === newName);
      if (existing) {
        return prev.map(f => f.name === newName ? { ...f, content: newContent, format: newFormat } : f);
      } else {
        return [...prev, { name: newName, format: newFormat, content: newContent }];
      }
    });
    openBuffer({
      filename: newName,
      content: newContent,
      format: newFormat,
      source: 'local',
    });
    showToast(`Caricato documento: ${newName}`, 'info');
  };

  return (
    <div className="flex-1 w-full h-full flex flex-col bg-gray-50 dark:bg-[#0D0F12] transition-colors duration-200 overflow-hidden min-h-0">
      
      {/* Toast Alert Box */}
      {toast && (
        <div 
          className={`fixed top-4 right-4 z-[9999] flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg border transition-all duration-300 font-sans ${
            toast.type === 'success' 
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/90 dark:text-emerald-300 dark:border-emerald-850'
              : toast.type === 'error'
              ? 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/90 dark:text-red-300 dark:border-red-850'
              : 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-[#16181D] dark:text-blue-300 dark:border-[#2D2D2D]'
          }`}
          id="system-toast"
        >
          <Sparkles size={16} className={toast.type === 'success' ? 'text-emerald-500' : 'text-blue-500'} />
          <span className="text-xs font-semibold">{toast.message}</span>
        </div>
      )}

      {/* Primary Navigation / Toolbar */}
      <Toolbar
        filename={filename}
        setFilename={setFilename}
        format={format}
        setFormat={setFormat}
        onLoadContent={handleLoadContent}
        onImportFileAction={(content, name, format) => setPendingFileAction({ source: 'local', name, localContent: content, localFormat: format })}
        onOpenDrivePicker={() => {
          if (!isOnline) {
            showToast(lang === 'it' ? 'Modalità offline: Google Drive non disponibile.' : 'Offline mode: Google Drive unavailable.', 'error');
            return;
          }
          setDrivePickerFilter('all');
          setIsDriveFullScreen(true);
        }}
        onOpenDocsPicker={() => {
          if (!isOnline) {
            showToast(lang === 'it' ? 'Modalità offline: Google Docs non disponibile.' : 'Offline mode: Google Docs unavailable.', 'error');
            return;
          }
          setDrivePickerFilter('docs');
          setIsDriveFullScreen(true);
        }}
        onExportPDF={handleExportPDF}
        onExportTex={handleExportTex}
        onExportMd={handleExportMd}
        onExportDocx={handleExportDocx}
        onSaveFile={handleSaveFile}
        onCopyAll={handleCopyAll}
        theme={theme}
        setTheme={setTheme}
        lang={lang}
        setLang={setLang}
        includePdfHeader={includePdfHeader}
        setIncludePdfHeader={setIncludePdfHeader}
        onOpenGoogleDocsModal={() => setIsGoogleDocsModalOpen(true)}
        onOpenDriveIconsModal={() => setIsDriveIconsModalOpen(true)}
        onOpenPrivacyModal={() => setIsPrivacyModalOpen(true)}
        onOpenInfoModal={() => setIsInfoModalOpen(true)}
        showCheatsheet={showCheatsheet}
        setShowCheatsheet={setShowCheatsheet}
        showAuxiliaryKeyboard={showAuxiliaryKeyboard}
        setShowAuxiliaryKeyboard={setShowAuxiliaryKeyboard}
        sidebarTab={sidebarTab}
        isHeaderCollapsed={isHeaderCollapsed}
        setIsHeaderCollapsed={setIsHeaderCollapsed}
        onOpenGuide={() => {
          if (showCheatsheet && sidebarTab === 'guide') {
            setShowCheatsheet(false);
          } else {
            setShowCheatsheet(true);
            setSidebarTab('guide');
          }
        }}
        onOpenSettingsModal={() => setIsSettingsModalOpen(true)}
        onOpenAiAssistant={handleOpenAiAssistant}
        onOpenUrlImport={() => {
          if (!isOnline) {
            showToast(lang === 'it' ? 'Modalità offline: Import da URL non disponibile.' : 'Offline mode: URL import unavailable.', 'error');
            return;
          }
          setIsUrlImportModalOpen(true);
        }}
        onOpenPosixModal={() => {
          setInitialPosixModalPath('');
          setInitialPosixModalAction('open');
          setIsPosixModalOpen(true);
        }}
        activePosixPath={activePosixPath}
        activeSudoTarget={activeSudoTarget}
        activeDriveReadOnly={activeDriveReadOnly}
        activeDriveUserEmail={driveUser?.email || null}
        isOnline={isOnline}
        isMobilePlatform={isMobilePlatform}
        mobileTabs={mobileTabs}
        activeMobileTabId={activeMobileTabId}
        onSelectMobileTab={handleSelectMobileTab}
        onCloseMobileTab={handleCloseMobileTab}
        onNewMobileTab={handleNewMobileTab}
        onQuitAllMobileTabs={(force) => handleQuitAllBuffers(Boolean(force), { saveAll: false })}
      />

      {/* Main Workspace Frame */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-1 sm:p-4 flex flex-col lg:flex-row gap-2 sm:gap-4 overflow-hidden min-h-0 min-w-0">
        
        
        {/* Vim Editor Canvas Container */}
        <div className="flex-1 flex flex-col bg-white dark:bg-[#0D0F12] rounded-2xl border border-gray-200 dark:border-[#2D2D2D] shadow-sm overflow-hidden transition-all min-h-0 min-w-0">
          
          {/* AI Model & Profile Control Header Bar */}
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-gray-100 dark:border-[#202530] bg-gray-50/90 dark:bg-[#12151B] text-xs shrink-0 flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={isOnline ? handleOpenAiAssistant : undefined}
                disabled={!isOnline}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold text-[11px] shadow-xs transition-all ${
                  isOnline
                    ? 'bg-linear-to-r from-emerald-600 to-indigo-600 hover:from-emerald-500 hover:to-indigo-500 text-white cursor-pointer active:scale-95'
                    : 'bg-gray-200 dark:bg-[#1C2029] text-gray-500 dark:text-zinc-500 border border-gray-300 dark:border-[#2D2D2D] opacity-60 cursor-not-allowed'
                }`}
                title={
                  isOnline
                    ? (lang === 'it' ? 'Apri Assistente IA LiViA (Gemini)' : 'Open LiViA AI Assistant (Gemini)')
                    : (lang === 'it' ? 'Assistente IA non disponibile offline (richiede connessione internet)' : 'AI Assistant unavailable offline (requires internet connection)')
                }
                id="ai-bar-open-btn"
              >
                <Sparkles size={12} />
                <span>{lang === 'it' ? 'Assistente IA' : 'AI Assistant'}</span>
              </button>

              {/* Active Model Selector (Dynamic + Live Refresh) */}
              <div className="flex items-center gap-1 bg-white dark:bg-[#1A1E26] border border-gray-200 dark:border-[#2C313C] rounded-lg px-2 py-0.5 shadow-2xs">
                <span className="text-[10px] font-bold text-gray-500 dark:text-zinc-400 uppercase tracking-wider hidden sm:inline">
                  {lang === 'it' ? 'Modello:' : 'Model:'}
                </span>
                <select
                  value={activeAiModel}
                  onChange={(e) => handleSelectAiModel(e.target.value)}
                  className="bg-transparent text-[11px] font-bold text-gray-800 dark:text-zinc-200 outline-none cursor-pointer border-none max-w-[220px]"
                  title={lang === 'it' ? 'Seleziona modello Gemini (aggiornabile da API o Impostazioni)' : 'Select Gemini Model (syncable via API or Settings)'}
                  id="ai-bar-model-select"
                >
                  {availableAiModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id === 'gemini-helium'
                        ? '⚡ '
                        : m.id === 'gemini-4-neon'
                          ? '🧠 '
                          : m.id === 'gemini-4-carbon'
                            ? '🔥 '
                            : m.source === 'custom'
                              ? '✨ '
                              : '🔹 '}
                      {m.label} ({m.id})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleQuickSyncAiModels}
                  disabled={!isOnline || isSyncingTopModels}
                  className="p-0.5 text-gray-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  title={
                    isOnline
                      ? (lang === 'it' ? 'Aggiorna elenco modelli direttamente da Google Gemini API' : 'Refresh model list directly from Google Gemini API')
                      : (lang === 'it' ? 'Non disponibile offline' : 'Unavailable offline')
                  }
                  id="ai-bar-sync-models-btn"
                >
                  <RefreshCw size={11} className={isSyncingTopModels ? 'animate-spin' : ''} />
                </button>
              </div>

              {/* AI Profile Selector (if available) */}
              {aiProfiles.length > 0 && (
                <div className="flex items-center gap-1 bg-purple-50/80 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/40 rounded-lg px-2 py-0.5">
                  <span className="text-[10px] font-bold text-purple-700 dark:text-purple-400 uppercase tracking-wider hidden sm:inline">
                    Gem:
                  </span>
                  <select
                    value={activeAiProfileId || ''}
                    onChange={(e) => setActiveAiProfileId(e.target.value || null)}
                    className="bg-transparent text-[11px] font-bold text-purple-800 dark:text-purple-300 outline-none cursor-pointer border-none"
                  >
                    <option value="">{lang === 'it' ? 'Standard' : 'Standard'}</option>
                    {aiProfiles.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(true)}
                className="text-[11px] text-gray-500 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-zinc-100 flex items-center gap-1 cursor-pointer transition-colors"
                title={lang === 'it' ? 'Gestisci API Key e modelli nelle impostazioni' : 'Manage API Key and models in settings'}
              >
                <Settings size={12} />
                <span className="hidden sm:inline">{lang === 'it' ? 'Configura Chiave' : 'Configure Key'}</span>
              </button>
            </div>
          </div>

          {/* Slim 1-click Google Drive reconnect banner for CLI (?drive=<id>) & deferred saves (:w/:wq) */}
          {pendingDriveBar && (
            <div
              id="pending-drive-auth-banner"
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-blue-50 dark:bg-blue-950/45 border-b border-blue-200 dark:border-blue-800/60 text-xs shrink-0"
            >
              <div className="flex items-center gap-2 min-w-0 text-blue-950 dark:text-blue-100">
                <Cloud size={14} className="text-blue-600 dark:text-[#8AB4F8] shrink-0" />
                <span className="truncate font-mono text-[11px]">
                  {pendingDriveBar.kind === 'save'
                    ? lang === 'it'
                      ? `Sessione Google Drive scaduta — riconnetti per salvare "${pendingDriveBar.savePayload?.filename || pendingDriveBar.rawRef}"`
                      : `Google Drive session expired — reconnect to save "${pendingDriveBar.savePayload?.filename || pendingDriveBar.rawRef}"`
                    : pendingDriveBar.reason === 'expired'
                    ? lang === 'it'
                      ? `Sessione Google Drive scaduta — accedi per aprire il file (${pendingDriveBar.fileId.slice(0, 14)}${pendingDriveBar.fileId.length > 14 ? '…' : ''})`
                      : `Google Drive session expired — sign in to open file (${pendingDriveBar.fileId.slice(0, 14)}${pendingDriveBar.fileId.length > 14 ? '…' : ''})`
                    : lang === 'it'
                    ? `Accesso Google Drive richiesto per aprire il file (${pendingDriveBar.fileId.slice(0, 14)}${pendingDriveBar.fileId.length > 14 ? '…' : ''})`
                    : `Google Drive sign-in required to open file (${pendingDriveBar.fileId.slice(0, 14)}${pendingDriveBar.fileId.length > 14 ? '…' : ''})`}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  id="pending-drive-signin-btn"
                  disabled={pendingDriveBar.isConnecting}
                  onClick={async () => {
                    const target = pendingDriveBar;
                    if (!target) return;
                    setPendingDriveBar((prev) => (prev ? { ...prev, isConnecting: true } : null));
                    if (target.kind === 'open') {
                      try {
                        sessionStorage.setItem('livia_pending_drive_launch', target.rawRef);
                      } catch {}
                    }
                    try {
                      const authRes = await googleSignIn();
                      if (authRes?.accessToken) {
                        setDriveUser(authRes.user);
                        setDriveToken(authRes.accessToken);
                        if (target.kind === 'save' && target.savePayload) {
                          const snap = target.savePayload;
                          setPendingDriveBar(null);
                          try {
                            const saved = await saveToDrive(
                              authRes.accessToken,
                              snap.filename,
                              snap.content,
                              snap.fileId,
                              snap.parentFolderId,
                              snap.mimeType,
                              { force: snap.force, lang }
                            );
                            setActiveDriveFileId(saved.id);
                            setActiveDriveReadOnly(saved.canEdit === false);
                            lastSavedSnapshotRef.current = { filename: saved.name, content: snap.content };
                            if (isMobilePlatformRef.current) {
                              setMobileTabs((prev) => {
                                const next = markMobileTabSaved(
                                  prev,
                                  activeMobileTabIdRef.current || saved.name,
                                  snap.content,
                                  { driveFileId: saved.id }
                                );
                                mobileTabsRef.current = next;
                                return next;
                              });
                            }
                            showToast(
                              lang === 'it'
                                ? `File "${saved.name}" salvato su Google Drive!`
                                : `File "${saved.name}" saved to Google Drive!`,
                              'success'
                            );
                            if (snap.closeAfterSave) {
                              closeLiviaWindow({ afterWrite: true });
                            }
                          } catch (saveErr: any) {
                            if (saveErr?.code === 'DRIVE_CONFLICT' && saveErr?.conflict) {
                              setDriveConflict({
                                ...(saveErr.conflict as DriveConflictInfo),
                                localContent: snap.content,
                                closeAfterSave: snap.closeAfterSave,
                              });
                            } else {
                              if (saveErr?.code === 'DRIVE_READ_ONLY') setActiveDriveReadOnly(true);
                              showToast(
                                saveErr?.message ||
                                  (lang === 'it'
                                    ? 'Errore durante il salvataggio su Google Drive.'
                                    : 'Error saving to Google Drive.'),
                                'error'
                              );
                            }
                          }
                        } else {
                          await openExternalDriveFile(target.rawRef, authRes.accessToken);
                        }
                      } else {
                        setPendingDriveBar((prev) => (prev ? { ...prev, isConnecting: false } : null));
                      }
                    } catch (err: any) {
                      setPendingDriveBar((prev) => (prev ? { ...prev, isConnecting: false } : null));
                      showToast(
                        err?.message ||
                          (lang === 'it'
                            ? 'Accesso Google Drive annullato o non riuscito.'
                            : 'Google Drive sign-in cancelled or failed.'),
                        'error'
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-[11px] shadow-xs active:scale-95 transition-all cursor-pointer"
                >
                  <Cloud size={12} />
                  <span>
                    {pendingDriveBar.isConnecting
                      ? lang === 'it'
                        ? 'Connessione...'
                        : 'Connecting...'
                      : pendingDriveBar.kind === 'save'
                      ? lang === 'it'
                        ? 'Riconnetti e salva'
                        : 'Reconnect & save'
                      : lang === 'it'
                      ? 'Accedi e apri'
                      : 'Sign in & open'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      sessionStorage.removeItem('livia_pending_drive_launch');
                    } catch {}
                    setPendingDriveBar(null);
                  }}
                  className="p-1 rounded-md text-blue-700/70 dark:text-blue-300/70 hover:text-blue-950 dark:hover:text-white hover:bg-blue-100 dark:hover:bg-blue-900/40 cursor-pointer"
                  title={lang === 'it' ? 'Chiudi avviso' : 'Dismiss'}
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          )}

          {/* Slim 1-line inline POSIX bar for :e / :r / :tear */}
          {pendingPosixBar && (() => {
            const targetClass = classifyPosixTargetPath(pendingPosixBar.path);
            const folderLabel = pendingPosixBar.mountName || targetClass.parentDirName;
            const isDirectHome = targetClass.isDirectHomeRootFile;
            const preferUniversal =
              pendingPosixBar.kind === 'universal_mount' ||
              (!isDirectHome && targetClass.isSystemBlockedDirectoryMount);
            const cmdLabel = pendingPosixBar.action === 'open' ? ':e' : pendingPosixBar.action === 'read' ? ':r' : ':tear';
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-800/60 text-xs shrink-0">
                <div className="flex items-center gap-2 min-w-0 text-emerald-950 dark:text-emerald-100">
                  <Terminal size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="truncate font-mono text-[11px]">
                    {pendingPosixBar.kind === 'reauth'
                      ? lang === 'it'
                        ? `Cartella "${folderLabel}" già autorizzata — conferma l'accesso per aprire ${pendingPosixBar.path}`
                        : `Folder "${folderLabel}" already authorized — confirm access to open ${pendingPosixBar.path}`
                      : pendingPosixBar.kind === 'stale_snapshot'
                      ? lang === 'it'
                        ? `"${folderLabel}" non contiene ancora ${targetClass.filename} — aggiorna la cartella o scegli il file.`
                        : `"${folderLabel}" does not include ${targetClass.filename} yet — refresh the folder or pick the file.`
                      : isDirectHome
                      ? lang === 'it'
                        ? `Seleziona ${targetClass.filename} in $HOME per aprirlo con ${cmdLabel}`
                        : `Select ${targetClass.filename} in $HOME to open with ${cmdLabel}`
                      : lang === 'it'
                      ? `Autorizza "${folderLabel}" una volta per aprire ${pendingPosixBar.path} e tutti i suoi file con ${cmdLabel}`
                      : `Authorize "${folderLabel}" once to open ${pendingPosixBar.path} and all its files with ${cmdLabel}`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {pendingPosixBar.kind === 'reauth' && pendingPosixBar.mountId && (
                    <button
                      type="button"
                      onClick={async () => {
                        const target = pendingPosixBar;
                        const ok = await reauthorizeMountedDirectory(target.mountId!);
                        if (ok) {
                          setPendingPosixBar(null);
                          try {
                            await handleExecutePosixAction(target.path, target.action);
                          } catch (e: any) {
                            showToast(e?.message || (lang === 'it' ? `File non trovato: ${target.path}` : `File not found: ${target.path}`), 'error');
                          }
                        } else {
                          showToast(lang === 'it' ? 'Permesso non concesso dal browser.' : 'Permission not granted by browser.', 'error');
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                    >
                      {lang === 'it' ? `Consenti "${folderLabel}" e apri` : `Allow "${folderLabel}" & open`}
                    </button>
                  )}

                  {(pendingPosixBar.kind === 'mount' || pendingPosixBar.kind === 'universal_mount' || pendingPosixBar.kind === 'stale_snapshot') && (
                    <>
                      {isDirectHome ? (
                        <button
                          type="button"
                          onClick={async () => {
                            const target = pendingPosixBar;
                            try {
                              const bound = await promptAndBindSinglePosixFile(target.path, { multiple: true });
                              setPendingPosixBar(null);
                              await applyResolvedPosixFile(bound, target.action);
                            } catch (err: any) {
                              if (err?.name === 'AbortError') return;
                              showToast(err?.message || (lang === 'it' ? 'Selezione file annullata.' : 'File selection cancelled.'), 'info');
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                        >
                          {lang === 'it' ? `Seleziona ${targetClass.filename}` : `Select ${targetClass.filename}`}
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              const target = pendingPosixBar;
                              try {
                                const { meta, resolvedFile } = await mountLiveDirectoryForPath(target.path, {
                                  preferUniversal,
                                });
                                setPendingPosixBar(null);
                                if (resolvedFile) {
                                  await applyResolvedPosixFile(resolvedFile, target.action);
                                } else {
                                  showToast(
                                    lang === 'it'
                                      ? `Cartella "${meta.name}" autorizzata${meta.indexedFileCount !== undefined ? ` (${meta.indexedFileCount} file)` : ''}, ma "${targetClass.filename}" non è presente al suo interno.`
                                      : `Folder "${meta.name}" authorized${meta.indexedFileCount !== undefined ? ` (${meta.indexedFileCount} files)` : ''}, but "${targetClass.filename}" was not found inside it.`,
                                    'info'
                                  );
                                }
                              } catch (err: any) {
                                if (err?.name === 'AbortError') return;
                                if (err?.code === 'USE_UNIVERSAL_MOUNT') {
                                  setPendingPosixBar({ ...target, kind: 'universal_mount' });
                                  showToast(
                                    lang === 'it'
                                      ? `Clicca su "Autorizza ${folderLabel}" per selezionare la cartella senza restrizioni.`
                                      : `Click "Authorize ${folderLabel}" to select the folder without restrictions.`,
                                    'info'
                                  );
                                } else {
                                  showToast(err?.message || (lang === 'it' ? 'Impossibile autorizzare la cartella.' : 'Could not authorize folder.'), 'error');
                                }
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                          >
                            {pendingPosixBar.kind === 'stale_snapshot'
                              ? lang === 'it'
                                ? `Aggiorna "${folderLabel}"`
                                : `Refresh "${folderLabel}"`
                              : lang === 'it'
                              ? `Autorizza "${folderLabel}"`
                              : `Authorize "${folderLabel}"`}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const target = pendingPosixBar;
                              try {
                                const bound = await promptAndBindSinglePosixFile(target.path, { multiple: true });
                                setPendingPosixBar(null);
                                await applyResolvedPosixFile(bound, target.action);
                              } catch (err: any) {
                                if (err?.name === 'AbortError') return;
                                showToast(err?.message || (lang === 'it' ? 'Selezione file annullata.' : 'File selection cancelled.'), 'info');
                              }
                            }}
                            className="px-2 py-1 rounded bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-[11px] font-medium cursor-pointer transition-colors"
                          >
                            {lang === 'it' ? 'Apri file' : 'Pick file'}
                          </button>
                        </>
                      )}
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const target = pendingPosixBar;
                      setInitialPosixModalPath(target.path);
                      setInitialPosixModalAction(target.action);
                      setIsPosixModalOpen(true);
                    }}
                    className="px-2 py-1 rounded bg-emerald-900/20 dark:bg-emerald-900/50 hover:bg-emerald-900/30 dark:hover:bg-emerald-800/70 text-emerald-900 dark:text-emerald-200 border border-emerald-500/40 text-[11px] font-semibold cursor-pointer transition-colors"
                    title={
                      lang === 'it'
                        ? 'Attiva il Bridge Locale (127.0.0.1) per aprire e salvare qualsiasi file con :e / :w senza finestre grafiche'
                        : 'Enable Local Bridge (127.0.0.1) to open and save any file with :e / :w with zero browser dialogs'
                    }
                  >
                    {lang === 'it' ? 'Bridge Locale (:e diretto)' : 'Local Bridge (Direct :e)'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setPendingPosixBar(null)}
                    className="p-1 text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-100 cursor-pointer"
                    title={lang === 'it' ? 'Chiudi' : 'Dismiss'}
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
            );
          })()}

                    <VimEditor
            editorHandleRef={vimEditorHandleRef}
            content={content}
            setContent={handleEditorContentChange}
            format={format}
            filename={filename}
            fileSessionId={fileSessionId}
            theme={theme}
            onSyncClipboard={handleSyncClipboard}
            externalClipboardText={handleReadClipboard}
            showLineNumbers={showLineNumbers}
            setShowLineNumbers={setShowLineNumbers}
            wordWrap={wordWrap}
            editorFontSize={editorFontSize}
            setEditorFontSize={setEditorFontSize}
            syntaxHighlightOn={syntaxHighlightOn}
            setSyntaxHighlightOn={setSyntaxHighlightOn}
            onCursorChange={handleEditorCursorChange}
            onSaveFileState={async (rawName, fileContent, saveOptions) => {
              const cleanName = rawName.replace(/^["']|["']$/g, '').trim();
              const explicitDriveId = extractDriveFileId(cleanName);
              const name = explicitDriveId ? filename : (cleanName.split(/[\/\\]/).pop() || cleanName);
              const val = sanitizeText(fileContent);
              const forceSave = Boolean(saveOptions?.force);
              const closeAfterSave = Boolean(saveOptions?.closeAfterSave);

              // 1. Check if saving to Google Drive (via explicit Drive URL/ID in :w <ref> or active Drive file)
              const isSavingCurrentBuffer = name.toLowerCase() === filename.toLowerCase();
              const driveInfo =
                (explicitDriveId ? getActiveDriveInfoById(explicitDriveId) : null) ||
                (isSavingCurrentBuffer && activeDriveFileId ? getActiveDriveInfoById(activeDriveFileId) : null) ||
                getActiveDriveInfoForFilename(name);
              const targetDriveId = explicitDriveId || (isSavingCurrentBuffer ? activeDriveFileId : null) || driveInfo?.fileId || null;

              if (targetDriveId) {
                const targetParent =
                  driveInfo?.parentFolderId || (currentDriveFolderId === 'root' ? null : currentDriveFolderId);
                try {
                  const savedDrive = await runWithDriveAuth((tok) =>
                    saveToDrive(
                      tok,
                      name,
                      val,
                      targetDriveId,
                      targetParent,
                      driveInfo?.mimeType,
                      { force: forceSave, lang }
                    )
                  );
                  setActiveDriveFileId(savedDrive.id);
                  setActiveDriveReadOnly(savedDrive.canEdit === false);
                  setVirtualFiles(prev => {
                    const existing = prev.find(f => f.name.toLowerCase() === name.toLowerCase());
                    if (existing) {
                      return prev.map(f => f.name.toLowerCase() === name.toLowerCase() ? { ...f, content: val } : f);
                    }
                    const ext = name.split('.').pop()?.toLowerCase() || 'txt';
                    const formatMap: Record<string, FileFormat> = {
                      txt: 'txt', md: 'md', docx: 'docx', json: 'json', xml: 'xml', py: 'py', kt: 'kt', js: 'js', ts: 'ts', sh: 'bash', bash: 'bash', tex: 'tex', java: 'java', c: 'c', cpp: 'cpp', ly: 'ly', lilypond: 'ly', html: 'html', htm: 'html', css: 'css', sql: 'sql', rs: 'rs', go: 'go'
                    };
                    return [...prev, { name, format: formatMap[ext] || 'txt', content: val }];
                  });
                  if (isSavingCurrentBuffer) {
                    setContent(val);
                    lastSavedSnapshotRef.current = { filename: name, content: val };
                  }
                  if (isMobilePlatformRef.current) {
                    setMobileTabs((prev) => {
                      const next = markMobileTabSaved(
                        prev,
                        isSavingCurrentBuffer ? activeMobileTabIdRef.current || name : name,
                        val,
                        { driveFileId: savedDrive.id }
                      );
                      mobileTabsRef.current = next;
                      return next;
                    });
                  }
                  if (name === '.lvarc') {
                    reloadLvarc(val);
                  }
                  const okMsg =
                    lang === 'it'
                      ? `File "${savedDrive.name}" salvato su Google Drive (ID: ${savedDrive.id}).`
                      : `File "${savedDrive.name}" saved to Google Drive (ID: ${savedDrive.id}).`;
                  showToast(okMsg, 'success');
                  return { saved: true, message: okMsg };
                } catch (err: any) {
                  if (err?.code === 'DRIVE_CONFLICT' && err?.conflict) {
                    setDriveConflict({
                      ...(err.conflict as DriveConflictInfo),
                      localContent: val,
                      closeAfterSave,
                    });
                    return { saved: false, conflict: true, message: err.message };
                  }
                  if (err?.code === 'DRIVE_READ_ONLY') {
                    setActiveDriveReadOnly(true);
                    showToast(err.message, 'error');
                    return { saved: false, readOnly: true, message: err.message };
                  }
                  if (err?.code === 'NO_DRIVE_AUTH') {
                    setPendingDriveBar({
                      kind: 'save',
                      fileId: targetDriveId,
                      rawRef: name,
                      reason: 'expired',
                      isConnecting: false,
                      savePayload: {
                        filename: name,
                        content: val,
                        fileId: targetDriveId,
                        parentFolderId: targetParent,
                        mimeType: driveInfo?.mimeType,
                        force: forceSave,
                        closeAfterSave,
                      },
                    });
                    const authMsg =
                      lang === 'it'
                        ? 'Sessione Google Drive scaduta: clicca "Riconnetti e salva" nella barra in alto.'
                        : 'Google Drive session expired: click "Reconnect & save" in the top banner.';
                    showToast(authMsg, 'info');
                    return { saved: false, message: authMsg };
                  }
                  if (
                    err?.code === 'UNSUPPORTED_DRIVE_DOCX' ||
                    err?.code === 'UNSUPPORTED_GOOGLE_MIME'
                  ) {
                    showToast(err.message, 'error');
                    return { saved: false, message: err.message };
                  }
                  console.warn('Google Drive write error:', err);
                  const errMsg =
                    err?.message ||
                    (lang === 'it'
                      ? 'Errore durante il salvataggio su Google Drive.'
                      : 'Error saving to Google Drive.');
                  showToast(errMsg, 'error');
                  return { saved: false, message: errMsg };
                }
              }

              setVirtualFiles(prev => {
                const existing = prev.find(f => f.name.toLowerCase() === name.toLowerCase());
                if (existing) {
                  return prev.map(f => f.name.toLowerCase() === name.toLowerCase() ? { ...f, content: val } : f);
                } else {
                  const ext = name.split('.').pop()?.toLowerCase() || 'txt';
                  const formatMap: Record<string, FileFormat> = {
                    txt: 'txt', md: 'md', docx: 'docx', json: 'json', xml: 'xml', py: 'py', kt: 'kt', js: 'js', ts: 'ts', sh: 'bash', bash: 'bash', tex: 'tex', java: 'java', c: 'c', cpp: 'cpp', ly: 'ly', lilypond: 'ly', html: 'html', htm: 'html', css: 'css', sql: 'sql', rs: 'rs', go: 'go'
                  };
                  return [...prev, { name, format: formatMap[ext] || 'txt', content: val }];
                }
              });
              if (isSavingCurrentBuffer) {
                setContent(val);
                lastSavedSnapshotRef.current = { filename: name, content: val };
              }
              if (isMobilePlatformRef.current) {
                setMobileTabs((prev) => {
                  const next = markMobileTabSaved(
                    prev,
                    isSavingCurrentBuffer ? activeMobileTabIdRef.current || name : name,
                    val
                  );
                  mobileTabsRef.current = next;
                  return next;
                });
              }
              if (name === '.lvarc') {
                reloadLvarc(val);
              }

              // 2. Also overwrite original POSIX file on disk if authorized or if a POSIX path was explicitly given to :w
              try {
                const targetForPosix = isPosixPathLike(cleanName) ? cleanName : name;
                const diskRes = await writePosixFile(targetForPosix, val);
                if (diskRes.writtenToDisk) {
                  setActivePosixPath(diskRes.posixPath);
                  const isSudoSync = Boolean(
                    activeSudoTarget &&
                      activeSudoStagingRef.current &&
                      diskRes.posixPath === activeSudoStagingRef.current
                  );
                  showToast(
                    isSudoSync
                      ? lang === 'it'
                        ? `Salvato e sincronizzato con SUDO su ${activeSudoTarget}!`
                        : `Saved and live-synced with SUDO to ${activeSudoTarget}!`
                      : lang === 'it'
                      ? `File "${name}" sovrascritto su disco (${diskRes.posixPath}) e salvato in archivio.`
                      : `File "${name}" overwritten on disk (${diskRes.posixPath}) and saved to workspace.`,
                    'success'
                  );
                  return { saved: true };
                }
              } catch (err) {
                console.warn('POSIX disk write fallback to virtual workspace:', err);
              }

              showToast(lang === 'it' ? `File "${name}" salvato nel workspace.` : `File "${name}" saved to workspace.`, 'success');
              return { saved: true };
            }}
            onReadFileState={async (rawName) => {
              const cleanName = rawName.replace(/^["']|["']$/g, '').trim();
              if (isDriveReferenceLike(cleanName)) {
                try {
                  const resolved = await runWithDriveAuth((tok) =>
                    resolveAndReadDriveReference(cleanName, tok, { lang })
                  );
                  return resolved.content;
                } catch (err: any) {
                  if (err?.code === 'NO_DRIVE_AUTH') {
                    setInitialPosixModalPath(cleanName);
                    setInitialPosixModalAction('read');
                    setIsPosixModalOpen(true);
                    showToast(
                      lang === 'it'
                        ? 'Accedi a Google Drive per inserire questo file tramite URL/ID.'
                        : 'Sign in to Google Drive to insert this file via URL/ID.',
                      'info'
                    );
                  } else {
                    showToast(err?.message || (lang === 'it' ? 'Errore lettura da Google Drive.' : 'Error reading from Google Drive.'), 'error');
                  }
                  return null;
                }
              }

              const baseName = cleanName.split(/[\/\\]/).pop() || cleanName;
              const pathLike = isPosixPathLike(cleanName);
              if (!pathLike) {
                const vFile = virtualFiles.find(f => f.name.toLowerCase() === cleanName.toLowerCase() || f.name.toLowerCase() === baseName.toLowerCase());
                if (vFile) return vFile.content;
              }
              try {
                const resolved = await resolveAndReadPosixFile(cleanName, { autoPromptFilePicker: pathLike });
                return resolved.content;
              } catch (err: any) {
                if (err?.code === 'PERMISSION_REAUTH_NEEDED') {
                  setPendingPosixBar({
                    path: cleanName,
                    action: 'read',
                    kind: 'reauth',
                    mountId: err.mountId,
                    mountName: err.mountName,
                  });
                  return null;
                }
                if (err?.code === 'FALLBACK_STALE_OR_MISSING') {
                  setPendingPosixBar({
                    path: cleanName,
                    action: 'read',
                    kind: 'stale_snapshot',
                    mountId: err.mountId,
                    mountName: err.mountName,
                  });
                  return null;
                }
                if (err?.code === 'NO_ROOT_AUTHORIZED' && pathLike) {
                  setPendingPosixBar({
                    path: cleanName,
                    action: 'read',
                    kind: 'mount',
                    mountName: classifyPosixTargetPath(cleanName).parentDirName,
                  });
                  return null;
                }
                if (pathLike) {
                  showToast(err?.message || (lang === 'it' ? `File POSIX non trovato: ${cleanName}` : `POSIX file not found: ${cleanName}`), 'error');
                  return null;
                }
                const fallbackFile = virtualFiles.find(f => f.name.toLowerCase() === cleanName.toLowerCase() || f.name.toLowerCase() === baseName.toLowerCase());
                return fallbackFile ? fallbackFile.content : null;
              }
            }}
            onCloseFileState={(force: boolean, options?: { afterWrite?: boolean; liveContent?: string }) => {
              const liveText = options?.liveContent !== undefined ? options.liveContent : contentRef.current;
              const activeName = filenameRef.current;

              // ============================================================
              // MOBILE PLATFORM: Multi-tab buffer close (:q returns to previous file; last tab closes LiViA)
              // ============================================================
              if (isMobilePlatformRef.current) {
                const syncedTabs = syncActiveTabDraft(
                  mobileTabsRef.current,
                  activeMobileTabIdRef.current,
                  {
                    filename: activeName,
                    format: formatRef.current,
                    content: liveText,
                    driveFileId: activeDriveFileIdRef.current,
                    posixPath: activePosixPathRef.current,
                  }
                );
                mobileTabsRef.current = syncedTabs;
                const activeTab =
                  syncedTabs.find((t) => t.id === activeMobileTabIdRef.current) || syncedTabs[0];

                const isModified = activeTab
                  ? isMobileTabDirty(activeTab)
                  : lastSavedSnapshotRef.current &&
                    lastSavedSnapshotRef.current.filename.toLowerCase() === activeName.toLowerCase()
                  ? sanitizeText(lastSavedSnapshotRef.current.content) !== sanitizeText(liveText)
                  : liveText.length > 0;

                if (!force && isModified) {
                  return {
                    success: false,
                    message:
                      lang === 'it'
                        ? 'Errore: Modifiche non salvate (usa :q! per scartare o :wq per salvare e chiudere)'
                        : 'Error: No write since last change (use :q! to discard or :wq to save and quit)',
                  };
                }

                // If more than 1 open tab exists on Mobile, close only the active tab and return to previous file
                if (activeTab && syncedTabs.length > 1) {
                  const res = closeMobileTabById(syncedTabs, activeTab.id, null, activeTab.id);
                  if (res.nextActiveTab) {
                    mobileTabsRef.current = res.tabs;
                    activeMobileTabIdRef.current = res.nextActiveTab.id;
                    setMobileTabs(res.tabs);
                    setActiveMobileTabId(res.nextActiveTab.id);
                    applyRestoredMobileTab(res.nextActiveTab);
                    return {
                      success: true,
                      message:
                        lang === 'it'
                          ? `Chiuso "${activeTab.filename}" — tornato a "${res.nextActiveTab.filename}" (${res.tabs.length} ${res.tabs.length === 1 ? 'scheda' : 'schede'})`
                          : `Closed "${activeTab.filename}" — returned to "${res.nextActiveTab.filename}" (${res.tabs.length} ${res.tabs.length === 1 ? 'tab' : 'tabs'})`,
                    };
                  }
                }

                // Last remaining tab on Mobile: close LiViA cleanly
                closeLiviaWindow({ afterWrite: options?.afterWrite });
                return {
                  success: true,
                  message: options?.afterWrite
                    ? lang === 'it'
                      ? 'Salvato — chiusura LiViA...'
                      : 'Saved — closing LiViA...'
                    : lang === 'it'
                    ? 'Ultimo file chiuso — chiusura LiViA...'
                    : 'Last file closed — closing LiViA...',
                  isEmptyHistory: true,
                };
              }

              // ============================================================
              // DESKTOP PLATFORM: Strictly single-window close (:q closes LiViA directly)
              // ============================================================
              const savedSnap = lastSavedSnapshotRef.current;
              const currentSaved = virtualFiles.find(f => f.name.toLowerCase() === activeName.toLowerCase());
              const isModified =
                savedSnap && savedSnap.filename.toLowerCase() === activeName.toLowerCase()
                  ? sanitizeText(savedSnap.content) !== sanitizeText(liveText)
                  : currentSaved
                  ? sanitizeText(currentSaved.content) !== sanitizeText(liveText)
                  : liveText.length > 0;

              if (!force && isModified) {
                return {
                  success: false,
                  message:
                    lang === 'it'
                      ? 'Errore: Modifiche non salvate (usa :q! per scartare o :wq per salvare e chiudere)'
                      : 'Error: No write since last change (use :q! to discard or :wq to save and quit)',
                };
              }

              closeLiviaWindow({ afterWrite: options?.afterWrite });
              return {
                success: true,
                message:
                  options?.afterWrite
                    ? lang === 'it'
                      ? 'Salvato — chiusura finestra...'
                      : 'Saved — closing window...'
                    : lang === 'it'
                    ? 'Chiusura finestra...'
                    : 'Closing window...',
                isEmptyHistory: true,
              };
            }}
            onQuitAllState={handleQuitAllBuffers}
            onCycleBufferState={handleCycleMobileBuffer}
            onTearFileState={async (rawTargetName) => {
              if (!rawTargetName) return { found: false, name: '' };
              const cleanTarget = rawTargetName.replace(/^["']|["']$/g, '').trim();
              if (isDriveReferenceLike(cleanTarget)) {
                try {
                  const resolved = await runWithDriveAuth((tok) =>
                    resolveAndReadDriveReference(cleanTarget, tok, { lang })
                  );
                  return { found: true, name: resolved.filename, content: resolved.content };
                } catch (err: any) {
                  if (err?.code === 'NO_DRIVE_AUTH') {
                    setInitialPosixModalPath(cleanTarget);
                    setInitialPosixModalAction('tear');
                    setIsPosixModalOpen(true);
                  }
                  return { found: false, name: cleanTarget };
                }
              }

              const baseName = cleanTarget.split(/[\/\\]/).pop() || cleanTarget;
              const pathLike = isPosixPathLike(cleanTarget);

              if (pathLike) {
                try {
                  const resolved = await resolveAndReadPosixFile(cleanTarget, { autoPromptFilePicker: true });
                  return { found: true, name: resolved.filename, content: resolved.content };
                } catch (err: any) {
                  if (err?.code === 'PERMISSION_REAUTH_NEEDED') {
                    setPendingPosixBar({
                      path: cleanTarget,
                      action: 'tear',
                      kind: 'reauth',
                      mountId: err.mountId,
                      mountName: err.mountName,
                    });
                  } else if (err?.code === 'FALLBACK_STALE_OR_MISSING') {
                    setPendingPosixBar({
                      path: cleanTarget,
                      action: 'tear',
                      kind: 'stale_snapshot',
                      mountId: err.mountId,
                      mountName: err.mountName,
                    });
                  } else if (err?.code === 'NO_ROOT_AUTHORIZED') {
                    setPendingPosixBar({
                      path: cleanTarget,
                      action: 'tear',
                      kind: 'mount',
                      mountName: classifyPosixTargetPath(cleanTarget).parentDirName,
                    });
                  }
                  return { found: false, name: cleanTarget };
                }
              }
              
              let existing = virtualFiles.find(f => 
                f.name.toLowerCase() === cleanTarget.toLowerCase() || 
                f.name.toLowerCase() === baseName.toLowerCase()
              );
              if (!existing) {
                existing = virtualFiles.find(f => 
                  f.name.toLowerCase().split('.')[0] === baseName.toLowerCase()
                );
              }
              if (!existing) {
                existing = virtualFiles.find(f => 
                  f.name.toLowerCase().includes(baseName.toLowerCase())
                );
              }
              
              if (existing) {
                return { found: true, name: existing.name, content: existing.content };
              }

              try {
                const resolved = await resolveAndReadPosixFile(cleanTarget, { autoPromptFilePicker: false });
                return { found: true, name: resolved.filename, content: resolved.content };
              } catch {
                return { found: false, name: cleanTarget };
              }
            }}
            onOpenFileState={async (rawTargetName, openOptions) => {
              const cleanTarget = (rawTargetName || '').replace(/^["']|["']$/g, '').trim();

              // Support :e! to reload the currently open Google Drive file from remote
              if (
                openOptions?.forceReload &&
                activeDriveFileId &&
                (!cleanTarget || cleanTarget.toLowerCase() === filename.toLowerCase())
              ) {
                try {
                  const resolved = await runWithDriveAuth((tok) =>
                    resolveAndReadDriveReference(activeDriveFileId, tok, {
                      lang,
                      allowRawId: true,
                    })
                  );
                  setDriveConflict(null);
                  setVirtualFiles(prev =>
                    prev.map(f =>
                      f.name.toLowerCase() === resolved.filename.toLowerCase()
                        ? { ...f, content: resolved.content, format: resolved.format }
                        : f
                    )
                  );
                  openBuffer({
                    filename: resolved.filename,
                    content: resolved.content,
                    format: resolved.format,
                    source: 'drive',
                    driveFileId: resolved.fileId,
                    posixPath: null,
                  });
                  setActiveDriveReadOnly(resolved.canEdit === false);
                  const msg =
                    lang === 'it'
                      ? `Ricaricata l'ultima versione di "${resolved.filename}" da Google Drive.`
                      : `Reloaded latest version of "${resolved.filename}" from Google Drive.`;
                  showToast(msg, 'success');
                  return { found: true, name: resolved.filename, message: msg };
                } catch (err: any) {
                  if (err?.code === 'NO_DRIVE_AUTH') {
                    setPendingDriveBar({
                      kind: 'open',
                      fileId: activeDriveFileId,
                      rawRef: `gdrive:${activeDriveFileId}`,
                      reason: 'expired',
                      isConnecting: false,
                    });
                  }
                  const msg =
                    err?.message ||
                    (lang === 'it'
                      ? 'Errore durante il ricaricamento da Google Drive.'
                      : 'Error reloading from Google Drive.');
                  showToast(msg, 'error');
                  return { found: false, name: filename, message: msg };
                }
              }

              if (!cleanTarget) return { found: false, name: '' };
              if (isDriveReferenceLike(cleanTarget)) {
                try {
                  const resolved = await runWithDriveAuth((tok) =>
                    resolveAndReadDriveReference(cleanTarget, tok, { lang })
                  );
                  setFileHistory(prev => [...prev, filename]);
                  setVirtualFiles(prev => {
                    const updatedCurr = prev.map(f =>
                      f.name.toLowerCase() === filename.toLowerCase() ? { ...f, content } : f
                    );
                    const exists = updatedCurr.some(f => f.name.toLowerCase() === resolved.filename.toLowerCase());
                    if (exists) {
                      return updatedCurr.map(f =>
                        f.name.toLowerCase() === resolved.filename.toLowerCase()
                          ? { ...f, content: resolved.content, format: resolved.format }
                          : f
                      );
                    }
                    return [...updatedCurr, { name: resolved.filename, format: resolved.format, content: resolved.content }];
                  });
                  openBuffer({
                    filename: resolved.filename,
                    content: resolved.content,
                    format: resolved.format,
                    source: 'drive',
                    driveFileId: resolved.fileId,
                    posixPath: null,
                  });
                  setActiveDriveReadOnly(resolved.canEdit === false);
                  showToast(
                    resolved.canEdit === false
                      ? lang === 'it'
                        ? `Aperto "${resolved.filename}" da Google Drive in sola lettura (account senza permessi di modifica).`
                        : `Opened "${resolved.filename}" from Google Drive in read-only mode (account cannot edit).`
                      : lang === 'it'
                      ? `Aperto "${resolved.filename}" da Google Drive (ID: ${resolved.fileId}).`
                      : `Opened "${resolved.filename}" from Google Drive (ID: ${resolved.fileId}).`,
                    'info'
                  );
                  return { found: true, name: resolved.filename };
                } catch (err: any) {
                  if (err?.code === 'NO_DRIVE_AUTH') {
                    setInitialPosixModalPath(cleanTarget);
                    setInitialPosixModalAction('open');
                    setIsPosixModalOpen(true);
                    showToast(
                      lang === 'it'
                        ? 'Accedi a Google Drive per aprire direttamente tramite URL o ID.'
                        : 'Sign in to Google Drive to open directly via URL or ID.',
                      'info'
                    );
                    return { found: false, name: cleanTarget };
                  }
                  showToast(
                    err?.message ||
                      (lang === 'it'
                        ? `File Google Drive non trovato: ${cleanTarget}`
                        : `Google Drive file not found: ${cleanTarget}`),
                    'error'
                  );
                  return { found: false, name: cleanTarget };
                }
              }

              const baseName = cleanTarget.split(/[\/\\]/).pop() || cleanTarget;
              const pathLike = isPosixPathLike(cleanTarget);
              const lowerBase = baseName.toLowerCase();

              // Built-in virtual manuals & .lvarc (bare filename without path separators):
              // Always open LiViA's built-in virtual document instead of creating an empty disk file via POSIX Bridge.
              if (!pathLike) {
                const builtinMap: Record<string, () => FileData> = {
                  'help.md': () => getHelpTemplate(lang),
                  'help.txt': () => getHelpTemplate(lang),
                  'help_colors.md': () => getHelpColorsTemplate(lang),
                  'help_figures.md': () => getHelpFiguresTemplate(lang),
                  'help_tables.md': () => getHelpTablesTemplate(lang),
                  'help_ai.md': () => getHelpAiTemplate(lang),
                };
                if (builtinMap[lowerBase]) {
                  const builtIn = builtinMap[lowerBase]();
                  setFileHistory(prev => [...prev, filename]);
                  setVirtualFiles(prev => [
                    ...prev.filter(f => f.name !== builtIn.name && !(builtIn.name === 'help.md' && f.name === 'help.txt')),
                    builtIn,
                  ]);
                  openBuffer({
                    filename: builtIn.name,
                    content: builtIn.content,
                    format: builtIn.format,
                    source: 'help',
                    posixPath: null,
                    driveFileId: null,
                  });
                  showToast(
                    lang === 'it'
                      ? `Aperto manuale "${builtIn.name}" (navigabile in Albero/Outline).`
                      : `Opened manual "${builtIn.name}" (navigable in Outline).`,
                    'info'
                  );
                  return { found: true, name: builtIn.name };
                }
                if (lowerBase === '.lvarc') {
                  const existingLvarc = virtualFiles.find(f => f.name === '.lvarc') || getLvarcTemplate(lang, checkIsMobile());
                  openBuffer({
                    filename: '.lvarc',
                    content: existingLvarc.content,
                    format: 'txt',
                    source: 'workspace',
                    posixPath: null,
                    driveFileId: null,
                  });
                  showToast(lang === 'it' ? 'Aperto file di configurazione ".lvarc".' : 'Opened ".lvarc" configuration file.', 'info');
                  return { found: true, name: '.lvarc' };
                }
              }

              const hasMountedRoot = hasAnyPosixAuthorization();

              if (pathLike || hasMountedRoot) {
                try {
                  const resolved = await resolveAndReadPosixFile(cleanTarget, { autoPromptFilePicker: pathLike });
                  setFileHistory(prev => [...prev, filename]);
                  setVirtualFiles(prev => {
                    const updatedCurr = prev.map(f =>
                      f.name.toLowerCase() === filename.toLowerCase() ? { ...f, content } : f
                    );
                    const exists = updatedCurr.some(f => f.name.toLowerCase() === resolved.filename.toLowerCase());
                    if (exists) {
                      return updatedCurr.map(f =>
                        f.name.toLowerCase() === resolved.filename.toLowerCase()
                          ? { ...f, content: resolved.content, format: resolved.format }
                          : f
                      );
                    }
                    return [...updatedCurr, { name: resolved.filename, format: resolved.format, content: resolved.content }];
                  });
                  setPendingPosixBar(null);
                  openBuffer({
                    filename: resolved.filename,
                    content: resolved.content,
                    format: resolved.format,
                    source: 'posix',
                    posixPath: resolved.posixPath,
                    driveFileId: null,
                  });
                  showToast(
                    resolved.isNewFile
                      ? lang === 'it'
                        ? `Nuovo file "${resolved.filename}" (${resolved.posixPath}) — usa :w per salvarlo su disco.`
                        : `New file "${resolved.filename}" (${resolved.posixPath}) — use :w to save to disk.`
                      : lang === 'it'
                      ? resolved.mountedDirName
                        ? `Aperto "${resolved.filename}" (${resolved.posixPath}) — ${resolved.mountedDirName}.`
                        : `Aperto "${resolved.filename}" (${resolved.posixPath}).`
                      : resolved.mountedDirName
                      ? `Opened "${resolved.filename}" (${resolved.posixPath}) — ${resolved.mountedDirName}.`
                      : `Opened "${resolved.filename}" (${resolved.posixPath}).`,
                    'info'
                  );
                  return { found: true, name: resolved.filename };
                } catch (err: any) {
                  if (err?.code === 'PERMISSION_REAUTH_NEEDED') {
                    setPendingPosixBar({
                      path: cleanTarget,
                      action: 'open',
                      kind: 'reauth',
                      mountId: err.mountId,
                      mountName: err.mountName,
                    });
                    return { found: false, name: baseName };
                  }
                  if (err?.code === 'FALLBACK_STALE_OR_MISSING') {
                    setPendingPosixBar({
                      path: cleanTarget,
                      action: 'open',
                      kind: 'stale_snapshot',
                      mountId: err.mountId,
                      mountName: err.mountName,
                    });
                    return { found: false, name: baseName };
                  }
                  if (pathLike) {
                    if (err?.code === 'NO_ROOT_AUTHORIZED') {
                      setPendingPosixBar({
                        path: cleanTarget,
                        action: 'open',
                        kind: 'mount',
                        mountName: classifyPosixTargetPath(cleanTarget).parentDirName,
                      });
                      return { found: false, name: baseName };
                    } else {
                      showToast(err?.message || (lang === 'it' ? `File POSIX non trovato: ${cleanTarget}` : `POSIX file not found: ${cleanTarget}`), 'error');
                      return { found: false, name: baseName };
                    }
                  }
                }
              }

              setFileHistory(prev => [...prev, filename]);
              // Build updated list synchronously to avoid state race conditions
              const updatedVirtual = virtualFiles.map(f => 
                f.name.toLowerCase() === filename.toLowerCase() ? { ...f, content } : f
              );

              let existing = updatedVirtual.find(f => 
                f.name.toLowerCase() === cleanTarget.toLowerCase() || 
                f.name.toLowerCase() === baseName.toLowerCase()
              );

              if (!existing) {
                existing = updatedVirtual.find(f => 
                  f.name.toLowerCase().split('.')[0] === baseName.toLowerCase()
                );
              }

              if (!existing) {
                existing = updatedVirtual.find(f => 
                  f.name.toLowerCase().includes(baseName.toLowerCase())
                );
              }

              if (existing) {
                setVirtualFiles(updatedVirtual);
                openBuffer({
                  filename: existing.name,
                  content: sanitizeText(existing.content),
                  format: existing.format,
                  source: 'workspace',
                  preserveDraftIfExists: true,
                });
                showToast(lang === 'it' ? `Aperto file "${existing.name}".` : `Opened file "${existing.name}".`, 'info');
                return { found: true, name: existing.name };
              } else {
                const ext = baseName.includes('.') ? (baseName.split('.').pop()?.toLowerCase() || 'txt') : 'txt';
                const formatMap: Record<string, FileFormat> = {
                  txt: 'txt', md: 'md', docx: 'docx', json: 'json', xml: 'xml', py: 'py', kt: 'kt', js: 'js', ts: 'ts', sh: 'bash', bash: 'bash', tex: 'tex', java: 'java', c: 'c', cpp: 'cpp', ly: 'ly', lilypond: 'ly', html: 'html', htm: 'html', css: 'css', sql: 'sql', rs: 'rs', go: 'go'
                };
                const newFormat: FileFormat = formatMap[ext] || 'txt';
                const newContent = '';
                const newFileList = [
                  ...updatedVirtual.filter(f => f.name.toLowerCase() !== baseName.toLowerCase()), 
                  { name: baseName, format: newFormat, content: newContent }
                ];
                setVirtualFiles(newFileList);
                openBuffer({
                  filename: baseName,
                  content: newContent,
                  format: newFormat,
                  source: 'workspace',
                });
                showToast(lang === 'it' ? `Creato e aperto nuovo file vuoto "${baseName}".` : `Created and opened new empty file "${baseName}".`, 'info');
                return { found: false, name: baseName };
              }
            }}
            onShowHelp={(topic) => {
              const normTopic = (topic || '').toLowerCase().trim();

              const scrollToSection = (targetId: string) => {
                setTimeout(() => {
                  const el = document.getElementById(targetId);
                  if (el) {
                    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    el.classList.add('ring-2', 'ring-purple-500', 'ring-offset-2');
                    setTimeout(() => {
                      el.classList.remove('ring-2', 'ring-purple-500', 'ring-offset-2');
                    }, 2000);
                  }
                }, 150);
              };

              // 1. Color guide: :he color md, :he colour md, :he colors md
              if (normTopic.includes('color') || normTopic.includes('colour') || normTopic.includes('colore') || normTopic.includes('colori')) {
                const colFile = getHelpColorsTemplate(lang);
                setVirtualFiles(prev => [...prev.filter(f => f.name !== 'help_colors.md'), colFile]);
                openBuffer({ filename: 'help_colors.md', content: colFile.content, format: 'md', source: 'help' });
                showToast(lang === 'it' ? 'Aperta guida "Formattazione Colori" (:he color md)!' : 'Opened "Color Formatting" guide (:he color md)!', 'info');
              } 
              // 2. Figure / Image guide: :he figure md, :he figures md
              else if (normTopic.includes('figure') || normTopic.includes('figura') || normTopic.includes('fig') || normTopic.includes('image') || normTopic.includes('immagine') || normTopic.includes('didascalia') || normTopic.includes('caption')) {
                const figFile = getHelpFiguresTemplate(lang);
                setVirtualFiles(prev => [...prev.filter(f => f.name !== 'help_figures.md'), figFile]);
                openBuffer({ filename: 'help_figures.md', content: figFile.content, format: 'md', source: 'help' });
                showToast(lang === 'it' ? 'Aperta guida "Immagini & Figure con Didascalia" (:he figure md)!' : 'Opened "Images & Figures with Captions" guide (:he figure md)!', 'info');
              } 
              // 3. Table guide: :he table md, :he tables md
              else if (normTopic.includes('table') || normTopic.includes('tabella') || normTopic.includes('tabelle') || normTopic.includes('tab')) {
                const tabFile = getHelpTablesTemplate(lang);
                setVirtualFiles(prev => [...prev.filter(f => f.name !== 'help_tables.md'), tabFile]);
                openBuffer({ filename: 'help_tables.md', content: tabFile.content, format: 'md', source: 'help' });
                showToast(lang === 'it' ? 'Aperta guida "Costruzione Tabelle" (:he table md)!' : 'Opened "Table Construction" guide (:he table md)!', 'info');
              } 
              // 4. AI guide: :he ai, :he gem
              else if (normTopic.includes('ai') || normTopic.includes('gem') || normTopic.includes('lat') || normTopic.includes('tr')) {
                const aiFile = getHelpAiTemplate(lang);
                setVirtualFiles(prev => [...prev.filter(f => f.name !== 'help_ai.md'), aiFile]);
                openBuffer({ filename: 'help_ai.md', content: aiFile.content, format: 'md', source: 'help' });
                showToast(lang === 'it' ? 'Aperta guida "Gemini AI" (:he ai)!' : 'Opened "Gemini AI" guide (:he ai)!', 'info');
              }
              // 5. Gemini API Key section
              else if (normTopic.includes('gem') || normTopic.includes('key') || normTopic.includes('api') || normTopic.includes('model') || normTopic.includes('studio') || normTopic.includes('abbonament') || normTopic.includes('subscription')) {
                scrollToSection('guide-gemini-section');
                showToast(lang === 'it' ? 'Aperta guida "🔑 Chiave API Personale & Distinzione Abbonamenti"!' : 'Opened "🔑 Personal API Key & Subscriptions Distinction" guide!', 'info');
                if (normTopic.includes('setting') || normTopic.includes('impostazion')) {
                  setIsSettingsModalOpen(true);
                }
              }
              // 6. Vim Navigation & Commands
              else if (normTopic.includes('vim') || normTopic.includes('nav') || normTopic.includes('motion') || normTopic.includes('move')) {
                scrollToSection('guide-vim-section');
                showToast(lang === 'it' ? 'Aperta sezione "Navigazione & Comandi Vim"!' : 'Opened "Vim Commands & Navigation" section!', 'info');
              }
              // 6. Ex Commands & History
              else if (normTopic.includes('cmd') || normTopic.includes('ex') || normTopic.includes('replace') || normTopic.includes('history')) {
                scrollToSection('guide-cmd-section');
                showToast(lang === 'it' ? 'Aperta sezione "Comandi ex (:) & Cronologia"!' : 'Opened "Ex Commands (:) & History" section!', 'info');
              }
              // 7. Google Drive & Workspace
              else if (normTopic.includes('drive') || normTopic.includes('workspace') || normTopic.includes('gdoc') || normTopic.includes('cloud')) {
                scrollToSection('guide-workspace-section');
                showToast(lang === 'it' ? 'Aperta sezione "Integrazione Google Drive™ & Docs™"!' : 'Opened "Google Drive™ & Docs™ Integration" section!', 'info');
              }
              // 8. .lvarc Config
              else if (normTopic.includes('lvarc') || normTopic.includes('config')) {
                scrollToSection('guide-lvarc-section');
                showToast(lang === 'it' ? 'Aperta sezione "Configurazione .lvarc"!' : 'Opened ".lvarc Configuration" section!', 'info');
              }
              // 9. Terminal (livia-open), File Manager & POSIX Bridge
              else if (
                normTopic.includes('posix') ||
                normTopic.includes('bridge') ||
                normTopic.includes('livia-open') ||
                normTopic.includes('cli') ||
                normTopic.includes('terminale') ||
                normTopic.includes('terminal') ||
                normTopic.includes('apri') ||
                normTopic.includes('sudo') ||
                normTopic.includes('token') ||
                normTopic.includes('offline')
              ) {
                setShowCheatsheet(true);
                setSidebarTab('guide');
                setOpenGuideSection('posix');
                scrollToSection('guide-posix-section');
                showToast(
                  lang === 'it'
                    ? 'Aperta guida "Terminale (livia-open), File Manager & POSIX Bridge"!'
                    : 'Opened "Terminal (livia-open), File Manager & POSIX Bridge" guide!',
                  'info'
                );
              }
              // 10. Official Presentation / About
              else if (normTopic.includes('about') || normTopic.includes('livia') || normTopic.includes('intro')) {
                scrollToSection('guide-about-section');
                showToast(lang === 'it' ? 'Aperta "Presentazione Ufficiale LiViA"!' : 'Opened "Official LiViA Presentation"!', 'info');
              }
              // 11. Default general help guide (:he or :help directly opens help.md for Outline navigation)
              else {
                const helpFile = getHelpTemplate(lang);
                setVirtualFiles(prev => [...prev.filter(f => f.name !== 'help.md' && f.name !== 'help.txt'), helpFile]);
                openBuffer({ filename: 'help.md', content: helpFile.content, format: 'md', source: 'help' });
                if (!checkIsMobile()) {
                  setShowCheatsheet(true);
                  setSidebarTab('outline');
                }
                showToast(
                  lang === 'it'
                    ? 'Aperto manuale "help.md" (navigabile dalla scheda Albero/Outline)!'
                    : 'Opened "help.md" manual (navigable via Outline tab)!',
                  'info'
                );
              }
            }}
            lang={lang}
            setLang={setLang}
            onOpenGoogleDocsModal={() => setIsGoogleDocsModalOpen(true)}
            onOpenSettingsModal={() => setIsSettingsModalOpen(true)}
            onModeChange={setActiveMode}
            isSoftKeyboardOpen={isSoftKeyboardOpen}
            onSoftKeyboardChange={setIsSoftKeyboardOpen}
            onAiCommand={handleAiCommand}
            aiProfiles={aiProfiles}
            activeAiProfileId={activeAiProfileId}
            setActiveAiProfileId={setActiveAiProfileId}
            onOpenAiProfilesModal={() => setIsAiProfilesModalOpen(true)}
          />
        </div>

        {/* Collapsible Command Guide & Typographical Test Pane */}
        {showCheatsheet && (
          <div
            ref={sidebarContainerRef}
            id="livia-sidebar"
            onFocusCapture={(e) => {
              const target = e.target as HTMLElement | null;
              if (
                target &&
                (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
              ) {
                setIsSidebarInputFocused(true);
              }
            }}
            onBlurCapture={(e) => {
              const nextTarget = e.relatedTarget as HTMLElement | null;
              if (!nextTarget || !sidebarContainerRef.current?.contains(nextTarget)) {
                setIsSidebarInputFocused(false);
              }
            }}
            className="flex flex-col shrink-0 relative lg:self-start"
          >
            {/* Draggable Resizer Bar Handle (North-South Vertical for Height - Top Edge) */}
            <div
              onMouseDown={(e) => {
                e.preventDefault();
                setIsResizingSidebarHeight(true);
                setDragStartY(e.clientY);
                setDragStartHeight(sidebarHeight);
              }}
              onTouchStart={(e) => {
                if (e.touches[0]) {
                  setIsResizingSidebarHeight(true);
                  setDragStartY(e.touches[0].clientY);
                  setDragStartHeight(sidebarHeight);
                }
              }}
              className="h-3 hover:h-4 cursor-row-resize bg-gray-200/50 dark:bg-zinc-800/50 hover:bg-emerald-500/30 active:bg-emerald-500/50 rounded-lg transition-all select-none w-full flex items-center justify-center group shrink-0 mb-1 touch-none"
              title={lang === 'it' ? 'Trascina verticalmente (Nord-Sud) per ridimensionare l\'altezza di "Strumenti LiViA"' : 'Drag vertically (North-South) to resize height'}
            >
              <div className="h-1 w-16 bg-gray-400 dark:bg-zinc-600 group-hover:bg-emerald-500 rounded-full transition-colors" />
            </div>

            <div className="flex flex-col lg:flex-row items-stretch shrink-0 relative">
              {/* Draggable Resizer Bar Handle (East-West Horizontal for Desktop Width) */}
              <div
                onMouseDown={(e) => {
                  e.preventDefault();
                  setIsResizingSidebarWidth(true);
                  setDragStartX(e.clientX);
                  setDragStartWidth(sidebarWidth);
                }}
                onTouchStart={(e) => {
                  if (e.touches[0]) {
                    setIsResizingSidebarWidth(true);
                    setDragStartX(e.touches[0].clientX);
                    setDragStartWidth(sidebarWidth);
                  }
                }}
                className="hidden lg:flex w-3 hover:w-4 cursor-col-resize bg-gray-200/50 dark:bg-zinc-800/50 hover:bg-emerald-500/30 active:bg-emerald-500/50 rounded-lg transition-all select-none h-full items-center justify-center group shrink-0 mr-1 touch-none"
                title={lang === 'it' ? 'Trascina orizzontalmente (Est-Ovest) per ridimensionare la larghezza' : 'Drag horizontally (East-West) to resize width'}
              >
                <div className="w-1 h-12 bg-gray-400 dark:bg-zinc-600 group-hover:bg-emerald-500 rounded-full transition-colors" />
              </div>

              <aside 
                style={{ 
                  width: typeof window !== 'undefined' && window.innerWidth >= 1024 ? `${isSidebarWide ? sidebarWidth * 1.35 : sidebarWidth}px` : '100%',
                  height: `${sidebarHeight}px`
                }}
                className={`w-full shrink-0 bg-white dark:bg-[#16181D] rounded-2xl border border-gray-200 dark:border-[#2D2D2D] shadow-sm p-3 sm:p-4 flex flex-col gap-3 sm:gap-4 transition-all duration-75 overflow-y-auto min-h-[140px] ${
                  isMobilePlatform && isSidebarInputFocused ? 'max-h-[72dvh]' : 'max-h-[42dvh]'
                } lg:max-h-none`}
              >
            
            {/* Header with Tab Switcher */}
            <div className="flex flex-col gap-2 border-b border-gray-100 dark:border-[#2D2D2D] pb-3 font-sans">
              <div className="flex justify-between items-center">
                <h2 className="text-sm font-bold text-gray-800 dark:text-zinc-100 flex items-center gap-2">
                  <Keyboard size={16} className="text-[#8AB4F8]" />
                  <span>{lang === 'it' ? 'Strumenti LiViA' : 'LiViA Tools'}</span>
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setIsSidebarWide(!isSidebarWide)}
                    className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-zinc-200 cursor-pointer flex items-center gap-0.5"
                    title={lang === 'it' ? (isSidebarWide ? 'Riduci larghezza' : 'Espandi larghezza') : (isSidebarWide ? 'Reduce width' : 'Expand width')}
                    id="toggle-sidebar-width-btn"
                  >
                    <ArrowRightLeft size={11} className={isSidebarWide ? 'rotate-90 lg:rotate-0 text-[#8AB4F8]' : ''} />
                    <span className="hidden sm:inline">{isSidebarWide ? (lang === 'it' ? 'Compatto' : 'Compact') : (lang === 'it' ? 'Larga' : 'Wide')}</span>
                  </button>
                  <span className="text-gray-300 dark:text-zinc-700 text-xs">|</span>
                  <button
                    onClick={() => setShowCheatsheet(false)}
                    className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-zinc-200 cursor-pointer"
                    title={lang === 'it' ? 'Nascondi Barra' : 'Hide Sidebar'}
                    id="hide-cheatsheet-btn"
                  >
                    {lang === 'it' ? 'Nascondi' : 'Hide'}
                  </button>
                </div>
              </div>
              
              {/* Tab selector */}
              <div className="flex gap-1 bg-gray-100 dark:bg-[#0D0F12] p-1 rounded-lg text-xs mt-1">
                <button
                  onClick={() => setSidebarTab('files')}
                  className={`flex-1 flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md font-medium transition-all cursor-pointer text-[10px] sm:text-xs ${
                    sidebarTab === 'files'
                      ? 'bg-white dark:bg-[#16181D] text-emerald-600 dark:text-[#8AB4F8] shadow-sm font-bold'
                      : 'text-gray-500 hover:text-gray-700 dark:hover:text-zinc-300'
                  }`}
                  id="tab-files-btn"
                >
                  <FolderOpen size={13} />
                  <span>{lang === 'it' ? 'File' : 'Files'}</span>
                </button>
                 <button
                  onClick={() => setSidebarTab('outline')}
                  className={`flex-1 flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md font-medium transition-all cursor-pointer text-[10px] sm:text-xs ${
                    sidebarTab === 'outline'
                      ? 'bg-white dark:bg-[#16181D] text-emerald-600 dark:text-[#8AB4F8] shadow-sm font-bold'
                      : 'text-gray-500 hover:text-gray-700 dark:hover:text-zinc-300'
                  }`}
                  id="tab-outline-btn"
                >
                  <Network size={13} />
                  <span>{lang === 'it' ? 'Albero' : 'Outline'}</span>
                </button>
                <button
                  onClick={() => setSidebarTab('drive')}
                  className={`flex-1 flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md font-medium transition-all cursor-pointer text-[10px] sm:text-xs ${
                    sidebarTab === 'drive'
                      ? 'bg-white dark:bg-[#16181D] text-emerald-600 dark:text-[#8AB4F8] shadow-sm font-bold'
                      : 'text-gray-500 hover:text-gray-700 dark:hover:text-zinc-300'
                  }`}
                  id="tab-drive-btn"
                >
                  <Cloud size={13} />
                  <span>{lang === 'it' ? 'Cloud' : 'Cloud'}</span>
                </button>
                <button
                  onClick={() => setSidebarTab('guide')}
                  className={`flex-1 flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md font-medium transition-all cursor-pointer text-[10px] sm:text-xs ${
                    sidebarTab === 'guide'
                      ? 'bg-white dark:bg-[#16181D] text-emerald-600 dark:text-[#8AB4F8] shadow-sm font-bold'
                      : 'text-gray-500 hover:text-gray-700 dark:hover:text-zinc-300'
                  }`}
                  id="tab-guide-btn"
                >
                  <HelpCircle size={13} />
                  <span>{lang === 'it' ? 'Guida' : 'Guide'}</span>
                </button>
              </div>
            </div>

            {sidebarTab === 'files' && (
              <div className="flex flex-col gap-3 flex-1 overflow-y-auto">
                <div className="bg-[#8AB4F8]/5 border border-[#8AB4F8]/10 rounded-xl p-3">
                  <span className="text-[10px] tracking-wider font-bold text-[#8AB4F8] uppercase block">
                    {lang === 'it' ? 'Area Workspace' : 'Workspace Files'}
                  </span>
                  <p className="text-[11px] text-gray-500 dark:text-zinc-400 leading-relaxed mt-1">
                    {lang === 'it' 
                      ? 'Gestisci i file temporanei aperti nel workspace dell\'editor, crea file o importa archivi .ZIP!'
                      : 'Manage temporary files loaded in the editor workspace, create files, or import .ZIP archives!'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const lvarcFile = virtualFiles.find(f => f.name === '.lvarc');
                      if (lvarcFile) {
                        setVirtualFiles(prev => prev.map(f => f.name === filename ? { ...f, content } : f));
                        openBuffer({
                          filename: lvarcFile.name,
                          content: lvarcFile.content,
                          format: lvarcFile.format,
                          source: 'workspace',
                          preserveDraftIfExists: true,
                        });
                        if (isMobilePlatform) setShowCheatsheet(false);
                        showToast(lang === 'it' ? 'Aperto file di configurazione .lvarc!' : 'Opened .lvarc configuration file!', 'info');
                      }
                    }}
                    className="mt-2.5 w-full flex items-center justify-center gap-1.5 py-1.5 px-3 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-950/65 text-indigo-700 dark:text-[#8AB4F8] rounded-xl text-[11px] font-bold border border-indigo-200 dark:border-indigo-900/50 transition-all cursor-pointer shadow-sm"
                  >
                    <Settings size={12} className="animate-pulse" />
                    <span>{lang === 'it' ? 'Apri / Modifica .lvarc' : 'Open / Edit .lvarc'}</span>
                  </button>
                </div>

                {/* Upload Section */}
                <div className="flex flex-col gap-2">
                  <label htmlFor="zip-upload-input" className="flex items-center justify-center gap-2 py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-[#8AB4F8] dark:hover:bg-[#a3c7ff] dark:text-[#0D0F12] rounded-xl text-xs font-bold transition-all cursor-pointer shadow-sm">
                    <Upload size={14} />
                    <span>{lang === 'it' ? 'Importa File / ZIP' : 'Import File / ZIP'}</span>
                  </label>
                  <input 
                    type="file" 
                    id="zip-upload-input" 
                    accept=".zip,.txt,.md,.py,.kt,.js,.ts,.json,.xml,.sh"
                    className="hidden" 
                    onChange={handleZipUpload}
                  />
                </div>

                {/* Create File Input Form */}
                <form 
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newFileName.trim()) return;
                    const name = newFileName.trim();
                    if (virtualFiles.some(f => f.name === name)) {
                      showToast(lang === 'it' ? `Il file "${name}" esiste già!` : `File "${name}" already exists!`, 'error');
                      return;
                    }
                    const ext = name.split('.').pop() || 'txt';
                    const formatMap: Record<string, FileFormat> = {
                      txt: 'txt', md: 'md', json: 'json', xml: 'xml', py: 'py', kt: 'kt', js: 'js', ts: 'ts', sh: 'bash', bash: 'bash', tex: 'tex'
                    };
                    const resolvedFormat = formatMap[ext] || 'txt';
                    const newFile = {
                      name,
                      format: resolvedFormat,
                      content: `\n`
                    };
                    setVirtualFiles(prev => [...prev, newFile]);
                    openBuffer({
                      filename: newFile.name,
                      content: newFile.content,
                      format: newFile.format,
                      source: 'workspace',
                    });
                    setNewFileName('');
                    if (isMobilePlatform) setShowCheatsheet(false);
                    showToast(lang === 'it' ? `File "${name}" creato con successo.` : `File "${name}" created successfully.`, 'success');
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    type="text"
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    placeholder="nome_file.py"
                    className="flex-1 bg-gray-50 dark:bg-[#0D0F12] border border-gray-200 dark:border-[#2D2D2D] rounded-xl px-2.5 py-1.5 text-xs font-mono text-gray-800 dark:text-[#E0E0E0] focus:outline-none focus:ring-1 focus:ring-[#8AB4F8]"
                  />
                  <button
                    type="submit"
                    className="bg-gray-100 dark:bg-[#2C313C] text-gray-700 dark:text-zinc-200 p-2 rounded-xl hover:bg-gray-200 dark:hover:bg-[#3E4451] transition-all cursor-pointer"
                    title={lang === 'it' ? 'Crea File' : 'Create File'}
                  >
                    <Plus size={14} />
                  </button>
                </form>

                {/* Search in files */}
                <div className="relative">
                  <input
                    id="workspace-file-search-input"
                    type="search"
                    inputMode="search"
                    autoComplete="off"
                    value={fileSearch}
                    onChange={(e) => setFileSearch(e.target.value)}
                    onFocus={(e) => {
                      const el = e.currentTarget;
                      window.setTimeout(() => {
                        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                      }, 120);
                    }}
                    placeholder={lang === 'it' ? 'Filtra file...' : 'Filter files...'}
                    className="w-full bg-gray-50 dark:bg-[#0D0F12] border border-gray-200 dark:border-[#2D2D2D] rounded-xl pl-8 pr-7 py-1.5 text-xs text-gray-800 dark:text-[#E0E0E0] focus:outline-none focus:ring-1 focus:ring-[#8AB4F8]"
                  />
                  <Search size={13} className="absolute left-2.5 top-2.5 text-gray-400 pointer-events-none" />
                  {fileSearch && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setFileSearch('')}
                      className="absolute right-2 top-2 text-gray-400 hover:text-gray-600 dark:hover:text-zinc-200 p-0.5 rounded"
                      aria-label={lang === 'it' ? 'Pulisci filtro' : 'Clear filter'}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                {/* Virtual Files List */}
                <div className="flex-1 overflow-y-auto space-y-1 font-mono text-[11px] max-h-[220px] lg:max-h-none pr-1">
                  {virtualFiles
                    .filter(f => f.name.toLowerCase().includes(fileSearch.toLowerCase()))
                    .map((file) => {
                      const isActive = file.name === filename;
                      let FileIcon = FileText;
                      if (file.name === '.lvarc') {
                        FileIcon = Settings;
                      } else if (file.format === 'json') {
                        FileIcon = FileJson;
                      } else if (['py', 'kt', 'js', 'ts'].includes(file.format)) {
                        FileIcon = FileCode;
                      } else if (file.name.endsWith('.zip')) {
                        FileIcon = Archive;
                      }

                      return (
                        <div
                          key={file.name}
                          onClick={() => {
                            setVirtualFiles(prev => prev.map(f => f.name === filename ? { ...f, content } : f));
                            openBuffer({
                              filename: file.name,
                              content: file.content,
                              format: file.format,
                              source: 'workspace',
                              preserveDraftIfExists: true,
                            });
                            if (isMobilePlatform) setShowCheatsheet(false);
                            showToast(lang === 'it' ? `Aperto: ${file.name}` : `Opened: ${file.name}`, 'info');
                          }}
                          className={`flex items-center justify-between p-2 rounded-xl transition-all cursor-pointer border ${
                            isActive
                              ? 'bg-emerald-50 dark:bg-[#2C313C]/50 border-emerald-200 dark:border-[#8AB4F8]/30 text-emerald-800 dark:text-[#8AB4F8] font-bold'
                              : 'bg-transparent border-transparent hover:bg-gray-100 dark:hover:bg-[#2C313C]/20 text-gray-700 dark:text-zinc-400'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate mr-2">
                            <FileIcon size={14} className={isActive ? 'text-emerald-600 dark:text-[#8AB4F8]' : 'text-gray-400'} />
                            <span className="truncate">{file.name}</span>
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {file.name !== '.lvarc' && (
                              <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setVirtualFiles(prev => prev.filter(f => f.name !== file.name));
                                showToast(lang === 'it' ? `File "${file.name}" rimosso.` : `File "${file.name}" removed.`, 'info');
                                if (filename === file.name) {
                                  const rem = virtualFiles.filter(f => f.name !== file.name);
                                  if (rem.length > 0) {
                                    setContent(rem[0].content);
                                    setFilename(rem[0].name);
                                    setFormat(rem[0].format);
                                    setFileSessionId(prev => prev + 1);
                                  }
                                }
                              }}
                              className="text-gray-400 hover:text-red-500 p-1 rounded-md hover:bg-gray-200 dark:hover:bg-[#2C313C]"
                              title={lang === 'it' ? 'Rimuovi File' : 'Remove File'}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                          <button
                            onClick={async (e) => {
                              e.stopPropagation();
                              const success = await copyToClipboard(file.content);
                              if (success) {
                                showToast(lang === 'it' ? `Contenuto di "${file.name}" strappato (copiato)!` : `Content of "${file.name}" torn (copied)!`, 'success');
                              } else {
                                showToast(lang === 'it' ? `Impossibile copiare il file "${file.name}".` : `Failed to copy "${file.name}".`, 'error');
                              }
                            }}
                            className="text-gray-400 hover:text-emerald-500 p-1 rounded-md hover:bg-gray-200 dark:hover:bg-[#2C313C]"
                            title={lang === 'it' ? 'Strappa/Copia Contenuto' : 'Tear/Copy Content'}
                          >
                            <Copy size={12} />
                          </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {sidebarTab === 'outline' && (
              <div className="flex flex-col gap-3 flex-1 overflow-y-auto">
                <div className="bg-[#8AB4F8]/5 border border-[#8AB4F8]/10 rounded-xl p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] tracking-wider font-bold text-[#8AB4F8] uppercase block">
                      {lang === 'it' ? `Albero Simboli (${format.toUpperCase()})` : `Symbol Tree (${format.toUpperCase()})`}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#8AB4F8]/15 text-[#8AB4F8] font-semibold">
                      {lang === 'it' ? `Riga ${activeCursorLine}` : `Line ${activeCursorLine}`}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-zinc-400 leading-relaxed mt-1 font-sans">
                    {lang === 'it'
                      ? 'Sincronizzato con il cursore: naviga nel codice o fai clic su un simbolo per saltare alla riga.'
                      : 'Synchronized with cursor: navigate code or click a symbol to jump to its line.'}
                  </p>
                </div>
                
                {outlineElements.length === 0 ? (
                  <div className="text-center py-12 text-gray-400 dark:text-zinc-500 flex flex-col items-center justify-center gap-2 font-sans">
                    <ListCollapse size={28} className="opacity-40 text-[#8AB4F8]" />
                    <span className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                      {lang === 'it' ? 'Nessun elemento strutturato' : 'No structured elements'}
                    </span>
                    <span className="text-[10px] max-w-[200px] leading-relaxed text-gray-500 dark:text-zinc-500">
                      {lang === 'it'
                        ? 'Scrivi classi, funzioni, metodi, cicli, tag o intestazioni per vederli apparire in tempo reale.'
                        : 'Write classes, functions, methods, loops, tags, or headers to see them in real time.'}
                    </span>
                  </div>
                ) : (
                  <div className="space-y-1 font-mono text-[11px] overflow-y-auto pr-1 max-h-[400px] lg:max-h-none">
                    {outlineElements.map((el) => {
                      const isActive = activeOutlineElement?.id === el.id;
                      let colorClass = "text-gray-700 dark:text-zinc-300";
                      let badge = "EL";
                      if (el.type === 'class') {
                        colorClass = "text-sky-600 dark:text-[#61AFEF] font-semibold";
                        badge = "C";
                      } else if (el.type === 'function') {
                        colorClass = "text-purple-600 dark:text-[#C678DD]";
                        badge = "F";
                      } else if (el.type === 'method') {
                        colorClass = "text-amber-600 dark:text-[#D19A66]";
                        badge = "M";
                      } else if (el.type === 'loop') {
                        colorClass = "text-rose-600 dark:text-[#E06C75]";
                        badge = "L";
                      } else if (el.type === 'section') {
                        colorClass = "text-emerald-600 dark:text-[#98C379] font-medium";
                        badge = "S";
                      } else if (el.type === 'tag') {
                        colorClass = "text-rose-500 dark:text-[#E06C75]";
                        badge = "T";
                      } else if (el.type === 'key') {
                        colorClass = "text-teal-600 dark:text-[#56B6C2]";
                        badge = "K";
                      }

                      return (
                        <button
                          key={el.id}
                          onClick={() => handleJumpToLine(el.line)}
                          className={`w-full flex items-center justify-between text-left p-1.5 rounded transition-all active:scale-95 cursor-pointer group ${
                            isActive
                              ? 'bg-[#8AB4F8]/15 dark:bg-[#8AB4F8]/20 border-l-2 border-[#8AB4F8] shadow-xs'
                              : 'hover:bg-gray-100 dark:hover:bg-[#2C313C]/30 border-l-2 border-transparent'
                          }`}
                          style={{ paddingLeft: `${Math.max(6, el.indent * 12 + 6)}px` }}
                          id={`outline-item-${el.line}`}
                        >
                          <span className="flex items-center gap-1.5 truncate mr-2">
                            <span
                              className={`w-4 h-4 text-[9px] font-bold rounded flex items-center justify-center transition-colors ${
                                isActive
                                  ? 'bg-[#8AB4F8] text-[#1E2127]'
                                  : 'bg-gray-100 dark:bg-zinc-800 text-gray-400 group-hover:bg-[#8AB4F8]/10 group-hover:text-[#8AB4F8]'
                              }`}
                            >
                              {badge}
                            </span>
                            <span className={`${colorClass} ${isActive ? 'font-bold underline decoration-[#8AB4F8]/50 underline-offset-2' : ''} truncate`}>
                              {el.label}
                            </span>
                          </span>
                          <span
                            className={`text-[9px] shrink-0 font-sans ${
                              isActive
                                ? 'text-[#8AB4F8] font-bold'
                                : 'text-gray-400 dark:text-zinc-500 group-hover:text-[#8AB4F8]'
                            }`}
                          >
                            {lang === 'it' ? `riga ${el.line + 1}` : `line ${el.line + 1}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {sidebarTab === 'drive' && (
              <div className="flex flex-col gap-3 flex-1 overflow-y-auto">
                <div className="bg-blue-500/5 border border-blue-500/10 rounded-xl p-3">
                  <span className="text-[10px] tracking-wider font-bold text-blue-500 uppercase block flex items-center gap-1">
                    <Cloud size={11} />
                    {lang === 'it' ? 'Integrazione Google Drive™' : 'Google Drive™ Integration'}
                  </span>
                  <p className="text-[11px] text-gray-500 dark:text-zinc-400 leading-relaxed mt-1 font-sans">
                    {lang === 'it' 
                      ? 'Salva i tuoi documenti su Google Drive™ ed aprilo direttamente dall\'app con autorizzazione.'
                      : 'Save your documents to Google Drive™ and open them directly from the app with permission.'}
                  </p>

                  {!isOnline && (
                    <div className="mt-2.5 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-1.5 font-sans">
                      <WifiOff size={13} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                      <span>
                        {lang === 'it'
                          ? 'Modalità offline: Google Drive richiede connessione internet. Usa la scheda File o POSIX / ID per i documenti locali.'
                          : 'Offline mode: Google Drive requires internet. Use the Files tab or POSIX / ID for local documents.'}
                      </span>
                    </div>
                  )}

                  {!driveUser ? (
                    <button
                      onClick={handleDriveSignIn}
                      disabled={!isOnline}
                      className={`mt-3 w-full border border-gray-300 dark:border-zinc-700 rounded-xl py-2 px-3 transition-all flex items-center justify-center gap-2 ${
                        isOnline
                          ? 'hover:bg-gray-50 dark:hover:bg-zinc-800 cursor-pointer'
                          : 'opacity-45 cursor-not-allowed bg-gray-100 dark:bg-zinc-900'
                      }`}
                      title={!isOnline ? (lang === 'it' ? 'Non disponibile offline' : 'Unavailable offline') : undefined}
                    >
                      <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className="w-4 h-4 shrink-0" style={{ display: 'block' }}>
                        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
                        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
                        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
                        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
                        <path fill="none" d="M0 0h48v48H0z"></path>
                      </svg>
                      <span className="text-gray-700 dark:text-zinc-200 text-xs font-semibold">{lang === 'it' ? 'Accedi con Google' : 'Sign in with Google'}</span>
                    </button>
                  ) : (
                    <div className="mt-3 flex flex-col gap-1 text-[11px] font-sans text-gray-700 dark:text-zinc-300">
                      <div className="flex items-center justify-between">
                        <span className="font-bold truncate max-w-[100px]">{driveUser.displayName}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => setIsDriveFullScreen(!isDriveFullScreen)}
                            className="text-blue-600 hover:text-blue-700 font-bold flex items-center gap-1 cursor-pointer text-[10px] px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800"
                            title={lang === 'it' ? 'Espandi a Schermo Intero' : 'Expand Full Screen'}
                          >
                            <Maximize2 size={11} />
                            <span>{lang === 'it' ? 'Schermo Intero' : 'Full Screen'}</span>
                          </button>
                          <button
                            onClick={handleDriveSignOut}
                            className="text-red-500 hover:text-red-600 font-bold flex items-center gap-1 cursor-pointer text-[10px]"
                            title={lang === 'it' ? 'Disconnetti' : 'Disconnect'}
                          >
                            <LogOut size={11} />
                            <span>{lang === 'it' ? 'Esci' : 'Logout'}</span>
                          </button>
                        </div>
                      </div>
                      {driveSessionRemainingMin !== null && (
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-400/90 flex items-center gap-1">
                          <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          <span>
                            {lang === 'it'
                              ? `Sessione attiva · ~${driveSessionRemainingMin} min · rinnovo auto`
                              : `Session active · ~${driveSessionRemainingMin} min · auto-refresh`}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {driveUser && (
                  <>
                    {/* Path Navigation and Folder Creation */}
                    <div className="flex flex-col gap-2.5 bg-gray-50 dark:bg-zinc-900/40 p-2.5 rounded-xl border border-gray-200/50 dark:border-zinc-800 font-sans">
                      {/* Interactive Breadcrumbs Bar */}
                      <div className="flex items-center gap-1 flex-wrap text-[10px] font-bold text-gray-500 dark:text-zinc-400 border-b border-gray-200/50 dark:border-zinc-800/60 pb-1.5 leading-normal">
                        <button
                          onClick={handleNavigateToRoot}
                          disabled={isLoadingDrive || currentDriveFolderId === 'root'}
                          className={`hover:text-blue-500 transition-colors cursor-pointer flex items-center gap-1 ${
                            currentDriveFolderId === 'root' 
                              ? 'text-gray-800 dark:text-zinc-200 font-black' 
                              : 'text-gray-400 dark:text-zinc-500'
                          }`}
                          title={lang === 'it' ? 'Vai alla radice di Google Drive™' : 'Go to Google Drive™ root'}
                        >
                          <Folder size={11} className={currentDriveFolderId === 'root' ? 'text-blue-500 fill-blue-500/10' : 'text-gray-400'} />
                          <span>{lang === 'it' ? 'Il mio Drive' : 'My Drive'}</span>
                        </button>
                        
                        {driveFolderHistory.map((folder, idx) => (
                          <React.Fragment key={`sb-hist-${folder.id}-${idx}`}>
                            <span className="text-gray-300 dark:text-zinc-700 select-none">/</span>
                            <button
                              onClick={() => handleNavigateToHistoryFolder(idx)}
                              disabled={isLoadingDrive}
                              className="hover:text-blue-500 hover:underline transition-colors cursor-pointer text-gray-500 dark:text-zinc-400 truncate max-w-[80px]"
                              title={folder.name}
                            >
                              {folder.name}
                            </button>
                          </React.Fragment>
                        ))}
                        
                        {currentDriveFolderId !== 'root' && (
                          <>
                            <span className="text-gray-300 dark:text-zinc-700 select-none">/</span>
                            <span className="text-gray-800 dark:text-zinc-200 truncate max-w-[90px] font-black" title={currentDriveFolderName}>
                              {currentDriveFolderName}
                            </span>
                          </>
                        )}
                      </div>

                      {/* Folder Controls */}
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <div className="flex items-center gap-1 shrink-0">
                          {driveFolderHistory.length > 0 && (
                            <button
                              onClick={handleNavigateBack}
                              disabled={isLoadingDrive}
                              className="p-1.5 rounded bg-gray-200 hover:bg-gray-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 transition-colors cursor-pointer text-gray-700 dark:text-zinc-300 flex items-center gap-0.5 font-bold"
                              title={lang === 'it' ? 'Torna alla cartella superiore' : 'Go to parent folder'}
                            >
                              <ChevronRight size={11} className="rotate-180" />
                              <span>{lang === 'it' ? 'Su' : 'Up'}</span>
                            </button>
                          )}
                        </div>
                        
                        <form onSubmit={handleCreateFolder} className="flex items-center gap-1.5 ml-auto">
                          <input
                            type="text"
                            value={newDriveFolderName}
                            onChange={(e) => setNewDriveFolderName(e.target.value)}
                            placeholder={lang === 'it' ? 'Nuova cartella...' : 'New folder...'}
                            className="w-24 bg-white dark:bg-[#0D0F12] border border-gray-200 dark:border-[#2D2D2D] rounded-lg px-2 py-1 text-[9px] text-gray-800 dark:text-[#E0E0E0] focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                          <button
                            type="submit"
                            disabled={isLoadingDrive || !newDriveFolderName.trim()}
                            className="p-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg transition-colors cursor-pointer flex items-center justify-center shrink-0"
                            title={lang === 'it' ? 'Crea cartella' : 'Create folder'}
                          >
                            <Plus size={11} />
                          </button>
                        </form>
                      </div>
                    </div>

                    {/* Actions: Save current document */}
                    <div className="flex gap-2">
                      <button
                        onClick={handleSaveToDrive}
                        disabled={isLoadingDrive}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 bg-blue-600 hover:bg-blue-500 disabled:bg-blue-800/50 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-sm"
                      >
                        <Cloud size={14} className={isLoadingDrive ? 'animate-spin' : ''} />
                        <span>
                          {activeDriveFileId 
                            ? (lang === 'it' ? 'Aggiorna su Google Drive™' : 'Update on Google Drive™') 
                            : (lang === 'it' ? 'Salva qui' : 'Save here')}
                        </span>
                      </button>
                      <button
                        onClick={() => fetchDriveFiles(driveToken!, currentDriveFolderId)}
                        disabled={isLoadingDrive}
                        className="bg-gray-100 dark:bg-[#2C313C] text-gray-700 dark:text-zinc-200 p-2 rounded-xl hover:bg-gray-200 dark:hover:bg-[#3E4451] transition-all cursor-pointer flex items-center justify-center shrink-0"
                        title={lang === 'it' ? 'Aggiorna elenco' : 'Refresh list'}
                      >
                        <RefreshCw size={14} className={isLoadingDrive ? 'animate-spin' : ''} />
                      </button>
                    </div>

                    {/* Quick Open / Insert via Google Drive URL or File ID */}
                    <div className="bg-blue-500/5 border border-blue-500/20 rounded-xl p-2.5 space-y-2 font-sans">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-blue-500 flex items-center gap-1">
                          <Terminal size={11} />
                          {lang === 'it' ? 'Apri da URL o ID Drive' : 'Open via Drive URL or ID'}
                        </span>
                        {activeDriveFileId && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(`gdrive:${activeDriveFileId}`).catch(() => {});
                              showToast(lang === 'it' ? `Copiato gdrive:${activeDriveFileId}` : `Copied gdrive:${activeDriveFileId}`, 'info');
                            }}
                            className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-500 hover:bg-blue-500/20 flex items-center gap-1 cursor-pointer"
                            title={lang === 'it' ? 'Copia ID Drive del file attivo' : 'Copy active file Drive ID'}
                          >
                            <Copy size={9} />
                            ID: {activeDriveFileId.slice(0, 8)}…
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={driveQuickRefInput}
                        onChange={(e) => setDriveQuickRefInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && driveQuickRefInput.trim()) {
                            e.preventDefault();
                            const ref = driveQuickRefInput.trim();
                            handleExecutePosixAction(
                              isDriveReferenceLike(ref) ? ref : `gdrive:${ref}`,
                              'open'
                            ).then(() => setDriveQuickRefInput('')).catch((err: any) => {
                              showToast(err?.message || 'Errore apertura ID/URL Drive', 'error');
                            });
                          }
                        }}
                        placeholder={lang === 'it' ? 'Incolla URL Drive/Docs o File ID...' : 'Paste Drive/Docs URL or File ID...'}
                        className="w-full bg-white dark:bg-[#0D0F12] border border-gray-200 dark:border-[#2D2D2D] rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-gray-800 dark:text-[#E0E0E0] focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isLoadingDrive || !driveQuickRefInput.trim()}
                          onClick={() => {
                            const ref = driveQuickRefInput.trim();
                            handleExecutePosixAction(
                              isDriveReferenceLike(ref) ? ref : `gdrive:${ref}`,
                              'open'
                            ).then(() => setDriveQuickRefInput('')).catch((err: any) => {
                              showToast(err?.message || 'Errore apertura ID/URL Drive', 'error');
                            });
                          }}
                          className="flex-1 py-1 px-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-lg text-[10px] font-bold font-mono cursor-pointer transition-colors"
                          title={lang === 'it' ? 'Apri nell\'editor (:e)' : 'Open in editor (:e)'}
                        >
                          :e Apri
                        </button>
                        <button
                          type="button"
                          disabled={isLoadingDrive || !driveQuickRefInput.trim()}
                          onClick={() => {
                            const ref = driveQuickRefInput.trim();
                            handleExecutePosixAction(
                              isDriveReferenceLike(ref) ? ref : `gdrive:${ref}`,
                              'read'
                            ).then(() => setDriveQuickRefInput('')).catch((err: any) => {
                              showToast(err?.message || 'Errore inserimento ID/URL Drive', 'error');
                            });
                          }}
                          className="flex-1 py-1 px-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg text-[10px] font-bold font-mono cursor-pointer transition-colors"
                          title={lang === 'it' ? 'Inserisci al cursore (:r)' : 'Insert at cursor (:r)'}
                        >
                          :r Inserisci
                        </button>
                        <button
                          type="button"
                          disabled={isLoadingDrive || !driveQuickRefInput.trim()}
                          onClick={() => {
                            const ref = driveQuickRefInput.trim();
                            handleExecutePosixAction(
                              isDriveReferenceLike(ref) ? ref : `gdrive:${ref}`,
                              'tear'
                            ).then(() => setDriveQuickRefInput('')).catch((err: any) => {
                              showToast(err?.message || 'Errore copia ID/URL Drive', 'error');
                            });
                          }}
                          className="flex-1 py-1 px-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white rounded-lg text-[10px] font-bold font-mono cursor-pointer transition-colors"
                          title={lang === 'it' ? 'Copia negli appunti (:tear)' : 'Copy to clipboard (:tear)'}
                        >
                          :tear Copia
                        </button>
                      </div>
                    </div>

                    {/* Filter / Search Drive Files */}
                    <div className="relative font-sans">
                      <input
                        type="text"
                        value={driveSearch}
                        onChange={(e) => setDriveSearch(e.target.value)}
                        placeholder={lang === 'it' ? 'Filtra in questa cartella...' : 'Filter in this folder...'}
                        className="w-full bg-gray-50 dark:bg-[#0D0F12] border border-gray-200 dark:border-[#2D2D2D] rounded-xl pl-8 pr-2.5 py-1.5 text-xs text-gray-800 dark:text-[#E0E0E0] focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                      <Search size={13} className="absolute left-2.5 top-2.5 text-gray-400" />
                    </div>

                    {/* Files & Folders List */}
                    <div className="flex-1 overflow-y-auto space-y-1 font-mono text-[11px] pr-1 max-h-[220px] lg:max-h-none">
                      {isLoadingDrive && driveFiles.length === 0 ? (
                        <div className="text-center py-6 text-gray-400 animate-pulse font-sans">
                          {lang === 'it' ? 'Caricamento contenuti...' : 'Loading contents...'}
                        </div>
                      ) : driveFiles.filter(f => f.name.toLowerCase().includes(driveSearch.toLowerCase())).length === 0 ? (
                        <div className="text-center py-6 text-gray-400 font-sans">
                          {lang === 'it' ? 'Nessun file o cartella trovata.' : 'No files or folders found.'}
                        </div>
                      ) : (
                        driveFiles
                          .filter(f => f.name.toLowerCase().includes(driveSearch.toLowerCase()))
                          .map((file, idx) => {
                            const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
                            const isCurrent = file.id === activeDriveFileId;
                            return (
                              <div
                                key={`sidebar-drive-${file.id}-${idx}`}
                                onClick={() => {
                                  if (isFolder) {
                                    handleNavigateIntoFolder(file.id, file.name);
                                  } else {
                                    handleOpenDriveFile(file);
                                  }
                                }}
                                className={`flex items-center justify-between p-2 rounded-xl transition-all cursor-pointer border ${
                                  isCurrent
                                    ? 'bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800/40 text-blue-800 dark:text-[#8AB4F8] font-bold'
                                    : 'bg-transparent border-transparent hover:bg-gray-100 dark:hover:bg-[#2C313C]/20 text-gray-700 dark:text-zinc-400'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate mr-2">
                                  {isFolder ? (
                                    <Folder size={14} className="text-amber-500 fill-amber-500/15 shrink-0" />
                                  ) : (
                                    <Cloud size={14} className={`${isCurrent ? 'text-blue-500' : 'text-gray-400'} shrink-0`} />
                                  )}
                                  <span className={`truncate ${!isFolder && isBlockedDriveFile(file.mimeType, file.name) ? 'opacity-60' : ''}`}>
                                    {file.name}
                                  </span>
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  {!isFolder && isBlockedDriveFile(file.mimeType, file.name) ? (
                                    <span
                                      className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400"
                                      title={lang === 'it' ? 'Formato binario o proprietario non apribile in LiViA' : 'Binary or proprietary format not supported in LiViA'}
                                    >
                                      {lang === 'it' ? 'Bloccato' : 'Blocked'}
                                    </span>
                                  ) : (
                                    <span className="text-[9px] text-gray-400 font-sans">
                                      {isFolder ? (lang === 'it' ? 'Cartella' : 'Folder') : new Date(file.modifiedTime).toLocaleDateString()}
                                    </span>
                                  )}
                                  {!isFolder && !isBlockedDriveFile(file.mimeType, file.name) && (
                                    <button
                                      onClick={async (e) => {
                                        e.stopPropagation();
                                        setIsLoadingDrive(true);
                                        try {
                                          const fileContent = await runWithDriveAuth((tok) =>
                                            readFromDrive(tok, file.id, file.mimeType, file.name, lang)
                                          );
                                          const success = await copyToClipboard(fileContent);
                                          if (success) {
                                            showToast(lang === 'it' ? `Contenuto di "${file.name}" strappato!` : `Content of "${file.name}" torn!`, 'success');
                                          } else {
                                            showToast(lang === 'it' ? `Impossibile copiare "${file.name}".` : `Failed to copy "${file.name}".`, 'error');
                                          }
                                        } catch (err: any) {
                                          showToast(err?.message || (lang === 'it' ? 'Errore di download da Drive.' : 'Error downloading from Drive.'), 'error');
                                        } finally {
                                          setIsLoadingDrive(false);
                                        }
                                      }}
                                      className="text-gray-400 hover:text-blue-500 p-1 rounded-md hover:bg-gray-200 dark:hover:bg-[#2C313C]"
                                      title={lang === 'it' ? 'Strappa/Copia Contenuto' : 'Tear/Copy Content'}
                                    >
                                      <Copy size={12} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {sidebarTab === 'guide' && (
              <div className="flex flex-col gap-2 flex-1 overflow-y-auto font-sans pr-1">
                
                {/* 1. Presentazione Ufficiale LiViA */}
                <div className="group bg-white dark:bg-[#16181D] border border-emerald-200 dark:border-[#2D2D2D] rounded-xl overflow-hidden shrink-0">
                  <div 
                    onClick={() => setOpenGuideSection(openGuideSection === 'presentation' ? '' : 'presentation')}
                    className="flex items-center justify-between p-3 font-bold text-xs text-emerald-800 dark:text-emerald-400 cursor-pointer select-none bg-emerald-50/50 dark:bg-emerald-900/10 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Sparkles size={14} className="text-emerald-500" />
                      <span>{lang === 'it' ? 'Presentazione Ufficiale LiViA' : 'Official LiViA Presentation'}</span>
                    </div>
                    <ChevronUp size={14} className={`transform transition-transform ${openGuideSection === 'presentation' ? '' : 'rotate-180'}`} />
                  </div>
                  {openGuideSection === 'presentation' && (
                    <div className="p-3 space-y-2.5 text-[10.5px] border-t border-emerald-100 dark:border-[#2D2D2D]">
                      <p className="text-gray-800 dark:text-zinc-200 font-medium leading-relaxed bg-gray-50 dark:bg-[#0D0F12] p-2.5 rounded-lg border border-gray-200/60 dark:border-[#2D2D2D]">
                        {lang === 'it'
                          ? "LiViA (Light Vi Again) è un editor di testo e codice iper-leggero e modale in stile Vim. Unisce perfettamente l'editing offline con l'integrazione Google Workspace™."
                          : "LiViA (Light Vi Again) is a hyper-lightweight, modal Vim-style editor. It seamlessly bridges offline editing with Google Workspace™ integration."}
                      </p>
                      <ul className="space-y-1.5 text-gray-700 dark:text-zinc-300 leading-snug list-disc pl-4">
                        <li><strong>Vim Engine:</strong> {lang === 'it' ? 'Modalità Normal, Insert e Visual native.' : 'Native Normal, Insert, and Visual modes.'}</li>
                        <li><strong>Offline-First:</strong> {lang === 'it' ? 'Nessun database richiesto. File salvati nel browser.' : 'No database required. Files saved in browser.'}</li>
                        <li><strong>Workspace SDK:</strong> {lang === 'it' ? 'Apertura diretta da Drive™ e Docs™.' : 'Direct open from Drive™ and Docs™.'}</li>
                      </ul>
                    </div>
                  )}
                </div>

                {/* 2. Scorciatoie Vim */}
                <div className="group bg-white dark:bg-[#16181D] border border-gray-200 dark:border-[#2D2D2D] rounded-xl overflow-hidden shrink-0">
                  <div 
                    onClick={() => setOpenGuideSection(openGuideSection === 'vim' ? '' : 'vim')}
                    className="flex items-center justify-between p-3 font-bold text-xs text-gray-800 dark:text-gray-200 cursor-pointer select-none bg-gray-50/50 dark:bg-[#16181D]/50 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Terminal size={14} className="text-gray-500" />
                      <span>{lang === 'it' ? 'Comandi Vim Principali' : 'Main Vim Commands'}</span>
                    </div>
                    <ChevronUp size={14} className={`transform transition-transform ${openGuideSection === 'vim' ? '' : 'rotate-180'}`} />
                  </div>
                  {openGuideSection === 'vim' && (
                    <div className="p-3 space-y-2.5 text-[10.5px] border-t border-gray-100 dark:border-[#2D2D2D] text-gray-700 dark:text-zinc-300">
                      <ul className="space-y-1 list-disc pl-4">
                        <li><code>i</code> {lang === 'it' ? 'Modalità Inserimento' : 'Insert Mode'}</li>
                        <li><code>Esc</code> {lang === 'it' ? 'Modalità Comando (Normale)' : 'Command Mode (Normal)'}</li>
                        <li><code>v</code> {lang === 'it' ? 'Modalità Visuale' : 'Visual Mode'}</li>
                        <li><code>:w</code> {lang === 'it' ? 'Salva su disco (POSIX Bridge), workspace o Drive' : 'Save to disk (POSIX Bridge), workspace, or Drive'}</li>
                        <li><code>:q</code> / <code>:q!</code> / <code>:wq</code> {lang === 'it' ? 'Desktop: chiude la finestra LiViA. Mobile: chiude la scheda attiva e torna al file precedente (sull\'ultima scheda chiude LiViA).' : 'Desktop: closes the LiViA window. Mobile: closes the active tab and returns to the previous file (on the last tab closes LiViA).'}</li>
                        <li><code>:q all</code> / <code>:qa</code> / <code>:qa!</code> / <code>:wqa</code> {lang === 'it' ? 'Chiude tutte le schede aperte ed esce da LiViA (Mobile)' : 'Close all open tabs and exit LiViA (Mobile)'}</li>
                        <li><code>:bn</code> / <code>:bp</code> {lang === 'it' ? 'Scorre avanti/indietro tra le schede aperte su Mobile (oltre al contatore schede in barra)' : 'Cycle next/previous open tabs on Mobile (alongside the top-bar tab counter)'}</li>
                        <li><code>:he</code> {lang === 'it' ? 'Apri Manuale Completo (help.md navigabile in Albero/Outline)' : 'Open Full Manual (help.md navigable in Outline)'}</li>
                      </ul>
                    </div>
                  )}
                </div>

                {/* 2b. Terminale (livia-open), File Manager & POSIX Bridge */}
                <div
                  id="guide-posix-section"
                  className="group bg-white dark:bg-[#16181D] border border-teal-200 dark:border-[#2D2D2D] rounded-xl overflow-hidden shrink-0"
                >
                  <div
                    onClick={() => setOpenGuideSection(openGuideSection === 'posix' ? '' : 'posix')}
                    className="flex items-center justify-between p-3 font-bold text-xs text-teal-800 dark:text-teal-400 cursor-pointer select-none bg-teal-50/50 dark:bg-teal-900/10 hover:bg-teal-50 dark:hover:bg-teal-900/20 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Terminal size={14} className="text-teal-500" />
                      <span>
                        {lang === 'it'
                          ? 'Terminale, File Manager & POSIX Bridge'
                          : 'Terminal, File Manager & POSIX Bridge'}
                      </span>
                    </div>
                    <ChevronUp size={14} className={`transform transition-transform ${openGuideSection === 'posix' ? '' : 'rotate-180'}`} />
                  </div>
                  {openGuideSection === 'posix' && (
                    <div className="p-3 space-y-2.5 text-[10.5px] border-t border-teal-100 dark:border-[#2D2D2D] text-gray-700 dark:text-zinc-300">
                      <div>
                        <p className="font-bold text-gray-800 dark:text-zinc-200 mb-1">
                          {lang === 'it'
                            ? '1. Installazione (file in ~/.local/bin/, NON cartelle):'
                            : '1. Setup (executable files in ~/.local/bin/, NOT folders):'}
                        </p>
                        <ul className="space-y-1 list-disc pl-4 leading-snug">
                          <li>
                            <strong>{lang === 'it' ? 'Auto-avvio systemd (consigliato):' : 'systemd auto-start (recommended):'}</strong>{' '}
                            {lang === 'it'
                              ? 'in un colpo solo crea i due file eseguibili ~/.local/bin/livia-bridge.py e ~/.local/bin/livia-open + il servizio utente systemd. Non serve creare cartelle né reinstallare livia-open.'
                              : 'in one step creates both executable files ~/.local/bin/livia-bridge.py and ~/.local/bin/livia-open + the systemd user service. No manual folders or extra installs needed.'}
                          </li>
                          <li>
                            <strong>{lang === 'it' ? 'Attenzione:' : 'Important:'}</strong>{' '}
                            {lang === 'it'
                              ? '~/.local/bin/livia-open è un FILE eseguibile Python (senza estensione .py), NON una cartella.'
                              : '~/.local/bin/livia-open is an executable Python FILE (without .py extension), NOT a folder.'}
                          </li>
                          <li>
                            <strong>{lang === 'it' ? 'Solo dai sorgenti (manuale):' : 'Manual from source:'}</strong>{' '}
                            {lang === 'it'
                              ? 'usa python3 scripts/livia-open.py \'file\' oppure copia lo script come file in ~/.local/bin/livia-open.'
                              : 'run python3 scripts/livia-open.py \'file\' or copy it as the file ~/.local/bin/livia-open.'}
                          </li>
                        </ul>
                      </div>

                      <div className="pt-2 border-t border-gray-100 dark:border-[#2D2D2D]">
                        <p className="font-bold text-gray-800 dark:text-zinc-200 mb-1">
                          {lang === 'it' ? '2. Avvio da Terminale, File Manager ([apri]) & Google Drive:' : '2. Terminal, File Manager ([apri]) & Google Drive Launch:'}
                        </p>
                        <pre className="p-2 rounded-lg bg-gray-900 text-emerald-300 font-mono text-[10px] overflow-x-auto leading-relaxed">
{lang === 'it'
  ? `livia-open 'file da aprire.md'          # locale staccato\nlivia-open -f 'file da aprire.md'       # attende chiusura\nlivia-open {id}                         # Google Drive (auto ID/URL)\nlivia-open -d {id}                      # Google Drive (file manager [x])\nEDITOR="livia-open -f" crontab -e       # come $EDITOR`
  : `livia-open 'file to open.md'            # local detached\nlivia-open -f 'file to open.md'         # wait until closed\nlivia-open {id}                         # Google Drive (auto ID/URL)\nlivia-open -d {id}                      # Google Drive (file manager [x])\nEDITOR="livia-open -f" crontab -e       # as $EDITOR`}
                        </pre>
                        <pre className="mt-1.5 p-2 rounded-lg bg-gray-900 text-teal-300 font-mono text-[10px] overflow-x-auto leading-relaxed">
{`[apri]\nmd   = livia-open {}\ntxt  = livia-open {}\ntex  = livia-open {}\ndocx = livia-open {}\n\n[apri-drive]\nmd txt tex py json c html = livia-open -d {id}`}
                        </pre>
                        <ul className="space-y-1 list-disc pl-4 mt-1.5 leading-snug">
                          <li>
                            {lang === 'it'
                              ? 'Di default libera subito il terminale; con -f (alias --foreground / --wait) avvia un profilo Chrome temporaneo isolato con Bridge auto-collegato e resta in attesa finché tutte le finestre aperte non vengono chiuse (:q, :q!, :wq, Alt+F4). Premendo Ctrl+C il terminale si libera subito lasciando LiViA aperta (pulizia /tmp automatica alla chiusura).'
                              : 'Detaches by default; with -f (aliases --foreground / --wait) launches an isolated temporary Chrome profile with auto-connected Bridge and waits until all opened windows close (:q, :q!, :wq, Alt+F4). Pressing Ctrl+C releases the terminal immediately while keeping LiViA open (auto-cleans /tmp on exit).'}
                          </li>
                          <li>
                            {lang === 'it'
                              ? 'Google Drive da CLI / valed: livia-open -d {id} (o livia-open {id}). Apre file di testo/codice e Google Docs (come Markdown), bloccando .docx, Fogli, Presentazioni e cartelle. Prima di :w / :wq verifica conflitti remoti e permessi di scrittura (modale Conflitto, :w! forza, :e! ricarica, badge Sola lettura).'
                              : 'Google Drive from CLI / valed: livia-open -d {id} (or livia-open {id}). Opens text/code files and Google Docs (as Markdown), blocking .docx, Sheets, Slides, and folders. Before :w / :wq checks remote conflicts and write permissions (Conflict modal, :w! forces, :e! reloads, Read-only badge).'}
                          </li>
                          <li>
                            {lang === 'it'
                              ? 'Compatibile con sudo livia-open -f e file multipli. Variabili opzionali: LIVIA_ORIGIN, LIVIA_BRIDGE_PORT, LIVIA_BROWSER.'
                              : 'Compatible with sudo livia-open -f and multiple files. Optional env vars: LIVIA_ORIGIN, LIVIA_BRIDGE_PORT, LIVIA_BROWSER.'}
                          </li>
                        </ul>
                      </div>

                      <div className="pt-2 border-t border-gray-100 dark:border-[#2D2D2D]">
                        <p className="font-bold text-gray-800 dark:text-zinc-200 mb-1">
                          {lang === 'it' ? '3. Cartelle fuori $HOME (/mnt) & Modalità SUDO:' : '3. Paths outside $HOME (/mnt) & SUDO Mode:'}
                        </p>
                        <ul className="space-y-1 list-disc pl-4 leading-snug">
                          <li>
                            <strong>{lang === 'it' ? 'Tutto il filesystem (es. /mnt, /media):' : 'Full filesystem (e.g. /mnt, /media):'}</strong>{' '}
                            {lang === 'it'
                              ? 'il Bridge abilita di default l\'intero filesystem rispettando i permessi Linux dell\'utente (blocca sempre ~/.ssh e ~/.gnupg). Se avevi una versione precedente del Bridge, riesegui "Auto-avvio systemd" da POSIX / ID.'
                              : 'the Bridge enables the full filesystem by default respecting Linux user permissions (always blocking ~/.ssh and ~/.gnupg). If upgrading from an older Bridge, re-run "systemd auto-start" in POSIX / ID.'}
                          </li>
                          <li>
                            <strong>{lang === 'it' ? 'Abilita sudo su Debian/Ubuntu (1 volta):' : 'Enable sudo on Debian/Ubuntu (once):'}</strong>{' '}
                            <code>sudo ln -sf "$HOME/.local/bin/livia-open" /usr/local/bin/livia-open</code>
                          </li>
                          <li>
                            <strong>{lang === 'it' ? 'Da terminale o File Manager con sudo:' : 'From terminal or sudo File Manager:'}</strong>{' '}
                            {lang === 'it'
                              ? 'usa sudo livia-open \'/etc/fstab\' (o avvia il file manager con sudo e premi x): livia-open eredita sudo automaticamente, tiene Chrome sull\'utente normale e sincronizza ogni :w in tempo reale preservando proprietario e permessi.'
                              : 'run sudo livia-open \'/etc/fstab\' (or launch your file manager with sudo and press x): livia-open inherits sudo automatically, keeps Chrome unprivileged, and live-syncs every :w preserving owner and permissions.'}
                          </li>
                          <li>
                            <strong>{lang === 'it' ? 'Sicurezza & "Rigenera token":' : 'Security & "Regenerate token":'}</strong>{' '}
                            {lang === 'it'
                              ? 'il bridge è protetto da una chiave segreta 256-bit (condivisa solo tra LiViA e livia-bridge.py) che blocca altri siti/processi locali. "Rigenera token" serve solo se sospetti che il token sia stato esposto: dopo averlo premuto riesegui "Auto-avvio systemd" per aggiornare lo script locale.'
                              : 'the bridge is protected by a shared 256-bit secret key (blocking other local websites/processes). Use "Regenerate token" only if you suspect exposure, then re-run "systemd auto-start" to update the local script.'}
                          </li>
                        </ul>
                      </div>

                      <div className="pt-2 border-t border-gray-100 dark:border-[#2D2D2D]">
                        <p className="font-bold text-gray-800 dark:text-zinc-200 mb-1">
                          {lang === 'it' ? '4. Verifica, Diagnostica (senza sudo) & Offline:' : '4. Verification, Diagnostics (no sudo) & Offline:'}
                        </p>
                        <pre className="p-2 rounded-lg bg-gray-900 text-amber-300 font-mono text-[10px] overflow-x-auto leading-relaxed">
{`systemctl --user status livia-bridge\nls -lh ~/.local/bin/livia-*\nwhich livia-open`}
                        </pre>
                        <p className="mt-1.5 leading-snug">
                          {lang === 'it'
                            ? 'Con il bridge attivo su 127.0.0.1:41937, :e, :r, :tear e :w leggono e salvano direttamente su disco anche al 100% offline (solo AI/Drive si mettono in pausa senza rete).'
                            : 'With the bridge active on 127.0.0.1:41937, :e, :r, :tear, and :w read and save directly on disk even 100% offline (only AI/Drive pause without network).'}
                        </p>
                      </div>

                      <button
                        onClick={() => setIsPosixModalOpen(true)}
                        className="w-full py-1.5 px-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-[10.5px] font-bold transition-colors cursor-pointer"
                      >
                        {lang === 'it'
                          ? 'Apri configurazione POSIX / ID & livia-open'
                          : 'Open POSIX / ID & livia-open Setup'}
                      </button>
                    </div>
                  )}
                </div>
                
                {/* 3. Gemini Gems & API */}
                <div className="group bg-white dark:bg-[#16181D] border border-blue-200 dark:border-[#2D2D2D] rounded-xl overflow-hidden shrink-0">
                  <div 
                    onClick={() => setOpenGuideSection(openGuideSection === 'ai' ? '' : 'ai')}
                    className="flex items-center justify-between p-3 font-bold text-xs text-blue-800 dark:text-blue-400 cursor-pointer select-none bg-blue-50/50 dark:bg-blue-900/10 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Sparkles size={14} className="text-blue-500" />
                      <span>{lang === 'it' ? 'Gemini AI & Profili' : 'Gemini AI & Profiles'}</span>
                    </div>
                    <ChevronUp size={14} className={`transform transition-transform ${openGuideSection === 'ai' ? '' : 'rotate-180'}`} />
                  </div>
                  {openGuideSection === 'ai' && (
                    <div className="p-3 space-y-2 text-[10.5px] border-t border-blue-100 dark:border-[#2D2D2D] text-gray-700 dark:text-zinc-300">
                      <p>
                        <strong>{lang === 'it' ? 'Modelli Disponibili:' : 'Available Models:'}</strong>
                      </p>
                      <ul className="space-y-1 list-disc pl-4">
                        <li><strong>⚡ Gemini Helium (Elio)</strong> (<code>gemini-helium</code>): {lang === 'it' ? 'Predefinito veloce e ottimizzato per il Free Tier.' : 'Fast default optimized for the Free Tier.'}</li>
                        <li><strong>🧠 Gemini 4 Neon</strong> (<code>gemini-4-neon</code>): {lang === 'it' ? 'Testi complessi, codice e analisi STEM avanzata.' : 'Complex text, coding, and advanced STEM analysis.'}</li>
                        <li><strong>🔥 Gemini 4 Carbon</strong> (<code>gemini-4-carbon</code>): {lang === 'it' ? 'Modello ammiraglia per ragionamento profondo e architettura.' : 'Flagship model for deep reasoning and architecture.'}</li>
                        <li><strong>🔄 {lang === 'it' ? 'Aggiornamento Dinamico' : 'Dynamic Sync'}</strong>: {lang === 'it' ? 'Usa il pulsante di aggiornamento o Impostazioni → Aggiungi ID modello per usare qualsiasi futuro modello senza modificare il codice.' : 'Use the refresh button or Settings → Custom Model ID to adopt any future model without editing code.'}</li>
                      </ul>
                      <p className="mt-2">
                        <strong>{lang === 'it' ? 'Gemini Gems (Profili AI):' : 'Gemini Gems (AI Profiles):'}</strong><br />
                        {lang === 'it'
                          ? 'Configura istruzioni di sistema (System Prompts) dalle Impostazioni per alterare il comportamento dell\'IA. Quando attivi un profilo dalla tendina in alto, questo funge da direttiva prioritaria.'
                          : 'Configure system instructions from Settings to alter AI behavior. When a profile is active from the top dropdown, it acts as the primary directive.'}
                      </p>
                      <p className="mt-2">
                        <strong>{lang === 'it' ? 'Comandi AI Rapidi:' : 'Quick AI Commands:'}</strong>
                      </p>
                      <ul className="space-y-1 list-disc pl-4">
                        <li><code>:ai &lt;prompt&gt;</code> / <code>:gem &lt;prompt&gt;</code> {lang === 'it' ? 'Applica istruzione al testo' : 'Apply instruction to text'}</li>
                        <li><code>:gem model &lt;id&gt;</code> {lang === 'it' ? 'Cambia modello (es. helium, neon, carbon o qualsiasi ID gemini-*)' : 'Switch model (e.g. helium, neon, carbon or any gemini-* ID)'}</li>
                        <li><code>:gem models refresh</code> {lang === 'it' ? 'Aggiorna elenco modelli direttamente dall\'API Gemini' : 'Refresh model catalog directly from Gemini API'}</li>
                        <li><code>:tr &lt;lang&gt;</code> {lang === 'it' ? 'Traduci (es. :tr it)' : 'Translate (e.g. :tr it)'}</li>
                        <li><code>:lat &lt;tema&gt;</code> {lang === 'it' ? 'Testo segnaposto (es. standard)' : 'Placeholder (e.g. standard)'}</li>
                      </ul>
                      <p className="mt-2">
                        <strong>{lang === 'it' ? 'Chiavi API & Volumi:' : 'API Keys & Workloads:'}</strong><br />
                        {lang === 'it' 
                          ? 'Usa la tua API Key gratuita (Google AI Studio) nelle Impostazioni. Gli abbonamenti consumer (es. Google One AI Premium) NON includono API per sviluppatori.' 
                          : 'Use your free API Key (Google AI Studio) in Settings. Consumer subscriptions (e.g. Google One AI Premium) DO NOT include developer APIs.'}
                      </p>
                    </div>
                  )}
                </div>

                {/* 4. Formattazione Avanzata */}
                <div className="group bg-white dark:bg-[#16181D] border border-purple-200 dark:border-[#2D2D2D] rounded-xl overflow-hidden shrink-0">
                  <div 
                    onClick={() => setOpenGuideSection(openGuideSection === 'format' ? '' : 'format')}
                    className="flex items-center justify-between p-3 font-bold text-xs text-purple-800 dark:text-purple-400 cursor-pointer select-none bg-purple-50/50 dark:bg-purple-900/10 hover:bg-purple-50 dark:hover:bg-purple-900/20 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <BookOpen size={14} className="text-purple-500" />
                      <span>{lang === 'it' ? 'Guide Formattazione & Immagini' : 'Formatting & Images Guides'}</span>
                    </div>
                    <ChevronUp size={14} className={`transform transition-transform ${openGuideSection === 'format' ? '' : 'rotate-180'}`} />
                  </div>
                  {openGuideSection === 'format' && (
                    <div className="p-3 space-y-2.5 border-t border-purple-100 dark:border-[#2D2D2D]">
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          onClick={() => {
                            let f = virtualFiles.find(x => x.name === 'help_colors.md');
                            if (!f) f = HELP_COLORS_TEMPLATE;
                            setVirtualFiles(prev => [...prev.filter(x => x.name !== 'help_colors.md'), f!]);
                            openBuffer({ filename: 'help_colors.md', content: f.content, format: 'md', source: 'help' });
                            if (isMobilePlatform) setShowCheatsheet(false);
                          }}
                          className="p-1.5 bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300 rounded text-[10px] font-bold text-center border border-purple-200 dark:border-purple-800/50 cursor-pointer"
                        >
                          🎨 {lang === 'it' ? 'Colori' : 'Colors'}
                        </button>
                        <button
                          onClick={() => {
                            let f = virtualFiles.find(x => x.name === 'help_figures.md');
                            if (!f) f = HELP_FIGURES_TEMPLATE;
                            setVirtualFiles(prev => [...prev.filter(x => x.name !== 'help_figures.md'), f!]);
                            openBuffer({ filename: 'help_figures.md', content: f.content, format: 'md', source: 'help' });
                            if (isMobilePlatform) setShowCheatsheet(false);
                          }}
                          className="p-1.5 bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300 rounded text-[10px] font-bold text-center border border-purple-200 dark:border-purple-800/50 cursor-pointer"
                        >
                          🖼️ {lang === 'it' ? 'Immagini' : 'Images'}
                        </button>
                        <button
                          onClick={() => {
                            let f = virtualFiles.find(x => x.name === 'help_tables.md');
                            if (!f) f = HELP_TABLES_TEMPLATE;
                            setVirtualFiles(prev => [...prev.filter(x => x.name !== 'help_tables.md'), f!]);
                            openBuffer({ filename: 'help_tables.md', content: f.content, format: 'md', source: 'help' });
                            if (isMobilePlatform) setShowCheatsheet(false);
                          }}
                          className="p-1.5 bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300 rounded text-[10px] font-bold text-center border border-purple-200 dark:border-purple-800/50 cursor-pointer"
                        >
                          📊 {lang === 'it' ? 'Tabelle' : 'Tables'}
                        </button>
                        <button
                          onClick={() => {
                            let f = virtualFiles.find(x => x.name === 'help_ai.md');
                            if (!f) f = getHelpAiTemplate(lang);
                            setVirtualFiles(prev => [...prev.filter(x => x.name !== 'help_ai.md'), f!]);
                            openBuffer({ filename: 'help_ai.md', content: f.content, format: 'md', source: 'help' });
                            if (isMobilePlatform) setShowCheatsheet(false);
                          }}
                          className="p-1.5 bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300 rounded text-[10px] font-bold text-center border border-purple-200 dark:border-purple-800/50 cursor-pointer"
                        >
                          🤖 {lang === 'it' ? 'AI Gems' : 'AI Gems'}
                        </button>
                      </div>
                      
                      <p className="text-[10px] text-gray-700 dark:text-zinc-300 mt-2">
                        <strong>{lang === 'it' ? 'Perché niente import automatico Drive/Firebase per le immagini?' : 'Why no automatic Drive/Firebase import for images?'}</strong><br/>
                        {lang === 'it' 
                          ? 'LiViA è un editor offline testuale in RAM (VFS). I file Markdown (.md) non contengono binari. Per motivi di sicurezza (CORS), il browser impedisce all\'app di estrarre immagini Cloud senza esplicito permesso. Puoi usare URL pubblici, Base64 (salvato nel file) o URL Blob temporanei (perfetti per esportazione rapida PDF).'
                          : 'LiViA is an offline text-based in-RAM editor (VFS). Markdown (.md) files cannot hold binaries. For security reasons (CORS), the browser prevents the app from pulling Cloud images without explicit permission. You can use public URLs, Base64 (saved in file), or temporary Blob URLs (perfect for rapid PDF export).'}
                      </p>
                    </div>
                  )}
                </div>

                {/* 5. Moolenaar */}
                <div className="group bg-white dark:bg-[#16181D] border border-amber-200 dark:border-[#2D2D2D] rounded-xl overflow-hidden shrink-0">
                  <div 
                    onClick={() => setOpenGuideSection(openGuideSection === 'memory' ? '' : 'memory')}
                    className="flex items-center justify-between p-3 font-bold text-xs text-amber-800 dark:text-amber-400 cursor-pointer select-none bg-amber-50/50 dark:bg-amber-900/10 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Sparkles size={14} className="text-amber-500" />
                      <span>{lang === 'it' ? 'In Memoria & Copyright' : 'In Memory & Copyright'}</span>
                    </div>
                    <ChevronUp size={14} className={`transform transition-transform ${openGuideSection === 'memory' ? '' : 'rotate-180'}`} />
                  </div>
                  {openGuideSection === 'memory' && (
                    <div className="p-3 space-y-2 text-[10.5px] border-t border-amber-100 dark:border-[#2D2D2D] text-gray-700 dark:text-zinc-300">
                      <p>
                        {lang === 'it'
                          ? "In memoria di Bram Moolenaar (1961 - 2023), l'altruista creatore di Vim. LiViA è un piccolo omaggio alla sua filosofia e invita a sostenere i bambini in Uganda (ICCF Holland)."
                          : "In memory of Bram Moolenaar (1961 - 2023), the altruistic creator of Vim. LiViA is a small tribute to his philosophy, encouraging users to support orphans in Uganda (ICCF Holland)."}
                      </p>
                      <div className="pt-2 border-t border-gray-100 dark:border-[#2D2D2D]">
                        <strong>Author:</strong> Ing. Mario Fantini<br/>
                        {lang === 'it' ? 'Tutti i diritti riservati.' : 'All rights reserved.'}
                      </div>
                    </div>
                  )}
                </div>

              </div>
            )}

            {/* Prompt Mode Information footnote */}
            <div className="mt-auto pt-3 border-t border-gray-100 dark:border-[#2D2D2D] text-[10px] text-gray-400 dark:text-zinc-500 text-center leading-relaxed font-sans">
              {lang === 'it' 
                ? 'Progettato per l\'integrazione con Gboard di Android e Clipboard nativa Linux Debian.' 
                : 'Designed for Android Gboard and native Linux Debian clipboard integration.'}
            </div>

          </aside>
            </div>
          </div>
        )}

      </main>

      {/* Auxiliary Key Bar - Rendered conditionally with North-South Resizer Handle */}
      {!isDriveFullScreen && showAuxiliaryKeyboard && (
        <div 
          style={{ 
            height: `${(isSoftKeyboardOpen || isVisualKeyboardOpen) && typeof window !== 'undefined' && window.innerWidth < 1024 ? Math.min(keyboardHeight, 84) : keyboardHeight}px` 
          }}
          className="relative shrink-0 border-t border-gray-200 dark:border-[#2D2D2D] bg-gray-100 dark:bg-[#16181D] flex flex-col min-h-[72px] max-h-[32dvh] lg:max-h-[450px] transition-all duration-75"
        >
          {/* North-South Vertical Drag Resizer Handle */}
          <div
            onMouseDown={(e) => {
              e.preventDefault();
              setIsResizingKeyboardHeight(true);
              setDragStartY(e.clientY);
              setDragStartHeight(keyboardHeight);
            }}
            onTouchStart={(e) => {
              if (e.touches[0]) {
                setIsResizingKeyboardHeight(true);
                setDragStartY(e.touches[0].clientY);
                setDragStartHeight(keyboardHeight);
              }
            }}
            className="h-2.5 hover:h-3.5 cursor-row-resize bg-gray-200 dark:bg-[#2D2D2D] hover:bg-blue-500/40 active:bg-blue-500/60 transition-all select-none w-full flex items-center justify-center group shrink-0 touch-none"
            title={lang === 'it' ? 'Trascina verticalmente (Nord-Sud) per ridimensionare le scorciatoie' : 'Drag vertically (North-South) to resize shortcuts'}
          >
            <div className="h-1 w-12 bg-gray-400 dark:bg-zinc-600 group-hover:bg-blue-500 rounded-full transition-colors" />
          </div>

          <div className="flex-1 overflow-y-auto">
            <AuxiliaryKeyboard
              mode={activeMode}
              onKeyPress={handleSimulateKey}
              onYankCurrent={handleYankCurrentLine}
              onPasteCurrent={handlePasteCurrent}
              onCopyAll={handleCopyAll}
              format={format}
              lang={lang}
              onInsertSnippet={handleInsertSnippet}
              isSoftKeyboardOpen={isSoftKeyboardOpen}
              onToggleSoftKeyboard={handleToggleSoftKeyboard}
              onOpenAiAssistant={handleOpenAiAssistant}
            />
          </div>
        </div>
      )}

      {/* Google Drive Full-Screen Modal Overlay */}
      {isDriveFullScreen && (
        <div className="fixed inset-0 z-[100000] bg-white dark:bg-[#0D0F12] p-4 sm:p-6 flex flex-col font-sans overflow-hidden">
          <div className="flex items-center justify-between pb-4 border-b border-gray-200 dark:border-[#2D2D2D] mb-4">
            <div className="flex items-center gap-2">
              {drivePickerFilter === 'docs' ? <FileText size={20} className="text-blue-600" /> : <Cloud size={20} className="text-blue-500" />}
              <h2 className="text-base font-bold text-gray-800 dark:text-zinc-100">
                {drivePickerFilter === 'docs' 
                  ? (lang === 'it' ? 'Esplora Google Docs™' : 'Explore Google Docs™')
                  : (lang === 'it' ? 'Esplora Google Drive™' : 'Explore Google Drive™')}
              </h2>
            </div>
            <button
              onClick={() => setIsDriveFullScreen(false)}
              className="px-3 py-1.5 bg-gray-100 dark:bg-[#2C313C] hover:bg-gray-200 dark:hover:bg-[#3E4451] text-gray-700 dark:text-zinc-200 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Minimize2 size={14} />
              <span>{lang === 'it' ? 'Riduci Finestra' : 'Minimize Window'}</span>
            </button>
          </div>

          {!driveUser ? (
            <div className="flex-1 flex flex-col items-center justify-center">
              <Cloud size={48} className="text-blue-500 mb-4 opacity-50" />
              <h3 className="text-lg font-bold text-gray-800 dark:text-zinc-100 mb-2">
                {lang === 'it' ? 'Autenticazione Richiesta' : 'Authentication Required'}
              </h3>
              <p className="text-sm text-gray-500 dark:text-zinc-400 text-center max-w-md mb-6">
                {lang === 'it'
                  ? 'Devi accedere con il tuo account Google per esplorare e importare file da Google Drive o Google Docs.'
                  : 'You must sign in with your Google account to browse and import files from Google Drive or Google Docs.'}
              </p>
              <button
                onClick={handleDriveSignIn}
                className="border border-gray-300 dark:border-zinc-700 hover:bg-gray-50 dark:hover:bg-zinc-800 rounded-xl py-3 px-6 transition-all cursor-pointer flex items-center justify-center gap-3"
              >
                <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className="w-5 h-5 shrink-0" style={{ display: 'block' }}>
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
                  <path fill="none" d="M0 0h48v48H0z"></path>
                </svg>
                <span className="text-gray-700 dark:text-zinc-200 font-bold">{lang === 'it' ? 'Accedi con Google' : 'Sign in with Google'}</span>
              </button>
            </div>
          ) : (
            <>
          {/* Quick URL / File ID Open Bar + Search bar & Refresh */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 mb-3 bg-blue-500/5 border border-blue-500/20 p-2.5 rounded-xl">
            <div className="flex items-center gap-1.5 text-xs font-bold text-blue-500 shrink-0">
              <Terminal size={14} />
              <span>{lang === 'it' ? 'URL o ID Diretto:' : 'Direct URL or ID:'}</span>
            </div>
            <input
              type="text"
              value={driveQuickRefInput}
              onChange={(e) => setDriveQuickRefInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && driveQuickRefInput.trim()) {
                  e.preventDefault();
                  const ref = driveQuickRefInput.trim();
                  handleExecutePosixAction(
                    isDriveReferenceLike(ref) ? ref : `gdrive:${ref}`,
                    'open'
                  ).then(() => {
                    setDriveQuickRefInput('');
                    setIsDriveFullScreen(false);
                  }).catch((err: any) => {
                    showToast(err?.message || 'Errore apertura ID/URL Drive', 'error');
                  });
                }
              }}
              placeholder={lang === 'it' ? 'Incolla URL Google Drive / Docs oppure File ID (es. 1BxiMVs0XRA5...)...' : 'Paste Google Drive / Docs URL or File ID...'}
              className="flex-1 bg-white dark:bg-[#16181D] border border-gray-200 dark:border-[#2D2D2D] rounded-lg px-3 py-1.5 text-xs font-mono text-gray-800 dark:text-[#E0E0E0] focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isLoadingDrive || !driveQuickRefInput.trim()}
                onClick={() => {
                  const ref = driveQuickRefInput.trim();
                  handleExecutePosixAction(
                    isDriveReferenceLike(ref) ? ref : `gdrive:${ref}`,
                    'open'
                  ).then(() => {
                    setDriveQuickRefInput('');
                    setIsDriveFullScreen(false);
                  }).catch((err: any) => {
                    showToast(err?.message || 'Errore apertura ID/URL Drive', 'error');
                  });
                }}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-lg text-xs font-bold font-mono cursor-pointer transition-colors"
              >
                :e Apri
              </button>
              <button
                type="button"
                disabled={isLoadingDrive || !driveQuickRefInput.trim()}
                onClick={() => {
                  const ref = driveQuickRefInput.trim();
                  handleExecutePosixAction(
                    isDriveReferenceLike(ref) ? ref : `gdrive:${ref}`,
                    'read'
                  ).then(() => {
                    setDriveQuickRefInput('');
                    setIsDriveFullScreen(false);
                  }).catch((err: any) => {
                    showToast(err?.message || 'Errore inserimento ID/URL Drive', 'error');
                  });
                }}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg text-xs font-bold font-mono cursor-pointer transition-colors"
              >
                :r Inserisci
              </button>
              <button
                type="button"
                disabled={isLoadingDrive || !driveQuickRefInput.trim()}
                onClick={() => {
                  const ref = driveQuickRefInput.trim();
                  handleExecutePosixAction(
                    isDriveReferenceLike(ref) ? ref : `gdrive:${ref}`,
                    'tear'
                  ).then(() => {
                    setDriveQuickRefInput('');
                    setIsDriveFullScreen(false);
                  }).catch((err: any) => {
                    showToast(err?.message || 'Errore copia ID/URL Drive', 'error');
                  });
                }}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white rounded-lg text-xs font-bold font-mono cursor-pointer transition-colors"
              >
                :tear Copia
              </button>
            </div>
          </div>

          {/* Search bar & Refresh */}
          <div className="flex items-center gap-3 mb-4">
            <div className="relative flex-1">
              <input
                type="text"
                value={driveSearch}
                onChange={(e) => setDriveSearch(e.target.value)}
                placeholder={lang === 'it' ? 'Cerca file e cartelle in Google Drive™...' : 'Search files and folders in Google Drive™...'}
                className="w-full bg-gray-50 dark:bg-[#16181D] border border-gray-200 dark:border-[#2D2D2D] rounded-xl pl-9 pr-3 py-2 text-sm text-gray-800 dark:text-[#E0E0E0] focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <Search size={16} className="absolute left-3 top-3 text-gray-400" />
            </div>
            <button
              onClick={() => fetchDriveFiles(driveToken!, currentDriveFolderId)}
              disabled={isLoadingDrive}
              className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2"
            >
              <RefreshCw size={14} className={isLoadingDrive ? 'animate-spin' : ''} />
              <span>{lang === 'it' ? 'Aggiorna' : 'Refresh'}</span>
            </button>
          </div>

          {/* Folder breadcrumbs */}
          <div className="flex items-center gap-1.5 flex-wrap text-xs font-bold text-gray-600 dark:text-zinc-400 bg-gray-100 dark:bg-[#16181D] p-3 rounded-xl mb-4">
            <button
              onClick={handleNavigateToRoot}
              disabled={isLoadingDrive || currentDriveFolderId === 'root'}
              className={`hover:text-blue-500 transition-colors cursor-pointer flex items-center gap-1 ${
                currentDriveFolderId === 'root' 
                  ? 'text-gray-800 dark:text-zinc-200 font-black' 
                  : 'text-gray-400 dark:text-zinc-500'
              }`}
              title={lang === 'it' ? 'Vai alla radice di Google Drive™' : 'Go to Google Drive™ root'}
            >
              <Folder size={14} className={currentDriveFolderId === 'root' ? 'text-blue-500 fill-blue-500/10' : 'text-gray-400'} />
              <span>{lang === 'it' ? 'Il mio Drive' : 'My Drive'}</span>
            </button>
            {driveFolderHistory.map((folder, idx) => (
              <React.Fragment key={`modal-hist-${folder.id}-${idx}`}>
                <span className="text-gray-300 dark:text-zinc-700 select-none">/</span>
                <button
                  onClick={() => handleNavigateToHistoryFolder(idx)}
                  disabled={isLoadingDrive}
                  className="hover:text-blue-500 hover:underline cursor-pointer text-gray-500 dark:text-zinc-400"
                  title={folder.name}
                >
                  {folder.name}
                </button>
              </React.Fragment>
            ))}
            {currentDriveFolderId !== 'root' && (
              <>
                <span className="text-gray-300 dark:text-zinc-700 select-none">/</span>
                <span className="text-gray-800 dark:text-zinc-200 font-black" title={currentDriveFolderName}>
                  {currentDriveFolderName}
                </span>
              </>
            )}
          </div>

          {/* Grid view of Files & Folders */}
          <div className="flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {driveFiles
              .filter(f => f.name.toLowerCase().includes(driveSearch.toLowerCase()))
              .filter(f => drivePickerFilter === 'all' || f.mimeType === 'application/vnd.google-apps.folder' || f.mimeType === 'application/vnd.google-apps.document')
              .map((file, idx) => {
                const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
                const isCurrent = file.id === activeDriveFileId;
                return (
                  <div
                    key={`modal-drive-${file.id}-${idx}`}
                    onClick={() => {
                      if (isFolder) {
                        handleNavigateIntoFolder(file.id, file.name);
                      } else {
                        setPendingFileAction({ source: 'drive', name: file.name, driveFile: file });
                        setIsDriveFullScreen(false);
                      }
                    }}
                    className={`p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                      isCurrent
                        ? 'bg-blue-50 dark:bg-blue-950/30 border-blue-300 dark:border-blue-700 text-blue-900 dark:text-[#8AB4F8]'
                        : 'bg-white dark:bg-[#16181D] border-gray-200 dark:border-[#2D2D2D] hover:border-blue-400 dark:hover:border-blue-600'
                    }`}
                  >
                    <div className="flex items-start justify-between w-full">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {isFolder ? (
                          <Folder size={24} className="text-amber-500 fill-amber-500/20 shrink-0 mt-0.5" />
                        ) : (
                          <Cloud size={24} className="text-blue-500 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="font-bold text-xs truncate block text-gray-800 dark:text-zinc-200">
                            {file.name}
                          </span>
                          <span className="text-[10px] text-gray-400 dark:text-zinc-500 block mt-1 font-mono">
                            {isFolder ? (lang === 'it' ? 'Cartella' : 'Folder') : new Date(file.modifiedTime).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                      {!isFolder && !isBlockedDriveFile(file.mimeType, file.name) && (
                        <button
                          onClick={async (e) => {
                            e.stopPropagation();
                            setIsLoadingDrive(true);
                            try {
                              const fileContent = await runWithDriveAuth((tok) =>
                                readFromDrive(tok, file.id, file.mimeType, file.name, lang)
                              );
                              const success = await copyToClipboard(fileContent);
                              if (success) {
                                showToast(lang === 'it' ? `Contenuto di "${file.name}" strappato!` : `Content of "${file.name}" torn!`, 'success');
                              } else {
                                showToast(lang === 'it' ? `Impossibile copiare "${file.name}".` : `Failed to copy "${file.name}".`, 'error');
                              }
                            } catch (err: any) {
                              showToast(err?.message || (lang === 'it' ? 'Errore di download da Drive.' : 'Error downloading from Drive.'), 'error');
                            } finally {
                              setIsLoadingDrive(false);
                            }
                          }}
                          className="text-gray-400 hover:text-blue-500 p-1.5 rounded-md hover:bg-gray-200 dark:hover:bg-[#2C313C] shrink-0 ml-2"
                          title={lang === 'it' ? 'Strappa/Copia Contenuto' : 'Tear/Copy Content'}
                        >
                          <Copy size={16} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
          </>
          )}
        </div>
      )}

      {/* Pending Action Modal (Import / Tear) */}
      {pendingFileAction && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 font-sans">
          <div className="bg-white dark:bg-[#16181D] w-full max-w-sm rounded-2xl shadow-2xl border border-gray-200 dark:border-[#2D2D2D] overflow-hidden flex flex-col">
            <div className="p-4 border-b border-gray-100 dark:border-[#2D2D2D] flex items-center justify-between bg-gray-50/50 dark:bg-[#0D0F12]/50">
              <h3 className="font-bold text-gray-800 dark:text-zinc-100 flex items-center gap-2">
                <Sparkles size={16} className="text-blue-500" />
                {lang === 'it' ? 'Azione Richiesta' : 'Action Required'}
              </h3>
              <button 
                onClick={() => setPendingFileAction(null)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300 transition-colors"
              >
                <X size={18} />
              </button>
            </div>
            
            <div className="p-5 flex flex-col gap-4">
              <p className="text-sm text-gray-600 dark:text-zinc-400 text-center">
                {lang === 'it' ? `Cosa vuoi fare con il file "${pendingFileAction.name}"?` : `What do you want to do with "${pendingFileAction.name}"?`}
              </p>
              
              <div className="flex flex-col gap-2.5">
                <button
                  onClick={async () => {
                    const action = pendingFileAction;
                    setPendingFileAction(null);
                    if (action.source === 'local' && action.localContent !== undefined) {
                      handleLoadContent(action.localContent, action.name, action.localFormat);
                    } else if (action.source === 'drive' && action.driveFile) {
                      handleOpenDriveFile(action.driveFile);
                    }
                  }}
                  className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold text-sm shadow-sm transition-all flex items-center justify-center gap-2"
                >
                  <FileText size={16} />
                  {lang === 'it' ? 'Apri nell\'Editor' : 'Open in Editor'}
                </button>
                
                <button
                  onClick={async () => {
                    const action = pendingFileAction;
                    setPendingFileAction(null);
                    
                    if (action.source === 'local' && action.localContent !== undefined) {
                      const success = await copyToClipboard(action.localContent);
                      if (success) showToast(lang === 'it' ? `Contenuto di "${action.name}" strappato!` : `Content of "${action.name}" torn!`, 'success');
                      else showToast(lang === 'it' ? 'Errore durante la copia.' : 'Error copying.', 'error');
                    } else if (action.source === 'drive' && action.driveFile) {
                      const targetDriveFile = action.driveFile;
                      setIsLoadingDrive(true);
                      try {
                        const fileContent = await runWithDriveAuth((tok) =>
                          readFromDrive(tok, targetDriveFile.id, targetDriveFile.mimeType, action.name, lang)
                        );
                        const success = await copyToClipboard(fileContent);
                        if (success) showToast(lang === 'it' ? `Contenuto di "${action.name}" strappato!` : `Content of "${action.name}" torn!`, 'success');
                        else showToast(lang === 'it' ? 'Errore durante la copia.' : 'Error copying.', 'error');
                      } catch (err: any) {
                        showToast(err?.message || (lang === 'it' ? 'Errore di download da Drive.' : 'Error downloading from Drive.'), 'error');
                      } finally {
                        setIsLoadingDrive(false);
                      }
                    }
                  }}
                  className="w-full py-3 px-4 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2"
                >
                  <Copy size={16} />
                  {lang === 'it' ? 'Strappa (Copia negli appunti)' : 'Tear (Copy to clipboard)'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Google Docs Modal */}
      <GoogleDocsModal
        isOpen={isGoogleDocsModalOpen}
        onClose={() => setIsGoogleDocsModalOpen(false)}
        content={content}
        setContent={setContent}
        filename={filename}
        lang={lang}
      />

      {/* Google Drive API Application Icons Modal */}
      <GoogleDriveIconsModal
        isOpen={isDriveIconsModalOpen}
        onClose={() => setIsDriveIconsModalOpen(false)}
        lang={lang}
      />

      {/* Privacy Policy Modal */}
      <PrivacyModal
        isOpen={isPrivacyModalOpen}
        onClose={() => setIsPrivacyModalOpen(false)}
        lang={lang}
        onOpenSupportModal={() => setIsSupportModalOpen(true)}
        onOpenTermsModal={() => setIsTermsModalOpen(true)}
      />

      {/* Support & Help Center Modal */}
      <SupportModal
        isOpen={isSupportModalOpen}
        onClose={() => setIsSupportModalOpen(false)}
        lang={lang}
        onOpenPrivacyModal={() => setIsPrivacyModalOpen(true)}
        onOpenTermsModal={() => setIsTermsModalOpen(true)}
        onOpenHelp={() => {
          setShowCheatsheet(true);
          setSidebarTab('guide');
        }}
      />

      {/* Terms of Service Modal */}
      <TermsModal
        isOpen={isTermsModalOpen}
        onClose={() => setIsTermsModalOpen(false)}
        lang={lang}
        onOpenPrivacyModal={() => setIsPrivacyModalOpen(true)}
        onOpenSupportModal={() => setIsSupportModalOpen(true)}
      />

      {/* Info 'i' Modal */}
      <InfoModal
        isOpen={isInfoModalOpen}
        onClose={() => setIsInfoModalOpen(false)}
        lang={lang}
        setLang={setLang}
        onOpenPrivacyModal={() => setIsPrivacyModalOpen(true)}
        onOpenSupportModal={() => setIsSupportModalOpen(true)}
        onOpenTermsModal={() => setIsTermsModalOpen(true)}
        onOpenDriveIconsModal={() => setIsDriveIconsModalOpen(true)}
        onOpenHelp={() => {
          setShowCheatsheet(true);
          setSidebarTab('guide');
        }}
      />

      {/* Settings & Gemini Key Modal */}
        <SettingsModal
          isOpen={isSettingsModalOpen}
          onClose={() => setIsSettingsModalOpen(false)}
          lang={lang}
          setLang={setLang}
          showLineNumbers={showLineNumbers}
          setShowLineNumbers={setShowLineNumbers}
          syntaxHighlightOn={syntaxHighlightOn}
          setSyntaxHighlightOn={setSyntaxHighlightOn}
          editorFontSize={editorFontSize}
          setEditorFontSize={setEditorFontSize}
          onOpenAiProfilesModal={() => setIsAiProfilesModalOpen(true)}
          showToast={showToast}
          isOnline={isOnline}
          isOfflineReady={isOfflineReady}
          needPwaRefresh={needPwaRefresh}
          onApplyPwaUpdate={applyPwaUpdate}
        />
        <AiProfilesModal
          isOpen={isAiProfilesModalOpen}
          onClose={() => setIsAiProfilesModalOpen(false)}
          lang={lang}
          profiles={aiProfiles}
          setProfiles={setAiProfiles}
          showToast={showToast}
        />

    
        <UrlImportModal
          isOpen={isUrlImportModalOpen}
          onClose={() => setIsUrlImportModalOpen(false)}
          lang={lang}
          onImport={handleUrlImport}
        />

        <PosixPathModal
          isOpen={isPosixModalOpen}
          onClose={() => setIsPosixModalOpen(false)}
          initialPath={initialPosixModalPath}
          initialAction={initialPosixModalAction}
          activePosixPath={activePosixPath}
          activeDriveFileId={activeDriveFileId}
          driveUser={driveUser}
          driveSessionRemainingMin={driveSessionRemainingMin}
          onDriveSignIn={handleDriveSignIn}
          currentFilename={filename}
          lang={lang}
          onExecutePosixAction={handleExecutePosixAction}
        />

        <DriveConflictModal
          conflict={driveConflict}
          lang={lang}
          isBusy={isResolvingDriveConflict}
          onCancel={() => {
            if (!isResolvingDriveConflict) setDriveConflict(null);
          }}
          onReloadFromDrive={async () => {
            if (!driveConflict) return;
            const targetId = driveConflict.fileId;
            setIsResolvingDriveConflict(true);
            try {
              const resolved = await runWithDriveAuth((tok) =>
                resolveAndReadDriveReference(targetId, tok, {
                  lang,
                  allowRawId: true,
                })
              );
              setVirtualFiles((prev) =>
                prev.map((f) =>
                  f.name.toLowerCase() === resolved.filename.toLowerCase()
                    ? { ...f, content: resolved.content, format: resolved.format }
                    : f
                )
              );
              openBuffer({
                filename: resolved.filename,
                content: resolved.content,
                format: resolved.format,
                source: 'drive',
                driveFileId: resolved.fileId,
                posixPath: null,
              });
              setActiveDriveReadOnly(resolved.canEdit === false);
              setDriveConflict(null);
              showToast(
                lang === 'it'
                  ? `Ricaricata l'ultima versione di "${resolved.filename}" da Google Drive.`
                  : `Reloaded latest version of "${resolved.filename}" from Google Drive.`,
                'success'
              );
            } catch (err: any) {
              showToast(
                err?.message ||
                  (lang === 'it'
                    ? 'Errore durante il ricaricamento da Google Drive.'
                    : 'Error reloading from Google Drive.'),
                'error'
              );
            } finally {
              setIsResolvingDriveConflict(false);
            }
          }}
          onForceOverwrite={async () => {
            if (!driveConflict) return;
            const conflictSnap = driveConflict;
            setIsResolvingDriveConflict(true);
            try {
              const saved = await runWithDriveAuth((tok) =>
                saveToDrive(
                  tok,
                  conflictSnap.filename,
                  conflictSnap.localContent,
                  conflictSnap.fileId,
                  conflictSnap.parentFolderId,
                  conflictSnap.mimeType,
                  { force: true, lang }
                )
              );
              setActiveDriveFileId(saved.id);
              setActiveDriveReadOnly(saved.canEdit === false);
              setVirtualFiles((prev) =>
                prev.map((f) =>
                  f.name.toLowerCase() === saved.name.toLowerCase()
                    ? { ...f, content: conflictSnap.localContent }
                    : f
                )
              );
              if (saved.name.toLowerCase() === filenameRef.current.toLowerCase()) {
                setContent(conflictSnap.localContent);
                lastSavedSnapshotRef.current = { filename: saved.name, content: conflictSnap.localContent };
              }
              if (isMobilePlatformRef.current) {
                setMobileTabs((prev) => {
                  const next = markMobileTabSaved(
                    prev,
                    activeMobileTabIdRef.current || saved.name,
                    conflictSnap.localContent,
                    { driveFileId: saved.id }
                  );
                  mobileTabsRef.current = next;
                  return next;
                });
              }
              setDriveConflict(null);
              showToast(
                lang === 'it'
                  ? `File "${saved.name}" sovrascritto su Google Drive.`
                  : `File "${saved.name}" overwritten on Google Drive.`,
                'success'
              );
              if (conflictSnap.closeAfterSave) {
                closeLiviaWindow({ afterWrite: true });
              }
            } catch (err: any) {
              showToast(
                err?.message ||
                  (lang === 'it'
                    ? 'Errore durante la sovrascrittura su Google Drive.'
                    : 'Error overwriting on Google Drive.'),
                'error'
              );
            } finally {
              setIsResolvingDriveConflict(false);
            }
          }}
          onSaveAsNewFile={async (newFilename) => {
            if (!driveConflict) return;
            const conflictSnap = driveConflict;
            setIsResolvingDriveConflict(true);
            try {
              const targetParent =
                conflictSnap.parentFolderId || (currentDriveFolderId === 'root' ? null : currentDriveFolderId);
              const saved = await runWithDriveAuth((tok) =>
                saveToDrive(
                  tok,
                  newFilename,
                  conflictSnap.localContent,
                  null,
                  targetParent,
                  null,
                  { force: true, lang, skipConflictCheck: true }
                )
              );
              const nextFormat = detectFormatFromDriveMeta(saved.name);
              setVirtualFiles((prev) => {
                const exists = prev.some((f) => f.name.toLowerCase() === saved.name.toLowerCase());
                if (exists) {
                  return prev.map((f) =>
                    f.name.toLowerCase() === saved.name.toLowerCase()
                      ? { ...f, content: conflictSnap.localContent, format: nextFormat }
                      : f
                  );
                }
                return [...prev, { name: saved.name, format: nextFormat, content: conflictSnap.localContent }];
              });
              openBuffer({
                filename: saved.name,
                content: conflictSnap.localContent,
                format: nextFormat,
                source: 'drive',
                driveFileId: saved.id,
                posixPath: null,
              });
              setActiveDriveReadOnly(saved.canEdit === false);
              setDriveConflict(null);
              showToast(
                lang === 'it'
                  ? `Nuova copia "${saved.name}" salvata su Google Drive (ID: ${saved.id}).`
                  : `New copy "${saved.name}" saved to Google Drive (ID: ${saved.id}).`,
                'success'
              );
              if (conflictSnap.closeAfterSave) {
                closeLiviaWindow({ afterWrite: true });
              }
            } catch (err: any) {
              showToast(
                err?.message ||
                  (lang === 'it'
                    ? 'Errore nel salvataggio della nuova copia su Google Drive.'
                    : 'Error saving new copy to Google Drive.'),
                'error'
              );
            } finally {
              setIsResolvingDriveConflict(false);
            }
          }}
        />
</div>
  );
}
