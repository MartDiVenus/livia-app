import mammoth from 'mammoth';
import { convertGoogleDocsHtmlToMarkdown, sanitizeText } from './googleDocsHelper';
import { createDocxBlob } from './docxExport';
import { FileFormat } from '../types';

export interface LocalBridgeConfig {
  enabled: boolean;
  port: number;
  token: string;
}

export interface LocalBridgePingResult {
  ok: boolean;
  homeDir?: string;
  version?: string;
  error?: string;
}

export type LocalBridgeReadResult =
  | {
      ok: true;
      exists: boolean;
      resolvedPath: string;
      filename: string;
      content: string;
      format: FileFormat;
      isDirectory?: boolean;
      entries?: string[];
    }
  | {
      ok: false;
      reason: 'disabled' | 'unreachable' | 'auth_failed' | 'forbidden' | 'error';
      message: string;
    };

export const DEFAULT_BRIDGE_PORT = 41937;
const BRIDGE_CONFIG_KEY = 'livia_local_posix_bridge_v1';

function generateRandomHexToken(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < bytes; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getLocalBridgeConfig(): LocalBridgeConfig {
  try {
    const raw = localStorage.getItem(BRIDGE_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const port = Number(parsed?.port);
      const validPort = Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_BRIDGE_PORT;
      const token =
        typeof parsed?.token === 'string' && parsed.token.trim().length >= 16
          ? parsed.token.trim()
          : generateRandomHexToken(32);
      const enabled = Boolean(parsed?.enabled);
      if (token !== parsed?.token || validPort !== parsed?.port) {
        const repaired: LocalBridgeConfig = { enabled, port: validPort, token };
        localStorage.setItem(BRIDGE_CONFIG_KEY, JSON.stringify(repaired));
        return repaired;
      }
      return { enabled, port: validPort, token };
    }
  } catch {
    // ignore storage errors
  }

  const fresh: LocalBridgeConfig = {
    enabled: false,
    port: DEFAULT_BRIDGE_PORT,
    token: generateRandomHexToken(32),
  };
  try {
    localStorage.setItem(BRIDGE_CONFIG_KEY, JSON.stringify(fresh));
  } catch {
    // ignore
  }
  return fresh;
}

export function saveLocalBridgeConfig(patch: Partial<LocalBridgeConfig>): LocalBridgeConfig {
  const current = getLocalBridgeConfig();
  const nextPort =
    patch.port !== undefined && Number.isInteger(Number(patch.port)) && Number(patch.port) >= 1024 && Number(patch.port) <= 65535
      ? Number(patch.port)
      : current.port;
  const next: LocalBridgeConfig = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
    port: nextPort,
    token: patch.token && patch.token.trim().length >= 16 ? patch.token.trim() : current.token,
  };
  try {
    localStorage.setItem(BRIDGE_CONFIG_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function regenerateLocalBridgeToken(): LocalBridgeConfig {
  return saveLocalBridgeConfig({ token: generateRandomHexToken(32) });
}

export function isLocalBridgeEnabled(): boolean {
  return getLocalBridgeConfig().enabled;
}

function getBridgeBaseUrl(port: number): string {
  return `http://127.0.0.1:${port}`;
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function detectFormatFromFilename(filename: string): FileFormat {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const formatMap: Record<string, FileFormat> = {
    txt: 'txt',
    md: 'md',
    markdown: 'md',
    docx: 'docx',
    json: 'json',
    xml: 'xml',
    svg: 'svg',
    py: 'py',
    kt: 'kt',
    js: 'js',
    jsx: 'js',
    ts: 'ts',
    tsx: 'ts',
    sh: 'bash',
    bash: 'bash',
    zsh: 'bash',
    bashrc: 'bash',
    zshrc: 'bash',
    profile: 'bash',
    tex: 'tex',
    java: 'java',
    c: 'c',
    h: 'c',
    cpp: 'cpp',
    hpp: 'cpp',
    cc: 'cpp',
    ly: 'ly',
    lilypond: 'ly',
    html: 'html',
    htm: 'html',
    css: 'css',
    sql: 'sql',
    rs: 'rs',
    go: 'go',
  };
  return formatMap[ext] || 'txt';
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function pingLocalBridge(
  timeoutMs = 1200,
  overrideConfig?: Partial<LocalBridgeConfig>
): Promise<LocalBridgePingResult> {
  const cfg = { ...getLocalBridgeConfig(), ...overrideConfig };
  try {
    const resp = await fetchWithTimeout(
      `${getBridgeBaseUrl(cfg.port)}/ping`,
      {
        method: 'GET',
        mode: 'cors',
        headers: {
          'X-Livia-Token': cfg.token,
        },
      },
      timeoutMs
    );

    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        error: 'Token o origine non autorizzati dal bridge locale. Riesegui il comando di avvio aggiornato.',
      };
    }

    if (!resp.ok) {
      return { ok: false, error: `Risposta HTTP ${resp.status} dal bridge locale.` };
    }

    const data = await resp.json();
    return {
      ok: Boolean(data?.ok),
      homeDir: typeof data?.homeDir === 'string' ? data.homeDir : undefined,
      version: typeof data?.version === 'string' ? data.version : undefined,
    };
  } catch (err: any) {
    return {
      ok: false,
      error:
        err?.name === 'AbortError'
          ? `Timeout connessione a 127.0.0.1:${cfg.port}.`
          : `Bridge locale non raggiungibile su 127.0.0.1:${cfg.port}.`,
    };
  }
}

export async function readFileViaLocalBridge(
  rawPath: string,
  timeoutMs = 3000
): Promise<LocalBridgeReadResult> {
  const cfg = getLocalBridgeConfig();
  if (!cfg.enabled) {
    return { ok: false, reason: 'disabled', message: 'Bridge locale non attivo.' };
  }

  try {
    const resp = await fetchWithTimeout(
      `${getBridgeBaseUrl(cfg.port)}/read`,
      {
        method: 'POST',
        mode: 'cors',
        headers: {
          'Content-Type': 'application/json',
          'X-Livia-Token': cfg.token,
        },
        body: JSON.stringify({ path: rawPath }),
      },
      timeoutMs
    );

    if (resp.status === 401) {
      return {
        ok: false,
        reason: 'auth_failed',
        message: 'Token del bridge locale non valido. Aggiorna o riavvia livia-bridge.py.',
      };
    }

    if (resp.status === 403) {
      const errData = await resp.json().catch(() => ({}));
      return {
        ok: false,
        reason: 'forbidden',
        message: errData?.error || 'Percorso non consentito dal bridge locale (fuori da $HOME o cartella protetta).',
      };
    }

    if (resp.status === 404) {
      const data = await resp.json().catch(() => ({}));
      const resolvedPath = typeof data?.resolvedPath === 'string' ? data.resolvedPath : rawPath;
      const filename =
        typeof data?.filename === 'string' && data.filename
          ? data.filename
          : resolvedPath.split('/').filter(Boolean).pop() || 'untitled.txt';
      return {
        ok: true,
        exists: false,
        resolvedPath,
        filename,
        content: '',
        format: detectFormatFromFilename(filename),
      };
    }

    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data) {
      return {
        ok: false,
        reason: 'error',
        message: data?.error || `Errore lettura bridge locale (HTTP ${resp.status}).`,
      };
    }

    if (data.isDirectory) {
      return {
        ok: true,
        exists: true,
        isDirectory: true,
        entries: Array.isArray(data.entries) ? data.entries : [],
        resolvedPath: data.resolvedPath || rawPath,
        filename: data.filename || rawPath,
        content: '',
        format: 'txt',
      };
    }

    const resolvedPath = typeof data.resolvedPath === 'string' ? data.resolvedPath : rawPath;
    const filename =
      typeof data.filename === 'string' && data.filename
        ? data.filename
        : resolvedPath.split('/').filter(Boolean).pop() || 'file.txt';

    if (data.encoding === 'base64' && typeof data.contentBase64 === 'string') {
      if (filename.toLowerCase().endsWith('.docx')) {
        const arrayBuffer = base64ToArrayBuffer(data.contentBase64);
        const result = await mammoth.convertToHtml({ arrayBuffer });
        const markdown = convertGoogleDocsHtmlToMarkdown(result.value);
        return {
          ok: true,
          exists: true,
          resolvedPath,
          filename,
          content: sanitizeText(markdown),
          format: 'docx',
        };
      }
      const decoder = new TextDecoder('utf-8', { fatal: false });
      const text = decoder.decode(base64ToArrayBuffer(data.contentBase64));
      return {
        ok: true,
        exists: true,
        resolvedPath,
        filename,
        content: sanitizeText(text),
        format: detectFormatFromFilename(filename),
      };
    }

    const text = typeof data.content === 'string' ? data.content : '';
    return {
      ok: true,
      exists: true,
      resolvedPath,
      filename,
      content: sanitizeText(text),
      format: detectFormatFromFilename(filename),
    };
  } catch (err: any) {
    return {
      ok: false,
      reason: 'unreachable',
      message:
        err?.name === 'AbortError'
          ? `Bridge locale non raggiungibile su 127.0.0.1:${cfg.port}.`
          : `Impossibile contattare il bridge locale su 127.0.0.1:${cfg.port}.`,
    };
  }
}

export async function writeFileViaLocalBridge(
  rawPath: string,
  content: string,
  filename: string,
  timeoutMs = 5000
): Promise<{ ok: boolean; resolvedPath?: string; error?: string }> {
  const cfg = getLocalBridgeConfig();
  if (!cfg.enabled) {
    return { ok: false, error: 'Bridge locale non attivo.' };
  }

  try {
    const isDocx = filename.toLowerCase().endsWith('.docx') || rawPath.toLowerCase().endsWith('.docx');
    let bodyPayload: Record<string, any>;
    if (isDocx) {
      const docxBlob = await createDocxBlob(content);
      const contentBase64 = await blobToBase64(docxBlob);
      bodyPayload = { path: rawPath, encoding: 'base64', contentBase64 };
    } else {
      bodyPayload = { path: rawPath, encoding: 'utf-8', content };
    }

    const resp = await fetchWithTimeout(
      `${getBridgeBaseUrl(cfg.port)}/write`,
      {
        method: 'POST',
        mode: 'cors',
        headers: {
          'Content-Type': 'application/json',
          'X-Livia-Token': cfg.token,
        },
        body: JSON.stringify(bodyPayload),
      },
      timeoutMs
    );

    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `Errore salvataggio bridge locale (HTTP ${resp.status}).`,
      };
    }

    return {
      ok: true,
      resolvedPath: typeof data.resolvedPath === 'string' ? data.resolvedPath : rawPath,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || `Bridge locale non raggiungibile su 127.0.0.1:${cfg.port}.`,
    };
  }
}

