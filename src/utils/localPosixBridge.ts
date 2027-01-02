import mammoth from 'mammoth';
import { convertGoogleDocsHtmlToMarkdown, sanitizeText } from './googleDocsHelper';
import { createDocxBlob } from './docxExport';
import { FileFormat } from '../types';

export interface LocalBridgeConfig {
  enabled: boolean;
  port: number;
  token: string;
  allowFullFilesystem: boolean;
}

export interface LocalBridgePingResult {
  ok: boolean;
  homeDir?: string;
  version?: string;
  allowFullFilesystem?: boolean;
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
      const allowFullFilesystem =
        typeof parsed?.allowFullFilesystem === 'boolean' ? parsed.allowFullFilesystem : true;
      if (
        token !== parsed?.token ||
        validPort !== parsed?.port ||
        typeof parsed?.allowFullFilesystem !== 'boolean'
      ) {
        const repaired: LocalBridgeConfig = {
          enabled,
          port: validPort,
          token,
          allowFullFilesystem,
        };
        localStorage.setItem(BRIDGE_CONFIG_KEY, JSON.stringify(repaired));
        return repaired;
      }
      return { enabled, port: validPort, token, allowFullFilesystem };
    }
  } catch {
    // ignore storage errors
  }

  const fresh: LocalBridgeConfig = {
    enabled: false,
    port: DEFAULT_BRIDGE_PORT,
    token: generateRandomHexToken(32),
    allowFullFilesystem: true,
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
    allowFullFilesystem:
      patch.allowFullFilesystem !== undefined
        ? Boolean(patch.allowFullFilesystem)
        : current.allowFullFilesystem,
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

export function bootstrapLocalBridgeFromUrlHash(rawUrl?: string): boolean {
  try {
    const href =
      rawUrl ?? (typeof window !== 'undefined' ? window.location.href : '');
    if (!href) return false;
    const url = new URL(href);
    if (!url.hash) return false;
    const hashClean = url.hash.replace(/^#\/?/, '');
    if (!hashClean.includes('=')) return false;

    const hp = new URLSearchParams(hashClean);
    const hasBridgeParams =
      hp.has('bridgeToken') || hp.has('bridgePort') || hp.has('bridgeFullFs');
    if (!hasBridgeParams) return false;

    const rawToken = (hp.get('bridgeToken') || '').trim();
    const rawPort = (hp.get('bridgePort') || '').trim();
    const rawFullFs = hp.get('bridgeFullFs');

    let applied = false;
    if (rawToken.length >= 16) {
      const parsedPort = Number(rawPort);
      const patch: Partial<LocalBridgeConfig> = {
        enabled: true,
        token: rawToken,
      };
      if (Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535) {
        patch.port = parsedPort;
      }
      if (rawFullFs !== null) {
        const norm = rawFullFs.trim().toLowerCase();
        patch.allowFullFilesystem =
          norm === '1' || norm === 'true' || norm === 'yes' || norm === 'on';
      }
      saveLocalBridgeConfig(patch);
      applied = true;
    }

    if (
      !rawUrl &&
      typeof window !== 'undefined' &&
      typeof window.history?.replaceState === 'function'
    ) {
      hp.delete('bridgeToken');
      hp.delete('bridgePort');
      hp.delete('bridgeFullFs');
      const rest = hp.toString();
      url.hash = rest ? `#${rest}` : '';
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, document.title, nextUrl || '/');
    }

    return applied;
  } catch {
    return false;
  }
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
      allowFullFilesystem:
        typeof data?.allowFullFilesystem === 'boolean' ? data.allowFullFilesystem : undefined,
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

export function notifySudoSessionClose(stagingPath: string): void {
  if (!stagingPath || !stagingPath.includes('/livia-sudo-')) return;
  const cfg = getLocalBridgeConfig();
  if (!cfg.enabled) return;
  try {
    fetch(`${getBridgeBaseUrl(cfg.port)}/sudo-close`, {
      method: 'POST',
      mode: 'cors',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        'X-Livia-Token': cfg.token,
      },
      body: JSON.stringify({ path: stagingPath }),
    }).catch(() => {});
  } catch {
    // ignore unload errors
  }
}

export function generateLocalBridgePythonScript(params: {
  port: number;
  token: string;
  origin: string;
  allowFullFilesystem?: boolean;
}): string {
  const { port, token, origin, allowFullFilesystem = true } = params;
  const safeOrigin = (origin || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const safeToken = token.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const fullFsDefault = allowFullFilesystem ? '1' : '0';

  return `#!/usr/bin/env python3
"""
LiViA Local POSIX Bridge (v1.1)
Permette a LiViA (:e, :r, :tear, :w) di leggere e scrivere file locali direttamente
da disco (es. ~/Scaricati, /mnt/..., /media/...) senza finestre grafiche del browser.

Sicurezza:
- Ascolta SOLO su 127.0.0.1 (localhost), mai esposto in rete.
- Verifica stretta dell'intestazione Origin + token segreto X-Livia-Token (256-bit).
- Rispetta sempre i permessi nativi del kernel Linux dell'utente corrente.
- Blocca sempre l'accesso alle cartelle sensibili ~/.ssh, ~/.gnupg e ~/.config/livia-bridge.
- Supporta LIVIA_ALLOW_FULL_FS=1 (intero filesystem con permessi utente) oppure =0 (solo $HOME + LIVIA_EXTRA_DIRS).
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
ALLOW_FULL_FS = os.environ.get("LIVIA_ALLOW_FULL_FS", "${fullFsDefault}").strip().lower() in (
    "1",
    "true",
    "yes",
    "on",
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
    for p in os.environ.get("LIVIA_EXTRA_DIRS", "/tmp:/mnt:/media:/run/media").split(":")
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

    if not ALLOW_FULL_FS:
        allowed = is_path_within(real_target, HOME_REAL) or any(
            is_path_within(real_target, root) for root in EXTRA_ALLOWED_ROOTS
        )
        if not allowed:
            return (
                None,
                f"Percorso fuori da $HOME ({HOME_REAL}). Abilita 'Tutto il filesystem' in POSIX / ID o imposta LIVIA_ALLOW_FULL_FS=1.",
            )

    return real_target, None


class LiviaBridgeHandler(BaseHTTPRequestHandler):
    server_version = "LiviaPosixBridge/1.1"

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
                {
                    "ok": True,
                    "version": "1.1",
                    "homeDir": HOME_REAL,
                    "allowFullFilesystem": ALLOW_FULL_FS,
                },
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

        if route == "/sudo-close":
            raw_staging = (body.get("path") or "").strip()
            if raw_staging:
                real_staging = os.path.realpath(raw_staging)
                staging_dir = os.path.dirname(real_staging)
                tmp_root = os.path.realpath("/tmp")
                expected_prefix = os.path.join(tmp_root, f"livia-sudo-{os.getuid()}-")
                if staging_dir.startswith(expected_prefix) and os.path.isdir(staging_dir):
                    try:
                        with open(os.path.join(staging_dir, ".closed"), "w", encoding="utf-8") as fh:
                            fh.write("1")
                    except Exception:
                        pass
            self._send_json(200, {"ok": True}, allowed_origin)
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
                except PermissionError:
                    self._send_json(
                        403,
                        {
                            "ok": False,
                            "error": f"Permessi Linux insufficienti sulla cartella '{resolved}'. Avvia il file manager con sudo o usa sudo livia-open.",
                        },
                        allowed_origin,
                    )
                    return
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
            except PermissionError:
                self._send_json(
                    403,
                    {
                        "ok": False,
                        "error": f"Permessi Linux insufficienti per leggere '{resolved}'. Apri il file con: sudo livia-open '{resolved}' (o dal file manager avviato con sudo).",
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
            except PermissionError:
                self._send_json(
                    403,
                    {
                        "ok": False,
                        "error": f"Permessi Linux insufficienti per salvare '{resolved}'. Apri il file con: sudo livia-open '{resolved}' (o dal file manager avviato con sudo).",
                    },
                    allowed_origin,
                )
            except Exception as e:
                self._send_json(500, {"ok": False, "error": f"Errore scrittura: {e}"}, allowed_origin)
            return

        self._send_json(404, {"ok": False, "error": "Endpoint non trovato."}, allowed_origin)


def main():
    ThreadingHTTPServer.allow_reuse_address = True
    server = ThreadingHTTPServer((HOST, PORT), LiviaBridgeHandler)
    scope_desc = "FULL-FS (Linux permissions)" if ALLOW_FULL_FS else f"HOME={HOME_REAL}"
    print(f"LiViA Local POSIX Bridge v1.1 attivo su http://{HOST}:{PORT} ({scope_desc})", flush=True)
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
livia-open (v1.3) — Launcher Linux per aprire file locali o Google Drive da terminale o file manager ([apri] {} / [x] {id}) in una nuova finestra LiViA.
- Modalità di default (staccata): 'livia-open file.txt' o 'livia-open <drive_id>' apre la finestra sul profilo Chrome principale e libera subito il terminale.
- Modalità Google Drive: 'livia-open -d <id>' (alias: --drive) forza l'apertura su Google Drive tramite ?drive=<id>.
  Senza -d, riconosce automaticamente URL drive.google.com / docs.google.com, prefissi gdrive:/drive:/gdoc: e ID Google Drive puri
  (se esiste un file locale con lo stesso nome nella directory corrente, il file locale ha sempre la precedenza).
- Modalità foreground (bloccante): 'livia-open -f file.txt' (alias: --foreground, --wait) avvia un profilo Chrome temporaneo
  isolato (/tmp/livia-fg-...), collega automaticamente il POSIX Bridge locale e attende la chiusura di tutte le finestre aperte.
  Ideale per script, 'EDITOR="livia-open -f"' e 'sudo livia-open -f /etc/fstab'.
  Premendo Ctrl+C il terminale si libera subito (codice 130) lasciando aperta LiViA; un reaper in background pulisce /tmp alla chiusura.
- Codifica in sicurezza spazi, #, &, %, ? e caratteri speciali nell'URL (?file=... / ?drive=...).
- Verifica che livia-bridge.py sia in ascolto su 127.0.0.1:${port} solo quando si aprono file locali (avviandolo come utente normale se necessario).
- Modalità SUDO automatica in stile sudoedit (live-sync ad ogni :w):
  • Da terminale: 'sudo livia-open /etc/fstab', 'sudo livia-open -f /etc/fstab' oppure 'livia-open -f --sudo /etc/fstab'
  • Da file manager avviato con sudo: eredita automaticamente i privilegi root (euid=0 + SUDO_USER)
  • Chrome/Chromium e livia-bridge.py girano SEMPRE come utente desktop normale (mai come root!).
  • Ogni :w in LiViA viene sincronizzato in tempo reale sul file originale preservando proprietario e permessi.
"""

import glob
import hashlib
import json
import os
import pwd
import re
import secrets
import shutil
import signal
import socket
import stat
import subprocess
import sys
import time
import urllib.parse

BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = int(os.environ.get("LIVIA_BRIDGE_PORT", "${port}"))
LIVIA_ORIGIN = os.environ.get("LIVIA_ORIGIN", "${safeOrigin}").rstrip("/")
SUDO_IDLE_TIMEOUT = int(os.environ.get("LIVIA_SUDO_TIMEOUT", "14400"))  # 4 ore di inattività
PROFILE_REAPER_MAX_AGE = 7 * 24 * 3600  # 7 giorni max di sicurezza


def is_bridge_listening(port: int = BRIDGE_PORT) -> bool:
    try:
        with socket.create_connection((BRIDGE_HOST, port), timeout=0.15):
            return True
    except OSError:
        return False


def resolve_desktop_user():
    """Individua l'utente desktop reale quando livia-open gira con privilegi root (sudo / pkexec / file manager con sudo)."""
    sudo_user = os.environ.get("SUDO_USER", "").strip()
    if sudo_user and sudo_user != "root":
        try:
            return pwd.getpwnam(sudo_user)
        except KeyError:
            pass

    for env_uid in ("SUDO_UID", "PKEXEC_UID"):
        val = os.environ.get(env_uid, "").strip()
        if val.isdigit() and int(val) > 0:
            try:
                return pwd.getpwuid(int(val))
            except KeyError:
                pass

    xauth = os.environ.get("XAUTHORITY", "").strip()
    if xauth and os.path.exists(xauth):
        try:
            st = os.stat(xauth)
            if st.st_uid > 0:
                return pwd.getpwuid(st.st_uid)
        except Exception:
            pass

    # Fallback: proprietario di /run/user/<uid> o /tmp/.X11-unix/X*
    for pattern in ("/tmp/.X11-unix/X*", "/run/user/*"):
        for entry in sorted(glob.glob(pattern)):
            try:
                st = os.stat(entry)
                if st.st_uid >= 1000:
                    return pwd.getpwuid(st.st_uid)
            except Exception:
                continue

    return None


def build_user_env(pw) -> dict:
    """Costruisce un ambiente pulito per eseguire Bridge e Chrome come utente desktop reale."""
    env = dict(os.environ)
    for k in ("SUDO_USER", "SUDO_UID", "SUDO_GID", "SUDO_COMMAND", "PKEXEC_UID"):
        env.pop(k, None)

    env["HOME"] = pw.pw_dir
    env["USER"] = pw.pw_name
    env["LOGNAME"] = pw.pw_name

    runtime_dir = f"/run/user/{pw.pw_uid}"
    if os.path.isdir(runtime_dir):
        env.setdefault("XDG_RUNTIME_DIR", runtime_dir)
        dbus_sock = os.path.join(runtime_dir, "bus")
        if os.path.exists(dbus_sock):
            env.setdefault("DBUS_SESSION_BUS_ADDRESS", f"unix:path={dbus_sock}")

    if not env.get("DISPLAY") and not env.get("WAYLAND_DISPLAY"):
        x_socks = sorted(glob.glob("/tmp/.X11-unix/X*"))
        if x_socks:
            disp_num = os.path.basename(x_socks[0])[1:]
            if disp_num.isdigit():
                env["DISPLAY"] = f":{disp_num}"
        if os.path.isdir(runtime_dir):
            w_socks = sorted(glob.glob(os.path.join(runtime_dir, "wayland-*")))
            w_socks = [w for w in w_socks if not w.endswith(".lock")]
            if w_socks:
                env.setdefault("WAYLAND_DISPLAY", os.path.basename(w_socks[0]))

    if not env.get("XAUTHORITY"):
        cand = os.path.join(pw.pw_dir, ".Xauthority")
        if os.path.exists(cand):
            env["XAUTHORITY"] = cand

    return env


def make_drop_privs_fn(pw):
    def _drop():
        try:
            os.initgroups(pw.pw_name, pw.pw_gid)
        except Exception:
            pass
        os.setgid(pw.pw_gid)
        os.setuid(pw.pw_uid)
    return _drop


def read_bridge_credentials(user_home: str = "") -> dict:
    """Legge porta, token e flag Full-FS dallo script locale ~/.local/bin/livia-bridge.py (solo locale)."""
    home_dir = user_home or os.path.expanduser("~")
    bridge_script = os.path.join(home_dir, ".local", "bin", "livia-bridge.py")

    port = BRIDGE_PORT
    token = os.environ.get("LIVIA_BRIDGE_TOKEN", "").strip()
    env_full_fs = os.environ.get("LIVIA_ALLOW_FULL_FS")
    allow_full_fs = True if env_full_fs is None else env_full_fs.strip().lower() in ("1", "true", "yes", "on")

    if os.path.isfile(bridge_script):
        try:
            with open(bridge_script, "r", encoding="utf-8", errors="ignore") as fh:
                src = fh.read(32768)
            if not os.environ.get("LIVIA_BRIDGE_PORT"):
                m_port = re.search(r'PORT\\s*=\\s*int\\(os\\.environ\\.get\\("LIVIA_BRIDGE_PORT",\\s*"(\\d+)"\\)\\)', src)
                if m_port:
                    parsed_port = int(m_port.group(1))
                    if 1024 <= parsed_port <= 65535:
                        port = parsed_port
            if not token:
                m_tok = re.search(r'TOKEN\\s*=\\s*os\\.environ\\.get\\("LIVIA_BRIDGE_TOKEN",\\s*"([^"]+)"\\)', src)
                if m_tok:
                    token = m_tok.group(1).strip()
            if env_full_fs is None:
                m_fs = re.search(r'ALLOW_FULL_FS\\s*=\\s*os\\.environ\\.get\\("LIVIA_ALLOW_FULL_FS",\\s*"([^"]+)"\\)', src)
                if m_fs:
                    allow_full_fs = m_fs.group(1).strip().lower() in ("1", "true", "yes", "on")
        except Exception:
            pass

    return {"port": port, "token": token, "allow_full_fs": allow_full_fs}


def build_bridge_hash(creds: dict) -> str:
    """Costruisce il frammento hash client-side (#...) per autoconfigurare il Bridge nei profili Chrome temporanei."""
    token = (creds.get("token") or "").strip()
    if len(token) < 16:
        return ""
    port = int(creds.get("port") or BRIDGE_PORT)
    full_fs = "1" if creds.get("allow_full_fs", True) else "0"
    enc_token = urllib.parse.quote(token, safe="")
    return f"#bridgePort={port}&bridgeToken={enc_token}&bridgeFullFs={full_fs}"


def ensure_bridge_running(user_pw=None, port: int = BRIDGE_PORT) -> None:
    if is_bridge_listening(port):
        return
    home_dir = user_pw.pw_dir if user_pw else os.path.expanduser("~")
    bridge_script = os.path.join(home_dir, ".local", "bin", "livia-bridge.py")
    if not os.path.isfile(bridge_script):
        return
    try:
        kwargs = {
            "stdin": subprocess.DEVNULL,
            "stdout": subprocess.DEVNULL,
            "stderr": subprocess.DEVNULL,
            "start_new_session": True,
        }
        if user_pw and os.geteuid() == 0:
            kwargs["env"] = build_user_env(user_pw)
            kwargs["preexec_fn"] = make_drop_privs_fn(user_pw)
        subprocess.Popen([sys.executable, bridge_script], **kwargs)
        for _ in range(28):
            time.sleep(0.05)
            if is_bridge_listening(port):
                break
    except Exception:
        pass


def find_browser(user_env=None) -> str:
    env_browser = (user_env or os.environ).get("LIVIA_BROWSER", "").strip()
    search_path = (user_env or os.environ).get("PATH", "") + ":/usr/local/bin:/usr/bin:/bin:/snap/bin"
    if env_browser:
        resolved = shutil.which(env_browser, path=search_path) or env_browser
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
        found = shutil.which(candidate, path=search_path)
        if found:
            return found
    return ""


def normalize_arg_path(raw: str, user_home: str = "") -> str:
    cleaned = raw.strip()
    if cleaned.startswith("file://"):
        cleaned = urllib.parse.unquote(cleaned[7:])
    if user_home and (cleaned == "~" or cleaned.startswith("~/")):
        cleaned = os.path.join(user_home, cleaned[2:])
    else:
        cleaned = os.path.expanduser(cleaned)
    return os.path.abspath(cleaned)


def create_temp_profile_dir(user_pw=None) -> str:
    uid = user_pw.pw_uid if user_pw else os.getuid()
    profile_dir = f"/tmp/livia-fg-{uid}-{secrets.token_hex(6)}"
    os.makedirs(profile_dir, mode=0o700, exist_ok=False)
    if user_pw and os.geteuid() == 0:
        os.chown(profile_dir, user_pw.pw_uid, user_pw.pw_gid)
    return profile_dir


def launch_url(browser: str, url: str, user_pw=None, profile_dir: str = "") -> subprocess.Popen:
    kwargs = {
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "start_new_session": True,
    }
    if user_pw and os.geteuid() == 0:
        kwargs["env"] = build_user_env(user_pw)
        kwargs["preexec_fn"] = make_drop_privs_fn(user_pw)
    cmd = [browser]
    if profile_dir:
        cmd.extend([
            f"--user-data-dir={profile_dir}",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-default-apps",
            "--no-service-autorun",
            "--disable-background-mode",
        ])
    cmd.extend(["--new-window", f"--app={url}"])
    return subprocess.Popen(cmd, **kwargs)


def is_pid_running(pid: int) -> bool:
    if pid <= 1:
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False
    proc_stat = f"/proc/{pid}/stat"
    if os.path.exists(proc_stat):
        try:
            with open(proc_stat, "r", encoding="utf-8", errors="ignore") as fh:
                data = fh.read()
            rparen = data.rfind(")")
            if rparen != -1 and len(data) > rparen + 2:
                state = data[rparen + 2]
                if state in ("Z", "X"):
                    return False
        except Exception:
            pass
    return True


def is_safe_temp_profile_path(path: str) -> bool:
    norm = os.path.normpath(path)
    return os.path.dirname(norm) == "/tmp" and os.path.basename(norm).startswith("livia-fg-")


def run_profile_reaper(entries: list) -> int:
    """Attende in background la chiusura dei processi Chrome rimasti aperti dopo Ctrl+C e pulisce /tmp/livia-fg-*."""
    targets = []
    for entry in entries:
        if ":" not in entry:
            continue
        pid_str, prof_dir = entry.split(":", 1)
        if not pid_str.isdigit():
            continue
        pid = int(pid_str)
        if pid > 1 and is_safe_temp_profile_path(prof_dir):
            targets.append((pid, os.path.normpath(prof_dir)))

    if not targets:
        return 0

    started = time.monotonic()
    try:
        while targets and (time.monotonic() - started) < PROFILE_REAPER_MAX_AGE:
            remaining = []
            for pid, prof_dir in targets:
                if is_pid_running(pid):
                    remaining.append((pid, prof_dir))
                else:
                    shutil.rmtree(prof_dir, ignore_errors=True)
            targets = remaining
            if targets:
                time.sleep(1.0)
    except KeyboardInterrupt:
        pass
    return 0


def spawn_profile_reaper(entries: list, user_pw=None) -> None:
    if not entries:
        return
    try:
        kwargs = {
            "stdin": subprocess.DEVNULL,
            "stdout": subprocess.DEVNULL,
            "stderr": subprocess.DEVNULL,
            "start_new_session": True,
        }
        if user_pw and os.geteuid() == 0:
            kwargs["env"] = build_user_env(user_pw)
            kwargs["preexec_fn"] = make_drop_privs_fn(user_pw)
        subprocess.Popen(
            [sys.executable, os.path.abspath(__file__), "--_reap-profile", *entries],
            **kwargs,
        )
    except Exception:
        pass


def finalize_sudo_staging(staging_dir: str) -> None:
    """Garantisce che il watcher root completi l'ultimo sync e rimuova lo staging prima che livia-open -f esca."""
    if not staging_dir or not os.path.isdir(staging_dir):
        return
    closed_marker = os.path.join(staging_dir, ".closed")
    if not os.path.exists(closed_marker):
        try:
            with open(closed_marker, "w", encoding="utf-8") as fh:
                fh.write("1")
        except Exception:
            pass
    for _ in range(50):
        if not os.path.exists(staging_dir):
            break
        time.sleep(0.05)


def wait_foreground_sessions(sessions: list, user_pw=None) -> int:
    try:
        while True:
            still_alive = False
            for sess in sessions:
                proc = sess["proc"]
                if proc.poll() is None:
                    still_alive = True
                elif not sess["cleaned"]:
                    finalize_sudo_staging(sess["sudo_staging_dir"])
                    shutil.rmtree(sess["profile_dir"], ignore_errors=True)
                    sess["cleaned"] = True
            if not still_alive:
                break
            time.sleep(0.15)
        return 0
    except KeyboardInterrupt:
        reaper_items = []
        for sess in sessions:
            if sess["cleaned"]:
                continue
            proc = sess["proc"]
            if proc.poll() is not None:
                finalize_sudo_staging(sess["sudo_staging_dir"])
                shutil.rmtree(sess["profile_dir"], ignore_errors=True)
                sess["cleaned"] = True
            else:
                reaper_items.append(f"{proc.pid}:{sess['profile_dir']}")
        if reaper_items:
            spawn_profile_reaper(reaper_items, user_pw)
        sys.stderr.write(
            "\\nlivia-open: terminale liberato (LiViA resta aperta; pulizia profilo automatica alla chiusura).\\n"
        )
        sys.stderr.flush()
        return 130


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_regular_file_nofollow(path: str) -> bytes:
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(path, flags)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise RuntimeError("Staging non è un file regolare.")
        chunks = []
        while True:
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            chunks.append(chunk)
        return b"".join(chunks)
    finally:
        os.close(fd)


def sync_bytes_to_target(target_path: str, data: bytes, orig_uid: int, orig_gid: int, orig_mode: int) -> None:
    parent = os.path.dirname(target_path)
    if parent and not os.path.exists(parent):
        os.makedirs(parent, exist_ok=True)
    fd = os.open(target_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, orig_mode)
    try:
        view = memoryview(data)
        total = 0
        while total < len(view):
            written = os.write(fd, view[total:])
            if written <= 0:
                break
            total += written
        os.fsync(fd)
        # Su filesystem non-POSIX montati in /mnt (es. FAT32/exFAT/NTFS) fchown/fchmod può non essere supportato
        try:
            os.fchown(fd, orig_uid, orig_gid)
        except OSError:
            pass
        try:
            os.fchmod(fd, orig_mode)
        except OSError:
            pass
    finally:
        os.close(fd)


def stop_previous_watcher_for_target(target_real: str, uid: int) -> None:
    for meta_path in glob.glob(f"/tmp/livia-sudo-{uid}-*/.meta.json"):
        try:
            with open(meta_path, "r", encoding="utf-8") as fh:
                meta = json.load(fh)
            if meta.get("target_real") == target_real:
                old_pid = int(meta.get("watcher_pid") or 0)
                if old_pid > 1 and old_pid != os.getpid():
                    try:
                        os.kill(old_pid, signal.SIGTERM)
                    except OSError:
                        pass
                staging_dir = os.path.dirname(meta_path)
                shutil.rmtree(staging_dir, ignore_errors=True)
        except Exception:
            continue


def run_sudo_watcher(meta_path: str) -> int:
    try:
        with open(meta_path, "r", encoding="utf-8") as fh:
            meta = json.load(fh)
    except Exception:
        return 1

    target_path = meta["target_path"]
    staging_path = meta["staging_path"]
    staging_dir = meta["staging_dir"]
    closed_marker = os.path.join(staging_dir, ".closed")
    orig_uid = int(meta["orig_uid"])
    orig_gid = int(meta["orig_gid"])
    orig_mode = int(meta["orig_mode"])
    last_hash = meta.get("last_hash", "")

    # Registra il proprio PID nel meta root-owned
    try:
        meta["watcher_pid"] = os.getpid()
        with open(meta_path, "w", encoding="utf-8") as fh:
            json.dump(meta, fh)
        os.chmod(meta_path, 0o600)
    except Exception:
        pass

    last_mtime_ns = 0
    last_size = -1
    last_activity = time.monotonic()

    def try_sync_once() -> bool:
        nonlocal last_mtime_ns, last_size, last_hash, last_activity
        if not os.path.exists(staging_path) or os.path.islink(staging_path):
            return False
        st = os.lstat(staging_path)
        if not stat.S_ISREG(st.st_mode):
            return False
        if st.st_mtime_ns == last_mtime_ns and st.st_size == last_size:
            return True
        data = read_regular_file_nofollow(staging_path)
        digest = sha256_bytes(data)
        last_mtime_ns = st.st_mtime_ns
        last_size = st.st_size
        if digest != last_hash:
            sync_bytes_to_target(target_path, data, orig_uid, orig_gid, orig_mode)
            last_hash = digest
            last_activity = time.monotonic()
        return True

    try:
        if os.path.exists(staging_path):
            st0 = os.lstat(staging_path)
            last_mtime_ns = st0.st_mtime_ns
            last_size = st0.st_size
        while True:
            time.sleep(0.25)
            if os.path.exists(closed_marker):
                try:
                    try_sync_once()
                except Exception:
                    pass
                break
            try:
                ok = try_sync_once()
                if not ok:
                    break
            except Exception:
                pass
            if time.monotonic() - last_activity > SUDO_IDLE_TIMEOUT:
                break
    except KeyboardInterrupt:
        pass
    finally:
        try:
            shutil.rmtree(staging_dir, ignore_errors=True)
        except Exception:
            pass
    return 0


def prepare_sudo_staging(abs_target: str, user_pw) -> tuple[str, str]:
    target_real = os.path.realpath(abs_target) if os.path.exists(abs_target) else abs_target
    stop_previous_watcher_for_target(target_real, user_pw.pw_uid)

    if os.path.isdir(abs_target):
        raise IsADirectoryError(f"'{abs_target}' è una cartella, specifica un file.")

    if os.path.exists(abs_target):
        st = os.stat(abs_target)
        orig_uid, orig_gid = st.st_uid, st.st_gid
        orig_mode = stat.S_IMODE(st.st_mode)
        with open(abs_target, "rb") as fh:
            initial_bytes = fh.read()
    else:
        orig_uid, orig_gid = 0, 0
        orig_mode = 0o644
        initial_bytes = b""

    token = secrets.token_hex(8)
    staging_dir = f"/tmp/livia-sudo-{user_pw.pw_uid}-{token}"
    os.makedirs(staging_dir, mode=0o700, exist_ok=False)
    os.chown(staging_dir, user_pw.pw_uid, user_pw.pw_gid)

    basename = os.path.basename(abs_target) or "document.txt"
    staging_path = os.path.join(staging_dir, basename)
    fd = os.open(staging_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        os.write(fd, initial_bytes)
        os.fchown(fd, user_pw.pw_uid, user_pw.pw_gid)
        os.fchmod(fd, 0o600)
    finally:
        os.close(fd)

    meta_path = os.path.join(staging_dir, ".meta.json")
    meta = {
        "target_path": abs_target,
        "target_real": target_real,
        "staging_path": staging_path,
        "staging_dir": staging_dir,
        "orig_uid": orig_uid,
        "orig_gid": orig_gid,
        "orig_mode": orig_mode,
        "last_hash": sha256_bytes(initial_bytes),
        "watcher_pid": 0,
    }
    mfd = os.open(meta_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        os.write(mfd, json.dumps(meta).encode("utf-8"))
        os.fchown(mfd, 0, 0)
        os.fchmod(mfd, 0o600)
    finally:
        os.close(mfd)

    subprocess.Popen(
        [sys.executable, os.path.abspath(__file__), "--_watch-sudo", meta_path],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    return staging_path, abs_target


DRIVE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{10,120}$")
DRIVE_AUTO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{20,65}$")
DRIVE_URL_PATH_PATTERNS = (
    re.compile(r"/(?:file|document|spreadsheets|presentation|forms|drawings)/d/([A-Za-z0-9_-]{10,120})(?:[/?#]|$)"),
    re.compile(r"/drive/(?:u/\\d+/)?folders/([A-Za-z0-9_-]{10,120})(?:[/?#]|$)"),
    re.compile(r"/d/([A-Za-z0-9_-]{10,120})(?:[/?#]|$)"),
)


def _extract_drive_id_from_url(raw_url: str) -> str | None:
    try:
        parsed = urllib.parse.urlparse(raw_url)
    except Exception:
        return None
    host = (parsed.hostname or "").lower()
    if host not in ("drive.google.com", "docs.google.com") and not (
        host.endswith(".google.com") and ("drive" in host or "docs" in host)
    ):
        return None
    for pat in DRIVE_URL_PATH_PATTERNS:
        m = pat.search(parsed.path or "")
        if m:
            return m.group(1)
    qs = urllib.parse.parse_qs(parsed.query or "")
    for key in ("id", "drive", "gdrive"):
        vals = qs.get(key)
        if vals:
            cand = vals[0].strip()
            if DRIVE_ID_RE.fullmatch(cand):
                return cand
    return None


def _looks_like_bare_drive_id(token: str) -> bool:
    if not DRIVE_AUTO_ID_RE.fullmatch(token):
        return False
    has_digit = any(c.isdigit() for c in token)
    has_upper = any(c.isupper() for c in token)
    has_lower = any(c.islower() for c in token)
    has_sep = ("-" in token) or ("_" in token)
    if has_digit and (has_upper or has_lower):
        return True
    if has_upper and has_lower and (has_sep or len(token) >= 25):
        return True
    return False


def extract_drive_file_id(raw_arg: str, force_drive: bool = False) -> str | None:
    """Estrae l'ID file Google Drive da un argomento CLI (URL, gdrive:<id>, ID puro o forzato con -d/--drive)."""
    cleaned = (raw_arg or "").strip()
    if len(cleaned) >= 2 and cleaned[0] == cleaned[-1] and cleaned[0] in ("'", '"'):
        cleaned = cleaned[1:-1].strip()
    if not cleaned:
        return None

    low = cleaned.lower()
    for prefix in ("gdrive:", "drive:", "gdoc:"):
        if low.startswith(prefix):
            rest = cleaned[len(prefix):].strip().lstrip("/")
            if rest.lower().startswith(("http://", "https://")):
                return _extract_drive_id_from_url(rest)
            return rest if DRIVE_ID_RE.fullmatch(rest) else None

    if low.startswith(("http://", "https://")):
        return _extract_drive_id_from_url(cleaned)

    if force_drive:
        return cleaned if DRIVE_ID_RE.fullmatch(cleaned) else None

    # Se l'argomento ha forma di percorso locale o esiste già su disco, il file locale ha sempre precedenza.
    if (
        cleaned.startswith(("/", "./", "../", "~", "file://"))
        or "/" in cleaned
        or "\\\\" in cleaned
        or "." in cleaned
        or os.path.lexists(cleaned)
    ):
        return None

    if _looks_like_bare_drive_id(cleaned):
        return cleaned
    return None


def parse_cli_args(raw_args: list) -> tuple[bool, bool, bool, bool, list]:
    foreground = False
    want_sudo = False
    force_drive = False
    show_help = False
    file_args = []
    stop_flags = False

    for a in raw_args:
        if stop_flags:
            if a.strip():
                file_args.append(a)
            continue
        if a == "--":
            stop_flags = True
        elif a in ("-f", "--foreground", "--wait"):
            foreground = True
        elif a in ("-s", "--sudo"):
            want_sudo = True
        elif a in ("-d", "--drive"):
            force_drive = True
        elif a in ("-h", "--help"):
            show_help = True
        elif a.startswith("-") and not a.startswith("--") and len(a) > 2 and set(a[1:]).issubset({"f", "s", "d", "h"}):
            if "f" in a[1:]:
                foreground = True
            if "s" in a[1:]:
                want_sudo = True
            if "d" in a[1:]:
                force_drive = True
            if "h" in a[1:]:
                show_help = True
        elif a.strip():
            file_args.append(a)

    return foreground, want_sudo, force_drive, show_help, file_args


def print_usage() -> None:
    sys.stdout.write(
        "Uso: livia-open [opzioni] [--] [file | drive_id | drive_url ...]\\n"
        "\\n"
        "Opzioni:\\n"
        "  -d, --drive               Forza l'apertura come file Google Drive (ID o URL)\\n"
        "  -f, --foreground, --wait  Attende la chiusura di tutte le finestre LiViA (profilo Chrome isolato)\\n"
        "  -s, --sudo                Apre file locali protetti come root in modalità sudoedit live-sync\\n"
        "  -h, --help                Mostra questo messaggio di aiuto\\n"
        "\\n"
        "Esempi:\\n"
        "  livia-open appunti.md                  Apre un file locale (staccato dal terminale)\\n"
        "  livia-open -f appunti.md               Attende la chiusura (:q / :wq / Alt+F4)\\n"
        "  livia-open 1BxiMVs0XRA5nFMdKvBdBZjgm   Apre un file Google Drive (rilevamento automatico ID/URL)\\n"
        "  livia-open -d {id}                     Consigliato nei file manager Google Drive (es. tasto [x])\\n"
        "  livia-open -f -d {id}                  Apre file Google Drive in modalità foreground bloccante\\n"
        "  sudo livia-open -f /etc/fstab          Modifica privilegiata bloccante\\n"
        '  EDITOR="livia-open -f" crontab -e      Usa LiViA come editor di terminale\\n'
    )


def main() -> int:
    # Modalità interne (watcher root sudoedit / reaper profili temporanei dopo Ctrl+C)
    if len(sys.argv) >= 3 and sys.argv[1] == "--_watch-sudo":
        return run_sudo_watcher(sys.argv[2])
    if len(sys.argv) >= 3 and sys.argv[1] == "--_reap-profile":
        return run_profile_reaper(sys.argv[2:])

    foreground, want_sudo, force_drive, show_help, file_args = parse_cli_args(list(sys.argv[1:]))
    if show_help:
        print_usage()
        return 0

    if force_drive and not file_args:
        sys.stderr.write("livia-open: specifica almeno un ID o URL Google Drive dopo -d/--drive.\\n")
        return 1

    # Classifica gli argomenti in Google Drive vs Locali prima di avviare bridge o sudo
    classified_targets: list[tuple[str, str]] = []
    invalid_count = 0
    for raw_arg in file_args:
        drive_id = extract_drive_file_id(raw_arg, force_drive=force_drive)
        if drive_id:
            classified_targets.append(("drive", drive_id))
        elif force_drive:
            sys.stderr.write(f"livia-open (-d): ID o URL Google Drive non valido: '{raw_arg}'\\n")
            invalid_count += 1
        else:
            classified_targets.append(("local", raw_arg))

    if file_args and not classified_targets:
        return 1

    has_local_targets = any(kind == "local" for kind, _ in classified_targets)

    # Se l'utente normale chiede esplicitamente --sudo, rilancia se stesso tramite sudo preservando l'ambiente grafico e -f
    if want_sudo and os.geteuid() != 0:
        if not has_local_targets and classified_targets:
            sys.stderr.write("livia-open: i file Google Drive non richiedono sudo; apertura come utente normale.\\n")
        else:
            sudo_bin = shutil.which("sudo")
            if not sudo_bin:
                sys.stderr.write("livia-open: comando 'sudo' non trovato.\\n")
                return 1
            reexec_args = [sudo_bin, "-E", sys.executable, os.path.abspath(__file__)]
            if foreground:
                reexec_args.append("--foreground")
            if file_args:
                reexec_args.append("--")
                reexec_args.extend(file_args)
            os.execvp(sudo_bin, reexec_args)
            return 0

    is_root = os.geteuid() == 0
    user_pw = resolve_desktop_user() if is_root else None
    if is_root and user_pw is None:
        sys.stderr.write(
            "livia-open: impossibile individuare l'utente desktop non privilegiato (SUDO_USER non trovato).\\n"
        )
        return 1

    user_env = build_user_env(user_pw) if user_pw else None
    browser = find_browser(user_env)
    if not browser:
        sys.stderr.write("livia-open: nessun browser Chromium/Chrome trovato (imposta LIVIA_BROWSER).\\n")
        return 1

    user_home = user_pw.pw_dir if user_pw else ""
    hash_suffix = ""
    if not classified_targets or has_local_targets:
        creds = read_bridge_credentials(user_home)
        ensure_bridge_running(user_pw, creds["port"])
        hash_suffix = build_bridge_hash(creds) if foreground else ""

    sessions = []

    if not classified_targets:
        nonce = f"{int(time.time() * 1000)}-{os.getpid()}"
        url = f"{LIVIA_ORIGIN}/?win={nonce}{hash_suffix}"
        profile_dir = create_temp_profile_dir(user_pw) if foreground else ""
        proc = launch_url(browser, url, user_pw, profile_dir)
        if foreground:
            sessions.append({
                "proc": proc,
                "profile_dir": profile_dir,
                "sudo_staging_dir": "",
                "cleaned": False,
            })
            return wait_foreground_sessions(sessions, user_pw)
        return 0

    for idx, (kind, value) in enumerate(classified_targets):
        nonce = f"{int(time.time() * 1000)}-{os.getpid()}-{idx}"
        profile_dir = create_temp_profile_dir(user_pw) if foreground else ""
        sudo_staging_dir = ""

        if kind == "drive":
            enc_id = urllib.parse.quote(value, safe="")
            url = f"{LIVIA_ORIGIN}/?drive={enc_id}&win={nonce}"
            if is_root:
                sys.stderr.write("livia-open: apertura Google Drive come utente desktop normale (sudo ignorato).\\n")
                proc = launch_url(browser, url, user_pw, profile_dir)
            else:
                proc = launch_url(browser, url, None, profile_dir)
        else:
            abs_path = normalize_arg_path(value, user_home)
            if is_root:
                try:
                    staging_path, real_target = prepare_sudo_staging(abs_path, user_pw)
                    sudo_staging_dir = os.path.dirname(staging_path)
                except Exception as exc:
                    if profile_dir:
                        shutil.rmtree(profile_dir, ignore_errors=True)
                    sys.stderr.write(f"livia-open (sudo): impossibile preparare '{abs_path}': {exc}\\n")
                    continue
                enc_staging = urllib.parse.quote(staging_path, safe="/")
                enc_target = urllib.parse.quote(real_target, safe="/")
                url = f"{LIVIA_ORIGIN}/?file={enc_staging}&sudoTarget={enc_target}&win={nonce}{hash_suffix}"
                proc = launch_url(browser, url, user_pw, profile_dir)
            else:
                encoded_path = urllib.parse.quote(abs_path, safe="/")
                url = f"{LIVIA_ORIGIN}/?file={encoded_path}&win={nonce}{hash_suffix}"
                proc = launch_url(browser, url, None, profile_dir)

        if foreground:
            sessions.append({
                "proc": proc,
                "profile_dir": profile_dir,
                "sudo_staging_dir": sudo_staging_dir,
                "cleaned": False,
            })

    if foreground and sessions:
        return wait_foreground_sessions(sessions, user_pw)

    return 1 if invalid_count and not sessions and not classified_targets else 0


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

export function generateSudoSymlinkCommand(): string {
  return 'sudo ln -sf "$HOME/.local/bin/livia-open" /usr/local/bin/livia-open && echo "livia-open abilitato anche sotto sudo (/usr/local/bin/livia-open)"';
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
    '',
    '[apri-drive]',
    'md txt tex py json c html = livia-open -d {id}',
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
  allowFullFilesystem?: boolean;
}): string {
  const allowFullFs = params.allowFullFilesystem !== false;
  const script = generateLocalBridgePythonScript({
    port: params.port,
    token: params.token,
    origin: params.origin,
    allowFullFilesystem: allowFullFs,
  });
  const b64 = encodeUtf8Base64(script);
  const openScript = generateLiviaOpenPythonScript({
    port: params.port,
    origin: params.appUrl || params.origin,
  });
  const openB64 = encodeUtf8Base64(openScript);
  return [
    'mkdir -p ~/.local/bin',
    '(systemctl --user stop livia-bridge.service 2>/dev/null || true)',
    '(pkill -f "[l]ivia-bridge.py" 2>/dev/null || true)',
    '([ -d ~/.local/bin/livia-open ] && rmdir ~/.local/bin/livia-open 2>/dev/null || true)',
    `printf '%s' '${b64}' | base64 -d > ~/.local/bin/livia-bridge.py`,
    'chmod 700 ~/.local/bin/livia-bridge.py',
    `printf '%s' '${openB64}' | base64 -d > ~/.local/bin/livia-open`,
    'chmod 700 ~/.local/bin/livia-open',
    'nohup python3 ~/.local/bin/livia-bridge.py >/tmp/livia-bridge.log 2>&1 &',
    `sleep 0.4 && echo "LiViA Bridge (${allowFullFs ? 'Full-FS' : 'HOME-only'}) + livia-open pronti in ~/.local/bin (127.0.0.1:${params.port})"`,
  ].join(' && ');
}

export function generateSystemdInstallCommand(params: {
  port: number;
  token: string;
  origin: string;
  appUrl?: string;
  allowFullFilesystem?: boolean;
}): string {
  const allowFullFs = params.allowFullFilesystem !== false;
  const script = generateLocalBridgePythonScript({
    port: params.port,
    token: params.token,
    origin: params.origin,
    allowFullFilesystem: allowFullFs,
  });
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
    `Environment=LIVIA_ALLOW_FULL_FS=${allowFullFs ? '1' : '0'}`,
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
    '(systemctl --user stop livia-bridge.service 2>/dev/null || true)',
    '(pkill -f "[l]ivia-bridge.py" 2>/dev/null || true)',
    '([ -d ~/.local/bin/livia-open ] && rmdir ~/.local/bin/livia-open 2>/dev/null || true)',
    `printf '%s' '${b64}' | base64 -d > ~/.local/bin/livia-bridge.py`,
    'chmod 700 ~/.local/bin/livia-bridge.py',
    `printf '%s' '${openB64}' | base64 -d > ~/.local/bin/livia-open`,
    'chmod 700 ~/.local/bin/livia-open',
    `printf '%s' '${unitB64}' | base64 -d > ~/.config/systemd/user/livia-bridge.service`,
    'systemctl --user daemon-reload',
    'systemctl --user enable livia-bridge.service',
    'systemctl --user restart livia-bridge.service',
    'systemctl --user --no-pager status livia-bridge.service | head -n 5',
  ].join(' && ');
}

export function downloadLocalBridgeScript(params: {
  port: number;
  token: string;
  origin: string;
  allowFullFilesystem?: boolean;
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
