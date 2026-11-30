import { Annotation, EditorState, Extension, Prec, Transaction } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { Vim, getCM } from '@replit/codemirror-vim';

/**
 * Explicit transaction annotation marking document mutations that originate
 * from an authorized Vim command, Ex command, AI edit, snippet, or file load.
 */
export const VimAuthorizedAnnotation = Annotation.define<boolean>();

export interface PendingKeyInfo {
  /** Compact Vim pending sequence shown in status bar (e.g. "d", "r", "y", "g", "5", "5d"). */
  sequence: string;
  /** True when Vim is waiting for a single literal character (r, f, F, t, T). */
  awaitingChar: boolean;
}

export interface VimEditorHandle {
  simulateKey: (key: string) => void;
  yankCurrentLine: () => void;
  pasteAtCursor: () => Promise<void>;
  insertSnippet: (text: string, offset: number) => void;
  jumpToLine: (line0Based: number) => void;
  openAiAssistant: () => void;
  toggleSoftKeyboard: (forceState?: boolean) => void;
}

export interface MobileVimExtensionOptions {
  isTouchDevice: () => boolean;
  isSoftKeyboardOpen?: () => boolean;
  focusNormalCapture?: () => boolean;
  onPendingChange?: (info: PendingKeyInfo | null) => void;
  scrollCursorAboveKeyboard?: (view: EditorView) => void;
}

export interface MobileNormalCaptureOptions {
  getView: () => EditorView | null;
  isTouchDevice: () => boolean;
  onPendingChange?: (info: PendingKeyInfo | null) => void;
  onEnteredInsertMode?: (view: EditorView) => void;
  onFocusChange?: (focused: boolean) => void;
  scrollCursorAboveKeyboard?: (view: EditorView) => void;
}

export interface MobileNormalCaptureController {
  focus: () => void;
  blur: () => void;
  reset: () => void;
  destroy: () => void;
}

export interface FeedVimKeyOptions {
  origin?: 'user' | 'mapping';
  resetStalePending?: boolean;
  onPendingChange?: (info: PendingKeyInfo | null) => void;
}

/**
 * Scoped per-EditorView execution depth counter.
 * Replaces the fragile global `(window as any).isVimHandling` boolean.
 */
const authorizedDepthMap = new WeakMap<EditorView, number>();

export function withAuthorizedVimExecution<T>(
  view: EditorView | null | undefined,
  fn: () => T
): T {
  if (!view) return fn();
  const prev = authorizedDepthMap.get(view) ?? 0;
  authorizedDepthMap.set(view, prev + 1);
  try {
    return fn();
  } finally {
    const current = authorizedDepthMap.get(view) ?? 1;
    if (current <= 1) {
      authorizedDepthMap.delete(view);
    } else {
      authorizedDepthMap.set(view, current - 1);
    }
  }
}

export function isAuthorizedVimExecutionActive(view: EditorView | null | undefined): boolean {
  if (!view) return false;
  return (authorizedDepthMap.get(view) ?? 0) > 0;
}

/**
 * Determines whether a CodeMirror transaction should be permitted.
 * - On desktop (`isTouchDevice === false`), all transactions pass unmodified.
 * - On touch devices in Normal/Visual mode, legitimate Vim operations
 *   (`cm.curOp.isVimOp`, authorized dispatcher/Ex mutations, undo/redo) ALWAYS pass,
 *   while rogue raw Gboard/IME text insertions are blocked.
 */
export function isAuthorizedVimTransaction(
  view: EditorView | null,
  tr: Transaction,
  isTouchDevice: boolean
): boolean {
  if (!isTouchDevice) return true;
  if (!tr.docChanged) return true;
  if (tr.annotation(VimAuthorizedAnnotation)) return true;
  if (view && isAuthorizedVimExecutionActive(view)) return true;
  if (tr.isUserEvent('undo') || tr.isUserEvent('redo')) return true;

  if (!view) return true;
  const cm = getCM(view) as any;
  const vimState = cm?.state?.vim;

  // Allow typing in Insert mode and Replace mode (R)
  if (vimState?.insertMode) return true;

  // Allow any operation executed natively by @replit/codemirror-vim
  if (cm?.curOp?.isVimOp) return true;

  // Block raw Gboard/IME DOM mutations in Normal/Visual mode
  return false;
}