export function generateLocalBridgePythonScript(params: {
  port: number;
  token: string;
  origin: string;
}): string {
  const { port, token, origin } = params;
  const safeOrigin = (origin || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const safeToken = token.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

  return `#!/usr/bin/env python3
"""
LiViA Local POSIX Bridge (v1.0)
Permette a LiViA (:e, :r, :tear, :w) di leggere e scrivere file locali direttamente
da disco (es. ~/Scaricati, ~/Progetti/...) senza finestre grafiche del browser.

Sicurezza:
- Ascolta SOLO su 127.0.0.1 (localhost), mai esposto in rete.
- Verifica stretta dell'intestazione Origin + token segreto X-Livia-Token (256-bit).
- Confinato dentro $HOME (con protezione contro accesso a ~/.ssh, ~/.gnupg e config bridge).
"""

import base64
import hmac
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = "127.0.0.1"
PORT = int(os.environ.get("LIVIA_BRIDGE_PORT", "${port}"))
TOKEN = os.environ.get("LIVIA_BRIDGE_TOKEN", "${safeToken}")
ALLOWED_ORIGINS = set(
    o.strip()
    for o in os.environ.get("LIVIA_ALLOWED_ORIGINS", "${safeOrigin}").split(",")
    if o.strip()
)
MAX_BODY_BYTES = 50 * 1024 * 1024  # 50 MB
HOME_REAL = os.path.realpath(os.path.expanduser("~"))
BLOCKED_SUBDIRS = (
    os.path.join(HOME_REAL, ".ssh"),
    os.path.join(HOME_REAL, ".gnupg"),
    os.path.join(HOME_REAL, ".config", "livia-bridge"),
)
EXTRA_ALLOWED_ROOTS = [
    os.path.realpath(os.path.expanduser(p.strip()))
    for p in os.environ.get("LIVIA_EXTRA_DIRS", "/tmp").split(":")
    if p.strip()
]


def is_path_within(candidate: str, root: str) -> bool:
    return candidate == root or candidate.startswith(root + os.sep)


def resolve_safe_path(raw_path: str):
    if not isinstance(raw_path, str) or not raw_path.strip():
        return None, "Percorso vuoto o non valido."

    expanded = os.path.expanduser(raw_path.strip())
    if not os.path.isabs(expanded):
        expanded = os.path.join(HOME_REAL, expanded)

    # Resolve parent realpath so new non-existent files also validate symlink confinement
    norm = os.path.normpath(expanded)
    if os.path.exists(norm):
        real_target = os.path.realpath(norm)
    else:
        parent = os.path.dirname(norm)
        base = os.path.basename(norm)
        real_parent = os.path.realpath(parent) if os.path.exists(parent) else os.path.abspath(parent)
        real_target = os.path.normpath(os.path.join(real_parent, base))

    for blocked in BLOCKED_SUBDIRS:
        if is_path_within(real_target, blocked):
            return None, "Accesso bloccato a cartella sensibile."

    allowed = is_path_within(real_target, HOME_REAL) or any(
        is_path_within(real_target, root) for root in EXTRA_ALLOWED_ROOTS
    )
    if not allowed:
        return None, f"Percorso fuori da $HOME ({HOME_REAL}). Imposta LIVIA_EXTRA_DIRS se necessario."

    return real_target, None


class LiviaBridgeHandler(BaseHTTPRequestHandler):
    server_version = "LiviaPosixBridge/1.0"

    def log_message(self, fmt, *args):
        # Quiet logging; print only if LIVIA_BRIDGE_DEBUG=1
        if os.environ.get("LIVIA_BRIDGE_DEBUG") == "1":
            super().log_message(fmt, *args)

    def _get_allowed_origin(self):
        origin = (self.headers.get("Origin") or "").strip()
        if not origin:
            return None
        if origin in ALLOWED_ORIGINS:
            return origin
        return None

    def _send_cors_headers(self, allowed_origin):
        if allowed_origin:
            self.send_header("Access-Control-Allow-Origin", allowed_origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Livia-Token")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "86400")

    def _send_json(self, status_code: int, payload: dict, allowed_origin=None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self._send_cors_headers(allowed_origin)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _check_auth(self):
        allowed_origin = self._get_allowed_origin()
        if self.headers.get("Origin") and not allowed_origin:
            self._send_json(403, {"ok": False, "error": "Origin non autorizzato."}, None)
            return None
        req_token = (self.headers.get("X-Livia-Token") or "").strip()
        if not req_token or not hmac.compare_digest(req_token, TOKEN):
            self._send_json(401, {"ok": False, "error": "Token non valido."}, allowed_origin)
            return None
        return allowed_origin or ""

    def _read_json_body(self, allowed_origin):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(400, {"ok": False, "error": "Content-Length non valido."}, allowed_origin)
            return None
        if length < 0 or length > MAX_BODY_BYTES:
            self._send_json(413, {"ok": False, "error": "Payload troppo grande."}, allowed_origin)
            return None
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json(400, {"ok": False, "error": "JSON non valido."}, allowed_origin)
            return None

    def do_OPTIONS(self):
        allowed_origin = self._get_allowed_origin()
        if not allowed_origin:
            self.send_response(403)
            self.end_headers()
            return
        self.send_response(204)
        self._send_cors_headers(allowed_origin)
        self.end_headers()

    def do_GET(self):
        if self.path.split("?")[0] == "/ping":
            allowed_origin = self._check_auth()
            if allowed_origin is None:
                return
            self._send_json(
                200,
                {"ok": True, "version": "1.0", "homeDir": HOME_REAL},
                allowed_origin,
            )
            return
        self._send_json(404, {"ok": False, "error": "Endpoint non trovato."}, None)

    def do_POST(self):
        route = self.path.split("?")[0]
        allowed_origin = self._check_auth()
        if allowed_origin is None:
            return

        body = self._read_json_body(allowed_origin)
        if body is None:
            return

        raw_path = body.get("path", "")
        resolved, err = resolve_safe_path(raw_path)
        if err or not resolved:
            self._send_json(403, {"ok": False, "error": err or "Percorso non consentito."}, allowed_origin)
            return

        if route == "/read":
            if os.path.isdir(resolved):
                try:
                    entries = sorted(os.listdir(resolved))[:200]
                except Exception as e:
                    self._send_json(500, {"ok": False, "error": str(e)}, allowed_origin)
                    return
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "isDirectory": True,
                        "resolvedPath": resolved,
                        "filename": os.path.basename(resolved) or resolved,
                        "entries": entries,
                    },
                    allowed_origin,
                )
                return

            if not os.path.exists(resolved):
                self._send_json(
                    404,
                    {
                        "ok": False,
                        "exists": False,
                        "resolvedPath": resolved,
                        "filename": os.path.basename(resolved),
                    },
                    allowed_origin,
                )
                return

            try:
                filename = os.path.basename(resolved)
                if filename.lower().endswith(".docx"):
                    with open(resolved, "rb") as fh:
                        b64 = base64.b64encode(fh.read()).decode("ascii")
                    self._send_json(
                        200,
                        {
                            "ok": True,
                            "resolvedPath": resolved,
                            "filename": filename,
                            "encoding": "base64",
                            "contentBase64": b64,
                        },
                        allowed_origin,
                    )
                else:
                    with open(resolved, "rb") as fh:
                        raw_bytes = fh.read()
                    try:
                        text = raw_bytes.decode("utf-8")
                    except UnicodeDecodeError:
                        text = raw_bytes.decode("latin-1", errors="replace")
                    self._send_json(
                        200,
                        {
                            "ok": True,
                            "resolvedPath": resolved,
                            "filename": filename,
                            "encoding": "utf-8",
                            "content": text,
                        },
                        allowed_origin,
                    )
            except Exception as e:
                self._send_json(500, {"ok": False, "error": f"Errore lettura: {e}"}, allowed_origin)
            return

        if route == "/write":
            try:
                parent_dir = os.path.dirname(resolved)
                if parent_dir and not os.path.exists(parent_dir):
                    os.makedirs(parent_dir, exist_ok=True)
                encoding = body.get("encoding", "utf-8")
                if encoding == "base64":
                    raw_b64 = body.get("contentBase64", "")
                    with open(resolved, "wb") as fh:
                        fh.write(base64.b64decode(raw_b64))
                else:
                    text = body.get("content", "")
                    with open(resolved, "w", encoding="utf-8", newline="") as fh:
                        fh.write(text)
                self._send_json(
                    200,
                    {"ok": True, "resolvedPath": resolved, "filename": os.path.basename(resolved)},
                    allowed_origin,
                )
            except Exception as e:
                self._send_json(500, {"ok": False, "error": f"Errore scrittura: {e}"}, allowed_origin)
            return

        self._send_json(404, {"ok": False, "error": "Endpoint non trovato."}, allowed_origin)


def main():
    ThreadingHTTPServer.allow_reuse_address = True
    server = ThreadingHTTPServer((HOST, PORT), LiviaBridgeHandler)
    print(f"LiViA Local POSIX Bridge attivo su http://{HOST}:{PORT} (HOME={HOME_REAL})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
`;
}

function encodeUtf8Base64(text: string): string {
  return typeof btoa === 'function'
    ? btoa(unescape(encodeURIComponent(text)))
    : Buffer.from(text, 'utf-8').toString('base64');
}

export function generateLiviaOpenPythonScript(params: {
  port: number;
  origin: string;
}): string {
  const { port, origin } = params;
  const safeOrigin = (origin || '').replace(/\/+$/, '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');

  return `#!/usr/bin/env python3
"""
livia-open — Launcher Linux per aprire file dal file manager ([apri] {}) in una nuova finestra LiViA.
- Codifica in sicurezza spazi, #, &, %, ? e caratteri speciali nell'URL (?file=...).
- Verifica che livia-bridge.py sia in ascolto su 127.0.0.1:${port} (avviandolo in background se necessario).
- Apre ogni file in una nuova finestra standalone LiViA senza sporcare il terminale.
"""

import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.parse

BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = int(os.environ.get("LIVIA_BRIDGE_PORT", "${port}"))
LIVIA_ORIGIN = os.environ.get("LIVIA_ORIGIN", "${safeOrigin}").rstrip("/")
BRIDGE_SCRIPT = os.path.expanduser("~/.local/bin/livia-bridge.py")


def is_bridge_listening() -> bool:
    try:
        with socket.create_connection((BRIDGE_HOST, BRIDGE_PORT), timeout=0.15):
            return True
    except OSError:
        return False


def ensure_bridge_running() -> None:
    if is_bridge_listening():
        return
    if not os.path.isfile(BRIDGE_SCRIPT):
        return
    try:
        subprocess.Popen(
            [sys.executable, BRIDGE_SCRIPT],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
        for _ in range(24):
            time.sleep(0.05)
            if is_bridge_listening():
                break
    except Exception:
        pass


def find_browser() -> str:
    env_browser = os.environ.get("LIVIA_BROWSER", "").strip()
    if env_browser:
        resolved = shutil.which(env_browser) or env_browser
        if os.path.exists(resolved):
            return resolved
    for candidate in (
        "google-chrome",
        "google-chrome-stable",
        "chromium",
        "chromium-browser",
        "brave-browser",
        "microsoft-edge",
    ):
        found = shutil.which(candidate)
        if found:
            return found
    return ""


def normalize_arg_path(raw: str) -> str:
    cleaned = raw.strip()
    if cleaned.startswith("file://"):
        cleaned = urllib.parse.unquote(cleaned[7:])
    return os.path.abspath(os.path.expanduser(cleaned))


def launch_url(browser: str, url: str) -> None:
    subprocess.Popen(
        [browser, "--new-window", f"--app={url}"],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )


def main() -> int:
    browser = find_browser()
    if not browser:
        sys.stderr.write("livia-open: nessun browser Chromium/Chrome trovato (imposta LIVIA_BROWSER).\\n")
        return 1

    ensure_bridge_running()

    args = [a for a in sys.argv[1:] if a.strip()]
    if not args:
        nonce = f"{int(time.time() * 1000)}-{os.getpid()}"
        launch_url(browser, f"{LIVIA_ORIGIN}/?win={nonce}")
        return 0

    for idx, raw_arg in enumerate(args):
        abs_path = normalize_arg_path(raw_arg)
        encoded_path = urllib.parse.quote(abs_path, safe="/")
        nonce = f"{int(time.time() * 1000)}-{os.getpid()}-{idx}"
        url = f"{LIVIA_ORIGIN}/?file={encoded_path}&win={nonce}"
        launch_url(browser, url)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
`;
}

export function generateLiviaOpenInstallCommand(params: {
  port: number;
  origin: string;
}): string {
  const openScript = generateLiviaOpenPythonScript(params);
  const openB64 = encodeUtf8Base64(openScript);
  return [
    'mkdir -p ~/.local/bin',
    '([ -d ~/.local/bin/livia-open ] && rmdir ~/.local/bin/livia-open 2>/dev/null || true)',
    `printf '%s' '${openB64}' | base64 -d > ~/.local/bin/livia-open`,
    'chmod 700 ~/.local/bin/livia-open',
    'echo "File eseguibile livia-open installato: ~/.local/bin/livia-open"',
  ].join(' && ');
}

export function generateFileManagerApriRules(): string {
  return [
    '[apri]',
    'md   = livia-open {}',
    'txt  = livia-open {}',
    'tex  = livia-open {}',
    'docx = livia-open {}',
    'py   = livia-open {}',
    'html = livia-open {}',
    'json = livia-open {}',
  ].join('\n');
}

export function downloadLiviaOpenScript(params: {
  port: number;
  origin: string;
}): void {
  const script = generateLiviaOpenPythonScript(params);
  const blob = new Blob([script], { type: 'text/x-python;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'livia-open';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function generateQuickStartCommand(params: {
  port: number;
  token: string;
  origin: string;
  appUrl?: string;
}): string {
  const script = generateLocalBridgePythonScript(params);
  const b64 = encodeUtf8Base64(script);
  const openScript = generateLiviaOpenPythonScript({
    port: params.port,
    origin: params.appUrl || params.origin,
  });
  const openB64 = encodeUtf8Base64(openScript);
  return [
    'mkdir -p ~/.local/bin',
    '([ -d ~/.local/bin/livia-open ] && rmdir ~/.local/bin/livia-open 2>/dev/null || true)',
    `printf '%s' '${b64}' | base64 -d > ~/.local/bin/livia-bridge.py`,
    'chmod 700 ~/.local/bin/livia-bridge.py',
    `printf '%s' '${openB64}' | base64 -d > ~/.local/bin/livia-open`,
    'chmod 700 ~/.local/bin/livia-open',
    'pkill -f livia-bridge.py 2>/dev/null || true',
    'nohup python3 ~/.local/bin/livia-bridge.py >/tmp/livia-bridge.log 2>&1 &',
    `sleep 0.4 && echo "LiViA Bridge + file eseguibile livia-open pronti in ~/.local/bin (porta 127.0.0.1:${params.port})"`,
  ].join(' && ');
}

export function generateSystemdInstallCommand(params: {
  port: number;
  token: string;
  origin: string;
  appUrl?: string;
}): string {
  const script = generateLocalBridgePythonScript(params);
  const b64 = encodeUtf8Base64(script);
  const openScript = generateLiviaOpenPythonScript({
    port: params.port,
    origin: params.appUrl || params.origin,
  });
  const openB64 = encodeUtf8Base64(openScript);
  const unit = [
    '[Unit]',
    'Description=LiViA Local POSIX Bridge',
    'After=network.target',
    '',
    '[Service]',
    'ExecStart=/usr/bin/python3 %h/.local/bin/livia-bridge.py',
    'Restart=on-failure',
    'RestartSec=2',
    '',
    '[Install]',
    'WantedBy=default.target',
  ].join('\n');
  const unitB64 = encodeUtf8Base64(unit);
  return [
    'mkdir -p ~/.local/bin ~/.config/systemd/user',
    '([ -d ~/.local/bin/livia-open ] && rmdir ~/.local/bin/livia-open 2>/dev/null || true)',
    `printf '%s' '${b64}' | base64 -d > ~/.local/bin/livia-bridge.py`,
    'chmod 700 ~/.local/bin/livia-bridge.py',
    `printf '%s' '${openB64}' | base64 -d > ~/.local/bin/livia-open`,
    'chmod 700 ~/.local/bin/livia-open',
    `printf '%s' '${unitB64}' | base64 -d > ~/.config/systemd/user/livia-bridge.service`,
    'pkill -f livia-bridge.py 2>/dev/null || true',
    'systemctl --user daemon-reload && systemctl --user enable --now livia-bridge.service',
    'systemctl --user --no-pager status livia-bridge.service | head -n 5',
  ].join(' && ');
}

export function downloadLocalBridgeScript(params: {
  port: number;
  token: string;
  origin: string;
}): void {
  const script = generateLocalBridgePythonScript(params);
  const blob = new Blob([script], { type: 'text/x-python;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'livia-bridge.py';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
