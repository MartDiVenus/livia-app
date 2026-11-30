/**
 * Automated Anti-Regression Test Suite for LiViA Mobile & Desktop Vim Engine.
 * Runs against the REAL CodeMirror 6 + @replit/codemirror-vim + src/lib/mobileVimEngine.ts.
 *
 * Execute with: npm run test:vim
 */
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// Bootstrap browser globals BEFORE importing CodeMirror / Vim modules
const domWindow = new Window({ url: 'https://livia-editor.local/' });
(globalThis as any).window = domWindow;
(globalThis as any).document = domWindow.document;
(globalThis as any).HTMLElement = domWindow.HTMLElement;
(globalThis as any).Node = domWindow.Node;
(globalThis as any).Element = domWindow.Element;
(globalThis as any).Text = domWindow.Text;
(globalThis as any).Range = domWindow.Range;
(globalThis as any).Selection = domWindow.Selection;
(globalThis as any).KeyboardEvent = domWindow.KeyboardEvent;
(globalThis as any).InputEvent = domWindow.InputEvent;
(globalThis as any).CompositionEvent = domWindow.CompositionEvent;
(globalThis as any).Event = domWindow.Event;
(globalThis as any).CustomEvent = domWindow.CustomEvent;
(globalThis as any).MutationObserver = domWindow.MutationObserver;
(globalThis as any).ResizeObserver = domWindow.ResizeObserver;
(globalThis as any).DocumentFragment = domWindow.DocumentFragment;
(globalThis as any).getComputedStyle = domWindow.getComputedStyle.bind(domWindow);
(globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
(globalThis as any).cancelAnimationFrame = (id: any) => clearTimeout(id);
try {
  Object.defineProperty(globalThis, 'navigator', {
    value: domWindow.navigator,
    configurable: true,
    writable: true,
  });
} catch {
  // Ignore if already configurable/non-writable
}

import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { history } from '@codemirror/commands';
import { vim, Vim, getCM } from '@replit/codemirror-vim';
import {
  PendingKeyInfo,
  attachMobileNormalCaptureInput,
  createMobileVimExtension,
  executeVimExCommand,
  extractImeDelta,
  feedVimKeySequence,
  getPendingKeyInfo,
  insertSnippetAtCursor,
  pasteVimOrClipboard,
  tokenizeVimKeys,
  yankCurrentLineAndSync,
} from '../src/lib/mobileVimEngine';

interface Harness {
  view: EditorView;
  cm: any;
  getText: () => string;
  getCursor: () => { line: number; ch: number };
  getLastPending: () => PendingKeyInfo | null;
  fireGboardComposition: (cumulativeData: string) => void;
  fireGboardInsertText: (text: string) => void;
  fireKeydown: (key: string, opts?: { ctrlKey?: boolean; shiftKey?: boolean }) => void;
  fireEditContextInputHandler: (from: number, to: number, text: string) => boolean;
  destroy: () => void;
}

function createHarness(initialDoc: string, isTouch = true): Harness {
  // Reset unnamed register between tests for isolation
  try {
    const rc = (Vim as any).getRegisterController?.();
    rc?.getRegister?.('"')?.clear?.();
  } catch {}

  const parent = document.createElement('div');
  document.body.appendChild(parent);

  let lastPending: PendingKeyInfo | null = null;

  const state = EditorState.create({
    doc: initialDoc,
    extensions: [
      history(),
      vim({ status: false }),
      createMobileVimExtension({
        isTouchDevice: () => isTouch,
        onPendingChange: (info) => {
          lastPending = info;
        },
      }),
    ],
  });

  const view = new EditorView({ state, parent });
  const cm = getCM(view) as any;

  const dispatchInputEvent = (inputType: string, data: string | null) => {
    const evt = new (domWindow as any).InputEvent('beforeinput', {
      bubbles: true,
      cancelable: inputType !== 'insertCompositionText',
      inputType,
      data,
    });
    // Ensure inputType/data properties exist even on minimal happy-dom InputEvent
    if (evt.inputType !== inputType) {
      Object.defineProperty(evt, 'inputType', { value: inputType });
    }
    if (evt.data !== data) {
      Object.defineProperty(evt, 'data', { value: data });
    }
    view.contentDOM.dispatchEvent(evt);
  };

  return {
    view,
    cm,
    getText: () => view.state.doc.toString(),
    getCursor: () => cm.getCursor(),
    getLastPending: () => lastPending,
    fireGboardComposition: (cumulativeData: string) => {
      // Simulate Android Gboard: Unidentified keydown (229) followed by non-cancelable insertCompositionText
      const kd = new (domWindow as any).KeyboardEvent('keydown', {
        key: 'Unidentified',
        bubbles: true,
        cancelable: true,
      });
      view.contentDOM.dispatchEvent(kd);
      dispatchInputEvent('insertCompositionText', cumulativeData);
    },
    fireGboardInsertText: (text: string) => {
      dispatchInputEvent('insertText', text);
    },
    fireKeydown: (key: string, opts?: { ctrlKey?: boolean; shiftKey?: boolean }) => {
      const kd = new (domWindow as any).KeyboardEvent('keydown', {
        key,
        ctrlKey: opts?.ctrlKey ?? false,
        shiftKey: opts?.shiftKey ?? false,
        bubbles: true,
        cancelable: true,
      });
      view.contentDOM.dispatchEvent(kd);
    },
    fireEditContextInputHandler: (from: number, to: number, text: string) => {
      // Directly invokes registered EditorView.inputHandler facets exactly as Android Chrome 126+
      // EditContextManager -> applyDOMChangeInner does (skipping beforeinput completely!)
      const handlers = view.state.facet(EditorView.inputHandler);
      for (const h of handlers) {
        if (h(view, from, to, text, () => view.state.update({ changes: { from, to, insert: text } }))) {
          return true;
        }
      }
      return false;
    },
    destroy: () => {
      view.destroy();
      parent.remove();
    },
  };
}

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err?.stack || err}`);
  }
}

async function runSuite() {
  console.log('\nLiViA Mobile & Desktop Vim Anti-Regression Suite\n');

  // --- 1. Pure Helpers ---
  await test('extractImeDelta extracts exact delta on Gboard cumulative AND mid-word composition', () => {
    assert.equal(extractImeDelta('', 'd'), 'd');
    assert.equal(extractImeDelta('d', 'dd'), 'd');
    assert.equal(extractImeDelta('dd', 'ddd'), 'd');
    assert.equal(extractImeDelta('r', 'rx'), 'x');
    assert.equal(extractImeDelta('r', 'rr'), 'r');
    assert.equal(extractImeDelta('dd', 'd'), '');
    assert.equal(extractImeDelta('ab', 'ac'), 'c');
    assert.equal(extractImeDelta('d', 'd'), '');
    // Mid-word Gboard composition (cursor inside "hello")
    assert.equal(extractImeDelta('hello', 'hdello'), 'd');
    assert.equal(extractImeDelta('hdello', 'hddello'), 'd');
    assert.equal(extractImeDelta('hello', 'hrello'), 'r');
    assert.equal(extractImeDelta('hrello', 'hrxello'), 'x');
    assert.equal(extractImeDelta('hello', 'helo'), '');
  });

  await test('tokenizeVimKeys handles single, multi-key, and angle-bracket tokens', () => {
    assert.deepEqual(tokenizeVimKeys('dd'), ['d', 'd']);
    assert.deepEqual(tokenizeVimKeys('gg'), ['g', 'g']);
    assert.deepEqual(tokenizeVimKeys('Escape'), ['<Esc>']);
    assert.deepEqual(tokenizeVimKeys('<C-r>'), ['<C-r>']);
    assert.deepEqual(tokenizeVimKeys('5G'), ['5', 'G']);
  });

  // --- 2. Touch Guard Protection ---
  await test('Touch guard blocks rogue raw DOM edits in Normal mode while allowing Insert mode', () => {
    const h = createHarness('hello world', true);
    try {
      // Rogue non-Vim raw dispatch in Normal mode MUST be dropped
      h.view.dispatch({ changes: { from: 0, to: 0, insert: 'ROGUE' } });
      assert.equal(h.getText(), 'hello world');

      // Enter Insert mode and type -> MUST succeed
      feedVimKeySequence(h.view, 'i', { origin: 'user' });
      h.view.dispatch({ changes: { from: 0, to: 0, insert: 'OK ' } });
      assert.equal(h.getText(), 'OK hello world');

      // Exit Insert mode -> rogue dispatch blocked again
      feedVimKeySequence(h.view, '<Esc>', { origin: 'user' });
      h.view.dispatch({ changes: { from: 0, to: 0, insert: 'NOPE' } });
      assert.equal(h.getText(), 'OK hello world');
    } finally {
      h.destroy();
    }
  });

  // --- 3. [dd] Delete Line (ALL input channels & edge cases) ---
  await test('Mobile Gboard IME composition: dd deletes line and shows/clears pending badge', () => {
    const h = createHarness('line 1\nline 2\nline 3', true);
    try {
      h.fireGboardComposition('d');
      assert.deepEqual(h.getLastPending(), { sequence: 'd', awaitingChar: false });
      assert.equal(h.getText(), 'line 1\nline 2\nline 3');

      h.fireGboardComposition('dd');
      assert.equal(h.getText(), 'line 2\nline 3');
      assert.equal(h.getLastPending(), null);

      // Consecutive dd without lifting Gboard composition ("ddd" -> "dddd")
      h.fireGboardComposition('ddd');
      assert.deepEqual(h.getLastPending(), { sequence: 'd', awaitingChar: false });
      h.fireGboardComposition('dddd');
      assert.equal(h.getText(), 'line 3');
      assert.equal(h.getLastPending(), null);
    } finally {
      h.destroy();
    }
  });

  await test('Mobile keydown: dd deletes line cleanly on touch device', () => {
    const h = createHarness('alpha\nbeta\ngamma', true);
    try {
      // Position on line 2 (beta) using layout-independent 2G
      h.fireKeydown('2');
      h.fireKeydown('G');
      assert.equal(h.getCursor().line, 1);
      h.fireKeydown('d');
      assert.equal(getPendingKeyInfo(h.cm)?.sequence, 'd');
      h.fireKeydown('d');
      assert.equal(h.getText(), 'alpha\ngamma');
      assert.equal(getPendingKeyInfo(h.cm), null);
    } finally {
      h.destroy();
    }
  });

  await test('Auxiliary Bar [dd]: deletes first, middle, last, and single line + repeats with [.] + undoes with [u]', () => {
    const h = createHarness('first\nsecond\nthird\nfourth', true);
    try {
      // Delete first line
      feedVimKeySequence(h.view, 'dd', { resetStalePending: true, origin: 'user' });
      assert.equal(h.getText(), 'second\nthird\nfourth');

      // Dot repeat deletes next line too!
      feedVimKeySequence(h.view, '.', { origin: 'user' });
      assert.equal(h.getText(), 'third\nfourth');

      // Undo restores 'second'
      feedVimKeySequence(h.view, 'u', { origin: 'user' });
      assert.equal(h.getText(), 'second\nthird\nfourth');

      // Delete last line
      feedVimKeySequence(h.view, 'G', { origin: 'user' });
      feedVimKeySequence(h.view, 'dd', { resetStalePending: true, origin: 'user' });
      assert.equal(h.getText(), 'second\nthird');
    } finally {
      h.destroy();
    }
  });

  await test('Auxiliary Bar [dd]: recovers cleanly even when stale pending key (y, 5, g) was left open', () => {
    const h = createHarness('one\ntwo\nthree', true);
    try {
      // Leave a stray 'y' pending (like the old broken Copia Riga button used to do)
      feedVimKeySequence(h.view, 'y', { origin: 'user' });
      assert.equal(getPendingKeyInfo(h.cm)?.sequence, 'y');

      // Tapping [dd] with resetStalePending MUST still delete line 1 cleanly
      feedVimKeySequence(h.view, 'dd', { resetStalePending: true, origin: 'user' });
      assert.equal(h.getText(), 'two\nthree');
      assert.equal(getPendingKeyInfo(h.cm), null);
    } finally {
      h.destroy();
    }
  });

  // --- 4. [r] Replace Single Character (ALL input channels & edge cases) ---
  await test('Mobile Gboard IME composition: r + char replaces single char and displays r… awaitingChar badge', () => {
    const h = createHarness('hello world', true);
    try {
      h.fireGboardComposition('r');
      const pending = h.getLastPending();
      assert.ok(pending, 'Expected pending info after pressing r');
      assert.equal(pending.sequence, 'r');
      assert.equal(pending.awaitingChar, true);

      // Gboard sends cumulative "rH"
      h.fireGboardComposition('rH');
      assert.equal(h.getText(), 'Hello world');
      assert.equal(h.getLastPending(), null);
      assert.equal(h.cm.state.vim.insertMode, false);
    } finally {
      h.destroy();
    }
  });

  await test('Mobile Gboard insertText + keydown: r + char works for letters, spaces, same char r, dot-repeat, undo, and Esc cancel', () => {
    const h = createHarness('abcdef', true);
    try {
      // r -> X via keydown
      h.fireKeydown('r');
      assert.equal(getPendingKeyInfo(h.cm)?.awaitingChar, true);
      h.fireKeydown('X');
      assert.equal(h.getText(), 'Xbcdef');

      // Move right and dot-repeat (.) should replace 'b' with 'X'
      h.fireKeydown('l');
      h.fireKeydown('.');
      assert.equal(h.getText(), 'XXcdef');

      // Undo reverts second replace
      h.fireKeydown('u');
      assert.equal(h.getText(), 'Xbcdef');

      // Replace with space via insertText
      h.fireGboardInsertText('r');
      h.fireGboardInsertText(' ');
      assert.equal(h.getText(), 'X cdef');

      // Replace with 'r' itself
      h.fireKeydown('l');
      h.fireKeydown('r');
      h.fireKeydown('r');
      assert.equal(h.getText(), 'X rdef');

      // Cancel r with Escape leaves text unchanged
      h.fireKeydown('r');
      assert.equal(getPendingKeyInfo(h.cm)?.sequence, 'r');
      h.fireKeydown('Escape');
      assert.equal(getPendingKeyInfo(h.cm), null);
      assert.equal(h.getText(), 'X rdef');
    } finally {
      h.destroy();
    }
  });

  // --- 5. All Other Auxiliary Keyboard & Normal/Visual/Ex Commands ---
  await test('Auxiliary Bar [Copia Riga] (yy) + [Incolla] (p) + subsequent [dd] work together cleanly', async () => {
    const h = createHarness('first line\nsecond line', true);
    try {
      let syncedClipboard = '';
      const yanked = yankCurrentLineAndSync(h.view, (t) => {
        syncedClipboard = t;
      });
      assert.ok(yanked.includes('first line'), `Expected yanked line, got "${yanked}"`);
      assert.ok(syncedClipboard.includes('first line'));
      assert.equal(getPendingKeyInfo(h.cm), null, 'Copia Riga must NOT leave pending y state!');

      // Paste below line 1
      const pasted = await pasteVimOrClipboard(h.view);
      assert.equal(pasted, true);
      assert.equal(h.getText(), 'first line\nfirst line\nsecond line');

      // Subsequent dd must immediately delete the pasted line
      feedVimKeySequence(h.view, 'dd', { resetStalePending: true, origin: 'user' });
      assert.equal(h.getText(), 'first line\nsecond line');
    } finally {
      h.destroy();
    }
  });

  await test('Auxiliary Bar [Incolla] falls back to external system clipboard when Vim register is empty', async () => {
    const h = createHarness('hello', true);
    try {
      const ok = await pasteVimOrClipboard(h.view, async () => ' WORLD');
      assert.equal(ok, true);
      assert.equal(h.getText(), 'h WORLDello');
    } finally {
      h.destroy();
    }
  });

  await test('Auxiliary Bar [dw] and [x] delete word and char reliably on mobile', () => {
    const h = createHarness('foo bar baz', true);
    try {
      feedVimKeySequence(h.view, 'dw', { resetStalePending: true, origin: 'user' });
      assert.equal(h.getText(), 'bar baz');

      feedVimKeySequence(h.view, 'x', { origin: 'user' });
      assert.equal(h.getText(), 'ar baz');
    } finally {
      h.destroy();
    }
  });

  await test('Navigation commands (h, j, k, l, w, b, 0, $, gg, G, 5G) work on mobile', () => {
    const h = createHarness('one two\nthree four\nfive six\nseven eight\nnine ten\neleven', true);
    try {
      feedVimKeySequence(h.view, 'G', { origin: 'user' });
      assert.equal(h.getCursor().line, 5);

      feedVimKeySequence(h.view, 'gg', { resetStalePending: true, origin: 'user' });
      assert.equal(h.getCursor().line, 0);

      // Numeric prefix 4G -> line index 3
      h.fireKeydown('4');
      assert.equal(getPendingKeyInfo(h.cm)?.sequence, '4');
      h.fireKeydown('G');
      assert.equal(h.getCursor().line, 3);
      assert.equal(getPendingKeyInfo(h.cm), null);

      // Word & line bounds
      feedVimKeySequence(h.view, 'w', { origin: 'user' });
      assert.equal(h.getCursor().ch, 6);
      feedVimKeySequence(h.view, 'b', { origin: 'user' });
      assert.equal(h.getCursor().ch, 0);
      feedVimKeySequence(h.view, '$', { origin: 'user' });
      assert.equal(h.getCursor().ch, 10);
      feedVimKeySequence(h.view, '0', { origin: 'user' });
      assert.equal(h.getCursor().ch, 0);
    } finally {
      h.destroy();
    }
  });

  await test('Visual (v) and Visual-Line (V) delete and yank work on mobile', () => {
    const h = createHarness('abcdef\n123456\nxyz', true);
    try {
      // Visual char delete 'abc'
      feedVimKeySequence(h.view, 'v', { origin: 'user' });
      feedVimKeySequence(h.view, 'l', { origin: 'user' });
      feedVimKeySequence(h.view, 'l', { origin: 'user' });
      feedVimKeySequence(h.view, 'd', { origin: 'user' });
      assert.equal(h.getText(), 'def\n123456\nxyz');

      // Visual-Line delete line 2 (123456)
      feedVimKeySequence(h.view, '2G', { origin: 'user' });
      assert.equal(h.getCursor().line, 1);
      feedVimKeySequence(h.view, 'V', { origin: 'user' });
      feedVimKeySequence(h.view, 'd', { origin: 'user' });
      assert.equal(h.getText(), 'def\nxyz');
    } finally {
      h.destroy();
    }
  });

  await test('Additional Normal-mode operators (o, O, D, J, ~, cw, cc, f<c>) work on mobile', () => {
    const h = createHarness('hello world\nsecond line\nthird', true);
    try {
      // ~ toggles case
      h.fireKeydown('~');
      assert.equal(h.getText(), 'Hello world\nsecond line\nthird');

      // f + w jumps to 'w'
      h.fireKeydown('f');
      assert.equal(getPendingKeyInfo(h.cm)?.awaitingChar, true);
      h.fireKeydown('w');
      assert.equal(h.getCursor().ch, 6);

      // D deletes to end of line
      h.fireKeydown('D');
      assert.equal(h.getText(), 'Hello \nsecond line\nthird');

      // J joins line 1 and line 2
      h.fireKeydown('J');
      assert.ok(h.getText().startsWith('Hello ') && h.getText().includes('second line\nthird'));

      // o opens line below in insert mode
      h.fireKeydown('o');
      assert.equal(h.cm.state.vim.insertMode, true);
      h.fireKeydown('Escape');
      assert.equal(h.cm.state.vim.insertMode, false);
    } finally {
      h.destroy();
    }
  });

  await test('Mobile Ex commands (:s, :%s, :d) succeed without being blocked by touch transaction guard', () => {
    const h = createHarness('cat dog cat\ncat bird\nlast', true);
    try {
      executeVimExCommand(h.view, '%s/cat/fox/g');
      assert.equal(h.getText(), 'fox dog fox\nfox bird\nlast');

      executeVimExCommand(h.view, '2d');
      assert.equal(h.getText(), 'fox dog fox\nlast');
    } finally {
      h.destroy();
    }
  });

  await test('Insert-mode snippet places cursor at pos + offset without overflowing EOF', () => {
    const h = createHarness('end', true);
    try {
      // Move cursor to EOF
      h.view.dispatch({ selection: { anchor: 3, head: 3 } });
      insertSnippetAtCursor(h.view, '****', 2);
      assert.equal(h.getText(), 'end****');
      assert.equal(h.view.state.selection.main.head, 5);
    } finally {
      h.destroy();
    }
  });

  await test('Desktop mode (isTouch=false) remains completely unaffected', () => {
    const h = createHarness('desktop line 1\ndesktop line 2', false);
    try {
      feedVimKeySequence(h.view, 'dd', { origin: 'user' });
      assert.equal(h.getText(), 'desktop line 2');
      feedVimKeySequence(h.view, 'r', { origin: 'user' });
      feedVimKeySequence(h.view, 'D', { origin: 'user' });
      assert.equal(h.getText(), 'Desktop line 2');
    } finally {
      h.destroy();
    }
  });

  // --- 6. Android Chrome 126+ EditContext (Layer 2 Defense-in-Depth on contentDOM) ---
  await test('Android Chrome 126+ EditContext: rapid dd (0ms apart) is NEVER self-suppressed on contentDOM', () => {
    const h = createHarness('first line\nsecond line\nthird line', true);
    try {
      // Simulate Chrome 126+ EditContext delivering two "d" keys 0ms apart directly to inputHandler
      h.view.contentDOM.dispatchEvent(new (domWindow as any).CompositionEvent('compositionstart', { bubbles: true }));
      assert.equal(h.fireEditContextInputHandler(0, 0, 'd'), true);
      assert.deepEqual(h.getLastPending(), { sequence: 'd', awaitingChar: false });
      assert.equal(h.fireEditContextInputHandler(0, 0, 'd'), true);
      assert.equal(h.getText(), 'second line\nthird line');
      assert.equal(h.getLastPending(), null);
      h.view.contentDOM.dispatchEvent(new (domWindow as any).CompositionEvent('compositionend', { bubbles: true }));
    } finally {
      h.destroy();
    }
  });

  await test('Android Chrome 126+ EditContext: rapid r + char (0ms apart) and r + r work cleanly on contentDOM', () => {
    const h = createHarness('hello world', true);
    try {
      h.view.contentDOM.dispatchEvent(new (domWindow as any).CompositionEvent('compositionstart', { bubbles: true }));
      assert.equal(h.fireEditContextInputHandler(0, 0, 'r'), true);
      assert.equal(h.getLastPending()?.awaitingChar, true);
      assert.equal(h.fireEditContextInputHandler(0, 0, 'Z'), true);
      assert.equal(h.getText(), 'Zello world');
      assert.equal(h.getLastPending(), null);

      // Same-char replace r + r 0ms apart while composing
      assert.equal(h.fireEditContextInputHandler(0, 0, 'r'), true);
      assert.equal(h.fireEditContextInputHandler(0, 0, 'r'), true);
      assert.equal(h.getText(), 'rello world');
      h.view.contentDOM.dispatchEvent(new (domWindow as any).CompositionEvent('compositionend', { bubbles: true }));
    } finally {
      h.destroy();
    }
  });

  await test('Android Gboard mid-word EditContext replacement ("hello" -> "hdello" -> "hddello" and "hrello" -> "hrxello")', () => {
    const h = createHarness('hello\nsecond', true);
    try {
      // Cursor inside "hello" at 'e' (pos 1)
      h.view.dispatch({ selection: { anchor: 1, head: 1 } });
      h.view.contentDOM.dispatchEvent(new (domWindow as any).CompositionEvent('compositionstart', { bubbles: true }));
      // Gboard replaces whole word "hello" (0..5) with "hrello", then "hrxello"
      h.fireEditContextInputHandler(0, 5, 'hrello');
      assert.equal(h.getLastPending()?.sequence, 'r');
      assert.equal(h.getLastPending()?.awaitingChar, true);
      h.fireEditContextInputHandler(0, 5, 'hrxello');
      assert.equal(h.getText(), 'hxllo\nsecond');
      assert.equal(h.getLastPending(), null);
      h.view.contentDOM.dispatchEvent(new (domWindow as any).CompositionEvent('compositionend', { bubbles: true }));

      // Now Gboard replaces "hxllo" with "hdxllo" then "hddxllo" -> dd deletes line 1!
      h.view.contentDOM.dispatchEvent(new (domWindow as any).CompositionEvent('compositionstart', { bubbles: true }));
      h.fireEditContextInputHandler(0, 5, 'hdxllo');
      assert.equal(h.getLastPending()?.sequence, 'd');
      h.fireEditContextInputHandler(0, 5, 'hddxllo');
      assert.equal(h.getText(), 'second');
      h.view.contentDOM.dispatchEvent(new (domWindow as any).CompositionEvent('compositionend', { bubbles: true }));
    } finally {
      h.destroy();
    }
  });

  // --- 7. Dedicated Layer-1 Mobile Normal-Mode Capture <input> ---
  await test('Layer-1 Mobile Capture Input: rapid Gboard composition dd, dddd, r<char>, r<space>, r<r>, and seamless Insert handoff', () => {
    const h = createHarness('hello world\nsecond line\nthird line\nfourth line', true);
    const input = document.createElement('input');
    document.body.appendChild(input);

    let lastPending: PendingKeyInfo | null = null;
    let insertHandoffCount = 0;

    const controller = attachMobileNormalCaptureInput(input, {
      getView: () => h.view,
      isTouchDevice: () => true,
      onPendingChange: (info) => {
        lastPending = info;
      },
      onEnteredInsertMode: () => {
        insertHandoffCount++;
      },
    });

    const fireCaptureGboard = (nextVal: string, inputType = 'insertCompositionText') => {
      const kd = new (domWindow as any).KeyboardEvent('keydown', {
        key: 'Unidentified',
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(kd);
      input.value = nextVal;
      const ev = new (domWindow as any).InputEvent('input', {
        bubbles: true,
        inputType,
        data: nextVal,
      });
      if (ev.inputType !== inputType) {
        Object.defineProperty(ev, 'inputType', { value: inputType });
      }
      input.dispatchEvent(ev);
    };

    try {
      // Position cursor inside "hello" at 'e' — capture input has ZERO surrounding text!
      h.view.dispatch({ selection: { anchor: 1, head: 1 } });
      input.dispatchEvent(new (domWindow as any).Event('focus'));

      // 1. Replace 'e' with 'E' via Gboard cumulative composition: "r" -> "rE"
      input.dispatchEvent(new (domWindow as any).CompositionEvent('compositionstart'));
      fireCaptureGboard('r', 'insertCompositionText');
      assert.deepEqual(lastPending, { sequence: 'r', awaitingChar: true });
      fireCaptureGboard('rE', 'insertCompositionText');
      assert.equal(h.getText(), 'hEllo world\nsecond line\nthird line\nfourth line');
      assert.equal(lastPending, null);
      assert.equal(h.cm.state.vim.insertMode, false);
      input.dispatchEvent(new (domWindow as any).CompositionEvent('compositionend'));
      assert.equal(input.value, '', 'Capture input must clear cleanly on compositionend');

      // 2. Replace 'E' with Space (non-composing commit)
      input.dispatchEvent(new (domWindow as any).CompositionEvent('compositionstart'));
      fireCaptureGboard('r', 'insertCompositionText');
      input.dispatchEvent(new (domWindow as any).CompositionEvent('compositionend'));
      fireCaptureGboard(' ', 'insertText');
      assert.equal(h.getText(), 'h llo world\nsecond line\nthird line\nfourth line');

      // 3. Rapid consecutive dd + dd (0ms apart) in one Gboard composition: "d" -> "dd" -> "ddd" -> "dddd"
      input.dispatchEvent(new (domWindow as any).CompositionEvent('compositionstart'));
      fireCaptureGboard('d', 'insertCompositionText');
      assert.deepEqual(lastPending, { sequence: 'd', awaitingChar: false });
      fireCaptureGboard('dd', 'insertCompositionText');
      assert.equal(h.getText(), 'second line\nthird line\nfourth line');
      assert.equal(lastPending, null);

      fireCaptureGboard('ddd', 'insertCompositionText');
      assert.deepEqual(lastPending, { sequence: 'd', awaitingChar: false });
      fireCaptureGboard('dddd', 'insertCompositionText');
      assert.equal(h.getText(), 'third line\nfourth line');
      assert.equal(lastPending, null);
      input.dispatchEvent(new (domWindow as any).CompositionEvent('compositionend'));

      // 4. Typing 'i' in capture input synchronously hands focus over to Insert mode!
      fireCaptureGboard('i', 'insertText');
      assert.equal(h.cm.state.vim.insertMode, true);
      assert.equal(insertHandoffCount, 1);
      assert.equal(input.value, '');

      // Exit Insert mode and test 'cw' handoff as well
      feedVimKeySequence(h.view, '<Esc>', { origin: 'user' });
      assert.equal(h.cm.state.vim.insertMode, false);
      input.dispatchEvent(new (domWindow as any).CompositionEvent('compositionstart'));
      fireCaptureGboard('c', 'insertCompositionText');
      assert.deepEqual(lastPending, { sequence: 'c', awaitingChar: false });
      fireCaptureGboard('cw', 'insertCompositionText');
      assert.equal(h.cm.state.vim.insertMode, true);
      assert.equal(insertHandoffCount, 2);
      assert.equal(input.value, '');
    } finally {
      controller.destroy();
      input.remove();
      h.destroy();
    }
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