/**
 * Pure helper that extracts ONLY the newly inserted/changed characters between
 * `prevComposition` and `nextComposition` using common-prefix + common-suffix diffing.
 *
 * Handles:
 * - Cumulative Gboard buffers: "" -> "d" ("d"), "d" -> "dd" ("d"), "r" -> "rx" ("x")
 * - Mid-word Gboard composition: "hello" -> "hdello" ("d"), "hdello" -> "hddello" ("d"),
 *   "hello" -> "hrello" ("r"), "hrello" -> "hrxello" ("x")
 * - Backspace shrinkage: "dd" -> "d" (""), "hello" -> "helo" ("")
 */
export function extractImeDelta(prevComposition: string, nextComposition: string): string {
  if (!nextComposition) return '';
  if (!prevComposition) return nextComposition;
  if (nextComposition === prevComposition) return '';

  // 1. Find longest common prefix
  let prefixLen = 0;
  const minLen = Math.min(prevComposition.length, nextComposition.length);
  while (prefixLen < minLen && prevComposition[prefixLen] === nextComposition[prefixLen]) {
    prefixLen++;
  }

  // 2. Find longest common suffix that does not overlap the prefix
  let suffixLen = 0;
  const maxSuffix = minLen - prefixLen;
  while (
    suffixLen < maxSuffix &&
    prevComposition[prevComposition.length - 1 - suffixLen] ===
      nextComposition[nextComposition.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  // Pure deletion / backspace inside the buffer -> no newly inserted chars
  if (prefixLen + suffixLen >= nextComposition.length) {
    return '';
  }

  return nextComposition.slice(prefixLen, nextComposition.length - suffixLen);
}

const OPERATOR_KEY_LABELS: Record<string, string> = {
  delete: 'd',
  yank: 'y',
  change: 'c',
  indent: '>',
  indentAuto: '=',
  changeCase: 'g~',
};

/**
 * Reads `@replit/codemirror-vim`'s live `inputState` and returns a compact
 * pending-key descriptor for the status bar, or `null` when idle / in Insert mode.
 */
export function getPendingKeyInfo(cm: any): PendingKeyInfo | null {
  const vim = cm?.state?.vim;
  if (!vim || vim.insertMode) return null;

  const inputState = vim.inputState;
  if (!inputState) return null;

  const parts: string[] = [];

  if (inputState.registerName) {
    parts.push(`"${inputState.registerName}`);
  }
  if (Array.isArray(inputState.prefixRepeat) && inputState.prefixRepeat.length > 0) {
    parts.push(inputState.prefixRepeat.join(''));
  }

  let opSymbol = '';
  if (inputState.operator) {
    opSymbol = OPERATOR_KEY_LABELS[inputState.operator] || String(inputState.operator);
    if (opSymbol === '>' && inputState.operatorArgs?.indentRight === false) {
      opSymbol = '<';
    }
    parts.push(opSymbol);
  }

  if (Array.isArray(inputState.motionRepeat) && inputState.motionRepeat.length > 0) {
    parts.push(inputState.motionRepeat.join(''));
  }

  if (Array.isArray(inputState.keyBuffer) && inputState.keyBuffer.length > 0) {
    const buf = inputState.keyBuffer.join('');
    // Avoid duplicating operator symbol if keyBuffer already starts with it
    if (buf && buf !== opSymbol) {
      parts.push(buf);
    }
  }

  const sequence = parts.join('');
  if (!sequence) return null;

  return {
    sequence,
    awaitingChar: Boolean(vim.expectLiteralNext),
  };
}

/**
 * Clears any stale pending Normal-mode operator/count/keyBuffer before
 * running an atomic multi-key command from the auxiliary bar (e.g. `dd`, `dw`, `yy`, `gg`).
 */
export function resetPendingInputState(cm: any): void {
  const vim = cm?.state?.vim;
  if (!vim || vim.insertMode || vim.visualMode) return;
  if (!getPendingKeyInfo(cm)) return;
  try {
    if (typeof (Vim as any).multiSelectHandleKey === 'function') {
      (Vim as any).multiSelectHandleKey(cm, '<Esc>', 'user');
    } else {
      Vim.handleKey(cm, '<Esc>', 'user');
    }
  } catch {
    // Ignore transient Vim state reset errors
  }
}

/**
 * Tokenizes a Vim key string into individual key strokes accepted by `Vim.handleKey`.
 * Examples:
 * - "Escape" -> ["<Esc>"]
 * - "<Esc>" -> ["<Esc>"]
 * - "dd" -> ["d", "d"]
 * - "gg" -> ["g", "g"]
 * - "<C-r>" -> ["<C-r>"]
 */
export function tokenizeVimKeys(rawKeys: string): string[] {
  if (!rawKeys) return [];
  if (rawKeys === 'Escape') return ['<Esc>'];
  if (rawKeys === 'Backspace') return ['<Backspace>'];
  if (rawKeys === 'Enter') return ['<Enter>'];

  const tokens: string[] = [];
  let i = 0;
  while (i < rawKeys.length) {
    if (rawKeys[i] === '<') {
      const closeIdx = rawKeys.indexOf('>', i + 1);
      if (closeIdx > i + 1) {
        tokens.push(rawKeys.slice(i, closeIdx + 1));
        i = closeIdx + 1;
        continue;
      }
    }
    tokens.push(rawKeys[i]);
    i++;
  }
  return tokens;
}

/**
 * Executes one or more Vim keystrokes atomically inside an authorized Vim operation.
 * Uses `origin: 'user'` by default so dot-repeat (`.`), undo (`u`), and cursor redraw work faithfully.
 */
export function feedVimKeySequence(
  view: EditorView | null | undefined,
  rawKeys: string,
  options: FeedVimKeyOptions = {}
): boolean {
  if (!view || !rawKeys) return false;
  const cm = getCM(view) as any;
  if (!cm || !Vim) return false;

  const {
    origin = 'user',
    resetStalePending = false,
    onPendingChange,
  } = options;

  const tokens = tokenizeVimKeys(rawKeys);
  if (tokens.length === 0) return false;

  let handledAny = false;

  withAuthorizedVimExecution(view, () => {
    const runTokens = () => {
      if (cm.curOp) {
        cm.curOp.isVimOp = true;
      }

      if (resetStalePending) {
        resetPendingInputState(cm);
      }

      for (const token of tokens) {
        let res: unknown;
        if (typeof (Vim as any).multiSelectHandleKey === 'function') {
          res = (Vim as any).multiSelectHandleKey(cm, token, origin);
        } else {
          res = Vim.handleKey(cm, token, origin);
        }
        if (res) {
          handledAny = true;
        }
      }
    };

    if (typeof cm.operation === 'function') {
      cm.operation(runTokens);
    } else {
      runTokens();
    }
  });

  try {
    cm.state?.vimPlugin?.blockCursor?.scheduleRedraw?.();
    cm.state?.vimPlugin?.updateStatus?.();
  } catch {
    // Non-fatal in headless / test environments
  }

  if (onPendingChange) {
    onPendingChange(getPendingKeyInfo(cm));
  }

  return handledAny;
}

/**
 * Executes a Vim Ex command (e.g., `w`, `s/a/b/g`, `%s/foo/bar/g`, `d`, `r file.md`)
 * inside an authorized execution scope so touch-mode `transactionFilter` never drops its edits.
 */
export function executeVimExCommand(
  view: EditorView | null | undefined,
  rawCommand: string,
  onPendingChange?: (info: PendingKeyInfo | null) => void
): void {
  if (!view) return;
  const cm = getCM(view) as any;
  if (!cm || !Vim) return;

  let cmd = rawCommand.trim();
  if (cmd.startsWith(':')) {
    cmd = cmd.substring(1).trim();
  }
  if (!cmd) return;

  withAuthorizedVimExecution(view, () => {
    Vim.handleEx(cm, cmd);
  });

  try {
    cm.state?.vimPlugin?.blockCursor?.scheduleRedraw?.();
    cm.state?.vimPlugin?.updateStatus?.();
  } catch {
    // Non-fatal
  }

  if (onPendingChange) {
    onPendingChange(getPendingKeyInfo(cm));
  }
}

/**
 * Reads Vim's unnamed register text safely.
 */
export function getVimUnnamedRegisterText(): string {
  try {
    const controller = (Vim as any).getRegisterController?.();
    const reg = controller?.getRegister?.('"');
    if (reg && typeof reg.toString === 'function') {
      return reg.toString() || '';
    }
  } catch {
    // Ignore
  }
  return '';
}

/**
 * Yanks the current line (`yy`) atomically and syncs the copied line to the external clipboard callback.
 */
export function yankCurrentLineAndSync(
  view: EditorView | null | undefined,
  onSyncClipboard?: (text: string) => void,
  onPendingChange?: (info: PendingKeyInfo | null) => void
): string {
  if (!view) return '';
  const cm = getCM(view) as any;
  const isVisual = Boolean(cm?.state?.vim?.visualMode);

  if (isVisual) {
    feedVimKeySequence(view, 'y', { origin: 'user', onPendingChange });
  } else {
    feedVimKeySequence(view, 'yy', {
      origin: 'user',
      resetStalePending: true,
      onPendingChange,
    });
  }

  let yanked = getVimUnnamedRegisterText();
  if (!yanked) {
    try {
      const head = view.state.selection.main.head;
      yanked = view.state.doc.lineAt(head).text;
    } catch {
      yanked = '';
    }
  }

  if (yanked && onSyncClipboard) {
    onSyncClipboard(yanked);
  }
  return yanked;
}

/**
 * Pastes from Vim's unnamed register (`p`), falling back to the system clipboard
 * if the Vim unnamed register is empty.
 */
export async function pasteVimOrClipboard(
  view: EditorView | null | undefined,
  externalClipboardText?: () => Promise<string>,
  onPendingChange?: (info: PendingKeyInfo | null) => void
): Promise<boolean> {
  if (!view) return false;

  const existing = getVimUnnamedRegisterText();
  if (existing) {
    feedVimKeySequence(view, 'p', {
      origin: 'user',
      resetStalePending: true,
      onPendingChange,
    });
    return true;
  }

  if (externalClipboardText) {
    try {
      const clipText = await externalClipboardText();
      if (clipText) {
        const controller = (Vim as any).getRegisterController?.();
        if (controller?.pushText) {
          controller.pushText('"', 'yank', clipText, clipText.endsWith('\n'), false);
          feedVimKeySequence(view, 'p', {
            origin: 'user',
            resetStalePending: true,
            onPendingChange,
          });
          return true;
        }
        // Fallback direct insert if register controller unavailable
        withAuthorizedVimExecution(view, () => {
          const pos = view.state.selection.main.head;
          view.dispatch({
            changes: { from: pos, to: pos, insert: clipText },
            selection: { anchor: pos + clipText.length, head: pos + clipText.length },
            annotations: VimAuthorizedAnnotation.of(true),
          });
        });
        return true;
      }
    } catch {
      // Clipboard read denied or unavailable
    }
  }

  return false;
}

/**
 * Inserts an Insert-mode snippet at the cursor and places the caret at `pos + offset`
 * (clamped safely within the inserted text so it never overflows document length).
 */
export function insertSnippetAtCursor(
  view: EditorView | null | undefined,
  text: string,
  offset: number
): void {
  if (!view || !text) return;
  const pos = view.state.selection.main.head;
  const clampedOffset = Math.max(0, Math.min(Number.isFinite(offset) ? offset : text.length, text.length));

  withAuthorizedVimExecution(view, () => {
    view.dispatch({
      changes: { from: pos, to: pos, insert: text },
      selection: { anchor: pos + clampedOffset, head: pos + clampedOffset },
      annotations: VimAuthorizedAnnotation.of(true),
    });
  });

  try {
    view.contentDOM.focus();
  } catch {
    // Non-fatal in headless environments
  }
}

const IGNORED_MODIFIER_AND_IME_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'AltGraph',
  'Dead',
  'Unidentified',
  'Process',
  'Compose',
  'Fn',
  'NumLock',
  'ScrollLock',
]);

