/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type VimMode = 'normal' | 'insert' | 'command' | 'search' | 'visual' | 'visual-line';

export interface VimState {
  text: string;
  cursorIndex: number; // Index in the text string
  mode: VimMode;
  commandBuffer: string; // Active typed command (e.g., "dd", "2g")
  searchQuery: string;
  searchResults: number[]; // Array of indices where the search query matches
  activeSearchResultIndex: number; // Index in searchResults
  yankedText: string; // Vim clipboard buffer
  undoHistory: string[]; // History stack for u
  redoHistory: string[]; // History stack for .
}

export type FileFormat = 'txt' | 'md' | 'json' | 'xml' | 'py' | 'kt' | 'js' | 'ts' | 'bash' | 'sh' | 'tex' | 'docx' | 'java' | 'c' | 'cpp' | 'ly' | 'html' | 'css' | 'svg' | 'sql' | 'rs' | 'go';

export interface FileData {
  name: string;
  format: FileFormat;
  content: string;
}

export interface AiProfile {
  id: string;
  name: string;
  instruction: string;
}

export const sanitizeText = (text: string): string => {
  return (text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
};

export const HELP_TEMPLATE_EN: FileData = {
  name: "help.md",
  format: "md",
  content: `# LiViA Manual

**LiViA** (*Light Vi Again*) is a hyper-lightweight, modal Vim-style text and code editor designed for developers, engineers, and power users who demand terminal-grade efficiency paired with modern cloud and Linux desktop features.

> Tip: Open the **Outline** tab in the left sidebar (or Markdown Preview) to jump directly to any section of this manual.

## Key Features & Capabilities

- **Modal Editing Core**: Authentic Vim experience featuring Normal, Insert, Command, Search, and Visual modes. Supports core motions (\`g\`, \`G\`, \`2g\`), deletions (\`dd\`, \`dw\`, \`[n]dw\`), search (\`/\`, \`n\`, \`N\`), undo/repeat (\`u\`, \`.\`), and global string replacement (\`:%s/old/new/g\`).
- **Linux POSIX Bridge & \`livia-open\`**: Direct local disk read/write across the entire Linux filesystem (including \`/mnt\` and \`/media\`), safe \`sudo\` live-sync editing, terminal launcher, and custom file manager integration — 100% offline.
- **Google Workspace™ Integration**: Direct two-way synchronization with Google Drive™ and Google Docs™.
- **Google Gemini™ AI Assistant**: Native Gemini AI™ integration for refactoring, summarization, translation, and inline generation directly inside your buffer.
- **Multi-Format & Syntax Support**: Plain text, Markdown (\`.md\`), LaTeX (\`.tex\`), Word (\`.docx\`), XML, JSON, Python, Kotlin, JavaScript, TypeScript, C/C++, Rust, Go, SQL, and Bash.
- **Document Export Suite**: Instant export to PDF, Word (\`.docx\`), Markdown, or LaTeX.
- **Cross-Platform Clipboard & Typography**: Native Android GBoard and Linux (X11/Wayland) clipboard support, using **DejaVu Sans Mono** to keep ambiguous glyphs (\`l\`, \`I\`, \`1\`) clearly distinct.
- **Customization & Themes**: Configurable via \`.lvarc\` with System Light, Dark, and OLED Dark themes.

## Data Privacy & OAuth Scopes

LiViA strictly accesses user data only to read and write files explicitly selected by the user via Google Drive™ and Google Docs™ integration. All local buffer processing remains on-device for maximum performance, security, and privacy.

## In Memory of Bram Moolenaar

In memory of **Bram Moolenaar (1961 – 2023)**, the altruistic creator of Vim. LiViA is a small and humble tribute to his engineering philosophy and encourages its users to support orphans in Uganda (via [ICCF Holland](https://iccf-holland.org)).

---

## 1. Working Modes

| Mode | How to Enter | Purpose |
| :--- | :--- | :--- |
| **NORMAL** | \`<Esc>\` | Navigation and Vim commands |
| **INSERT** | \`i\`, \`a\`, \`o\`, \`O\` | Typing text before/after cursor or on new line |
| **COMMAND** | \`:\` (in Normal mode) | Ex commands (\`:w\`, \`:e\`, \`:set\`, \`:gem\`, \`:he\`) |
| **SEARCH** | \`/\` (in Normal mode) | Forward search (\`n\` next, \`N\` previous) |
| **VISUAL** | \`v\` / \`V\` | Character or line selection |

---

## 2. Cursor Navigation (Normal Mode)

| Keys | Action |
| :--- | :--- |
| \`h\`, \`j\`, \`k\`, \`l\` or Arrows | Move Left, Down, Up, Right |
| \`0\` / \`$\` | Jump to start / end of line |
| \`w\` / \`b\` | Jump forward / backward by word |
| \`gg\` / \`G\` | Jump to top / bottom of document |
| \`2g\` / \`5g\` | Jump to specified line number (e.g. line 2 or 5) |

---

## 3. Text Editing & Reformatting

| Command | Action |
| :--- | :--- |
| \`i\` / \`a\` / \`o\` / \`O\` | Enter Insert mode |
| \`r<char>\` | Replace single character under cursor |
| \`x\` | Delete character under cursor |
| \`dd\` / \`Ndd\` | Delete current line / \`N\` lines |
| \`dw\` / \`Ndw\` | Delete current word / \`N\` words |
| \`yy\` / \`Nyy\` | Copy (yank) current line / \`N\` lines |
| \`p\` / \`P\` | Paste after / before cursor |
| \`gq\` | Wrap and reformat paragraph to \`textwidth\` (e.g. 80 cols) |
| \`u\` / \`.\` | Undo last change / Repeat last edit |

---

## 4. Code Folding

| Command | Action |
| :--- | :--- |
| \`zc\` | Close / Fold current block or section |
| \`zo\` | Open / Unfold current block or section |
| \`za\` | Toggle fold state (Close/Open) |
| \`zm\` | Fold all sections in document |
| \`zr\` | Unfold all sections in document |

---

## 5. Ex Commands (: Mode) & Google Gemini AI

### File & Workspace

- \`:w [filename]\` — Save current file to disk (via POSIX Bridge), workspace, or Google Drive™
- \`:q\` / \`:q!\` / \`:wq\` — **Desktop**: closes the LiViA window directly (\`livia-open\` / PWA; falls back to clearing buffer + \`Ctrl+W\`/\`Alt+F4\` hint in regular browser tabs). **Mobile**: closes only the active tab and returns to the previously opened file (closes LiViA when on the last remaining tab)
- \`:q all\` / \`:q all!\` / \`:qa\` / \`:qa!\` / \`:wqa\` — Close all open tabs and exit LiViA (\`:wqa\` saves all modified tabs before closing; \`:qa!\` / \`:q all!\` discards unsaved edits)
- \`:bn\` (\`:bnext\`) / \`:bp\` (\`:bprev\`) — Cycle forward/backward across open tabs on **Mobile** (you can also tap the **tab counter button** in the top bar for a quick switcher menu)
- \`:e <filename>\` — Open or create a file (e.g. \`:e /mnt/notes.md\`, \`:e main.py\`, \`:e .lvarc\`)
- \`:r <filename>\` — Insert content of another file at cursor position
- \`:tear <filename>\` — Extract/tear selection to another file

### Google Gemini™ AI & Models

- \`:gem <instructions>\` — Process document or visual selection with Google Gemini™ AI (e.g. \`:gem summarize in 3 points\`, \`:gem optimize this code\`)
- \`:gem model helium\` — Fast free-tier model (\`gemini-helium\`)
- \`:gem model neon\` — Advanced text & coding model (\`gemini-4-neon\`)
- \`:gem model carbon\` — Flagship deep reasoning model (\`gemini-4-carbon\`)
- \`:gem model <id>\` — Set any custom or newly released Gemini model ID
- \`:gem models refresh\` — Sync available Gemini models live from Google Gemini API
- \`:gem which model\` — Show the currently active Gemini™ model

### Personal API Key (Google AI Studio™)

- **Metric Tracking Scope**: Usage stats on [aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey) track strictly developer API calls (LiViA, scripts, SDKs). They do **not** include or affect consumer Gemini web chat, NotebookLM™, or Google One™ AI Premium plans.
- **Personal Key (\`set key=my_key\`) vs Consumer Credits**: Using a personal Google AI Studio™ key draws solely from developer Gemini API™ quotas (Free Tier or Cloud Billing) and **never** consumes consumer web chat or NotebookLM™ limits.
- **Target Paths**: End users can start immediately for free or generate a dedicated Free Tier API key in 1 click (no credit card required); developers and Live OS creators can pre-configure keys in \`.lvarc\`, Settings, or URL bookmarks (\`?key=...\`).
- **Interactive Guide**: Run \`:he gem\` or \`:he key\`, or open **Settings** (gear icon in the top bar).

### Translations, Quotations & Formatting

- \`:tr <language>\` — Translate document or selection (e.g. \`:tr english\`, \`:tr italian\`, \`:tr latin\`)
- \`:lat [theme]\` — Generate and insert a Latin quotation with translation and commentary (e.g. \`:lat time\`)
- \`:gdoc\` / \`:gdocs\` — Open Google Docs / Word \`.docx\` export module

### Editor Options (:set) & Help Shortcuts

| Command | Effect |
| :--- | :--- |
| \`:set tw=80\` | Set \`textwidth\` for \`gq\` reformatting |
| \`:set syntax=on\\|off\` | Enable or disable live syntax highlighting |
| \`:set folding=on\\|off\` | Enable or disable code folding controls |
| \`:set number\` / \`:set nonu\` | Show or hide line numbers |
| \`:set wrap\` / \`:set nowrap\` | Enable or disable word wrap |
| \`:set theme=dark\\|light\\|system\` | Set visual theme |
| \`:set lang=it\\|en\` | Set interface language |
| \`:set fontsize=10-48\` | Set editor font size (default: 16 desktop, 20 mobile) |
| \`:%s/old/new/g\` | Global find and replace |
| \`:he\` / \`:help\` | Open this complete manual (\`help.md\`) |
| \`:he gem\` / \`:he key\` | Jump to Gemini AI & API Key guide |
| \`:he vim\` / \`:he cmd\` | Jump to Vim commands guide |
| \`:he drive\` | Jump to Google Drive™ & Workspace guide |
| \`:he posix\` / \`:he sudo\` / \`:he token\` | Jump to Terminal (\`livia-open\`), POSIX Bridge, sudo & Token guide |
| \`:he color md\` / \`:he figure md\` / \`:he table md\` | Open specialized Markdown formatting guides |

---

## 6. Custom Configuration (.lvarc)

The virtual file \`.lvarc\` is loaded automatically on startup. Edit it via \`:e .lvarc\` or **"Open / Edit .lvarc"** in the Files tab:

\`\`\`vim
set key=YOUR_GEMINI_API_KEY
set number
set wrap
set syntax=on
set textwidth=80
gem model gemini-helium
set folding=on
set fontsize=12
set theme=dark
set lang=en
\`\`\`

---

## 7. Google Drive™ & Google Docs™ Integration

- Connect via Google OAuth to open and save plain text (\`.txt\`, \`.md\`), code files, and Word (\`.docx\`) directly in Google Drive™.
- To bypass the *"Unverified App"* screen: click **Advanced → Go to LiViA (unsafe)**.
- Right-click any supported file in Google Drive™ and choose **Open with → LiViA Editor**.

---

## 8. Linux Terminal (livia-open), File Manager & POSIX Bridge

On Linux desktops, LiViA integrates directly with your local filesystem, terminal, and custom file manager without browser open/save dialogs — even 100% offline.

### 8.1 Installed Files (Files, NOT Folders)

Inside \`~/.local/bin/\` (standard user \`$PATH\`), LiViA installs **two standalone Python 3 executable files**:

1. **\`~/.local/bin/livia-bridge.py\`**
   - Local loopback daemon (\`http://127.0.0.1:41937\`) enabling direct disk read/write for \`:e\`, \`:r\`, \`:tear\`, and \`:w\` (100% offline).
   - By default (\`LIVIA_ALLOW_FULL_FS=1\`), accesses the **entire Linux filesystem** (including \`/mnt\`, \`/media\`, \`/opt\`) while strictly respecting native Linux kernel user permissions and **always blocking** \`~/.ssh\`, \`~/.gnupg\`, and \`~/.config/livia-bridge\`.
   - You can toggle back to \`$HOME\`-only anytime in **POSIX / ID**.
2. **\`~/.local/bin/livia-open\`**
   - Executable Python 3 launcher **FILE** (\`chmod 700\`, saved *without* \`.py\` extension so you can type \`livia-open file.txt\`).
   - **Important**: \`~/.local/bin/livia-open\` is a **FILE**, not a directory. Do **not** create a folder named \`~/.local/bin/livia-open/\`.
3. **\`~/.config/systemd/user/livia-bridge.service\`** *(systemd auto-start only)*
   - User-level systemd unit that starts \`livia-bridge.py\` automatically on login.

### 8.2 How to Install (POSIX / ID)

Open **POSIX / ID** in the top bar and pick **one** method:

- **Option 1 — Recommended (\`systemd auto-start\`)**: Installs \`~/.local/bin/livia-bridge.py\`, \`~/.local/bin/livia-open\`, and the user systemd service in a single step. Safe to re-run at any time to upgrade an already-running service (cleanly stops, updates, reloads, and restarts). Then click **Verify & Connect**.
- **Option 2 — Quick Start (\`Copy terminal command\`)**: Installs both files and starts the bridge in the background (\`nohup\`) without systemd. After reboot, running \`livia-open\` auto-starts the bridge if needed.
- **Option 3 — Standalone / Manual from Source**:
  - Use **"Copy install livia-open"** in **POSIX / ID** only to install/update \`~/.local/bin/livia-open\` by itself.
  - Or run directly from the cloned source repo:

\`\`\`bash
python3 scripts/livia-open.py 'file to open.md'
\`\`\`

Or install manually as a file:

\`\`\`bash
mkdir -p ~/.local/bin
cp scripts/livia-open.py ~/.local/bin/livia-open
chmod 700 ~/.local/bin/livia-open
\`\`\`

### 8.3 Terminal Launch (Local Files, Google Drive & Foreground \`-f\`)

\`\`\`bash
# Detached (default): opens on your main Chrome PWA profile and frees the terminal immediately
livia-open 'file to open.md'
livia-open /mnt/disk/notes.txt ../report.tex

# Google Drive directly from CLI (auto-detects bare ID, gdrive:<id>, or Drive/Docs URL)
livia-open 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms
livia-open -d 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms     # explicit -d / --drive flag
livia-open -f -d 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms  # blocking foreground mode

# Foreground / blocking (-f, --foreground, --wait): waits until all opened windows close
livia-open -f 'file to open.md'
livia-open --wait a.md b.md
EDITOR="livia-open -f" crontab -e
\`\`\`

- Opens local files anywhere on the filesystem (e.g. \`/mnt\`, \`/media\`) where your Linux user has permission.
- Resolves relative paths (\`.\`, \`..\`, \`~\`), spaces, accents, and special characters (\`#\`, \`&\`, \`%\`, \`?\`).
- **Google Drive from CLI (\`-d\` / \`--drive\` or automatic detection)**:
  - Works with bare Drive IDs (\`livia-open {id}\`), explicit \`-d {id}\` / \`--drive {id}\`, \`gdrive:{id}\`, and \`drive.google.com\` / \`docs.google.com\` URLs. If a local file with the same name exists in the current directory, the local file always takes precedence unless \`-d\` is passed.
  - Opens plain-text and source files (\`.md\`, \`.txt\`, \`.py\`, \`.tex\`, \`.json\`, \`.c\`, \`.html\`, etc.) and converts **Google Docs** to Markdown, while blocking **\`.docx\` (Word binary), Google Sheets, Google Slides, Folders, Forms, and Drawings** with a clear message so binary documents are never corrupted.
  - **Conflict & Read-Only Guard**: Before every \`:w\` / \`:wq\` / Save on Google Drive, LiViA checks remote Drive metadata (\`modifiedTime\` / \`headRevisionId\`) and write permissions (\`canEdit\`). If the file was modified elsewhere (e.g. from \`valed\` or another PC), \`:w\` and \`:wq\` stop safely and open the **Conflict Modal** (**Reload from Drive**, **Save with new name**, or **Overwrite**). Use \`:w!\` / \`:wq!\` to force overwrite, or \`:e!\` to reload the latest remote version. Read-only Drive files display a **Drive · Read-only** badge in the top bar.
  - Reuses the active Chrome PWA Google Drive session automatically (0-click open), tries silent token renewal if expired, and shows a 1-click **Sign in & open** banner when re-authentication is needed.
- **Foreground mode (\`-f\` / \`--foreground\` / \`--wait\`)**:
  - Launches an isolated temporary Chrome profile (\`/tmp/livia-fg-...\`) per file so the terminal reliably stays blocked even when other Chrome windows are already open, and automatically connects the local POSIX Bridge (no manual setup needed).
  - Waits until **all** opened windows are closed (\`:q\`, \`:q!\`, \`:wq\`, \`Alt+F4\`, or \`X\`), then cleans up temporary profiles and exits \`0\`.
  - Pressing **\`Ctrl+C\`** in the terminal immediately releases the prompt (exit code \`130\`) while keeping LiViA open; a lightweight background reaper removes \`/tmp/livia-fg-*\` once you eventually close Chrome.
  - *Offline note*: default \`livia-open\` uses your main Chrome PWA offline cache; \`-f\` uses a fresh temporary profile (remote \`https://\` needs network, or set \`LIVIA_ORIGIN=http://localhost:3000\` for local offline use).
- Optional environment variables: \`LIVIA_ORIGIN\`, \`LIVIA_BRIDGE_PORT\` (default \`41937\`), \`LIVIA_BROWSER\`, \`LIVIA_SUDO_TIMEOUT\` (default \`14400\`s).
- If your shell reports \`livia-open: command not found\`, add \`export PATH="$HOME/.local/bin:$PATH"\` to \`~/.bashrc\` or \`~/.profile\`.

### 8.4 Editing Privileged Files (sudo livia-open & sudo File Manager)

**Step 1 (one-time on Debian/Ubuntu so \`sudo\`'s \`secure_path\` finds \`livia-open\`):**

\`\`\`bash
sudo ln -sf "$HOME/.local/bin/livia-open" /usr/local/bin/livia-open
\`\`\`

*(Also available as a 1-click copy button inside **POSIX / ID**.)*

**Step 2 — Works seamlessly in both ways (detached or blocking \`-f\`):**

1. **From terminal**:
   \`\`\`bash
   sudo livia-open '/etc/fstab'
   sudo livia-open -f '/etc/fstab'           # waits until closed & root sync completes
   livia-open -f --sudo '/etc/fstab'
   \`\`\`
2. **From a file manager launched with \`sudo\`** (e.g. \`sudo my-file-manager\`):
   - Simply press your open key on any root-owned file: \`livia-open\` automatically inherits the file manager's \`sudo\` privileges!

**Security model (\`sudoedit\` live-sync):**
- Chrome/Chromium and \`livia-bridge.py\` **never** run as \`root\` — they always stay on your normal desktop user and PWA profile.
- An amber **\`SUDO\`** badge appears in LiViA's top bar with the real target path.
- Every \`:w\` is live-synced immediately to the original root file preserving owner, group, and permissions (even on \`/mnt\` drives); in \`-f\` mode, \`livia-open\` waits for the final root sync before exiting.
- Temporary staging files in \`/tmp\` are automatically removed when closing the window or switching files.

### 8.5 File Manager Integration (Local \`[apri]\` & Google Drive \`[x]\`)

Add these mappings to local file managers that bind extensions using \`{}\` as the selected file placeholder:

\`\`\`ini
[apri]
md   = livia-open {}
txt  = livia-open {}
tex  = livia-open {}
docx = livia-open {}
\`\`\`

For **Google Drive file managers** (e.g. \`valed\` / ValeFS pressing \`[x]\` after \`:apri\` — use \`{id}\`, since bare \`{}\` passes the URL):

\`\`\`ini
[apri-drive]
md txt tex py json c html = livia-open -d {id}
\`\`\`

*(CLI also accepts \`livia-open {id}\` via automatic Drive ID/URL detection; omit \`docx\` on Drive because \`.docx\` is blocked to prevent binary corruption.)*

Direct URL launches (\`?file=/abs/path\` with POSIX Bridge and \`?drive=<id>\` for Google Drive) and native OS PWA File Handling (**Open with → LiViA**) are also supported.

### 8.6 Security: 256-bit Token & Regenerate Token

- \`livia-bridge.py\` listens strictly on loopback (\`127.0.0.1\`) and requires **both** an authorized browser \`Origin\` and a secret **256-bit authentication token** (\`X-Livia-Token\`) shared exclusively between LiViA (in browser storage) and your local \`~/.local/bin/livia-bridge.py\`.
- This prevents any other website, browser tab, or unauthorized local process from reading or writing your files through the bridge.
- **When to use \`Regenerate token\`** (in **POSIX / ID**): Only if you suspect the old token was exposed (for example, you accidentally pasted your \`livia-bridge.py\` file or setup command publicly) or want to revoke an old bridge instance. After clicking **Regenerate token**, simply re-run **systemd auto-start** (or **Copy terminal command**) once so \`~/.local/bin/livia-bridge.py\` receives the new key. In normal daily use you never need to touch it.

### 8.7 Verification & Diagnostics (No sudo)

Always use \`--user\` and **never** \`sudo\` for the user bridge service:

\`\`\`bash
systemctl --user status livia-bridge
systemctl --user restart livia-bridge
journalctl --user -u livia-bridge -n 20
ls -lh ~/.local/bin/livia-*
which livia-open
\`\`\`

If started with Quick Start (\`nohup\`) instead of systemd:

\`\`\`bash
pgrep -af livia-bridge.py
\`\`\`

### 8.8 Offline Mode (PWA)

Once installed as a PWA, LiViA works completely offline (Vim editing, Markdown/LaTeX preview, PDF/DOCX/MD export, local files, and POSIX Bridge). Without internet, a discrete **Offline** badge appears in the top bar while cloud-only tools (Gemini AI, Google Drive/Docs, Import URL) pause cleanly and resume automatically when back online.

---

## 9. Localhost Server Setup & PWA Installation

Run LiViA privately on your own computer or LAN:

1. **Prerequisites**: Node.js 22+ and npm.
2. **Start Local Server**:
   \`\`\`bash
   npm install
   npm run dev
   \`\`\`
   Open \`http://localhost:3000\` (or \`http://127.0.0.1:3000\`).
3. **Install as PWA**:
   - **Desktop (Chrome, Chromium, Edge, Brave)**: Click the **Install** icon in the address bar (or Menu ⋮ → *Save and Share* → *Install LiViA*).
   - **Android (local Wi-Fi)**: Open your computer's LAN IP (e.g. \`http://192.168.1.50:3000\`) in Chrome → Menu ⋮ → *Add to Home screen / Install app*.

---

## 10. PWA & GitHub Pages Deployment

LiViA is built as a pure Progressive Web App (PWA) with zero native binaries required.

### Automatic GitHub Actions (Recommended)

1. Push the repository to GitHub (includes \`.github/workflows/deploy.yml\` configured with Node.js 22 and automatic subpath detection).
2. In GitHub go to **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
3. Push to \`main\` (or trigger the *Deploy to GitHub Pages* workflow manually).

### Manual Build for a GitHub Pages Subpath

For a subpath like \`https://user.github.io/livia-app/\`, always pass \`--base\` (never plain \`npm run build\`):

\`\`\`bash
npm install
npx vite build --base=/livia-app/
touch dist/.nojekyll
\`\`\`

Then publish the contents of \`dist/\` to your \`gh-pages\` branch.

---

## 11. Troubleshooting (Android Updates)

If an Android PWA installation does not receive updates because Chrome's Service Worker caches an older build:

1. Uninstall the LiViA app from your device.
2. Go to **Android Settings → Apps → Chrome → Storage and cache**.
3. Tap **Manage space → Clear all data** *(warning: signs you out of other Chrome sites; use only if normal updates fail)*.
4. Reinstall LiViA from the official URL: \`https://martdivenus.github.io/livia-app\`.

---

## 12. Overview, Author & License

- **Development Platform**: Google™ Ecosystem
- **Author**: Ing. Mario Fantini ([mariofantini.eu](https://mariofantini.eu))
- **Support**: \`support-livia-editor@googlegroups.com\`
- **License**: CC BY-NC 4.0 (Non-commercial with attribution)

*Intellectual Property Notice*: This software architecture, parsing logic, and source code are the proprietary work of the author. Expressions of interest for complete acquisition of commercial rights and ownership buyout are welcome, subject to prior economic agreement, while preserving historical and moral authorship.
`
};

export const HELP_COLORS_TEMPLATE_EN: FileData = {
  name: "help_colors.md",
  format: "md",
  content: `# Color Formatting Guide in LiViA, DOCX & Google Docs

In LiViA you can apply custom text colors inside Markdown (.md) files, formatted live preview, and Microsoft Word (.docx) or Google Docs exports.

Quick commands to open this guide:
- \`:he colour md\`
- \`:he color md\`
- \`:he colors md\`

---

## 1. Color Tag Syntax
Use color tags with hex codes (#HEX) or color names:

\`\`\`markdown
<color:#3B82F6>Primary Blue Text</color>
<color:#10B981>Emerald Green Text</color>
<color:#EF4444>Highlighted Red Text</color>
<color:#8B5CF6>Accent Purple Text</color>
<color:#F59E0B>Amber / Orange Text</color>
\`\`\`

---

## 2. Live Preview and Export Compatibility
- **Live Preview**: LiViA's rendering engine interprets \`<color:#HEX>\` tags and highlights them in real-time.
- **.docx / Google Docs Export**: When exporting to Word or copying formatted text for Google Docs (\`:gdoc\`), colors are faithfully preserved as native text styles.

---

## 3. Ready-to-use Examples
- <color:#3B82F6>Important Notice: Check configuration options.</color>
- <color:#10B981>Operation Status: Completed 100% successfully.</color>
- <color:#EF4444>Critical Error: Verify access credentials.</color>
`
};

export const HELP_FIGURES_TEMPLATE_EN: FileData = {
  name: "help_figures.md",
  format: "md",
  content: `# Images, Figures & Captions Guide in LiViA and DOCX

This guide shows how to insert standard images, structured figures, and numbered captions in Markdown (.md), formatted live preview, and exported documents (.docx / Google Docs).

Quick commands to open this guide:
- \`:he figure md\`
- \`:he figures md\`

---

## Image Insertion Methods
Using the toolbar buttons (next to zoom, available for .md and .docx files), you can insert tables and images with a single click. For images, you have 4 main options:

1. **From Google Drive**: Insert a shareable link directly.
2. **Local File (Quick/Temp Blob)**: Generates an ephemeral URL (\`blob:http...\`). It is perfect for **quick PDF exports**: the image loads instantly and gets "printed" permanently into the PDF. However, if you close the app or reload the page, the URL dies and the preview image will break.
3. **Local File (Embedded Base64)**: Converts the image into a very long text string appended to the bottom of the document and referenced in the text (e.g. \`![name][img-123]\`). Ideal if you need to save the .md file and reopen it later offline: the image is physically inside the file. Avoid very large files.
4. **Upload to Cloud (Firebase)**: NOT POSSIBLE IN LiViA. Being an offline-first editor, LiViA does not connect to external buckets to upload files.

---

## 1. Standard Markdown Images
Standard syntax: \`![Alt text](Image_URL)\`

Example:
![LiViA Icon](https://raw.githubusercontent.com/lucide-icons/lucide/main/icons/file-text.svg)

---

## 2. Structured Figures with Caption (HTML <figure>)
To group an image with a numbered caption, use HTML \`<figure>\` syntax:

\`\`\`html
<figure>
  <img src="https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=600" alt="Workstation" />
  <figcaption>Figure 1: Workstation for code and document editing in LiViA.</figcaption>
</figure>
\`\`\`

---

## 3. Word (.docx) and Google Docs Export
- Images and figures inserted in your .md or .docx files are rendered in the live preview.
- Exporting via the "DOCX / PDF" menu or with \`:gdoc\` preserves images in the document structure.
`
};

export const HELP_TABLES_TEMPLATE_EN: FileData = {
  name: "help_tables.md",
  format: "md",
  content: `# Formatted Tables Guide (GFM Table) in LiViA and DOCX

This guide demonstrates how to create and align grid tables in GitHub Flavored Markdown (GFM) syntax for .md documents, live preview, and Microsoft Word (.docx) / Google Docs exports.

Quick commands to open this guide:
- \`:he table md\`
- \`:he tables md\`

---

## 1. GFM Table Basic Syntax
Tables use pipes \`|\` to separate columns and dashes \`---\` to separate headers from data rows.

\`\`\`markdown
| Header A | Header B | Header C |
| :--- | :---: | ---: |
| Left Data | Center Data | Right Data |
\`\`\`

---

## 2. Column Alignment
- \`:---\` : Left-aligned (default)
- \`:---:\` : Center-aligned
- \`---:\` : Right-aligned

---

## 3. Complete Example Table
| Element / Feature | Command / Syntax | Description |
| :--- | :---: | ---: |
| Color Guide | \`:he color md\` | Open text color guide |
| Figures Guide | \`:he figure md\` | Open images & figures guide |
| Tables Guide | \`:he table md\` | Open this tables guide |
| Save Document | \`:w file.docx\` | Save or export workspace |

---

## 4. Word (.docx) & Google Docs Export
GFM grid tables are automatically converted into native formatted tables with borders and styled cells when exported to .docx or copied for Google Docs.
`
};

export const HELP_FIGURES_TABLES_TEMPLATE_EN: FileData = HELP_TABLES_TEMPLATE_EN;

export function getHelpTemplate(lang: 'it' | 'en'): FileData {
  return lang === 'en' ? HELP_TEMPLATE_EN : HELP_TEMPLATE;
}

export function getHelpColorsTemplate(lang: 'it' | 'en'): FileData {
  return lang === 'en' ? HELP_COLORS_TEMPLATE_EN : HELP_COLORS_TEMPLATE;
}

export function getHelpFiguresTemplate(lang: 'it' | 'en'): FileData {
  return lang === 'en' ? HELP_FIGURES_TEMPLATE_EN : HELP_FIGURES_TEMPLATE;
}

export function getHelpTablesTemplate(lang: 'it' | 'en'): FileData {
  return lang === 'en' ? HELP_TABLES_TEMPLATE_EN : HELP_TABLES_TEMPLATE;
}

export const HELP_TEMPLATE: FileData = {
  name: "help.md",
  format: "md",
  content: `# Manuale di LiViA

**LiViA** (*Light Vi Again*) è un editor di testo e codice iper-leggero e modale in stile Vim, progettato per sviluppatori, ingegneri e utenti avanzati che richiedono l'efficienza del terminale unita a funzionalità cloud moderne e integrazione nativa desktop Linux.

> Suggerimento: apri la scheda **Albero / Outline** nella barra laterale sinistra (oppure l'anteprima Markdown) per navigare istantaneamente tra tutti i capitoli di questo manuale.

## Caratteristiche Chiave

- **Core di Editing Modale**: Esperienza Vim autentica con modalità Normale, Inserimento, Comando, Ricerca e Visuale. Supporta movimenti (\`g\`, \`G\`, \`2g\`), eliminazioni (\`dd\`, \`dw\`, \`[n]dw\`), ricerca (\`/\`, \`n\`, \`N\`), annulla/ripeti (\`u\`, \`.\`) e sostituzione globale (\`:%s/vecchio/nuovo/g\`).
- **POSIX Bridge Linux & \`livia-open\`**: Lettura e salvataggio diretto su tutto il filesystem Linux (inclusi \`/mnt\` e \`/media\`), modifica privilegiata sicura con \`sudo\` in live-sync, avvio da terminale e integrazione file manager — anche 100% offline.
- **Integrazione Google Workspace™**: Sincronizzazione bidirezionale diretta con Google Drive™ e Google Docs™.
- **Assistente IA Google Gemini™**: Integrazione nativa Gemini AI™ per refactoring, riassunti, traduzioni e generazione inline direttamente nel buffer.
- **Supporto Multi-Formato e Sintassi**: Testo semplice, Markdown (\`.md\`), LaTeX (\`.tex\`), Word (\`.docx\`), XML, JSON, Python, Kotlin, JavaScript, TypeScript, C/C++, Rust, Go, SQL e Bash.
- **Suite di Esportazione Documenti**: Esportazione immediata in PDF, Word (\`.docx\`), Markdown o LaTeX.
- **Appunti Cross-Platform & Tipografia**: Integrazione nativa con GBoard Android e appunti Linux (X11/Wayland), con font **DejaVu Sans Mono** per distinguere nettamente caratteri ambigui (\`l\`, \`I\`, \`1\`).
- **Personalizzazione e Temi**: Configurabile via \`.lvarc\` con temi Chiaro di Sistema, Scuro e Scuro OLED.

## Privacy dei Dati & Scope OAuth

LiViA accede ai dati dell'utente esclusivamente per leggere e scrivere i file selezionati esplicitamente dall'utente tramite Google Drive™ e Google Docs™. Tutta l'elaborazione dei buffer locali resta sul dispositivo, garantendo prestazioni, sicurezza e privacy massime.

## In Memoria di Bram Moolenaar

In memoria di **Bram Moolenaar (1961 – 2023)**, l'altruista creatore di Vim. LiViA è un piccolo e umile omaggio alla sua filosofia ingegneristica e invita i suoi utenti a sostenere gli orfani in Uganda (tramite [ICCF Holland](https://iccf-holland.org)).

---

## 1. Modalità di Lavoro

| Modalità | Come Entrare | Scopo |
| :--- | :--- | :--- |
| **NORMAL** | \`<Esc>\` | Navigazione ed esecuzione comandi Vim |
| **INSERT** | \`i\`, \`a\`, \`o\`, \`O\` | Scrittura prima/dopo il cursore o su nuova riga |
| **COMMAND** | \`:\` (in Normal) | Comandi Ex (\`:w\`, \`:e\`, \`:set\`, \`:gem\`, \`:he\`) |
| **SEARCH** | \`/\` (in Normal) | Ricerca testo (\`n\` successivo, \`N\` precedente) |
| **VISUAL** | \`v\` / \`V\` | Selezione caratteri o righe intere |

---

## 2. Movimento del Cursore (Modalità Normale)

| Tasti | Azione |
| :--- | :--- |
| \`h\`, \`j\`, \`k\`, \`l\` o Frecce | Spostamento Sinistra, Giù, Su, Destra |
| \`0\` / \`$\` | Salta a inizio / fine riga |
| \`w\` / \`b\` | Avanza / Arretra di una parola |
| \`gg\` / \`G\` | Salta a inizio / fine documento |
| \`2g\` / \`5g\` | Salta alla riga specificata (es. riga 2 o 5) |

---

## 3. Modifica ed Eliminazione del Testo

| Comando | Azione |
| :--- | :--- |
| \`i\` / \`a\` / \`o\` / \`O\` | Entra in modalità inserimento |
| \`r<carattere>\` | Sostituisce il singolo carattere sotto il cursore |
| \`x\` | Elimina il carattere sotto il cursore |
| \`dd\` / \`Ndd\` | Elimina la riga corrente / \`N\` righe |
| \`dw\` / \`Ndw\` | Elimina la parola corrente / \`N\` parole |
| \`yy\` / \`Nyy\` | Copia (yank) la riga corrente / \`N\` righe |
| \`p\` / \`P\` | Incolla dopo / prima del cursore |
| \`gq\` | Formatta il paragrafo alla larghezza \`textwidth\` (es. 80 col) |
| \`u\` / \`.\` | Annulla ultima modifica / Ripeti ultima modifica |

---

## 4. Code Folding (Raggruppamento Sezioni)

| Comando | Azione |
| :--- | :--- |
| \`zc\` | Chiudi (Fold) il blocco o la sezione corrente |
| \`zo\` | Apri (Unfold) il blocco o la sezione corrente |
| \`za\` | Inverti lo stato di chiusura/apertura (Toggle) |
| \`zm\` | Comprimi tutte le sezioni del documento |
| \`zr\` | Espandi tutte le sezioni del documento |

---

## 5. Comandi Ex (Modalità :) & Google Gemini AI

### File & Workspace

- \`:w [nomefile]\` — Salva il file corrente su disco (via POSIX Bridge), workspace o Google Drive™
- \`:q\` / \`:q!\` / \`:wq\` — **Desktop**: chiude direttamente la finestra LiViA (\`livia-open\` / PWA; in una scheda browser normale svuota il buffer ricordando \`Ctrl+W\`/\`Alt+F4\`). **Mobile**: chiude solo la scheda attiva e torna al file aperto in precedenza (chiude LiViA solo sull'ultima scheda rimasta)
- \`:q all\` / \`:q all!\` / \`:qa\` / \`:qa!\` / \`:wqa\` — Chiude tutte le schede aperte ed esce da LiViA (\`:wqa\` salva prima tutte le schede modificate; \`:qa!\` / \`:q all!\` scarta eventuali modifiche non salvate)
- \`:bn\` (\`:bnext\`) / \`:bp\` (\`:bprev\`) — Scorre avanti/indietro tra i file aperti su **Mobile** (in alternativa usa il **pulsante contatore schede** nella barra in alto per il menu rapido)
- \`:e <nomefile>\` — Apri o crea un file (es. \`:e /mnt/appunti.md\`, \`:e main.py\`, \`:e .lvarc\`)
- \`:r <nomefile>\` — Inserisci il contenuto di un file alla posizione del cursore
- \`:tear <nomefile>\` — Estrai/strappa la selezione verso un altro file

### Google Gemini™ AI & Modelli IA

- \`:gem <istruzioni>\` — Elabora il documento o la selezione con Google Gemini™ AI (es. \`:gem riassumi in 3 punti\`, \`:gem ottimizza questo codice\`)
- \`:gem model helium\` — Modello veloce Free Tier (\`gemini-helium\`)
- \`:gem model neon\` — Modello avanzato testi e codice (\`gemini-4-neon\`)
- \`:gem model carbon\` — Modello flagship ragionamento profondo (\`gemini-4-carbon\`)
- \`:gem model <id>\` — Imposta qualsiasi ID modello Gemini personalizzato o futuro
- \`:gem models refresh\` — Aggiorna la lista modelli direttamente dall'API Google Gemini
- \`:gem which model\` — Mostra il modello Gemini™ attualmente in uso

### API Key Personale (Google AI Studio™)

- **Tracciamento Consumi**: Le metriche su [aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey) misurano solo chiamate API sviluppatore (LiViA, script, SDK). **Non** includono né intaccano la chat web Gemini™, NotebookLM™ o l'abbonamento consumer Google One™ AI Premium.
- **Chiave Personale (\`set key=chiave_mia\`) vs Crediti Consumer**: Attinge solo alla quota sviluppatore Gemini API™ (100% gratuita nel Free Tier o regolata da Google Cloud Billing™) e **non** consuma mai le quote della chat web o di NotebookLM™.
- **Modalità d'uso**: Gli utenti finali possono iniziare subito gratis o creare una chiave Free Tier dedicata in 1 clic (senza carta di credito); sviluppatori e creatori Live OS possono pre-configurarla in \`.lvarc\`, Impostazioni o URL (\`?key=...\`).
- **Guida Interattiva**: Digita \`:he gem\` o \`:he key\`, oppure apri le **Impostazioni** (ingranaggio in alto).

### Traduzioni, Citazioni & Formattazione

- \`:tr <lingua>\` — Traduci documento o selezione (es. \`:tr inglese\`, \`:tr italiano\`, \`:tr latino\`)
- \`:lat [tema]\` — Genera e inserisci una citazione latina con traduzione e commento (es. \`:lat tempo\`)
- \`:gdoc\` / \`:gdocs\` — Apri il modulo di integrazione ed esportazione Google Docs / Word

### Opzioni Editor (:set) & Scorciatoie Aiuto

| Comando | Effetto |
| :--- | :--- |
| \`:set tw=80\` | Imposta \`textwidth\` per il comando \`gq\` |
| \`:set syntax=on\\|off\` | Attiva o disattiva evidenziazione sintassi |
| \`:set folding=on\\|off\` | Attiva o disattiva Code Folding |
| \`:set number\` / \`:set nonu\` | Mostra o nascondi numeri di riga |
| \`:set wrap\` / \`:set nowrap\` | Attiva o disattiva testo a capo automatico |
| \`:set theme=dark\\|light\\|system\` | Imposta il tema visivo |
| \`:set lang=it\\|en\` | Imposta la lingua dell'interfaccia |
| \`:set fontsize=10-48\` | Imposta dimensione font (default: 16 desktop, 20 mobile) |
| \`:%s/vecchio/nuovo/g\` | Cerca e sostituisci in tutto il file |
| \`:he\` / \`:help\` | Apri questo manuale completo (\`help.md\`) |
| \`:he gem\` / \`:he key\` | Salta alla sezione Gemini AI & API Key |
| \`:he vim\` / \`:he cmd\` | Salta alla sezione Comandi Vim |
| \`:he drive\` | Salta alla sezione Google Drive™ & Workspace |
| \`:he posix\` / \`:he sudo\` / \`:he token\` | Salta alla guida Terminale (\`livia-open\`), POSIX Bridge, sudo e Token |
| \`:he color md\` / \`:he figure md\` / \`:he table md\` | Apri le guide specifiche per Markdown |

---

## 6. Configurazione Personalizzata (.lvarc)

Il file virtuale \`.lvarc\` viene caricato automaticamente all'avvio. Modificalo con \`:e .lvarc\` o cliccando **"Apri / Modifica .lvarc"** nella scheda File:

\`\`\`vim
set key=LA_TUA_API_KEY
set number
set wrap
set syntax=on
set textwidth=80
gem model gemini-helium
set folding=on
set fontsize=12
set theme=dark
set lang=it
\`\`\`

---

## 7. Integrazione Google Drive™ & Google Docs™

- Connettiti tramite Google OAuth per aprire e salvare file di testo (\`.txt\`, \`.md\`), codice e Word (\`.docx\`) direttamente su Google Drive™.
- Per superare la schermata *"App non verificata"*: clicca **Avanzate → Apri LiViA (non sicura)**.
- Fai clic destro su qualsiasi file supportato in Google Drive™ e scegli **Apri con → LiViA Editor**.

---

## 8. Terminale Linux (livia-open), File Manager & POSIX Bridge

Su desktop Linux, LiViA si integra direttamente con il filesystem locale, il terminale e il tuo file manager senza finestre di dialogo del browser — anche al 100% offline.

### 8.1 File Installati (FILE eseguibili, NON cartelle)

Dentro \`~/.local/bin/\` (già nel \`$PATH\` utente Linux), LiViA installa **due file eseguibili Python 3 autonomi**:

1. **\`~/.local/bin/livia-bridge.py\`**
   - Demone locale su loopback (\`http://127.0.0.1:41937\`) che abilita lettura/scrittura diretta su disco per \`:e\`, \`:r\`, \`:tear\` e \`:w\` (100% offline).
   - Di default (\`LIVIA_ALLOW_FULL_FS=1\`) consente l'accesso all'**intero filesystem Linux** (inclusi \`/mnt\`, \`/media\`, \`/opt\`) rispettando sempre i permessi reali del kernel Linux per l'utente e **bloccando sempre** \`~/.ssh\`, \`~/.gnupg\` e \`~/.config/livia-bridge\`.
   - Puoi comunque limitarlo a \`$HOME\` in qualsiasi momento da **POSIX / ID**.
2. **\`~/.local/bin/livia-open\`**
   - **FILE** eseguibile Python 3 del launcher (\`chmod 700\`, salvato *senza* estensione \`.py\` così puoi digitare \`livia-open a.txt\`).
   - **Attenzione**: \`~/.local/bin/livia-open\` è un **FILE**, non una cartella. Non creare una cartella chiamata \`~/.local/bin/livia-open/\`.
3. **\`~/.config/systemd/user/livia-bridge.service\`** *(solo con Auto-avvio systemd)*
   - Servizio utente systemd che avvia \`livia-bridge.py\` automaticamente a ogni login.

### 8.2 Come Installare (POSIX / ID)

Apri **POSIX / ID** nella barra in alto e scegli **un solo** metodo:

- **Metodo 1 — Consigliato (\`Auto-avvio systemd\`)**: Installa in un solo colpo \`~/.local/bin/livia-bridge.py\`, \`~/.local/bin/livia-open\` e il servizio utente systemd. Si può rieseguire in sicurezza anche a servizio già attivo (ferma il servizio in modo pulito, aggiorna script e unit, esegue \`daemon-reload\` e \`restart\`). Poi clicca **Verifica & Connetti**.
- **Metodo 2 — Avvio Rapido (\`Copia comando xterm\`)**: Installa entrambi i file e avvia il bridge in background (\`nohup\`) senza systemd. Al riavvio del PC \`livia-open\` riavvia il bridge automaticamente se spento.
- **Metodo 3 — Solo Launcher / Uso Manuale dai Sorgenti**:
  - Usa **"Copia installa livia-open"** in **POSIX / ID** solo per installare o aggiornare unicamente \`~/.local/bin/livia-open\`.
  - Oppure esegui direttamente dai sorgenti clonati:

\`\`\`bash
python3 scripts/livia-open.py 'file da aprire.md'
\`\`\`

Oppure installalo a mano come file eseguibile:

\`\`\`bash
mkdir -p ~/.local/bin
cp scripts/livia-open.py ~/.local/bin/livia-open
chmod 700 ~/.local/bin/livia-open
\`\`\`

### 8.3 Avvio da Terminale (File Locali, Google Drive & Foreground \`-f\`)

\`\`\`bash
# Staccato (default): apre sul profilo Chrome PWA principale e libera subito il terminale
livia-open 'file da aprire.md'
livia-open /mnt/disco/appunti.txt ../relazione.tex

# Google Drive da terminale (rileva automaticamente ID puro, gdrive:<id> o URL Drive/Docs)
livia-open 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms
livia-open -d 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms     # flag esplicito -d / --drive
livia-open -f -d 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms  # modalità foreground bloccante

# Foreground / bloccante (-f, --foreground, --wait): attende la chiusura di tutte le finestre
livia-open -f 'file da aprire.md'
livia-open --wait a.md b.md
EDITOR="livia-open -f" crontab -e
\`\`\`

- Apre file locali ovunque nel filesystem (es. \`/mnt\`, \`/media\`) purché il tuo utente Linux abbia i permessi di lettura/scrittura.
- Risolve automaticamente percorsi relativi (\`.\`, \`..\`, \`~\`), spazi, accenti e caratteri speciali (\`#\`, \`&\`, \`%\`, \`?\`).
- **Google Drive da CLI (\`-d\` / \`--drive\` o rilevamento automatico)**:
  - Accetta ID Drive puri (\`livia-open {id}\`), flag esplicito \`-d {id}\` / \`--drive {id}\`, \`gdrive:{id}\` e URL \`drive.google.com\` / \`docs.google.com\`. Se nella directory corrente esiste un file locale con lo stesso nome, il file locale ha sempre precedenza salvo usare \`-d\`.
  - Apre file di testo e codice (\`.md\`, \`.txt\`, \`.py\`, \`.tex\`, \`.json\`, \`.c\`, \`.html\`, ecc.) e converte **Google Docs** in Markdown, bloccando invece **\`.docx\` (binario Word), Fogli Google, Presentazioni, Cartelle, Moduli e Disegni** con un messaggio chiaro per evitare di rovinare documenti binari.
  - **Controllo Conflitti & Sola Lettura**: Prima di ogni \`:w\` / \`:wq\` / Salva su Google Drive, LiViA verifica i metadati remoti (\`modifiedTime\` / \`headRevisionId\`) e i permessi di scrittura (\`canEdit\`). Se il file è stato modificato altrove (es. da \`valed\` o da un altro PC), \`:w\` e \`:wq\` si fermano senza chiudere LiViA e aprono la finestra **Conflitto** (**Ricarica da Drive**, **Salva con nuovo nome**, **Sovrascrivi**). Usa \`:w!\` / \`:wq!\` per forzare la sovrascrittura oppure \`:e!\` per ricaricare da Drive. I file in sola lettura mostrano il badge **Drive · Sola lettura** in barra.
  - Riutilizza automaticamente la sessione Google Drive del profilo Chrome PWA (apertura a 0 clic), tenta il rinnovo silenzioso se il token è scaduto e, se necessario, mostra un banner 1-clic **Accedi e apri** per aprire subito il file.
- **Modalità foreground (\`-f\` / \`--foreground\` / \`--wait\`)**:
  - Avvia un profilo Chrome temporaneo isolato (\`/tmp/livia-fg-...\`) per ogni file così il terminale resta davvero in attesa anche con altre finestre Chrome già aperte, e collega in automatico il POSIX Bridge locale senza configurazioni manuali.
  - Attende la chiusura di **tutte** le finestre aperte (\`:q\`, \`:q!\`, \`:wq\`, \`Alt+F4\` o \`X\`), rimuove i profili temporanei ed esce con codice \`0\`.
  - Premendo **\`Ctrl+C\`** nel terminale, il prompt si libera subito (codice \`130\`) lasciando LiViA aperta; un processo leggero in background pulirà \`/tmp/livia-fg-*\` appena chiuderai Chrome.
  - *Nota offline*: l'avvio normale \`livia-open\` usa la cache PWA offline del profilo Chrome principale; \`-f\` usa un profilo temporaneo pulito (per origine \`https://\` remota serve rete, oppure \`LIVIA_ORIGIN=http://localhost:3000\` per uso offline locale).
- Variabili opzionali: \`LIVIA_ORIGIN\`, \`LIVIA_BRIDGE_PORT\` (default \`41937\`), \`LIVIA_BROWSER\`, \`LIVIA_SUDO_TIMEOUT\` (default \`14400\`s).
- Se la shell risponde \`livia-open: command not found\`, aggiungi \`export PATH="$HOME/.local/bin:$PATH"\` in \`~/.bashrc\` o \`~/.profile\`.

### 8.4 Modifica File Privilegiati (sudo livia-open & File Manager con sudo)

**Passaggio 1 (una sola volta su Debian/Ubuntu perché \`secure_path\` di \`sudo\` esclude \`~/.local/bin\`):**

\`\`\`bash
sudo ln -sf "$HOME/.local/bin/livia-open" /usr/local/bin/livia-open
\`\`\`

*(Disponibile anche con 1 clic in **POSIX / ID → Abilita sudo livia-open**.)*

**Passaggio 2 — Funziona automaticamente in entrambi i modi (staccato o bloccante \`-f\`):**

1. **Da terminale**:
   \`\`\`bash
   sudo livia-open '/etc/fstab'
   sudo livia-open -f '/etc/fstab'           # attende chiusura e flush finale root
   livia-open -f --sudo '/etc/fstab'
   \`\`\`
2. **Avviando il tuo file manager con \`sudo\`** (es. \`sudo mio-file-manager\`):
   - Apri normalmente il file protetto: \`livia-open\` eredita automaticamente i privilegi \`sudo\` del file manager!

**Modello di sicurezza (\`sudoedit\` con sincronizzazione live):**
- Chrome/Chromium e \`livia-bridge.py\` **non girano mai come \`root\`**: restano sempre sull'utente desktop normale col tuo profilo PWA di LiViA.
- Nella barra in alto compare il badge ambra **\`SUDO\`** con il percorso reale del file di sistema aperto.
- Ogni \`:w\` in LiViA viene sincronizzato subito sul file originale come \`root\` preservando proprietario, gruppo e permessi (anche su dischi \`/mnt\`); con \`-f\`, \`livia-open\` attende la sincronizzazione finale su disco prima di restituire il prompt.
- Chiudendo la finestra o cambiando file, la cartella temporanea in \`/tmp\` viene rimossa automaticamente.

### 8.5 Integrazione File Manager (Locale \`[apri]\` & Google Drive \`[x]\`)

Nei file manager locali che associano estensioni a comandi shell usando \`{}\` come segnaposto del file selezionato:

\`\`\`ini
[apri]
md   = livia-open {}
txt  = livia-open {}
tex  = livia-open {}
docx = livia-open {}
\`\`\`

Nei **file manager per Google Drive** (es. \`valed\` / ValeFS con \`:apri\` e tasto \`[x]\` — usa proprio \`{id}\`, perché con \`{}\` ValeFS passa l'URL):

\`\`\`ini
[apri-drive]
md txt tex py json c html = livia-open -d {id}
\`\`\`

*(Da terminale funziona anche \`livia-open {id}\` con rilevamento automatico; escludi \`docx\` su Drive perché i file \`.docx\` sono bloccati per evitare corruzione binaria.)*

Supporta anche apertura diretta via URL (\`?file=/percorso\` con POSIX Bridge e \`?drive=<id>\` per Google Drive) e associazione PWA nativa (**Apri con → LiViA**).

### 8.6 Sicurezza: Token 256-bit & Pulsante "Rigenera token"

- \`livia-bridge.py\` ascolta esclusivamente su loopback (\`127.0.0.1\`) e richiede **sia** l'\`Origin\` autorizzato del browser **sia** un **token segreto a 256-bit** (\`X-Livia-Token\`) condiviso solo tra LiViA (nel browser) e il tuo file locale \`~/.local/bin/livia-bridge.py\`.
- Questo impedisce a qualunque altro sito web, scheda del browser o processo locale non autorizzato di leggere o scrivere i tuoi file tramite il bridge.
- **A cosa serve \`Rigenera token\`** (in **POSIX / ID**): serve a **ruotare la chiave segreta** solo se sospetti che il vecchio token sia stato esposto (es. hai condiviso per errore il file \`livia-bridge.py\` o il comando copiato) oppure vuoi revocare una vecchia istanza del bridge. Dopo averlo cliccato basta rieseguire una volta **Auto-avvio systemd** (o **Copia comando xterm**) per aggiornare \`~/.local/bin/livia-bridge.py\` col nuovo token. Nell'uso normale non serve mai toccarlo.

### 8.7 Comandi di Verifica e Diagnostica (SENZA sudo)

Usa **sempre** \`--user\` e **mai** \`sudo\` per il servizio utente del bridge:

\`\`\`bash
systemctl --user status livia-bridge
systemctl --user restart livia-bridge
journalctl --user -u livia-bridge -n 20
ls -lh ~/.local/bin/livia-*
which livia-open
\`\`\`

Se avviato con Avvio Rapido (\`nohup\`) invece di systemd:

\`\`\`bash
pgrep -af livia-bridge.py
\`\`\`

### 8.8 Modalità Offline (PWA)

Installata come PWA, LiViA funziona completamente offline (editing Vim, anteprima Markdown/LaTeX, esportazione PDF/DOCX/MD, file locali e POSIX Bridge). Senza rete appare un discreto badge **Offline** in alto, mentre le sole funzioni cloud (Gemini AI, Google Drive/Docs, Import URL) vanno in pausa e si riattivano automaticamente al ritorno online.

---

## 9. Server Localhost & Installazione PWA

Per eseguire LiViA privatamente sul tuo PC o rete locale:

1. **Prerequisiti**: Node.js 22+ e npm.
2. **Avvio Server Locale**:
   \`\`\`bash
   npm install
   npm run dev
   \`\`\`
   Apri \`http://localhost:3000\` (oppure \`http://127.0.0.1:3000\`).
3. **Installazione come PWA**:
   - **Desktop (Chrome, Chromium, Edge, Brave)**: Clicca l'icona **Installa** nella barra degli indirizzi (o Menu ⋮ → *Salva e condividi* → *Installa LiViA*).
   - **Android (Wi-Fi locale)**: Apri l'IP LAN del PC (es. \`http://192.168.1.50:3000\`) in Chrome → Menu ⋮ → *Aggiungi a schermata Home / Installa app*.

---

## 10. Deployment PWA & GitHub Pages

LiViA è una Progressive Web App (PWA) pura: nessun binario nativo da distribuire.

### GitHub Actions Automatico (Consigliato)

1. Carica il repository su GitHub (include già \`.github/workflows/deploy.yml\` con Node.js 22 e rilevamento automatico del percorso base).
2. Su GitHub vai in **Settings → Pages → Build and deployment** e imposta **Source** su **GitHub Actions**.
3. Fai push su \`main\` (o avvia manualmente il workflow *Deploy to GitHub Pages*).

### Build Manuale per Sottocartella GitHub Pages

Per una sottocartella come \`https://utente.github.io/livia-app/\`, passa sempre \`--base\` (mai \`npm run build\` semplice):

\`\`\`bash
npm install
npx vite build --base=/livia-app/
touch dist/.nojekyll
\`\`\`

Poi pubblica il contenuto di \`dist/\` sul ramo \`gh-pages\`.

---

## 11. Risoluzione Problemi (Aggiornamenti Android)

Se la PWA su Android non riceve gli ultimi aggiornamenti per via della cache del Service Worker:

1. Disinstalla l'app LiViA dal dispositivo.
2. Vai in **Impostazioni Android → App → Chrome → Spazio di archiviazione e cache**.
3. Tocca **Gestisci spazio → Elimina tutti i dati** *(attenzione: disconnette gli altri siti su Chrome; usare solo se l'app rifiuta di aggiornarsi)*.
4. Reinstalla LiViA dall'URL ufficiale: \`https://martdivenus.github.io/livia-app\`.

---

## 12. Presentazione, Autore & Licenza

- **Piattaforma di sviluppo**: Ecosistema Google™
- **Autore**: Ing. Mario Fantini ([mariofantini.eu](https://mariofantini.eu))
- **Supporto**: \`support-livia-editor@googlegroups.com\`
- **Licenza**: CC BY-NC 4.0 (Non commerciale con attribuzione)

*Avviso sulla Proprietà Intellettuale*: Questa architettura software, logica di parsing e codice sorgente sono opera proprietaria dell'autore. Manifestazioni di interesse per l'acquisizione completa dei diritti commerciali e il buyout di proprietà sono ben accette, previo accordo economico, pur preservando la paternità storica e morale.
`
};

export const HELP_COLORS_TEMPLATE: FileData = {
  name: "help_colors.md",
  format: "md",
  content: `# Guida Formattazione Colori in LiViA e DOCX / Google Docs

In LiViA puoi applicare colori personalizzati al testo all'interno di file Markdown (.md), anteprima formattata ed esportazione Microsoft Word (.docx) o Google Docs.

Comandi rapidi per aprire questa guida:
- \`:he colour md\`
- \`:he color md\`
- \`:he colors md\`

---

## 1. Sintassi Tag Colore
Usa la sintassi dei tag colore con codice esadecimale (#HEX) oppure nome colore:

\`\`\`markdown
<color:#3B82F6>Testo in Blu Primario</color>
<color:#10B981>Testo in Verde Smeraldo</color>
<color:#EF4444>Testo in Rosso Evidenziato</color>
<color:#8B5CF6>Testo in Viola Accento</color>
<color:#F59E0B>Testo in Ambra / Arancione</color>
\`\`\`

---

## 2. Risultato Live e Compatibilità Esportazione
- **Anteprima Live**: Il motore di rendering di LiViA interpreta i tag \`<color:#HEX>\` evidenziandoli istantaneamente nel colore scelto.
- **Esportazione .docx / Google Docs**: Durante l'esportazione in Word o il copia-incolla formattato per Google Docs (\`:gdoc\`), i colori vengono preservati fedelmente come stili di testo nativi.

---

## 3. Esempi Pratici Pronti all'Uso
- <color:#3B82F6>Avviso Importante: Controllare la configurazione.</color>
- <color:#10B981>Stato Operazione: Successo completato al 100%.</color>
- <color:#EF4444>Errore Critico: Verifica le credenziali di accesso.</color>
`
};

export const HELP_FIGURES_TEMPLATE: FileData = {
  name: "help_figures.md",
  format: "md",
  content: `# Guida Immagini, Figure e Didascalie (Caption) in LiViA e DOCX

Questa guida illustra come inserire immagini standard, figure strutturate e didascalie (caption) in Markdown (.md), nell'anteprima formattata e nei documenti esportati (.docx / Google Docs).

Comandi rapidi per aprire questa guida:
- \`:he figure md\`
- \`:he figures md\`

---

## Metodi di Inserimento Immagini
Grazie ai pulsanti nella barra degli strumenti (accanto allo zoom, disponibili per file .md e .docx), puoi inserire tabelle e immagini con un clic. Per le immagini hai 4 opzioni principali:

1. **Da Google Drive**: IN LiViA QUESTO METODO NON E' SUPPORTATO IN AUTOMATICO. I file in memoria RAM virtuale (VFS) non possono estrarre binari da Drive senza permessi CORS specifici. Devi usare un URL pubblico puro, usare Base64, oppure inserire il blob temporaneo.
2. **File Locale (Rapido/Temporaneo Blob)**: Genera un URL effimero (\`blob:http...\`). È perfetto per le **esportazioni PDF rapide**: l'immagine viene caricata istantaneamente e "stampata" nel PDF per sempre. Tuttavia, se chiudi l'app o ricarichi la pagina, l'URL muore e l'immagine nell'anteprima risulterà rotta.
3. **File Locale (Incorporato Base64)**: Trasforma l'immagine in una lunghissima stringa di testo incollata in fondo al documento e referenziata nel testo (es. \`![nome][img-123]\`). Ideale se devi salvare il file .md e riaprirlo in futuro offline: l'immagine sarà fisicamente dentro il file. Evita file troppo pesanti.
4. **Carica su Cloud (Firebase)**: NON POSSIBILE IN LiViA. Essendo un editor offline-first, LiViA non si collega a bucket esterni per caricare file.

---


**Perché non posso caricare direttamente immagini da Google Drive o Firebase nel VFS locale di LiViA?**
LiViA funziona principalmente in un ambiente "offline-first" con un file system virtuale (VFS) in RAM basato su testo.
- I file Markdown (.md) supportati dall'editor sono file puramente testuali. Non possono contenere binari.
- Il browser applica rigorose policy di sicurezza (CORS) che impediscono all'editor di accedere ai pixel di immagini residenti su server cloud esterni se non specificamente autorizzati.
- Le immagini generate tramite Blob URL sono sicure ma temporanee.
- Pertanto, per inserire immagini persistenti, devi usare Base64 (che codifica l'immagine in puro testo) o usare URL pubblici assoluti.

## 1. Immagini Semplici in Markdown
Sintassi standard: \`![Testo alternativo](URL_immagine)\`

Esempio:
![Logo LiViA](https://raw.githubusercontent.com/lucide-icons/lucide/main/icons/file-text.svg)

---

## 2. Figure Strutturate con Didascalia (HTML <figure>)
Per raggruppare un'immagine con la relativa didascalia numerata (caption), utilizza la sintassi HTML \`<figure>\`:

\`\`\`html
<figure>
  <img src="https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=600" alt="Stazione di Lavoro" />
  <figcaption>Figura 1: Stazione di lavoro per lo sviluppo di codice e documenti in LiViA.</figcaption>
</figure>
\`\`\`

---

## 3. Esportazione in Word (.docx) e Google Docs
- Le immagini e le figure inserite nei tuoi file .md o .docx vengono renderizzate nell'anteprima formattata.
- Esportando il file tramite il menu "DOCX / PDF" o con il comando \`:gdoc\`, le immagini vengono mantenute nella struttura finale del documento.
`
};

export const HELP_TABLES_TEMPLATE: FileData = {
  name: "help_tables.md",
  format: "md",
  content: `# Guida Tabelle Formattate (GFM Table) in LiViA e DOCX

Questa guida illustra come creare e allineare tabelle a griglia in sintassi GitHub Flavored Markdown (GFM) per documenti .md, anteprima formattata ed esportazione Microsoft Word (.docx) / Google Docs.

Comandi rapidi per aprire questa guida:
- \`:he table md\`
- \`:he tables md\`

---

## 1. Sintassi Base Tabella GFM
Le tabelle usano la barra verticale \`|\` per separare le colonne e i trattini \`---\` per separare l'intestazione dai dati.

\`\`\`markdown
| Intestazione A | Intestazione B | Intestazione C |
| :--- | :---: | ---: |
| Dati Sinistra | Dati Centro | Dati Destra |
\`\`\`

---

## 2. Allineamento delle Colonne
- \`:---\` : Allineato a Sinistra (predefinito)
- \`:---:\` : Allineato al Centro
- \`---:\` : Allineato a Destra

---

## 3. Esempio Tabella Completa
| Elemento / Funzione | Comando / Sintassi | Descrizione |
| :--- | :---: | ---: |
| Guida Colori | \`:he color md\` | Apri guida colori testo |
| Guida Figure | \`:he figure md\` | Apri guida immagini e didascalie |
| Guida Tabelle | \`:he table md\` | Apri questa guida tabelle |
| Salva Documento | \`:w file.docx\` | Salva o esporta il workspace |

---

## 4. Esportazione in Word (.docx) e Google Docs
Le tabelle formattate in sintassi GFM vengono convertite automaticamente in tabelle griglia formattate con bordi e celle distinte quando esportate in formato .docx o copiate per Google Docs.
`
};

export const HELP_FIGURES_TABLES_TEMPLATE: FileData = HELP_TABLES_TEMPLATE;

export const TEMPLATES: Record<string, FileData> = {
  txt: {
    name: "esempio.txt",
    format: "txt",
    content: `Benvenuto in LiViA (Light Vi Again)!
Un editor in stile Vim super leggero.

Questo è un semplice file di testo. Qui sotto puoi verificare la magnifica
distinzione dei caratteri nel font "DejaVu Sans Mono":

  - Lettera l (elle minuscola): l
  - Lettera I (i maiuscola): I
  - Numero 1 (uno): 1

Prova a leggerli uno di fianco all'altro per notare la differenza:
  l I 1  |  lI1  |  1Il

Usa i tasti h, j, k, l per muoverti in modalità Normal.
Premi 'i' per entrare in modalità INSERT. Premi 'Esc' per tornare qui.
Inserisci comandi con ':' come :w (salva), :r (leggi file), o ZZ (salva ed esci).`
  },
  md: {
    name: "guida_livia.md",
    format: "md",
    content: `# 🪶 LiViA (Light Vi Again): Editor Vim Leggero

LiViA (omaggio al bellissimo nome italiano di origine romana Livia) è l'editor ideale per scrivere codice e appunti.

## ⌨️ Comandi Principali (Normal Mode)

- **i** : Entra in *Insert Mode* per digitare testo.
- **Esc** : Torna in *Normal Mode*.
- **h, j, k, l** : Navigazione a sinistra, in basso, in alto, a destra.
- **g** / **G** : Vai all'inizio / alla fine (es. **2g** va alla riga 2).
- **dd** : Elimina la riga corrente.
- **dw** : Elimina la parola corrente.
- **x** : Cancella il carattere sotto il cursore.
- **u** : Annulla l'ultima modifica (Undo).
- **.** : Ripristina la modifica annullata (Redo).
- **/** : Avvia la ricerca (es. **/livi**). Premi **n** per il successivo, **N** per il precedente.
- **:** : Comando di sistema (es. **:%s/vecchio/nuovo/g** per sostituire globalmente).

## 🖋️ Test Tipografico
Grazie al font **DejaVu Sans Mono**, puoi distinguere chiaramente:
- Elle minuscola: \`l\`
- I maiuscola: \`I\`
- Numero uno: \`1\`

\`\`\`
Esempio di codice: lI1 (l, I, 1)
\`\`\`
`
  },
  py: {
    name: "script.py",
    format: "py",
    content: `# -*- coding: utf-8 -*-
# LiViA Editor - Python Code Demonstration

def test_distinction():
    """
    Verifica la leggibilità dei caratteri critici:
    l (elle minuscola), I (i maiuscola), 1 (numero uno)
    """
    l = "lower_l"
    I = "upper_i"
    val_1 = 1
    
    # Notare come sono chiaramente diversi!
    items = [l, I, val_1]
    for idx, item in enumerate(items, start=1):
        print(f"[{idx}] Valore: {item}")

if __name__ == "__main__":
    print("Inizio test tipografico LiViA:")
    test_distinction()
`
  },
  kt: {
    name: "App.kt",
    format: "kt",
    content: `package com.livia.editor

/**
 * LiViA Editor - Kotlin Sample for Android
 */
class LiviaApp {
    private val appName: String = "LiViA"
    private val version: Double = 1.0

    fun displayInfo() {
        // Test di distinzione caratteri: l, I, 1
        val list = listOf('l', 'I', '1')
        println("Benvenuto in $appName v$version")
        list.forEachIndexed { index, char ->
            println("Carattere \${index + 1}: $char")
        }
    }
}

fun main() {
    val app = LiviaApp()
    app.displayInfo()
}
`
  },
  js: {
    name: "editor.js",
    format: "js",
    content: `/**
 * LiViA - Vim-style Minimalist Editor
 * Core javascript logic for character analysis.
 */

function analyzeCharacters() {
  const l = 'l'; // elle minuscola
  const I = 'I'; // i maiuscola
  const one = '1'; // numero uno

  console.log("Analisi caratteri LiViA:");
  console.log(\`l === I ? \${l === I}\`);
  console.log(\`I === 1 ? \${I === one}\`);
  
  return {
    curvedL: l,
    serifI: I,
    flagOne: one
  };
}

analyzeCharacters();
`
  },
  json: {
    name: "config.json",
    format: "json",
    content: `{
  "nomeApp": "LiViA",
  "versione": "1.0.0",
  "descrizione": "Editor leggero in stile Vim per Android, Linux e Web",
  "font": "DejaVu Sans Mono",
  "funzionalita": {
    "modalita": ["normal", "insert", "command", "search", "visual"],
    "esportazionePdf": true,
    "sincronizzazioneAppunti": true,
    "supportoAi": "Google Gemini"
  },
  "testTipografia": {
    "elleMinuscola": "l",
    "iMaiuscola": "I",
    "numeroUno": "1",
    "confronto": "lI1"
  }
}
`
  },
  xml: {
    name: "AndroidManifest.xml",
    format: "xml",
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/apk/res/android"
    package="com.livia.editor">

    <!-- LiViA Editor configuration for Android screen -->
    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="LiViA"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:theme="@style/Theme.LiViA">
        
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>

</manifest>
`
  },
  ts: {
    name: "main.ts",
    format: "ts",
    content: `/**
 * LiViA Editor - TypeScript (TS) Code Demonstration
 */

interface LiviaConfig {
  theme: 'light' | 'dark';
  fontSize: number;
  wordWrap: boolean;
}

class LiviaEditor {
  private config: LiviaConfig;
  public static readonly VERSION: string = "1.0.0";

  constructor(options: Partial<LiviaConfig> = {}) {
    this.config = {
      theme: 'dark',
      fontSize: 12,
      wordWrap: true,
      ...options
    };
  }

  public getTheme(): string {
    return this.config.theme;
  }

  public checkTypography(l: string, I: string, one: string): boolean {
    // Check characters: l (ell), I (eye), 1 (one)
    console.log("TS Typo Check:", l, I, one);
    return l !== I && I !== one;
  }

  public runMainLoop(): void {
    const list = [1, 2, 3];
    for (const item of list) {
      if (item > 1) {
        console.log("Loop iteration:", item);
      }
    }
  }
}

const editor = new LiviaEditor();
editor.runMainLoop();
`
  },
  bash: {
    name: "setup.sh",
    format: "bash",
    content: `#!/bin/bash
# LiViA Editor - Shell/Bash Script Example

APP_NAME="LiViA"
VERSION="1.0"
INSTALL_DIR="/usr/local/bin"

echo "Configurazione di $APP_NAME v$VERSION per Debian/Linux..."

function check_dependencies() {
  local dep_count=0
  for cmd in node npm git; do
    if command -v "$cmd" &> /dev/null; then
      echo "[OK] Dipendenza trovata: $cmd"
      dep_count=$((dep_count + 1))
    else
      echo "[ERRORE] Dipendenza mancante: $cmd"
    fi
  done
  return $dep_count
}

if check_dependencies; then
  echo "Tutte le dipendenze verificate con successo."
else
  echo "Attenzione: alcune dipendenze mancano."
fi

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run)
      echo "Esecuzione di prova attiva."
      shift
      ;;
    *)
      echo "Parametro sconosciuto: $1"
      exit 1
      ;;
  esac
done
`
  },
  tex: {
    name: "documento.tex",
    format: "tex",
    content: `\\documentclass[12pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath}

\\title{LiViA Editor - LaTeX Document}
\\author{Ing. Mario Fantini}
\\date{\\today}

\\begin{document}

\\maketitle

\\section{Introduzione}
Benvenuto in \\textbf{LiViA Editor}! Questo è un documento LaTeX dimostrativo.

\\section{Equazioni Matematiche}
Di seguito una semplice equazione inserita in un ambiente \\texttt{equation}:
\\begin{equation}
    E = mc^2
\\end{equation}

E un'equazione più complessa con frazioni e integrali:
\\begin{equation}
    \\int_{0}^{\\infty} e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}
