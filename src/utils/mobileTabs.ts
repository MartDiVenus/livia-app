import { FileFormat } from '../types';
import { sanitizeText } from './googleDocsHelper';

export type PlatformMode = 'mobile' | 'desktop';

export type MobileTabSource = 'workspace' | 'drive' | 'local' | 'posix' | 'help';

export interface MobileOpenTab {
  id: string;
  filename: string;
  format: FileFormat;
  content: string;
  savedContent: string;
  source: MobileTabSource;
  driveFileId: string | null;
  posixPath: string | null;
  lastActiveAt: number;
}

export interface MobileTabDraft {
  filename: string;
  format: FileFormat;
  content: string;
  driveFileId: string | null;
  posixPath: string | null;
}

export interface IncomingMobileTabInput {
  filename: string;
  format: FileFormat;
  content: string;
  savedContent?: string;
  source?: MobileTabSource;
  driveFileId?: string | null;
  posixPath?: string | null;
  preserveDraftIfExists?: boolean;
}

let _tabActivationTick = 1;
function nextActivationTick(): number {
  _tabActivationTick = Math.max(_tabActivationTick + 1, Date.now());
  return _tabActivationTick;
}

/**
 * Centralized Desktop vs Mobile platform profile detector.
 * Keeps Desktop (multi-window PWA, single-file :q closes window) strictly
 * separated from Mobile (single-window PWA, multi-tab buffer session).
 */
export function detectPlatformMode(): PlatformMode {
  if (typeof window === 'undefined') return 'desktop';
  const userAgent = navigator.userAgent || '';
  const isMobileUA = /Mobi|Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
  const isSmallScreen = window.innerWidth < 1024;
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const isCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

  if (isMobileUA || isSmallScreen || (isTouch && isCoarsePointer && window.innerWidth <= 1180)) {
    return 'mobile';
  }
  return 'desktop';
}

export function isHelpDocumentName(filename: string): boolean {
  const lower = (filename || '').trim().toLowerCase();
  return (
    lower === 'help.md' ||
    lower === 'help.txt' ||
    lower === 'help_colors.md' ||
    lower === 'help_figures.md' ||
    lower === 'help_tables.md' ||
    lower === 'help_ai.md'
  );
}

export function inferMobileTabSource(input: {
  filename: string;
  driveFileId?: string | null;
  posixPath?: string | null;
  source?: MobileTabSource;
}): MobileTabSource {
  if (input.source) return input.source;
  if (input.driveFileId) return 'drive';
  if (input.posixPath) return 'posix';
  if (isHelpDocumentName(input.filename)) return 'help';
  return 'workspace';
}

export function buildMobileTabId(input: {
  filename: string;
  driveFileId?: string | null;
  posixPath?: string | null;
}): string {
  if (input.driveFileId) return `drive:${input.driveFileId}`;
  if (input.posixPath) return `posix:${input.posixPath.trim()}`;
  const cleanName = (input.filename || 'untitled').trim().toLowerCase();
  return `file:${cleanName}`;
}

export function isMobileTabDirty(tab: Pick<MobileOpenTab, 'content' | 'savedContent'>): boolean {
  return sanitizeText(tab.content) !== sanitizeText(tab.savedContent);
}

export function getDirtyMobileTabs(tabs: MobileOpenTab[]): MobileOpenTab[] {
  return tabs.filter(isMobileTabDirty);
}

export function createMobileTab(input: IncomingMobileTabInput): MobileOpenTab {
  const driveFileId = input.driveFileId ?? null;
  const posixPath = input.posixPath ?? null;
  const cleanContent = sanitizeText(input.content);
  const cleanSaved = input.savedContent !== undefined ? sanitizeText(input.savedContent) : cleanContent;

  return {
    id: buildMobileTabId({ filename: input.filename, driveFileId, posixPath }),
    filename: input.filename,
    format: input.format,
    content: cleanContent,
    savedContent: cleanSaved,
    source: inferMobileTabSource({
      filename: input.filename,
      driveFileId,
      posixPath,
      source: input.source,
    }),
    driveFileId,
    posixPath,
    lastActiveAt: nextActivationTick(),
  };
}