const ARROW_TO_VIM_MOTION: Record<string, string> = {
  ArrowLeft: 'h',
  ArrowRight: 'l',
  ArrowUp: 'k',
  ArrowDown: 'j',
};

/**
 * Layer 1 (Primary Mobile Path): Dedicated always-empty `<input>` controller for
 * Normal/Visual mode on touch devices.
 *
 * Completely bypasses Android Chrome 126+ `EditContextManager` (`revertPending` /
 * `composing.drifted`) and Gboard's surrounding-word composition ("hello" -> "hdello"),
 * guaranteeing 100% deterministic `dd`, `r<char>`, `dw`, `5G`, `f<char>`, etc.
 * Automatically and synchronously hands focus over to `view.contentDOM` the instant
 * any command (`i`, `a`, `o`, `O`, `cw`, `cc`, `R`) enters Insert/Replace mode.
 */
export function attachMobileNormalCaptureInput(
  input: HTMLInputElement,
  options: MobileNormalCaptureOptions
): MobileNormalCaptureController {
  let isComposing = false;
  let lastValue = '';
  let lastKeydown: { key: string; time: number } | null = null;

  const clearInputSafe = () => {
    lastValue = '';
    if (input.value !== '') {
      input.value = '';
    }
  };

  const handoffToInsertMode = (view: EditorView) => {
    isComposing = false;
    lastKeydown = null;
    clearInputSafe();
    if (options.onEnteredInsertMode) {
      options.onEnteredInsertMode(view);
    } else {
      try {
        view.contentDOM.setAttribute('inputmode', 'text');
        view.contentDOM.focus();
      } catch {
        // Non-fatal in headless environments
      }
    }
  };

  const dispatchVimAndSyncMode = (view: EditorView, keys: string) => {
    feedVimKeySequence(view, keys, {
      origin: 'user',
      onPendingChange: options.onPendingChange,
    });

    const cm = getCM(view) as any;
    if (cm?.state?.vim?.insertMode) {
      handoffToInsertMode(view);
      return;
    }

    options.scrollCursorAboveKeyboard?.(view);
  };

  const onCompositionStart = () => {
    isComposing = true;
    lastValue = input.value;
  };

  const onCompositionEnd = () => {
    const view = options.getView();
    isComposing = false;

    if (view && options.isTouchDevice()) {
      const cm = getCM(view) as any;
      if (!cm?.state?.vim?.insertMode) {
        const nextValue = input.value;
        const delta = extractImeDelta(lastValue, nextValue);
        const now = Date.now();
        if (
          delta &&
          !(lastKeydown && delta === lastKeydown.key && now - lastKeydown.time < 60)
        ) {
          lastKeydown = null;
          dispatchVimAndSyncMode(view, delta);
        } else if (delta) {
          lastKeydown = null;
        }
      }
    }

    clearInputSafe();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!options.isTouchDevice()) return;
    const view = options.getView();
    if (!view) return;

    const cm = getCM(view) as any;
    if (cm?.state?.vim?.insertMode) {
      handoffToInsertMode(view);
      return;
    }

    if (!event.key || IGNORED_MODIFIER_AND_IME_KEYS.has(event.key)) {
      return;
    }

    // Do not intercept mid-composition letters; let `input` extract exact delta
    if ((event as any).isComposing && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      return;
    }

    let vimKey: string | null = null;
    if (ARROW_TO_VIM_MOTION[event.key]) {
      vimKey = ARROW_TO_VIM_MOTION[event.key];
    } else if (event.key === 'Escape') {
      vimKey = '<Esc>';
    } else if (event.key === 'Enter') {
      vimKey = '<Enter>';
    } else if (event.key === 'Backspace') {
      vimKey = '<Backspace>';
    } else if ((Vim as any).vimKeyFromEvent) {
      vimKey = (Vim as any).vimKeyFromEvent(event, cm?.state?.vim) || null;
    } else if (event.key.length === 1) {
      vimKey = event.key;
    }

    if (!vimKey) return;

    event.preventDefault();
    event.stopPropagation();

    lastKeydown = { key: vimKey, time: Date.now() };
    dispatchVimAndSyncMode(view, vimKey);

    if (!isComposing) {
      clearInputSafe();
    }
  };

  const onInput = (event: Event) => {
    if (!options.isTouchDevice()) return;
    const view = options.getView();
    if (!view) return;

    const cm = getCM(view) as any;
    if (cm?.state?.vim?.insertMode) {
      handoffToInsertMode(view);
      return;
    }

    const inputEvent = event as InputEvent;
    const inputType = inputEvent.inputType || '';
    const nextValue = input.value;
    const now = Date.now();

    if (inputType === 'insertCompositionText') {
      isComposing = true;
    }

    let delta = '';
    if (inputType === 'deleteContentBackward') {
      delta = '<Backspace>';
      lastValue = nextValue;
    } else if (inputType === 'insertLineBreak' || inputType === 'insertParagraph') {
      delta = '<Enter>';
      lastValue = nextValue;
    } else {
      delta = extractImeDelta(lastValue, nextValue);
      if (!delta && nextValue.length < lastValue.length) {
        delta = '<Backspace>';
      }
      lastValue = nextValue;
    }

    // Consume at most ONE exact duplicate if keydown already handled this exact key
    if (delta && lastKeydown && delta === lastKeydown.key && now - lastKeydown.time < 60) {
      lastKeydown = null;
    } else if (delta) {
      lastKeydown = null;
      dispatchVimAndSyncMode(view, delta);
    }

    // Never wipe `input.value` mid-composition (breaks Gboard InputConnection);
    // wipe immediately whenever not composing so the capture buffer stays spotless.
    if (!isComposing && inputType !== 'insertCompositionText') {
      clearInputSafe();
    }
  };

  const onFocus = () => {
    isComposing = false;
    lastKeydown = null;
    clearInputSafe();
    options.onFocusChange?.(true);
  };

  const onBlur = () => {
    isComposing = false;
    lastKeydown = null;
    clearInputSafe();
    options.onFocusChange?.(false);
  };

  input.addEventListener('compositionstart', onCompositionStart);
  input.addEventListener('compositionend', onCompositionEnd);
  input.addEventListener('keydown', onKeyDown);
  input.addEventListener('input', onInput);
  input.addEventListener('focus', onFocus);
  input.addEventListener('blur', onBlur);

  return {
    focus: () => {
      if (!isComposing) {
        clearInputSafe();
      }
      try {
        input.focus({ preventScroll: true });
      } catch {
        input.focus();
      }
    },
    blur: () => {
      isComposing = false;
      lastKeydown = null;
      clearInputSafe();
      try {
        input.blur();
      } catch {
        // Non-fatal
      }
    },
    reset: () => {
      isComposing = false;
      lastKeydown = null;
      clearInputSafe();
    },
    destroy: () => {
      input.removeEventListener('compositionstart', onCompositionStart);
      input.removeEventListener('compositionend', onCompositionEnd);
      input.removeEventListener('keydown', onKeyDown);
      input.removeEventListener('input', onInput);
      input.removeEventListener('focus', onFocus);
      input.removeEventListener('blur', onBlur);
    },
  };
}