\\end{equation}

\\section{Elenchi Puntati}
Ecco un elenco dimostrativo:
\\begin{itemize}
    \\item Primo elemento: l (elle minuscola)
    \\item Secondo elemento: I (i maiuscola)
    \\item Terzo elemento: 1 (numero uno)
\\end{itemize}

\\end{document}
`
  },
  docx: {
    name: "relazione.docx",
    format: "docx",
    content: `# Intestazione Titolo Principale (DOCX)
## Sotto-intestazione Livello 2
### Sezione Dettagli Livello 3

Questo è un documento Microsoft Word (DOCX) modificabile con formattazione rapida in LiViA.

Elenco puntato con rientri:
- [Azzurro] Primo punto elenco principale
  - [Verde] Sotto-punto rientrato di livello 2
    - [Viola] Sotto-punto ulteriormente rientrato di livello 3
- [Rosso] Secondo punto elenco principale

Testo colorato e stili:
- <color:#3B82F6>Testo in Blu Primario</color>
- <color:#10B981>Testo in Verde Smeraldo</color>
- <color:#EF4444>Testo in Rosso Evidenziato</color>
- **Testo in Grassetto** e *Testo in Corsivo*
`
  },
  java: {
    name: "Main.java",
    format: "java",
    content: `package com.livia.editor;