export function syncActiveTabDraft(
  tabs: MobileOpenTab[],
  activeTabId: string | null,
  draft: Partial<MobileTabDraft>
): MobileOpenTab[] {
  if (!activeTabId || tabs.length === 0) return tabs;
  let changed = false;
  const next = tabs.map((tab) => {
    if (tab.id !== activeTabId) return tab;
    const nextFilename = draft.filename !== undefined ? draft.filename : tab.filename;
    const nextFormat = draft.format !== undefined ? draft.format : tab.format;
    const nextContent = draft.content !== undefined ? sanitizeText(draft.content) : tab.content;
    const nextDriveId = draft.driveFileId !== undefined ? draft.driveFileId : tab.driveFileId;
    const nextPosixPath = draft.posixPath !== undefined ? draft.posixPath : tab.posixPath;

    if (
      nextFilename === tab.filename &&
      nextFormat === tab.format &&
      nextContent === tab.content &&
      nextDriveId === tab.driveFileId &&
      nextPosixPath === tab.posixPath
    ) {
      return tab;
    }

    changed = true;
    return {
      ...tab,
      filename: nextFilename,
      format: nextFormat,
      content: nextContent,
      driveFileId: nextDriveId,
      posixPath: nextPosixPath,
    };
  });
  return changed ? next : tabs;
}

export function markMobileTabSaved(
  tabs: MobileOpenTab[],
  targetIdOrFilename: string,
  savedContent: string,
  extra?: { driveFileId?: string | null; posixPath?: string | null }
): MobileOpenTab[] {
  const cleanSaved = sanitizeText(savedContent);
  const needle = targetIdOrFilename.trim().toLowerCase();
  return tabs.map((tab) => {
    const matches =
      tab.id === targetIdOrFilename ||
      tab.filename.trim().toLowerCase() === needle;
    if (!matches) return tab;
    return {
      ...tab,
      content: cleanSaved,
      savedContent: cleanSaved,
      driveFileId: extra?.driveFileId !== undefined ? extra.driveFileId : tab.driveFileId,
      posixPath: extra?.posixPath !== undefined ? extra.posixPath : tab.posixPath,
    };
  });
}

export function openOrActivateMobileTab(
  tabs: MobileOpenTab[],
  activeTabId: string | null,
  currentDraft: MobileTabDraft | null,
  incoming: IncomingMobileTabInput
): {
  tabs: MobileOpenTab[];
  activeTabId: string;
  activeTab: MobileOpenTab;
  wasAlreadyOpen: boolean;
} {
  let workingTabs =
    currentDraft && activeTabId
      ? syncActiveTabDraft(tabs, activeTabId, currentDraft)
      : [...tabs];

  // If the session somehow had no tabs yet but an active file was on screen, preserve it first
  if (workingTabs.length === 0 && currentDraft && currentDraft.filename.trim() !== '') {
    const currentTab = createMobileTab({
      filename: currentDraft.filename,
      format: currentDraft.format,
      content: currentDraft.content,
      savedContent: currentDraft.content,
      driveFileId: currentDraft.driveFileId,
      posixPath: currentDraft.posixPath,
    });
    workingTabs = [currentTab];
  }

  const incomingId = buildMobileTabId({
    filename: incoming.filename,
    driveFileId: incoming.driveFileId ?? null,
    posixPath: incoming.posixPath ?? null,
  });

  const existingIndex = workingTabs.findIndex(
    (t) =>
      t.id === incomingId ||
      (!incoming.driveFileId &&
        !incoming.posixPath &&
        !t.driveFileId &&
        !t.posixPath &&
        t.filename.trim().toLowerCase() === incoming.filename.trim().toLowerCase())
  );

  const tick = nextActivationTick();

  if (existingIndex >= 0) {
    const existing = workingTabs[existingIndex];
    const cleanIncomingContent = sanitizeText(incoming.content);
    const updatedTab: MobileOpenTab = incoming.preserveDraftIfExists
      ? {
          ...existing,
          lastActiveAt: tick,
        }
      : {
          ...existing,
          filename: incoming.filename,
          format: incoming.format,
          content: cleanIncomingContent,
          savedContent:
            incoming.savedContent !== undefined
              ? sanitizeText(incoming.savedContent)
              : cleanIncomingContent,
          driveFileId: incoming.driveFileId !== undefined ? incoming.driveFileId : existing.driveFileId,
          posixPath: incoming.posixPath !== undefined ? incoming.posixPath : existing.posixPath,
          source: inferMobileTabSource({
            filename: incoming.filename,
            driveFileId: incoming.driveFileId ?? existing.driveFileId,
            posixPath: incoming.posixPath ?? existing.posixPath,
            source: incoming.source ?? existing.source,
          }),
          lastActiveAt: tick,
        };

    const nextTabs = workingTabs.map((t, idx) => (idx === existingIndex ? updatedTab : t));
    return {
      tabs: nextTabs,
      activeTabId: updatedTab.id,
      activeTab: updatedTab,
      wasAlreadyOpen: true,
    };
  }

  const created = createMobileTab(incoming);
  created.lastActiveAt = tick;
  return {
    tabs: [...workingTabs, created],
    activeTabId: created.id,
    activeTab: created,
    wasAlreadyOpen: false,
  };
}