interface MobileImeTracker {
  isComposing: boolean;
  lastCompositionData: string;
  lastHandledKey: string;
  lastHandledKeyTime: number;
  /** Single-use exact-text dedup set ONLY by keydown/beforeinput (never by inputHandler itself!). */
  pendingInputHandlerDedup: { text: string; time: number } | null;
}

/**
 * Self-contained CodeMirror 6 extension that isolates ALL mobile touch/Gboard/IME
 * Vim input handling, tap-to-cursor placement, and Normal-mode transaction guarding.
 * Desktop (`isTouchDevice() === false`) passes straight through untouched.
 */
export function createMobileVimExtension(options: MobileVimExtensionOptions): Extension {
  const viewRef: { current: EditorView | null } = { current: null };
  let touchStart: { x: number; y: number; time: number } | null = null;
  let lastQuickTapTime = 0;

  const ime: MobileImeTracker = {
    isComposing: false,
    lastCompositionData: '',
    lastHandledKey: '',
    lastHandledKeyTime: 0,
    pendingInputHandlerDedup: null,
  };

  const viewCapturePlugin = ViewPlugin.fromClass(
    class {
      private editContextTarget: EventTarget | null = null;
      private onEcCompStart = () => {
        if (!options.isTouchDevice()) return;
        const v = viewRef.current;
        if (v && !isInInsertMode(v)) {
          ime.isComposing = true;
          ime.lastCompositionData = '';
        }
      };
      private onEcCompEnd = () => {
        if (!options.isTouchDevice()) return;
        ime.isComposing = false;
        ime.lastCompositionData = '';
      };

      constructor(view: EditorView) {
        viewRef.current = view;
        this.bindEditContext(view);
      }

      private bindEditContext(view: EditorView) {
        const ec = (view as any)?.observer?.editContext?.editContext as EventTarget | undefined;
        if (ec && ec !== this.editContextTarget) {
          this.unbindEditContext();
          this.editContextTarget = ec;
          ec.addEventListener('compositionstart', this.onEcCompStart);
          ec.addEventListener('compositionend', this.onEcCompEnd);
        }
      }

      private unbindEditContext() {
        if (this.editContextTarget) {
          this.editContextTarget.removeEventListener('compositionstart', this.onEcCompStart);
          this.editContextTarget.removeEventListener('compositionend', this.onEcCompEnd);
          this.editContextTarget = null;
        }
      }

      update(update: { view: EditorView }) {
        viewRef.current = update.view;
        this.bindEditContext(update.view);
      }

      destroy() {
        this.unbindEditContext();
        viewRef.current = null;
      }
    }
  );

  const isInInsertMode = (view: EditorView): boolean => {
    const cm = getCM(view) as any;
    return Boolean(cm?.state?.vim?.insertMode);
  };

  const hasActiveTextSelection = (view: EditorView): boolean => {
    const cm = getCM(view) as any;
    const isVimVisual = Boolean(cm?.state?.vim?.visualMode);
    const sel = view.state.selection.main;
    const domSel = typeof window !== 'undefined' && window.getSelection ? window.getSelection() : null;
    return (
      isVimVisual ||
      !sel.empty ||
      Boolean(domSel && !domSel.isCollapsed && domSel.toString().length > 0)
    );
  };

  const domHandlers = Prec.high(
    EditorView.domEventHandlers({
      touchstart(event) {
        if (!options.isTouchDevice()) return false;
        if (event.touches.length === 1) {
          touchStart = {
            x: event.touches[0].clientX,
            y: event.touches[0].clientY,
            time: Date.now(),
          };
        }
        return false;
      },

      touchend(event, view) {
        if (!options.isTouchDevice()) return false;
        if (touchStart && event.changedTouches.length === 1) {
          const touch = event.changedTouches[0];
          const dx = Math.abs(touch.clientX - touchStart.x);
          const dy = Math.abs(touch.clientY - touchStart.y);
          const dt = Date.now() - touchStart.time;
          touchStart = null;

          const hasActiveRange = hasActiveTextSelection(view);

          if (!hasActiveRange && dx < 12 && dy < 12 && dt < 350) {
            const pos = view.posAtCoords({ x: touch.clientX, y: touch.clientY }, false);
            if (pos !== null) {
              lastQuickTapTime = Date.now();
              view.dispatch({
                selection: { anchor: pos, head: pos },
                scrollIntoView: true,
              });

              const redirectedToCapture =
                !isInInsertMode(view) &&
                Boolean(options.isSoftKeyboardOpen?.()) &&
                Boolean(options.focusNormalCapture?.());

              if (!redirectedToCapture && !view.hasFocus) {
                view.contentDOM.focus();
              }

              if (options.scrollCursorAboveKeyboard) {
                setTimeout(() => options.scrollCursorAboveKeyboard?.(view), 60);
                setTimeout(() => options.scrollCursorAboveKeyboard?.(view), 200);
                setTimeout(() => options.scrollCursorAboveKeyboard?.(view), 380);
              }
            }
          }
        }
        return false;
      },

      focus(_event, view) {
        if (!options.isTouchDevice()) return false;
        // If a quick tap in Normal mode caused Android Chrome's compatibility focus
        // to bounce back onto contentDOM while soft keyboard is open, keep focus on
        // the clean Normal-mode capture input (without touching long-press selections).
        if (
          !isInInsertMode(view) &&
          options.isSoftKeyboardOpen?.() &&
          Date.now() - lastQuickTapTime < 350 &&
          !hasActiveTextSelection(view)
        ) {
          options.focusNormalCapture?.();
        }
        return false;
      },

      compositionstart(_event, view) {
        if (!options.isTouchDevice()) return false;
        if (!isInInsertMode(view)) {
          ime.isComposing = true;
          ime.lastCompositionData = '';
        }
        return false;
      },

      compositionend() {
        if (!options.isTouchDevice()) return false;
        ime.isComposing = false;
        ime.lastCompositionData = '';
        return false;
      },

      keydown(event, view) {
        if (!options.isTouchDevice()) return false;
        if (!event.key || IGNORED_MODIFIER_AND_IME_KEYS.has(event.key)) {
          return false;
        }

        if (isInInsertMode(view)) {
          if (event.key === 'Escape') {
            ime.lastHandledKey = '<Esc>';
            ime.lastHandledKeyTime = Date.now();
            ime.pendingInputHandlerDedup = { text: '<Esc>', time: Date.now() };
            ime.isComposing = false;
            ime.lastCompositionData = '';
            event.preventDefault();
            event.stopPropagation();
            feedVimKeySequence(view, '<Esc>', {
              origin: 'user',
              onPendingChange: options.onPendingChange,
            });
            return true;
          }
          ime.lastHandledKey = event.key;
          ime.lastHandledKeyTime = Date.now();
          return false;
        }

        const cm = getCM(view) as any;
        if (!cm || !Vim) return false;

        const vimKey = (Vim as any).vimKeyFromEvent
          ? (Vim as any).vimKeyFromEvent(event, cm.state?.vim)
          : event.key;
        if (!vimKey) return false;

        const now = Date.now();
        ime.lastHandledKey = vimKey;
        ime.lastHandledKeyTime = now;
        ime.pendingInputHandlerDedup = { text: vimKey, time: now };
        event.preventDefault();
        event.stopPropagation();

        feedVimKeySequence(view, vimKey, {
          origin: 'user',
          onPendingChange: options.onPendingChange,
        });
        return true;
      },

      beforeinput(event, view) {
        if (!options.isTouchDevice()) return false;
        if (isInInsertMode(view)) return false;

        const now = Date.now();
        const inputType = event.inputType || '';
        let delta = '';

        if (inputType === 'insertCompositionText') {
          const nextData = event.data ?? '';
          delta = extractImeDelta(ime.lastCompositionData, nextData);
          ime.isComposing = true;
          ime.lastCompositionData = nextData;
        } else if (inputType === 'insertText' || inputType === 'insertReplacementText') {
          delta = event.data ?? '';
          ime.lastCompositionData = '';
        } else if (inputType === 'deleteContentBackward') {
          delta = '<Backspace>';
          if (ime.isComposing && ime.lastCompositionData.length > 0) {
            ime.lastCompositionData = ime.lastCompositionData.slice(0, -1);
          }
        } else if (inputType === 'insertLineBreak' || inputType === 'insertParagraph') {
          delta = '<Enter>';
          ime.lastCompositionData = '';
        }

        // Skip ONLY if keydown already processed this exact same key moments ago
        if (
          delta &&
          delta === ime.lastHandledKey &&
          now - ime.lastHandledKeyTime < 80
        ) {
          ime.lastHandledKey = '';
          if (event.cancelable) event.preventDefault();
          return true;
        }

        if (delta) {
          ime.pendingInputHandlerDedup = { text: delta, time: now };
          feedVimKeySequence(view, delta, {
            origin: 'user',
            onPendingChange: options.onPendingChange,
          });
        }

        if (event.cancelable) {
          event.preventDefault();
        }
        return true;
      },
    })
  );

  /**
   * Layer 2 (Defense-in-Depth on contentDOM): Highest-precedence inputHandler for
   * touch Normal/Visual mode.
   * - NEVER self-suppresses rapid consecutive keystrokes (`dd`, `r<char>` < 140ms apart!).
   * - Absorbs at most ONE exact duplicate already dispatched by `keydown`/`beforeinput`.
   * - Cleanly handles Android Chrome 126+ `EditContext` single-char diffs AND
   *   mid-word Gboard replacements ("hello" -> "hdello" -> "hddello").
   */
  const touchInputHandler = Prec.highest(
    EditorView.inputHandler.of((view, from, to, text) => {
      if (!options.isTouchDevice()) return false;
      if (isInInsertMode(view)) return false;

      const cm = getCM(view) as any;
      if (cm?.curOp?.isVimOp || isAuthorizedVimExecutionActive(view)) {
        return false;
      }

      if (text && text !== '\0\0') {
        const replacedSlice = from < to ? view.state.doc.sliceString(from, to) : '';
        let delta = '';

        if (
          ime.isComposing &&
          ime.lastCompositionData.length > 0 &&
          text.length > 1 &&
          text !== ime.lastCompositionData
        ) {
          delta = extractImeDelta(ime.lastCompositionData, text);
        } else if (replacedSlice.length > 0) {
          delta = extractImeDelta(replacedSlice, text);
        } else {
          delta = text;
        }

        if (ime.isComposing) {
          ime.lastCompositionData = text;
        }

        const now = Date.now();
        if (
          delta &&
          ime.pendingInputHandlerDedup &&
          ime.pendingInputHandlerDedup.text === delta &&
          now - ime.pendingInputHandlerDedup.time < 80
        ) {
          // Absorb this single duplicate from keydown/beforeinput and clear immediately
          ime.pendingInputHandlerDedup = null;
          return true;
        }

        if (delta) {
          ime.pendingInputHandlerDedup = null;
          feedVimKeySequence(view, delta, {
            origin: 'user',
            onPendingChange: options.onPendingChange,
          });
        }
      }

      // Always prevent raw non-Vim insertion in Normal/Visual mode on touch devices
      return true;
    })
  );

  const transactionGuard = EditorState.transactionFilter.of((tr) => {
    if (isAuthorizedVimTransaction(viewRef.current, tr, options.isTouchDevice())) {
      return tr;
    }
    return [];
  });

  return [viewCapturePlugin, domHandlers, touchInputHandler, transactionGuard];
}