/**
 * LiViA Editor - Java Demonstration
 */
public class Main {
    public static void main(String[] args) {
        // Test di distinzione caratteri: l (elle minuscola), I (i maiuscola), 1 (numero uno)
        char lowerL = 'l';
        char upperI = 'I';
        int numberOne = 1;

        System.out.println("Benvenuto in LiViA Java Editor!");
        System.out.printf("Test caratteri: %c %c %d%n", lowerL, upperI, numberOne);

        int[] numeri = {10, 20, 30, 40};
        for (int n : numeri) {
            if (n > 15) {
                System.out.println("Valore maggiore di 15: " + n);
            }
        }
    }
}
`
  },
  c: {
    name: "main.c",
    format: "c",
    content: `#include <stdio.h>
#include <stdlib.h>

/*
 * LiViA Editor - C Language Demonstration
 */
int main(void) {
    // Test distinzione caratteri: l, I, 1
    char l = 'l';
    char I = 'I';
    int num1 = 1;

    printf("Benvenuto in LiViA Editor per C!\n");
    printf("Caratteri: %c %c %d (lI1)\n", l, I, num1);

    for (int i = 0; i < 5; i++) {
        if (i % 2 == 0) {
            printf("Indice pari: %d\n", i);
        }
    }

    return 0;
}
`
  },
  cpp: {
    name: "main.cpp",
    format: "cpp",
    content: `#include <iostream>