export function switchToMobileTab(
  tabs: MobileOpenTab[],
  activeTabId: string | null,
  currentDraft: MobileTabDraft | null,
  targetTabId: string
): {
  tabs: MobileOpenTab[];
  activeTabId: string | null;
  targetTab: MobileOpenTab | null;
} {
  const synced =
    currentDraft && activeTabId
      ? syncActiveTabDraft(tabs, activeTabId, currentDraft)
      : [...tabs];

  const target = synced.find((t) => t.id === targetTabId) || null;
  if (!target) {
    return { tabs: synced, activeTabId, targetTab: null };
  }

  const tick = nextActivationTick();
  const nextTabs = synced.map((t) => (t.id === targetTabId ? { ...t, lastActiveAt: tick } : t));
  const updatedTarget = nextTabs.find((t) => t.id === targetTabId) || target;
  return {
    tabs: nextTabs,
    activeTabId: updatedTarget.id,
    targetTab: updatedTarget,
  };
}

export function closeMobileTabById(
  tabs: MobileOpenTab[],
  activeTabId: string | null,
  currentDraft: MobileTabDraft | null,
  targetTabId: string
): {
  tabs: MobileOpenTab[];
  nextActiveTab: MobileOpenTab | null;
  closedTab: MobileOpenTab | null;
} {
  const synced =
    currentDraft && activeTabId
      ? syncActiveTabDraft(tabs, activeTabId, currentDraft)
      : [...tabs];

  const closedTab = synced.find((t) => t.id === targetTabId) || null;
  if (!closedTab) {
    const active = synced.find((t) => t.id === activeTabId) || synced[0] || null;
    return { tabs: synced, nextActiveTab: active, closedTab: null };
  }

  const remaining = synced.filter((t) => t.id !== targetTabId);
  if (remaining.length === 0) {
    return { tabs: [], nextActiveTab: null, closedTab };
  }

  if (targetTabId !== activeTabId && activeTabId) {
    const currentStillExists = remaining.find((t) => t.id === activeTabId) || remaining[0];
    return { tabs: remaining, nextActiveTab: currentStillExists, closedTab };
  }

  // Pick the most recently used remaining tab (returns cleanly to the previous file)
  const sortedByMru = [...remaining].sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  const nextTarget = sortedByMru[0];
  const tick = nextActivationTick();
  const nextTabs = remaining.map((t) =>
    t.id === nextTarget.id ? { ...t, lastActiveAt: tick } : t
  );
  const activeTab = nextTabs.find((t) => t.id === nextTarget.id) || nextTarget;

  return {
    tabs: nextTabs,
    nextActiveTab: activeTab,
    closedTab,
  };
}

export function cycleMobileTab(
  tabs: MobileOpenTab[],
  activeTabId: string | null,
  currentDraft: MobileTabDraft | null,
  direction: 'next' | 'prev'
): {
  tabs: MobileOpenTab[];
  targetTab: MobileOpenTab | null;
  index: number;
  total: number;
} {
  const synced =
    currentDraft && activeTabId
      ? syncActiveTabDraft(tabs, activeTabId, currentDraft)
      : [...tabs];

  if (synced.length === 0) {
    return { tabs: synced, targetTab: null, index: 0, total: 0 };
  }
  if (synced.length === 1) {
    return { tabs: synced, targetTab: synced[0], index: 1, total: 1 };
  }

  const currentIdx = Math.max(
    0,
    synced.findIndex((t) => t.id === activeTabId)
  );
  const delta = direction === 'next' ? 1 : -1;
  const nextIdx = (currentIdx + delta + synced.length) % synced.length;
  const tick = nextActivationTick();
  const targetId = synced[nextIdx].id;
  const nextTabs = synced.map((t) => (t.id === targetId ? { ...t, lastActiveAt: tick } : t));

  return {
    tabs: nextTabs,
    targetTab: nextTabs[nextIdx],
    index: nextIdx + 1,
    total: nextTabs.length,
  };
}