#include <vector>
#include <string>

// LiViA Editor - C++ Language Demonstration
class LiviaEngine {
private:
    std::string appName;
    double version;

public:
    LiviaEngine(std::string name, double v) : appName(name), version(v) {}

    void run() {
        std::cout << "Avvio " << appName << " v" << version << " (C++ Engine)\n";
        
        // Test caratteri: l, I, 1
        std::vector<std::string> test = {"l", "I", "1"};
        for (const auto& item : test) {
            std::cout << "Elemento: " << item << "\n";
        }
    }
};

int main() {
    LiviaEngine app("LiViA", 1.0);
    app.run();
    return 0;
}
`
  },
  ly: {
    name: "spartito.ly",
    format: "ly",
    content: `\\version "2.24.0"

\\header {
  title = "Inno alla Gioia (Ode to Joy)"
  composer = "Ludwig van Beethoven"
  arranger = "Trascrizione per LiViA Editor"
}

\\paper {
  #(set-paper-size "a4")
}

global = {
  \\key c \\major
  \\time 4/4
  \\tempo "Allegro assai" 4 = 120
}

melody = \\relative c' {
  \\global
  % Frase 1: Note principali
  e4 e f g | g f e d | c c d e | e4. d8 d2 |
  
  % Frase 2
  e4 e f g | g f e d | c c d e | d4. c8 c2 |
  
  \\bar "|."
}

harmonies = \\chordmode {
  c1 c c g
  c c c2 g c1
}

\\score {
  <<
    \\new ChordNames \\harmonies
    \\new Staff { \\melody }
  >>
  \\layout { }
  \\midi { }
}
`
  },
  html: {
    name: "index.html",
    format: "html",
    content: `<!DOCTYPE html>
<html lang="it">
<head>
    <meta charset="UTF-8">
    <title>LiViA Web Document</title>
    <style>
        body { font-family: monospace; background: #0d0f12; color: #e0e0e0; padding: 20px; }
        h1 { color: #8ab4f8; }
        .highlight { color: #10b981; font-weight: bold; }
    </style>
</head>
<body>
    <h1>Benvenuto in LiViA Editor</h1>
    <p>Distinzione caratteri: <span class="highlight">l I 1</span></p>
    <button onclick="console.log('LiViA HTML')">Invia</button>
</body>
</html>
`
  },
  css: {
    name: "styles.css",
    format: "css",
    content: `/* LiViA Editor - Custom CSS Stylesheet */
:root {
  --primary-color: #3b82f6;
  --bg-dark: #0d0f12;
  --text-light: #e0e0e0;
}

body {
  font-family: 'DejaVu Sans Mono', monospace;
  background-color: var(--bg-dark);
  color: var(--text-light);
  margin: 0;
  padding: 16px;
}

.editor-container {
  border: 1px solid #2d2d2d;
  border-radius: 8px;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.3);
}
`
  },
  sql: {
    name: "schema.sql",
    format: "sql",
    content: `-- LiViA Editor - SQL Database Schema Example

CREATE TABLE IF NOT EXISTS utenti (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    email VARCHAR(100) NOT NULL,
    data_creazione TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO utenti (username, email) 
VALUES ('mario', 'mario@example.com'),
       ('livia', 'livia@example.com');

SELECT id, username, email 
FROM utenti 
WHERE id >= 1 
ORDER BY data_creazione DESC;
`
  },
  rs: {
    name: "main.rs",
    format: "rs",
    content: `// LiViA Editor - Rust Language Demonstration

fn main() {
    let app_name = "LiViA";
    let version = 1.0;

    println!("Benvenuto in {} v{} (Rust)", app_name, version);

    // Test distinzione caratteri: l, I, 1
    let chars = vec!['l', 'I', '1'];
    for (i, c) in chars.iter().enumerate() {
        println!("[{}] Carattere: {}", i + 1, c);
    }
}
`
  },
  go: {
    name: "main.go",
    format: "go",
    content: `package main

import "fmt"

// LiViA Editor - Go Language Example
func main() {
	appName := "LiViA"
	fmt.Printf("Benvenuto in %s (Go Engine)\n", appName)

	// Test distinzione caratteri: l, I, 1
	letters := []rune{'l', 'I', '1'}
	for idx, char := range letters {
		fmt.Printf("[%d] Rune: %c\n", idx+1, char)
	}
}
`
  },
  help_colors: {
    name: "help_colors.md",
    format: "md",
    content: `# Guida Formattazione Colori in LiViA e DOCX / Google Docs

In LiViA puoi applicare colori personalizzati al testo all'interno di file Markdown (.md), anteprima formattata ed esportazione Microsoft Word (.docx) o Google Docs.

Comandi rapidi per aprire questa guida:
- \`:he colour md\`
- \`:he color md\`
- \`:he colors md\`

---

## 1. Sintassi Tag Colore
Usa la sintassi dei tag colore con codice esadecimale (#HEX) oppure nome colore:

\`\`\`markdown
<color:#3B82F6>Testo in Blu Primario</color>
<color:#10B981>Testo in Verde Smeraldo</color>
<color:#EF4444>Testo in Rosso Evidenziato</color>
<color:#8B5CF6>Testo in Viola Accento</color>
<color:#F59E0B>Testo in Ambra / Arancione</color>
\`\`\`

---

## 2. Risultato Live e Compatibilità Esportazione
- **Anteprima Live**: Il motore di rendering di LiViA interpreta i tag \`<color:#HEX>\` evidenziandoli istantaneamente nel colore scelto.
- **Esportazione .docx / Google Docs**: Durante l'esportazione in Word o il copia-incolla formattato per Google Docs (\`:gdoc\`), i colori vengono preservati fedelmente come stili di testo nativi.

---

## 3. Esempi Pratici Pronti all'Uso
- <color:#3B82F6>Avviso Importante: Controllare la configurazione.</color>
- <color:#10B981>Stato Operazione: Successo completato al 100%.</color>
- <color:#EF4444>Errore Critico: Verifica le credenziali di accesso.</color>
`
  },
  help_figures: {
    name: "help_figures.md",
    format: "md",
    content: `# Guida Immagini, Figure e Didascalie (Caption) in LiViA e DOCX

Questa guida illustra come inserire immagini standard, figure strutturate e didascalie (caption) in Markdown (.md), nell'anteprima formattata e nei documenti esportati (.docx / Google Docs).

Comandi rapidi per aprire questa guida:
- \`:he figure md\`
- \`:he figures md\`

---

## Metodi di Inserimento Immagini
Grazie ai pulsanti nella barra degli strumenti (accanto allo zoom, disponibili per file .md e .docx), puoi inserire tabelle e immagini con un clic. Per le immagini hai 4 opzioni principali:

1. **Da Google Drive**: IN LiViA QUESTO METODO NON E' SUPPORTATO IN AUTOMATICO. I file in memoria RAM virtuale (VFS) non possono estrarre binari da Drive senza permessi CORS specifici. Devi usare un URL pubblico puro, usare Base64, oppure inserire il blob temporaneo.
2. **File Locale (Rapido/Temporaneo Blob)**: Genera un URL effimero (\`blob:http...\`). È perfetto per le **esportazioni PDF rapide**: l'immagine viene caricata istantaneamente e "stampata" nel PDF per sempre. Tuttavia, se chiudi l'app o ricarichi la pagina, l'URL muore e l'immagine nell'anteprima risulterà rotta.
3. **File Locale (Incorporato Base64)**: Trasforma l'immagine in una lunghissima stringa di testo incollata in fondo al documento e referenziata nel testo (es. \`![nome][img-123]\`). Ideale se devi salvare il file .md e riaprirlo in futuro offline: l'immagine sarà fisicamente dentro il file. Evita file troppo pesanti.
4. **Carica su Cloud (Firebase)**: NON POSSIBILE IN LiViA. Essendo un editor offline-first, LiViA non si collega a bucket esterni per caricare file.

---


**Perché non posso caricare direttamente immagini da Google Drive o Firebase nel VFS locale di LiViA?**
LiViA funziona principalmente in un ambiente "offline-first" con un file system virtuale (VFS) in RAM basato su testo.
- I file Markdown (.md) supportati dall'editor sono file puramente testuali. Non possono contenere binari.
- Il browser applica rigorose policy di sicurezza (CORS) che impediscono all'editor di accedere ai pixel di immagini residenti su server cloud esterni se non specificamente autorizzati.
- Le immagini generate tramite Blob URL sono sicure ma temporanee.
- Pertanto, per inserire immagini persistenti, devi usare Base64 (che codifica l'immagine in puro testo) o usare URL pubblici assoluti.

## 1. Immagini Semplici in Markdown
Sintassi standard: \`![Testo alternativo](URL_immagine)\`

Esempio:
![Logo LiViA](https://raw.githubusercontent.com/lucide-icons/lucide/main/icons/file-text.svg)

---

## 2. Figure Strutturate con Didascalia (HTML <figure>)
Per raggruppare un'immagine con la relativa didascalia numerata (caption), utilizza la sintassi HTML \`<figure>\`:

\`\`\`html
<figure>
  <img src="https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=600" alt="Stazione di Lavoro" />
  <figcaption>Figura 1: Stazione di lavoro per lo sviluppo di codice e documenti in LiViA.</figcaption>
</figure>
\`\`\`

---

## 3. Esportazione in Word (.docx) e Google Docs
- Le immagini e le figure inserite nei tuoi file .md o .docx vengono renderizzate nell'anteprima formattata.
- Esportando il file tramite il menu "DOCX / PDF" o con il comando \`:gdoc\`, le immagini vengono mantenute nella struttura finale del documento.
`
  },
  help_tables: {
    name: "help_tables.md",
    format: "md",
    content: `# Guida Tabelle Formattate (GFM Table) in LiViA e DOCX

Questa guida illustra come creare e allineare tabelle a griglia in sintassi GitHub Flavored Markdown (GFM) per documenti .md, anteprima formattata ed esportazione Microsoft Word (.docx) / Google Docs.

Comandi rapidi per aprire questa guida:
- \`:he table md\`
- \`:he tables md\`

---

## 1. Sintassi Base Tabella GFM
Le tabelle usano la barra verticale \`|\` per separare le colonne e i trattini \`---\` per separare l'intestazione dai dati.

\`\`\`markdown
| Intestazione A | Intestazione B | Intestazione C |
| :--- | :---: | ---: |
| Dati Sinistra | Dati Centro | Dati Destra |
\`\`\`

---

## 2. Allineamento delle Colonne
- \`:---\` : Allineato a Sinistra (predefinito)
- \`:---:\` : Allineato al Centro
- \`---:\` : Allineato a Destra

---

## 3. Esempio Tabella Completa
| Elemento / Funzione | Comando / Sintassi | Descrizione |
| :--- | :---: | ---: |
| Guida Colori | \`:he color md\` | Apri guida colori testo |
| Guida Figure | \`:he figure md\` | Apri guida immagini e didascalie |
| Guida Tabelle | \`:he table md\` | Apri questa guida tabelle |
| Salva Documento | \`:w file.docx\` | Salva o esporta il workspace |

---

## 4. Esportazione in Word (.docx) e Google Docs
Le tabelle formattate in sintassi GFM vengono convertite automaticamente in tabelle griglia formattate con bordi e celle distinte quando esportate in formato .docx o copiate per Google Docs.
`
  },
  help: HELP_TEMPLATE
};

export const TEMPLATES_EN: Record<string, FileData> = {
  txt: {
    name: "example.txt",
    format: "txt",
    content: `Welcome to LiViA (Light Vi Again)!
A super lightweight Vim-style editor.

This is a simple text file. Below you can verify the clear character distinction in the "DejaVu Sans Mono" font:

  - Letter l (lowercase L): l
  - Letter I (uppercase I): I
  - Number 1 (one): 1

Try reading them side-by-side to notice the difference:
  l I 1  |  lI1  |  1Il

Use keys h, j, k, l to navigate in Normal mode.
Press 'i' to enter INSERT mode. Press 'Esc' to return here.
Enter commands with ':' such as :w (save), :r (read file), or ZZ (save and quit).`
  },
  md: {
    name: "livia_guide.md",
    format: "md",
    content: `# 🪶 LiViA (Light Vi Again): Lightweight Vim Editor

LiViA (tribute to the Roman name Livia) is the ideal editor for writing code and notes.

## ⌨️ Main Commands (Normal Mode)

- **i** : Enter *Insert Mode* to type text.
- **Esc** : Return to *Normal Mode*.
- **h, j, k, l** : Move left, down, up, right.
- **g** / **G** : Jump to top / bottom (e.g. **2g** goes to line 2).
- **dd** : Delete current line.
- **dw** : Delete current word.
- **x** : Delete character under cursor.
- **u** : Undo last edit.
- **.** : Redo undone edit.
- **/** : Search text (e.g. **/livi**). Press **n** for next, **N** for previous.
- **:** : Command mode (e.g. **:%s/old/new/g** to replace globally).

## 🖋️ Typography Test
Thanks to **DejaVu Sans Mono**, you can clearly distinguish:
- Lowercase L: \`l\`
- Uppercase I: \`I\`
- Number one: \`1\`

\`\`\`
Code example: lI1 (l, I, 1)
\`\`\`
`
  },
  py: {
    name: "script.py",
    format: "py",
    content: `# -*- coding: utf-8 -*-
# LiViA Editor - Python Code Demonstration

def test_distinction():
    """
    Verify readability of critical characters:
    l (lowercase L), I (uppercase I), 1 (number one)
    """
    l = "lower_l"
    I = "upper_i"
    val_1 = 1
    
    # Notice how clearly distinct they are!
    items = [l, I, val_1]
    for idx, item in enumerate(items, start=1):
        print(f"[{idx}] Value: {item}")

if __name__ == "__main__":
    print("Starting LiViA typography test:")
    test_distinction()
`
  },
  kt: {
    name: "App.kt",
    format: "kt",
    content: `package com.livia.editor

/**
 * LiViA Editor - Kotlin Sample for Android
 */
class LiviaApp {
    private val appName: String = "LiViA"
    private val version: Double = 1.0

    fun displayInfo() {
        // Character distinction test: l, I, 1
        val list = listOf('l', 'I', '1')
        println("Welcome to $appName v$version")
        list.forEachIndexed { index, char ->
            println("Character \${index + 1}: $char")
        }
    }
}

fun main() {
    val app = LiviaApp()
    app.displayInfo()
}
`
  },
  js: {
    name: "editor.js",
    format: "js",
    content: `/**
 * LiViA - Vim-style Minimalist Editor
 * Core javascript logic for character analysis.
 */

function analyzeCharacters() {
  const l = 'l'; // lowercase L
  const I = 'I'; // uppercase I
  const one = '1'; // number one

  console.log("LiViA character analysis:");
  console.log(\`l === I ? \${l === I}\`);
  console.log(\`I === 1 ? \${I === one}\`);
  
  return {
    curvedL: l,
    serifI: I,
    flagOne: one
  };
}

analyzeCharacters();
`
  },
  json: {
    name: "config.json",
    format: "json",
    content: `{
  "appName": "LiViA",
  "version": "1.0.0",
  "description": "Lightweight Vim-style editor for Android, Linux, and Web",
  "font": "DejaVu Sans Mono",
  "features": {
    "modes": ["normal", "insert", "command", "search", "visual"],
    "pdfExport": true,
    "clipboardSync": true,
    "aiSupport": "Google Gemini"
  },
  "typographyCheck": {
    "lowercaseL": "l",
    "uppercaseI": "I",
    "numberOne": "1",
    "comparison": "lI1"
  }
}
`
  },
  xml: {
    name: "AndroidManifest.xml",
    format: "xml",
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.livia.editor">

    <!-- LiViA Editor configuration for Android screen -->
    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="LiViA"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:theme="@style/Theme.LiViA">
        
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>

</manifest>
`
  },
  ts: {
    name: "main.ts",
    format: "ts",
    content: `/**
 * LiViA Editor - TypeScript (TS) Code Demonstration
 */

interface LiviaConfig {
  theme: 'light' | 'dark';
  fontSize: number;
  wordWrap: boolean;
}

class LiviaEditor {
  private config: LiviaConfig;
  public static readonly VERSION: string = "1.0.0";

  constructor(options: Partial<LiviaConfig> = {}) {
    this.config = {
      theme: 'dark',
      fontSize: 12,
      wordWrap: true,
      ...options
    };
  }

  public getTheme(): string {
    return this.config.theme;
  }

  public checkTypography(l: string, I: string, one: string): boolean {
    // Check characters: l (ell), I (eye), 1 (one)
    console.log("TS Typo Check:", l, I, one);
    return l !== I && I !== one;
  }

  public runMainLoop(): void {
    const list = [1, 2, 3];
    for (const item of list) {
      if (item > 1) {
        console.log("Loop iteration:", item);
      }
    }
  }
}

const editor = new LiviaEditor();
editor.runMainLoop();
`
  },
  bash: {
    name: "setup.sh",
    format: "bash",
    content: `#!/bin/bash
# LiViA Editor - Shell/Bash Script Example

APP_NAME="LiViA"
VERSION="1.0"
INSTALL_DIR="/usr/local/bin"

echo "Configuring $APP_NAME v$VERSION for Debian/Linux..."

function check_dependencies() {
  local dep_count=0
  for cmd in node npm git; do
    if command -v "$cmd" &> /dev/null; then
      echo "[OK] Dependency found: $cmd"
      dep_count=$((dep_count + 1))
    else
      echo "[ERROR] Missing dependency: $cmd"
    fi
  done
  return $dep_count
}

if check_dependencies; then
  echo "All dependencies verified successfully."
else
  echo "Warning: some dependencies are missing."
fi

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run)
      echo "Dry run execution active."
      shift
      ;;
    *)
      echo "Unknown parameter: $1"
      exit 1
      ;;
  esac
done
`
  },
  tex: {
    name: "document.tex",
    format: "tex",
    content: `\\documentclass[12pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage[table,dvipsnames,svgnames]{xcolor}
\\usepackage{colortbl}
\\usepackage{booktabs}
\\providecolor{black}{rgb}{0,0,0}
\\colorlet{black!30}{black!30}

\\title{LiViA Editor - LaTeX Document}
\\author{Ing. Mario Fantini}
\\date{\\today}

\\begin{document}

\\maketitle

\\section{Introduction}
Welcome to \\textbf{LiViA Editor}! This is a demonstration LaTeX document with full color, table, and math support.

\\section{Mathematical Equations}
Below is a simple equation in an \\texttt{equation} environment:
\\begin{equation}
    E = mc^2
\\end{equation}

And a more complex equation with fractions and integrals:
\\begin{equation}
    \\int_{0}^{\\infty} e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}
\\end{equation}

\\section{Bullet Lists}
Here is a sample list:
\\begin{itemize}
    \\item First item: l (lowercase L)
    \\item Second item: I (uppercase I)
    \\item Third item: 1 (number one)
\\end{itemize}

\\end{document}
`
  },
  docx: {
    name: "report.docx",
    format: "docx",
    content: `# Main Heading Title (DOCX)
## Level 2 Sub-heading
### Level 3 Detail Section

This is an editable Microsoft Word (DOCX) document with rapid formatting in LiViA.

Bulleted list with indents:
- [Blue] First main bullet point
  - [Green] Indented sub-bullet level 2
    - [Purple] Further indented sub-bullet level 3
- [Red] Second main bullet point

Color text and styles:
- <color:#3B82F6>Primary Blue Text</color>
- <color:#10B981>Emerald Green Text</color>
- <color:#EF4444>Highlighted Red Text</color>
- **Bold Text** and *Italic Text*
`
  },
  java: {
    name: "Main.java",
    format: "java",
    content: `package com.livia.editor;

/**
 * LiViA Editor - Java Demonstration
 */
public class Main {
    public static void main(String[] args) {
        // Character distinction test: l (lowercase L), I (uppercase I), 1 (number one)
        char lowerL = 'l';
        char upperI = 'I';
        int numberOne = 1;

        System.out.println("Welcome to LiViA Java Editor!");
        System.out.printf("Character test: %c %c %d%n", lowerL, upperI, numberOne);

        int[] numbers = {10, 20, 30, 40};
        for (int n : numbers) {
            if (n > 15) {
                System.out.println("Value greater than 15: " + n);
            }
        }
    }
}
`
  },
  c: {
    name: "main.c",
    format: "c",
    content: `#include <stdio.h>
#include <stdlib.h>

/*
 * LiViA Editor - C Language Demonstration
 */
int main(void) {
    // Character distinction test: l, I, 1
    char l = 'l';
    char I = 'I';
    int num1 = 1;

    printf("Welcome to LiViA Editor for C!\n");
    printf("Characters: %c %c %d (lI1)\n", l, I, num1);

    for (int i = 0; i < 5; i++) {
        if (i % 2 == 0) {
            printf("Even index: %d\n", i);
        }
    }

    return 0;
}
`
  },
  cpp: {
    name: "main.cpp",
    format: "cpp",
    content: `#include <iostream>
#include <vector>
#include <string>

// LiViA Editor - C++ Language Demonstration
class LiviaEngine {
private:
    std::string appName;
    double version;

public:
    LiviaEngine(std::string name, double v) : appName(name), version(v) {}

    void run() {
        std::cout << "Launching " << appName << " v" << version << " (C++ Engine)\n";
        
        // Character test: l, I, 1
        std::vector<std::string> test = {"l", "I", "1"};
        for (const auto& item : test) {
            std::cout << "Item: " << item << "\n";
        }
    }
};

int main() {
    LiviaEngine app("LiViA", 1.0);
    app.run();
    return 0;
}
`
  },
  ly: {
    name: "score.ly",
    format: "ly",
    content: `\\version "2.24.0"

\\header {
  title = "Ode to Joy (An die Freude)"
  composer = "Ludwig van Beethoven"
  arranger = "Arranged for LiViA Editor"
}

\\paper {
  #(set-paper-size "a4")
}

global = {
  \\key c \\major
  \\time 4/4
  \\tempo "Allegro assai" 4 = 120
}

melody = \\relative c' {
  \\global
  % Phrase 1: Main notes
  e4 e f g | g f e d | c c d e | e4. d8 d2 |
  
  % Phrase 2
  e4 e f g | g f e d | c c d e | d4. c8 c2 |
  
  \\bar "|."
}

harmonies = \\chordmode {
  c1 c c g
  c c c2 g c1
}

\\score {
  <<
    \\new ChordNames \\harmonies
    \\new Staff { \\melody }
  >>
  \\layout { }
  \\midi { }
}
`
  },
  html: {
    name: "index.html",
    format: "html",
    content: `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>LiViA Web Document</title>
    <style>
        body { font-family: monospace; background: #0d0f12; color: #e0e0e0; padding: 20px; }
        h1 { color: #8ab4f8; }
        .highlight { color: #10b981; font-weight: bold; }
    </style>
</head>
<body>
    <h1>Welcome to LiViA Editor</h1>
    <p>Character distinction: <span class="highlight">l I 1</span></p>
    <button onclick="console.log('LiViA HTML')">Submit</button>
</body>
</html>
`
  },
  css: {
    name: "styles.css",
    format: "css",
    content: `/* LiViA Editor - Custom CSS Stylesheet */
:root {
  --primary-color: #3b82f6;
  --bg-dark: #0d0f12;
  --text-light: #e0e0e0;
}

body {
  font-family: 'DejaVu Sans Mono', monospace;
  background-color: var(--bg-dark);
  color: var(--text-light);
  margin: 0;
  padding: 16px;
}

.editor-container {
  border: 1px solid #2d2d2d;
  border-radius: 8px;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.3);
}
`
  },
  sql: {
    name: "schema.sql",
    format: "sql",
    content: `-- LiViA Editor - SQL Database Schema Example

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    email VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO users (username, email) 
VALUES ('mario', 'mario@example.com'),
       ('livia', 'livia@example.com');

SELECT id, username, email 
FROM users 
WHERE id >= 1 
ORDER BY created_at DESC;
`
  },
  rs: {
    name: "main.rs",
    format: "rs",
    content: `// LiViA Editor - Rust Language Demonstration

fn main() {
    let app_name = "LiViA";
    let version = 1.0;

    println!("Welcome to {} v{} (Rust)", app_name, version);

    // Character distinction test: l, I, 1
    let chars = vec!['l', 'I', '1'];
    for (i, c) in chars.iter().enumerate() {
        println!("[{}] Character: {}", i + 1, c);
    }
}
`
  },
  go: {
    name: "main.go",
    format: "go",
    content: `package main

import "fmt"

// LiViA Editor - Go Language Example
func main() {
	appName := "LiViA"
	fmt.Printf("Welcome to %s (Go Engine)\n", appName)

	// Character distinction test: l, I, 1
	letters := []rune{'l', 'I', '1'}
	for idx, char := range letters {
		fmt.Printf("[%d] Rune: %c\n", idx+1, char)
	}
}
`
  },
  help_colors: HELP_COLORS_TEMPLATE_EN,
  help_figures: HELP_FIGURES_TEMPLATE_EN,
  help_tables: HELP_TABLES_TEMPLATE_EN,
  help: HELP_TEMPLATE_EN
};

export function getTemplates(lang: 'it' | 'en'): Record<string, FileData> {
  return lang === 'en' ? TEMPLATES_EN : TEMPLATES;
}

export function getLvarcTemplate(lang: 'it' | 'en', isMobile?: boolean): FileData {
  const isMob = isMobile ?? (typeof window !== 'undefined' ? (
    /Mobi|Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '') || 
    window.innerWidth < 768
  ) : false);
  const defaultSize = isMob ? 20 : 16;

  if (lang === 'en') {
    return {
      name: ".lvarc",
      format: "txt",
      content: `# LiViA (Light Vi Again) Configuration File
# You can edit these lines to customize your editor!

# Show line numbers (set number / set nonumber)
set number

# Enable word wrapping (set wrap / set nowrap)
set wrap

# Live syntax highlighting (set syntax=on / set syntax=off)
set syntax=on

# Line width for 'gq' reformatting (set textwidth=80 or set tw=80)
set textwidth=80

# Google AI Gemini Model (gem model gemini-helium / gemini-4-neon / gemini-4-carbon / any custom ID)
gem model gemini-helium

# Code Folding for grouping sections (set folding=on / set folding=off)
set folding=on

# Editor font size (e.g. 12, 14, 16, 18, 20, 24, 30, 32, 36, 48)
set fontsize=${defaultSize}

# Preferred theme (set theme=dark / set theme=light / set theme=system)
set theme=dark

# Interface language (set lang=it / set lang=en)
set lang=en
`
    };
  }
  return {
    name: ".lvarc",
    format: "txt",
    content: `# File di Configurazione LiViA (Light Vi Again)
# Puoi modificare queste righe per personalizzare l'editor!

# Mostra i numeri di riga (set number / set nonumber)
set number

# Abilita il wrapping del testo a capo (set wrap / set nowrap)
set wrap

# Evidenziazione sintassi live (set syntax=on / set syntax=off)
set syntax=on

# Larghezza riga per riformattazione 'gq' (set textwidth=80 o set tw=80)
set textwidth=80

# Modello Google AI Gemini (gem model gemini-helium / gemini-4-neon / gemini-4-carbon / qualsiasi ID)
gem model gemini-helium

# Code Folding per raggruppare sezioni (set folding=on / set folding=off)
set folding=on

# Dimensione del font dell'editor (es: 12, 14, 16, 18, 20, 24, 30, 32, 36, 48)
set fontsize=${defaultSize}

# Tema preferito (set theme=dark / set theme=light / set theme=system)
set theme=dark

# Lingua dell'interfaccia (set lang=it / set lang=en)
set lang=it
`
  };
}


export const HELP_AI_TEMPLATE: FileData = {
  name: "help_ai.md",
  format: "md",
  content: `# Guida Gemini AI, Modelli (Helium / Neon / Carbon & Aggiornamento Dinamico) e Profili in LiViA

LiViA integra i modelli Google Gemini di ultima generazione e permette di aggiornarli dinamicamente senza toccare il codice.

## 1. Modelli Google Gemini Supportati & Aggiornamento Dinamico
Puoi cambiare modello in qualsiasi momento dal selettore nella barra in alto, dalla finestra Assistente IA, dal pulsante nella barra di stato in basso, dalle Impostazioni o tramite comando Vim:
- **⚡ Gemini Helium / Elio (\`gemini-helium\`)**: Predefinito veloce, reattivo e ottimizzato per il Free Tier (\`:gem model helium\` o \`:gem model elio\`).
- **🧠 Gemini 4 Neon (\`gemini-4-neon\`)**: Testi complessi, codice e analisi STEM avanzata (\`:gem model neon\`).
- **🔥 Gemini 4 Carbon (\`gemini-4-carbon\`)**: Modello ammiraglia per ragionamento profondo, architettura e debugging complesso (\`:gem model carbon\`).
- **🔄 Aggiornamento Automatico da API**: Clicca su **Aggiorna da API** nelle Impostazioni (o l'icona di aggiornamento accanto al menu Modello) oppure esegui \`:gem models refresh\` per scoprire automaticamente i nuovi modelli pubblicati da Google Gemini.
- **✨ ID Modello Personalizzato**: Inserisci qualsiasi futuro ID (es. \`gemini-5-flash\`) in Impostazioni, in \`.lvarc\` (\`set model=<id>\`) o via \`:gem model <id>\`.

## 2. Comandi Rapidi Vim (AI)
In modalità comando (premi Esc), puoi usare:
- \`:ai <prompt>\` o \`:gem <prompt>\` -> Analizza o elabora il documento usando il prompt (es. \`:ai riassumi il testo\`).
- \`:gem model <id>\` -> Cambia il modello AI attivo (es. \`helium\`, \`elio\`, \`neon\`, \`carbon\`, oppure qualsiasi ID \`gemini-*\`).
- \`:gem models refresh\` -> Aggiorna la lista modelli direttamente dall'API Google Gemini.
- \`:gem which model\` -> Mostra il modello attualmente attivo.
- \`:tr <lingua>\` -> Traduce l'intero documento o la selezione (es. \`:tr en\`, \`:tr it\`).
- \`:lat <tema>\` -> Genera una citazione latina con traduzione o testo segnaposto (es. \`:lat standard\`, \`:lat tempo\`).

Se selezioni del testo (Visual mode), questi comandi agiranno **solo sulla selezione**.

💡 **Suggerimento:** Poiché l'IA sostituisce o elabora il testo nell'editor, per chiudere o scartare la schermata di responso di Gemini tornando al testo originale ti basterà premere il tasto **\`u\`** (undo/annulla) in modalità normale.

## 3. Gemini Gems (System Prompts)
Puoi configurare profili AI (System Prompts) nelle Impostazioni.
I profili AI fungono da "Direttive Superiori" per il modello Gemini.
Quando selezioni un profilo dal menu a tendina sopra l'editor, l'istruzione di sistema viene iniettata automaticamente in tutte le chiamate AI successive, alterando in modo persistente il comportamento, il tono e le restrizioni del modello.
`
};

export const HELP_AI_TEMPLATE_EN: FileData = {
  name: "help_ai.md",
  format: "md",
  content: `# Guide to Gemini AI, Models (Helium / Neon / Carbon & Dynamic Sync) & Profiles in LiViA

LiViA deeply integrates latest-generation Google Gemini models and lets you update or add new models dynamically without touching code.

## 1. Supported Google Gemini Models & Dynamic Updates
You can switch models anytime from the top bar selector, the AI Assistant modal, the bottom status bar toggle, Settings, or via Vim command:
- **⚡ Gemini Helium / Elio (\`gemini-helium\`)**: Fast default optimized for the Free Tier (\`:gem model helium\`).
- **🧠 Gemini 4 Neon (\`gemini-4-neon\`)**: Complex text, coding, and advanced STEM analysis (\`:gem model neon\`).
- **🔥 Gemini 4 Carbon (\`gemini-4-carbon\`)**: Flagship model for deep reasoning, architecture, and complex debugging (\`:gem model carbon\`).
- **🔄 Live API Sync**: Click **Refresh from API** in Settings (or the refresh icon next to the model dropdown) or run \`:gem models refresh\` to automatically discover newly released Google Gemini models.
- **✨ Custom Model ID**: Enter any future Gemini model ID directly in Settings, \`.lvarc\` (\`set model=<id>\`), or via \`:gem model <id>\`.

## 2. Quick Vim Commands (AI)
In command mode (press Esc), you can use:
- \`:ai <prompt>\` or \`:gem <prompt>\` -> Analyzes or processes the document using the prompt (e.g. \`:ai summarize this text\`).
- \`:gem model <id>\` -> Switches the active AI model (e.g. \`helium\`, \`neon\`, \`carbon\`, or any \`gemini-*\` ID).
- \`:gem models refresh\` -> Refreshes available models live from the Google Gemini API.
- \`:gem which model\` -> Displays the currently active model.
- \`:tr <language>\` -> Translates the entire document or selection (e.g. \`:tr en\`, \`:tr it\`).
- \`:lat <theme>\` -> Generates a Latin quote with translation or placeholder text (e.g. \`:lat standard\`, \`:lat time\`).

If you select text (Visual mode), these commands will act **only on the selection**.

💡 **Tip:** Since the AI replaces or processes text in the editor, to close or discard the Gemini response and revert to your original text, simply press **\`u\`** (undo) in normal mode.

## 3. Gemini Gems (System Prompts)
You can configure AI Profiles (System Prompts) in the Settings.
AI profiles act as "Higher Directives" for the Gemini model.
When you select a profile from the dropdown above the editor, the system instruction is automatically injected into all subsequent AI calls, persistently altering the model's behavior, tone, and restrictions.
`
};

export function getHelpAiTemplate(lang: 'it' | 'en'): FileData {
  return lang === 'en' ? HELP_AI_TEMPLATE_EN : HELP_AI_TEMPLATE;
}
