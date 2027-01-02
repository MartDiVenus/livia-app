import firebaseConfig from '../../firebase-applet-config.json';
import { convertGoogleDocsHtmlToMarkdown, convertMarkdownToGoogleDocsHtml } from './googleDocsHelper';
import { FileFormat } from '../types';

export interface User {
  displayName: string | null;
  email: string | null;
}

let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt: number | null = null;
let gTokenClient: any = null;
let silentRefreshInFlight: Promise<{ user: User; accessToken: string } | null> | null = null;
let lastSilentFailureAt = 0;

const GOOGLE_CLIENT_ID = firebaseConfig.oAuthClientId || '769681664076-3ebt1mbs441st94b83m3r3b9ms3d3aie.apps.googleusercontent.com';
const DRIVE_SCOPES =
  'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/documents https://www.googleapis.com/auth/documents.readonly https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email';
const DRIVE_TOKEN_CACHE_KEY = 'livia_drive_token_cache_v1';
const DRIVE_LAST_EMAIL_KEY = 'livia_drive_last_email';
const DRIVE_LOGOUT_EVENT_KEY = 'livia_drive_logout_ts_v1';
const TOKEN_EXPIRY_SAFETY_MARGIN_MS = 60_000; // 60s before Google's real token expiry
const PROACTIVE_REFRESH_LEAD_MS = 4 * 60_000; // Proactively refresh ~4 min before expiry
const SILENT_FAILURE_COOLDOWN_MS = 45_000;

interface StoredDriveTokenCache {
  token: string;
  expiresAt: number;
  email?: string | null;
  displayName?: string | null;
}

export interface DriveTokenMeta {
  token: string;
  expiresAt: number;
  remainingMinutes: number;
  email: string | null;
  displayName: string | null;
}

function readValidCachedDriveToken(): StoredDriveTokenCache | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(DRIVE_TOKEN_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDriveTokenCache;
    if (!parsed?.token || typeof parsed.expiresAt !== 'number' || !Number.isFinite(parsed.expiresAt)) {
      localStorage.removeItem(DRIVE_TOKEN_CACHE_KEY);
      return null;
    }
    if (Date.now() >= parsed.expiresAt - TOKEN_EXPIRY_SAFETY_MARGIN_MS) {
      localStorage.removeItem(DRIVE_TOKEN_CACHE_KEY);
      try {
        if (sessionStorage.getItem('livia_drive_access_token') === parsed.token) {
          sessionStorage.removeItem('livia_drive_access_token');
        }
      } catch {}
      if (cachedAccessToken === parsed.token) {
        cachedAccessToken = null;
        cachedTokenExpiresAt = null;
      }
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getDriveTokenMeta(): DriveTokenMeta | null {
  const shared = readValidCachedDriveToken();
  if (shared) {
    cachedAccessToken = shared.token;
    cachedTokenExpiresAt = shared.expiresAt;
    return {
      token: shared.token,
      expiresAt: shared.expiresAt,
      remainingMinutes: Math.max(0, Math.round((shared.expiresAt - Date.now()) / 60_000)),
      email: shared.email ?? null,
      displayName: shared.displayName ?? null,
    };
  }
  if (
    cachedAccessToken &&
    cachedTokenExpiresAt &&
    Date.now() < cachedTokenExpiresAt - TOKEN_EXPIRY_SAFETY_MARGIN_MS
  ) {
    return {
      token: cachedAccessToken,
      expiresAt: cachedTokenExpiresAt,
      remainingMinutes: Math.max(0, Math.round((cachedTokenExpiresAt - Date.now()) / 60_000)),
      email: null,
      displayName: null,
    };
  }
  return null;
}

export function persistDriveToken(token: string, expiresInSec?: number, user?: User | null): void {
  const existing = readValidCachedDriveToken();
  let computedExpiresAt: number;
  if (typeof expiresInSec === 'number' && Number.isFinite(expiresInSec) && expiresInSec > 60) {
    // Fresh token from Google OAuth: honor Google's exact expires_in (capped at 3600s)
    computedExpiresAt = Date.now() + Math.min(expiresInSec, 3600) * 1000;
  } else if (existing && existing.token === token && existing.expiresAt > Date.now()) {
    // Re-hydrating or updating user profile for the SAME token: NEVER artificially extend expiresAt!
    computedExpiresAt = existing.expiresAt;
  } else if (cachedAccessToken === token && cachedTokenExpiresAt && cachedTokenExpiresAt > Date.now()) {
    computedExpiresAt = cachedTokenExpiresAt;
  } else {
    computedExpiresAt = Date.now() + 55 * 60 * 1000;
  }

  cachedAccessToken = token;
  cachedTokenExpiresAt = computedExpiresAt;

  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem('livia_drive_access_token', token);
  } catch {}
  try {
    const payload: StoredDriveTokenCache = {
      token,
      expiresAt: computedExpiresAt,
      email: user?.email ?? existing?.email ?? null,
      displayName: user?.displayName ?? existing?.displayName ?? null,
    };
    localStorage.setItem(DRIVE_TOKEN_CACHE_KEY, JSON.stringify(payload));
    if (payload.email) {
      localStorage.setItem(DRIVE_LAST_EMAIL_KEY, payload.email);
    }
  } catch {}
}

export function invalidateStoredDriveToken(clearEmailHint = false, broadcastLogout = false): void {
  cachedAccessToken = null;
  cachedTokenExpiresAt = null;
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem('livia_drive_access_token');
  } catch {}
  try {
    localStorage.removeItem(DRIVE_TOKEN_CACHE_KEY);
    if (clearEmailHint) {
      localStorage.removeItem(DRIVE_LAST_EMAIL_KEY);
    }
    if (broadcastLogout) {
      localStorage.setItem(DRIVE_LOGOUT_EVENT_KEY, String(Date.now()));
    }
  } catch {}
}

export function hasSavedDriveAccountHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(localStorage.getItem(DRIVE_LAST_EMAIL_KEY));
  } catch {
    return false;
  }
}

export function subscribeDriveSessionSync(
  onTokenUpdated: (user: User, token: string, expiresAt: number) => void,
  onSignedOut: () => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (event.key === DRIVE_LOGOUT_EVENT_KEY) {
      cachedAccessToken = null;
      cachedTokenExpiresAt = null;
      try {
        sessionStorage.removeItem('livia_drive_access_token');
      } catch {}
      onSignedOut();
      return;
    }
    if (event.key === DRIVE_TOKEN_CACHE_KEY) {
      const fresh = readValidCachedDriveToken();
      if (!fresh) {
        cachedAccessToken = null;
        cachedTokenExpiresAt = null;
        try {
          sessionStorage.removeItem('livia_drive_access_token');
        } catch {}
        onSignedOut();
        return;
      }
      cachedAccessToken = fresh.token;
      cachedTokenExpiresAt = fresh.expiresAt;
      try {
        sessionStorage.setItem('livia_drive_access_token', fresh.token);
      } catch {}
      onTokenUpdated(
        {
          displayName: fresh.displayName || 'Utente Google',
          email: fresh.email || null,
        },
        fresh.token,
        fresh.expiresAt
      );
    }
  };
  window.addEventListener('storage', handleStorage);
  return () => window.removeEventListener('storage', handleStorage);
}

function loadGsiScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') return resolve();
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return reject(new Error("Modalità offline: Google Drive richiede connessione internet."));
    }
    if ((window as any).google?.accounts?.oauth2) return resolve();

    const existing = document.getElementById('gsi-client-script') as HTMLScriptElement | null;
    if (existing) {
      let attempts = 0;
      const poll = window.setInterval(() => {
        attempts += 1;
        if ((window as any).google?.accounts?.oauth2) {
          window.clearInterval(poll);
          resolve();
        } else if (attempts >= 35) {
          window.clearInterval(poll);
          reject(new Error("Impossibile caricare il modulo Google Identity Services."));
        }
      }, 100);
      return;
    }

    const script = document.createElement('script');
    script.id = 'gsi-client-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Impossibile caricare il modulo Google Identity Services."));
    document.head.appendChild(script);
  });
}

function getUserInfo(token: string): Promise<User> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return Promise.resolve({ displayName: 'Utente Google (Offline)', email: null });
  }
  return fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${token}` }
  })
  .then(async (res) => {
    if (res.status === 401) {
      invalidateStoredDriveToken(false, false);
      throw new Error('UNAUTHORIZED_TOKEN');
    }
    return res.json();
  })
  .then(data => ({
    displayName: data.name || data.given_name || 'Utente Google',
    email: data.email || null
  }));
}

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  let disposed = false;
  let refreshTimer: number | null = null;

  const clearRefreshTimer = () => {
    if (refreshTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(refreshTimer);
      refreshTimer = null;
    }
  };

  const scheduleProactiveRefresh = () => {
    clearRefreshTimer();
    if (disposed || typeof window === 'undefined') return;
    const meta = getDriveTokenMeta();
    if (!meta) return;
    const delayMs = Math.max(15_000, meta.expiresAt - Date.now() - PROACTIVE_REFRESH_LEAD_MS);
    refreshTimer = window.setTimeout(async () => {
      if (disposed) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        // Defer silent renewal until user focuses/returns to the tab
        return;
      }
      const refreshed = await trySilentDriveSignIn(4500, { forceAttempt: false, forceRefresh: true });
      if (!disposed && refreshed?.accessToken) {
        if (onAuthSuccess) onAuthSuccess(refreshed.user, refreshed.accessToken);
        scheduleProactiveRefresh();
      }
    }, delayMs);
  };

  const handleVisibilityOrFocus = () => {
    if (disposed || typeof navigator === 'undefined' || !navigator.onLine) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const meta = getDriveTokenMeta();
    if (meta) {
      const remainingMs = meta.expiresAt - Date.now();
      if (remainingMs <= PROACTIVE_REFRESH_LEAD_MS + 60_000) {
        void trySilentDriveSignIn(4500, { forceAttempt: false, forceRefresh: true }).then((refreshed) => {
          if (!disposed && refreshed?.accessToken) {
            if (onAuthSuccess) onAuthSuccess(refreshed.user, refreshed.accessToken);
            scheduleProactiveRefresh();
          }
        });
      } else if (refreshTimer === null) {
        scheduleProactiveRefresh();
      }
    } else if (hasSavedDriveAccountHint()) {
      void trySilentDriveSignIn(4500, { forceAttempt: false }).then((refreshed) => {
        if (!disposed && refreshed?.accessToken) {
          if (onAuthSuccess) onAuthSuccess(refreshed.user, refreshed.accessToken);
          scheduleProactiveRefresh();
        }
      });
    }
  };

  // Subscribe to cross-window login / refresh / logout events immediately
  const unsubSync = subscribeDriveSessionSync(
    (user, token) => {
      if (disposed) return;
      if (onAuthSuccess) onAuthSuccess(user, token);
      scheduleProactiveRefresh();
    },
    () => {
      if (disposed) return;
      clearRefreshTimer();
      if (onAuthFailure) onAuthFailure();
    }
  );

  if (typeof window !== 'undefined') {
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
  }

  const cleanup = () => {
    disposed = true;
    clearRefreshTimer();
    unsubSync();
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    }
  };

  // Never issue network OAuth profile requests while offline
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (onAuthFailure) onAuthFailure();
    return cleanup;
  }

  // 1. Parse URL hash for OAuth tokens if returning from mobile redirect flow
  if (typeof window !== 'undefined') {
    const hash = window.location.hash;
    if (hash && hash.includes('access_token=')) {
      const params = new URLSearchParams(hash.substring(1));
      const token = params.get('access_token');
      const expiresIn = Number(params.get('expires_in') || 0);
      if (token) {
        persistDriveToken(token, expiresIn || undefined);
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        getUserInfo(token)
          .then((user) => {
            if (disposed) return;
            persistDriveToken(token, undefined, user);
            if (onAuthSuccess) onAuthSuccess(user, token);
            scheduleProactiveRefresh();
          })
          .catch(() => {
            if (!disposed && onAuthFailure) onAuthFailure();
          });
        return cleanup;
      }
    }
  }

  // 2. Restore from shared localStorage cache (validates real expiresAt; enables 0-click livia-open -d {id})
  if (typeof window !== 'undefined') {
    const sharedCache = readValidCachedDriveToken();
    if (sharedCache?.token) {
      cachedAccessToken = sharedCache.token;
      cachedTokenExpiresAt = sharedCache.expiresAt;
      try {
        sessionStorage.setItem('livia_drive_access_token', sharedCache.token);
      } catch {}

      // Optimistically hydrate immediately if user info is already cached (0-delay UI + 0-click POSIX/ID)
      if (sharedCache.displayName || sharedCache.email) {
        if (onAuthSuccess) {
          onAuthSuccess(
            {
              displayName: sharedCache.displayName || 'Utente Google',
              email: sharedCache.email || null,
            },
            sharedCache.token
          );
        }
        scheduleProactiveRefresh();
      }

      // Validate token asynchronously without artificially extending its real expiresAt
      getUserInfo(sharedCache.token)
        .then((user) => {
          if (disposed) return;
          persistDriveToken(sharedCache.token, undefined, user);
          if (onAuthSuccess) onAuthSuccess(user, sharedCache.token);
          scheduleProactiveRefresh();
        })
        .catch((err) => {
          if (disposed) return;
          if (err?.message === 'UNAUTHORIZED_TOKEN') {
            // Token revoked/expired early: attempt silent refresh seamlessly before declaring signed-out
            void trySilentDriveSignIn(4500, { forceAttempt: false }).then((refreshed) => {
              if (disposed) return;
              if (refreshed?.accessToken) {
                if (onAuthSuccess) onAuthSuccess(refreshed.user, refreshed.accessToken);
                scheduleProactiveRefresh();
              } else if (onAuthFailure) {
                onAuthFailure();
              }
            });
            return;
          }
          if (!(sharedCache.displayName || sharedCache.email) && onAuthFailure) {
            onAuthFailure();
          }
        });
      return cleanup;
    }

    // 3. No valid cached token, but user was previously connected (did not click Sign Out): try silent renewal once
    if (hasSavedDriveAccountHint()) {
      void trySilentDriveSignIn(4500, { forceAttempt: false }).then((refreshed) => {
        if (disposed) return;
        if (refreshed?.accessToken) {
          if (onAuthSuccess) onAuthSuccess(refreshed.user, refreshed.accessToken);
          scheduleProactiveRefresh();
        } else if (onAuthFailure) {
          onAuthFailure();
        }
      });
      return cleanup;
    }
  }

  if (onAuthFailure) onAuthFailure();
  return cleanup;
};

/**
 * Attempts a non-interactive (silent) Google Drive OAuth token refresh.
 * Deduplicated via single-flight promise so concurrent callers never spawn parallel GSI calls.
 * Returns { user, accessToken } on success, or null cleanly if user interaction is required.
 */
export const trySilentDriveSignIn = async (
  timeoutMs = 4500,
  options?: { forceAttempt?: boolean; forceRefresh?: boolean }
): Promise<{ user: User; accessToken: string } | null> => {
  if (typeof window === 'undefined') return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  // Fast path: already have a valid non-expired token in shared PWA cache
  if (!options?.forceRefresh) {
    const meta = getDriveTokenMeta();
    if (meta && meta.expiresAt - Date.now() > TOKEN_EXPIRY_SAFETY_MARGIN_MS) {
      if (meta.email || meta.displayName) {
        return {
          user: { displayName: meta.displayName || 'Utente Google', email: meta.email },
          accessToken: meta.token,
        };
      }
      try {
        const user = await getUserInfo(meta.token);
        persistDriveToken(meta.token, undefined, user);
        return { user, accessToken: meta.token };
      } catch {
        invalidateStoredDriveToken(false, false);
      }
    }
  }

  // Single-flight deduplication across concurrent Drive operations
  if (silentRefreshInFlight) {
    return silentRefreshInFlight;
  }

  // Prevent hammering Google GSI on background focus/visibility events right after a failed attempt
  if (!options?.forceAttempt && Date.now() - lastSilentFailureAt < SILENT_FAILURE_COOLDOWN_MS) {
    return null;
  }

  let emailHint: string | undefined;
  try {
    emailHint = localStorage.getItem(DRIVE_LAST_EMAIL_KEY) || undefined;
  } catch {}

  const runSilent = async (): Promise<{ user: User; accessToken: string } | null> => {
    try {
      await loadGsiScript();
    } catch {
      lastSilentFailureAt = Date.now();
      return null;
    }

    const google = (window as any).google;
    if (!google?.accounts?.oauth2) {
      lastSilentFailureAt = Date.now();
      return null;
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (val: { user: User; accessToken: string } | null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (val) {
          lastSilentFailureAt = 0;
        } else {
          lastSilentFailureAt = Date.now();
        }
        resolve(val);
      };

      const timer = window.setTimeout(() => finish(null), timeoutMs);

      try {
        const clientConfig: any = {
          client_id: GOOGLE_CLIENT_ID,
          scope: DRIVE_SCOPES,
          callback: async (resp: any) => {
            if (!resp || resp.error !== undefined || !resp.access_token) {
              finish(null);
              return;
            }
            const expiresIn = Number(resp.expires_in || 0);
            persistDriveToken(resp.access_token, expiresIn || 3600);
            try {
              const user = await getUserInfo(resp.access_token);
              persistDriveToken(resp.access_token, undefined, user);
              finish({ user, accessToken: resp.access_token });
            } catch {
              finish({
                user: { displayName: 'Utente Google', email: emailHint || null },
                accessToken: resp.access_token,
              });
            }
          },
          error_callback: () => {
            finish(null);
          },
        };
        if (emailHint) {
          clientConfig.hint = emailHint;
        }

        const silentClient = google.accounts.oauth2.initTokenClient(clientConfig);
        silentClient.requestAccessToken({ prompt: 'none' });
      } catch {
        finish(null);
      }
    });
  };

  silentRefreshInFlight = runSilent().finally(() => {
    silentRefreshInFlight = null;
  });

  return silentRefreshInFlight;
};

/**
 * Returns an immediately valid Google Drive access token from the shared Chrome profile cache,
 * or transparently attempts a single-flight silent refresh if missing/expired.
 */
export const ensureFreshDriveToken = async (
  options?: { forceRefresh?: boolean; timeoutMs?: number }
): Promise<{ user: User; accessToken: string } | null> => {
  if (!options?.forceRefresh) {
    const meta = getDriveTokenMeta();
    if (meta) {
      return {
        user: { displayName: meta.displayName || 'Utente Google', email: meta.email },
        accessToken: meta.token,
      };
    }
  }
  return trySilentDriveSignIn(options?.timeoutMs ?? 4500, {
    forceAttempt: true,
    forceRefresh: Boolean(options?.forceRefresh),
  });
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  if (typeof window === 'undefined') return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error("Modalità offline: Google Drive richiede connessione internet.");
  }

  await loadGsiScript();
  const google = (window as any).google;
  if (!google?.accounts?.oauth2) {
    throw new Error("Client Google OAuth non caricato.");
  }

  let emailHint: string | undefined;
  try {
    emailHint = localStorage.getItem(DRIVE_LAST_EMAIL_KEY) || undefined;
  } catch {}

  return new Promise((resolve, reject) => {
    try {
      const isMobileCache = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|CrOS/i.test(navigator.userAgent || '');

      const config: any = {
        client_id: GOOGLE_CLIENT_ID,
        scope: DRIVE_SCOPES,
        callback: async (resp: any) => {
          if (resp.error !== undefined) {
            reject(new Error("Autorizzazione negata o annullata: " + (resp.error_description || resp.error)));
            return;
          }
          const expiresIn = Number(resp.expires_in || 0);
          lastSilentFailureAt = 0;
          persistDriveToken(resp.access_token, expiresIn || 3600);

          try {
            const user = await getUserInfo(resp.access_token);
            persistDriveToken(resp.access_token, undefined, user);
            resolve({ user, accessToken: resp.access_token });
          } catch {
            resolve({ user: { displayName: 'Utente Google', email: emailHint || null }, accessToken: resp.access_token });
          }
        },
        error_callback: (err: any) => {
          reject(new Error("Autorizzazione annullata o popup bloccato: " + (err?.type || 'errore')));
        },
      };

      if (emailHint) {
        config.hint = emailHint;
      }

      if (isMobileCache) {
        config.ux_mode = 'redirect';
        config.redirect_uri = window.location.origin;
      }

      gTokenClient = google.accounts.oauth2.initTokenClient(config);
      gTokenClient.requestAccessToken({ prompt: '' });
    } catch (e) {
      reject(e);
    }
  });
};

export const getAccessToken = (): string | null => {
  // Authoritative check against shared localStorage cache first (respects cross-window expiry & logout)
  if (typeof window !== 'undefined') {
    let storageAvailable = true;
    try {
      void localStorage.getItem(DRIVE_TOKEN_CACHE_KEY);
    } catch {
      storageAvailable = false;
    }

    if (storageAvailable) {
      const shared = readValidCachedDriveToken();
      if (shared?.token) {
        cachedAccessToken = shared.token;
        cachedTokenExpiresAt = shared.expiresAt;
        try {
          sessionStorage.setItem('livia_drive_access_token', shared.token);
        } catch {}
        return shared.token;
      }
      // Shared cache is empty or expired -> never resurrect an orphaned in-memory or sessionStorage token
      cachedAccessToken = null;
      cachedTokenExpiresAt = null;
      try {
        sessionStorage.removeItem('livia_drive_access_token');
      } catch {}
      return null;
    }
  }

  // Fallback to in-memory token ONLY when localStorage is unavailable and timestamp is still valid
  if (
    cachedAccessToken &&
    cachedTokenExpiresAt &&
    Date.now() < cachedTokenExpiresAt - TOKEN_EXPIRY_SAFETY_MARGIN_MS
  ) {
    return cachedAccessToken;
  }

  cachedAccessToken = null;
  cachedTokenExpiresAt = null;
  return null;
};

export const logout = async () => {
  lastSilentFailureAt = 0;
  invalidateStoredDriveToken(true, true);
};

// --- Google Drive API Operations ---

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  version?: string;
  headRevisionId?: string;
  parents?: string[];
  capabilities?: {
    canEdit?: boolean;
  };
}

export interface DriveRemoteMetadata {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string | null;
  version: string | null;
  headRevisionId: string | null;
  canEdit: boolean;
  parents?: string[];
  lastModifyingUser?: {
    displayName?: string;
    emailAddress?: string;
  } | null;
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  } | null;
}

export interface DriveConflictInfo {
  fileId: string;
  filename: string;
  mimeType: string;
  parentFolderId: string | null;
  baseModifiedTime: string | null;
  baseVersion: string | null;
  remoteModifiedTime: string | null;
  remoteVersion: string | null;
  remoteAuthorName: string | null;
  remoteAuthorEmail: string | null;
}

export const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function isDocxDriveFile(
  mimeType?: string | null,
  filename?: string | null
): boolean {
  if (mimeType === DOCX_MIME_TYPE) return true;
  if (filename && filename.trim().toLowerCase().endsWith('.docx')) return true;
  return false;
}

const UNSUPPORTED_GOOGLE_MIME_LABELS: Record<string, { it: string; en: string }> = {
  'application/vnd.google-apps.folder': { it: 'una cartella Google Drive', en: 'a Google Drive folder' },
  'application/vnd.google-apps.spreadsheet': { it: 'un foglio Google Fogli (Sheets)', en: 'a Google Sheets spreadsheet' },
  'application/vnd.google-apps.presentation': { it: 'una presentazione Google Presentazioni (Slides)', en: 'a Google Slides presentation' },
  'application/vnd.google-apps.form': { it: 'un modulo Google Moduli (Forms)', en: 'a Google Form' },
  'application/vnd.google-apps.drawing': { it: 'un disegno Google Disegni', en: 'a Google Drawing' },
  'application/vnd.google-apps.map': { it: 'una mappa Google My Maps', en: 'a Google My Map' },
  'application/vnd.google-apps.site': { it: 'un sito Google Sites', en: 'a Google Site' },
  'application/vnd.google-apps.jam': { it: 'una lavagna Google Jamboard', en: 'a Google Jamboard' },
  'application/vnd.google-apps.script': { it: 'uno script Google Apps Script', en: 'a Google Apps Script project' },
};

export function isBlockedDriveFile(
  mimeType?: string | null,
  filename?: string | null
): boolean {
  if (isDocxDriveFile(mimeType, filename)) return true;
  if (
    mimeType &&
    mimeType.startsWith('application/vnd.google-apps.') &&
    mimeType !== 'application/vnd.google-apps.document'
  ) {
    return true;
  }
  return false;
}

export function getBlockedDriveFileMessage(
  mimeType?: string | null,
  filename?: string | null,
  lang: 'it' | 'en' = 'it'
): string {
  const displayName = filename || 'file';
  if (isDocxDriveFile(mimeType, filename)) {
    return lang === 'it'
      ? `"${displayName}" è un file binario Microsoft Word (.docx) e non può essere aperto su Google Drive in LiViA (bloccato per evitare la corruzione o perdita di formattazione del documento).`
      : `"${displayName}" is a binary Microsoft Word (.docx) file and cannot be opened on Google Drive in LiViA (blocked to prevent formatting loss or file corruption).`;
  }
  const resolvedMime = mimeType || '';
  const label = UNSUPPORTED_GOOGLE_MIME_LABELS[resolvedMime] || {
    it: `un file proprietario Google (${resolvedMime.replace('application/vnd.google-apps.', '')})`,
    en: `a proprietary Google file (${resolvedMime.replace('application/vnd.google-apps.', '')})`,
  };
  return lang === 'it'
    ? `"${displayName}" è ${label.it} e non può essere aperto come file di testo in LiViA.`
    : `"${displayName}" is ${label.en} and cannot be opened as a text file in LiViA.`;
}

export function assertSupportedDriveFile(
  mimeType?: string | null,
  filename?: string | null,
  lang: 'it' | 'en' = 'it'
): void {
  if (!isBlockedDriveFile(mimeType, filename)) return;
  const err = new Error(getBlockedDriveFileMessage(mimeType, filename, lang));
  (err as any).code = isDocxDriveFile(mimeType, filename)
    ? 'UNSUPPORTED_DRIVE_DOCX'
    : 'UNSUPPORTED_GOOGLE_MIME';
  (err as any).mimeType = mimeType || '';
  (err as any).fileName = filename || '';
  throw err;
}

export function buildConflictCopyFilename(filename: string, lang: 'it' | 'en' = 'it'): string {
  const suffix = lang === 'it' ? '_conflitto' : '_conflict';
  const trimmed = (filename || 'document.txt').trim();
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot > 0) {
    return `${trimmed.slice(0, lastDot)}${suffix}${trimmed.slice(lastDot)}`;
  }
  return `${trimmed}${suffix}`;
}

export async function fetchDriveFileMetadata(
  accessToken: string,
  fileId: string,
  lang: 'it' | 'en' = 'it'
): Promise<DriveRemoteMetadata> {
  const fields =
    'id,name,mimeType,modifiedTime,version,headRevisionId,parents,capabilities(canEdit),lastModifyingUser(displayName,emailAddress),shortcutDetails';
  const metaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent(fields)}&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (metaRes.status === 401) {
    invalidateStoredDriveToken(false);
    const err = new Error(
      lang === 'it'
        ? "Sessione Google Drive scaduta. Effettua nuovamente l'accesso."
        : 'Google Drive session expired. Please sign in again.'
    );
    (err as any).code = 'NO_DRIVE_AUTH';
    throw err;
  }

  if (!metaRes.ok) {
    const err = new Error(
      lang === 'it'
        ? `File Google Drive non trovato o permessi insufficienti (ID: ${fileId}).`
        : `Google Drive file not found or insufficient permissions (ID: ${fileId}).`
    );
    (err as any).status = metaRes.status;
    throw err;
  }

  const raw = await metaRes.json();
  return {
    id: raw.id || fileId,
    name: raw.name || `drive_${fileId.slice(0, 8)}.txt`,
    mimeType: raw.mimeType || 'text/plain',
    modifiedTime: raw.modifiedTime || null,
    version: raw.version !== undefined && raw.version !== null ? String(raw.version) : null,
    headRevisionId: raw.headRevisionId || null,
    canEdit: raw.capabilities?.canEdit !== false,
    parents: Array.isArray(raw.parents) ? raw.parents : undefined,
    lastModifyingUser: raw.lastModifyingUser || null,
    shortcutDetails: raw.shortcutDetails || null,
  };
}

export function hasDriveVersionConflict(
  baseline: {
    baseModifiedTime?: string | null;
    baseVersion?: string | null;
    headRevisionId?: string | null;
  } | null | undefined,
  remoteMeta: Pick<DriveRemoteMetadata, 'modifiedTime' | 'version' | 'headRevisionId'>
): boolean {
  if (!baseline) return false;
  // Prefer headRevisionId when both sides have it (strictly content revisions, immune to metadata-only changes like starring)
  if (baseline.headRevisionId && remoteMeta.headRevisionId) {
    if (baseline.headRevisionId !== remoteMeta.headRevisionId) return true;
  }
  // Compare modifiedTime (works for both binary/text files and Google Docs)
  if (baseline.baseModifiedTime && remoteMeta.modifiedTime) {
    if (baseline.baseModifiedTime !== remoteMeta.modifiedTime) return true;
    return false;
  }
  // Fallback to Drive version counter only when modifiedTime is absent
  if (baseline.baseVersion && remoteMeta.version) {
    return String(baseline.baseVersion) !== String(remoteMeta.version);
  }
  return false;
}

export async function listDriveFiles(accessToken: string, folderId: string = 'root'): Promise<DriveFile[]> {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const fields = encodeURIComponent('files(id,name,mimeType,modifiedTime,version,headRevisionId,parents,capabilities(canEdit))');
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&orderBy=name&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    if (res.status === 401) {
      invalidateStoredDriveToken(false, false);
      const authErr = new Error('Sessione Google Drive scaduta.');
      (authErr as any).code = 'NO_DRIVE_AUTH';
      throw authErr;
    }
    const errText = await res.text();
    console.error('Errore listDriveFiles:', errText);
    throw new Error('Errore nel recupero dei file da Google Drive™');
  }
  const data = await res.json();
  
  // Deduplicate files by ID to prevent duplicate keys
  const rawFiles: DriveFile[] = data.files || [];
  const fileMap = new Map<string, DriveFile>();
  for (const f of rawFiles) {
    if (f.id && !fileMap.has(f.id)) {
      fileMap.set(f.id, f);
    }
  }
  const files = Array.from(fileMap.values());

  return files.sort((a, b) => {
    const aIsFolder = a.mimeType === 'application/vnd.google-apps.folder';
    const bIsFolder = b.mimeType === 'application/vnd.google-apps.folder';
    if (aIsFolder && !bIsFolder) return -1;
    if (!aIsFolder && bIsFolder) return 1;
    return a.name.localeCompare(b.name);
  });
}

export async function createDriveFolder(
  accessToken: string,
  folderName: string,
  parentFolderId?: string | null
): Promise<{ id: string; name: string }> {
  const metadata: any = {
    name: folderName,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentFolderId) {
    metadata.parents = [parentFolderId];
  }

  const res = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify(metadata),
  });

  if (!res.ok) {
    if (res.status === 401) {
      invalidateStoredDriveToken(false, false);
      const authErr = new Error('Sessione Google Drive scaduta.');
      (authErr as any).code = 'NO_DRIVE_AUTH';
      throw authErr;
    }
    const errText = await res.text();
    console.error('Errore createDriveFolder:', errText);
    throw new Error('Errore nella creazione della cartella su Google Drive™');
  }

  const data = await res.json();
  return { id: data.id, name: data.name };
}

/**
 * Returns the standard MIME type for a given filename or file extension.
 * Essential for Google Drive and Google Docs to trigger native Markdown preview and inline editing for .md files.
 */
export function getMimeTypeForFilename(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'md':
    case 'markdown':
      return 'text/markdown';
    case 'txt':
      return 'text/plain';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'html':
    case 'htm':
      return 'text/html';
    case 'json':
      return 'application/json';
    case 'xml':
      return 'application/xml';
    case 'csv':
      return 'text/csv';
    case 'css':
      return 'text/css';
    case 'js':
    case 'mjs':
      return 'text/javascript';
    case 'ts':
      return 'text/typescript';
    case 'py':
      return 'text/x-python';
    case 'tex':
      return 'text/x-tex';
    case 'sh':
    case 'bash':
      return 'text/x-shellscript';
    case 'c':
    case 'cpp':
    case 'h':
    case 'hpp':
      return 'text/x-c';
    case 'java':
      return 'text/x-java-source';
    case 'sql':
      return 'application/sql';
    case 'rs':
      return 'text/rust';
    case 'go':
      return 'text/x-go';
    default:
      return 'text/plain';
  }
}

/**
 * Heals Mojibake sequences (corrupted Italian accents and common typographical characters
 * caused by double-encoding or legacy Latin-1 / UTF-8 misinterpretation).
 */
export function fixMojibake(str: string): string {
  if (!str) return '';
  // Quick test: if string contains typical UTF-8 mojibake patterns
  if (!/[\u00C2\u00C3\u00E2]/.test(str)) {
    return str;
  }

  // 1. Try high-precision binary re-decoding (reverses Latin-1/Windows-1252 misinterpretations of UTF-8 byte streams)
  try {
    const bytes = Uint8Array.from(str, c => {
      const code = c.charCodeAt(0);
      if (code > 255) throw new Error('Not single byte');
      return code;
    });
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return decoded;
  } catch (_e) {
    // 2. Targeted regex substitution fallback for mixed or partially corrupted strings
    return str
      .replace(/Ã[\u00A0\s]/g, 'à')
      .replace(/Ã¨/g, 'è')
      .replace(/Ã©/g, 'é')
      .replace(/Ã¬/g, 'ì')
      .replace(/Ã²/g, 'ò')
      .replace(/Ã¹/g, 'ù')
      .replace(/Ã€/g, 'À')
      .replace(/Ãˆ/g, 'È')
      .replace(/Ã‰/g, 'É')
      .replace(/ÃŒ/g, 'Ì')
      .replace(/Ã’/g, 'Ò')
      .replace(/Ã™/g, 'Ù')
      .replace(/â€™/g, '’')
      .replace(/â€˜/g, '‘')
      .replace(/â€œ/g, '“')
      .replace(/â€\u009d/g, '”')
      .replace(/â€”/g, '—')
      .replace(/â€“/g, '–')
      .replace(/â‚¬/g, '€')
      .replace(/Â«/g, '«')
      .replace(/Â»/g, '»')
      .replace(/Â°/g, '°');
  }
}

export async function readFromDrive(
  accessToken: string,
  fileId: string,
  mimeType?: string,
  fileName?: string,
  lang: 'it' | 'en' = 'it'
): Promise<string> {
  // Block .docx and proprietary non-text Google formats across ALL Drive entry points
  assertSupportedDriveFile(mimeType, fileName, lang);

  // If it's a Google Docs document, export as text/html and convert to clean Markdown
  if (mimeType === 'application/vnd.google-apps.document') {
    const exportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/html`;
    const exportRes = await fetch(exportUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (exportRes.status === 401) {
      invalidateStoredDriveToken(false);
      const err = new Error(
        lang === 'it'
          ? "Sessione Google Drive scaduta. Effettua nuovamente l'accesso."
          : 'Google Drive session expired. Please sign in again.'
      );
      (err as any).code = 'NO_DRIVE_AUTH';
      throw err;
    }
    if (exportRes.ok) {
      const buffer = await exportRes.arrayBuffer();
      const html = new TextDecoder('utf-8').decode(buffer);
      return fixMojibake(convertGoogleDocsHtmlToMarkdown(html));
    }
  }

  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    if (res.status === 401) {
      invalidateStoredDriveToken(false);
      const err = new Error(
        lang === 'it'
          ? "Sessione Google Drive scaduta. Effettua nuovamente l'accesso."
          : 'Google Drive session expired. Please sign in again.'
      );
      (err as any).code = 'NO_DRIVE_AUTH';
      throw err;
    }
    const errText = await res.text();
    console.error('Errore readFromDrive:', errText);

    // Fallback: If error indicates fileNotDownloadable (e.g. Google Docs native doc when mimeType was omitted), export as HTML
    if (errText.includes('fileNotDownloadable') || errText.includes('Export with Docs Editors files')) {
      const exportHtmlUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/html`;
      const exportHtmlRes = await fetch(exportHtmlUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (exportHtmlRes.ok) {
        const buffer = await exportHtmlRes.arrayBuffer();
        const html = new TextDecoder('utf-8').decode(buffer);
        return fixMojibake(convertGoogleDocsHtmlToMarkdown(html));
      }
    }

    throw new Error(
      lang === 'it'
        ? 'Errore nel download del file da Google Drive™'
        : 'Error downloading file from Google Drive™'
    );
  }

  const buffer = await res.arrayBuffer();
  const rawText = new TextDecoder('utf-8').decode(buffer);
  return fixMojibake(rawText);
}

// --- Google Drive URL / File ID Resolution & Tracking ---

export interface ActiveDriveFileInfo {
  fileId: string;
  filename: string;
  mimeType: string;
  rawInput: string;
  baseModifiedTime?: string | null;
  baseVersion?: string | null;
  headRevisionId?: string | null;
  canEdit?: boolean;
  parentFolderId?: string | null;
}

export interface RecentDriveEntry {
  fileId: string;
  filename: string;
  mimeType: string;
  rawInput: string;
  lastOpened: number;
}

const RECENT_DRIVE_REFS_KEY = 'livia_drive_recent_refs';
const activeDriveFilesByFilename = new Map<string, ActiveDriveFileInfo>();
const activeDriveFilesById = new Map<string, ActiveDriveFileInfo>();

export function registerActiveDriveFile(info: ActiveDriveFileInfo): void {
  if (!info.fileId || !info.filename) return;
  activeDriveFilesByFilename.set(info.filename.toLowerCase(), info);
  activeDriveFilesById.set(info.fileId, info);
}

export function getActiveDriveInfoForFilename(filename: string): ActiveDriveFileInfo | null {
  if (!filename) return null;
  return activeDriveFilesByFilename.get(filename.toLowerCase()) || null;
}

export function getActiveDriveInfoById(fileId: string): ActiveDriveFileInfo | null {
  if (!fileId) return null;
  return activeDriveFilesById.get(fileId) || null;
}

export function getRecentDriveRefs(): RecentDriveEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(RECENT_DRIVE_REFS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addRecentDriveRef(entry: Omit<RecentDriveEntry, 'lastOpened'>): void {
  if (typeof window === 'undefined' || !entry.fileId) return;
  try {
    const current = getRecentDriveRefs().filter(item => item.fileId !== entry.fileId);
    const updated: RecentDriveEntry[] = [
      { ...entry, lastOpened: Date.now() },
      ...current,
    ].slice(0, 15);
    localStorage.setItem(RECENT_DRIVE_REFS_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage errors
  }
}

export function removeRecentDriveRef(fileId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const updated = getRecentDriveRefs().filter(item => item.fileId !== fileId);
    localStorage.setItem(RECENT_DRIVE_REFS_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
}

/**
 * Extracts a Google Drive / Google Docs File ID from:
 * - Full URLs: https://drive.google.com/file/d/<ID>/view..., https://docs.google.com/document/d/<ID>/edit..., https://drive.google.com/open?id=<ID>
 * - Explicit prefixes: gdrive:<ID_OR_URL>, drive:<ID_OR_URL>, gdoc:<ID_OR_URL>
 * - Raw Google Drive File IDs (20-65 chars alphanumeric with - or _, no slashes or dots)
 */
export function extractDriveFileId(rawInput: string): string | null {
  if (!rawInput) return null;
  let cleaned = rawInput.replace(/^["']|["']$/g, '').trim();
  if (!cleaned) return null;

  let hadExplicitPrefix = false;
  const prefixMatch = cleaned.match(/^(?:gdrive|drive|gdoc):(.*)$/i);
  if (prefixMatch) {
    hadExplicitPrefix = true;
    cleaned = prefixMatch[1].trim();
  }

  if (!cleaned) return null;

  // 1. Check if it's a Google Drive / Docs URL
  if (/^https?:\/\//i.test(cleaned) || /^(?:drive|docs)\.google\.com\//i.test(cleaned)) {
    const isGoogleDomain = /(?:drive|docs)\.google\.com/i.test(cleaned);
    if (!isGoogleDomain && !hadExplicitPrefix) return null;

    // Match /d/<ID> (e.g., /file/d/<ID>, /document/d/<ID>, /spreadsheets/d/<ID>, /presentation/d/<ID>)
    const dMatch = cleaned.match(/\/d\/([a-zA-Z0-9_-]{15,80})/);
    if (dMatch && dMatch[1]) return dMatch[1];

    // Match ?id=<ID> or &id=<ID>
    const idParamMatch = cleaned.match(/[?&]id=([a-zA-Z0-9_-]{15,80})/);
    if (idParamMatch && idParamMatch[1]) return idParamMatch[1];

    // Match /folders/<ID>
    const folderMatch = cleaned.match(/\/folders\/([a-zA-Z0-9_-]{15,80})/);
    if (folderMatch && folderMatch[1]) return folderMatch[1];

    return null;
  }

  // Reject POSIX paths or filenames with extensions/slashes
  if (cleaned.includes('/') || cleaned.includes('\\') || cleaned.includes('.') || cleaned.startsWith('~')) {
    return null;
  }

  // 2. If explicit prefix (gdrive:<ID>), accept any valid ID token of length 12..80
  if (hadExplicitPrefix && /^[a-zA-Z0-9_-]{12,80}$/.test(cleaned)) {
    return cleaned;
  }

  // 3. Raw Google Drive File ID heuristic (typically 25-44 chars, e.g. 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms)
  // Require length 20..65 and at least a mix of digits, uppercase+lowercase, or hyphen/underscore so plain words are not misclassified
  if (/^[a-zA-Z0-9_-]{20,65}$/.test(cleaned)) {
    const hasDigit = /\d/.test(cleaned);
    const hasMixedCase = /[a-z]/.test(cleaned) && /[A-Z]/.test(cleaned);
    const hasSpecial = /[-_]/.test(cleaned);
    if ((hasDigit && hasMixedCase) || (hasDigit && hasSpecial) || (hasMixedCase && hasSpecial) || cleaned.length >= 28) {
      return cleaned;
    }
  }

  return null;
}

export function isDriveReferenceLike(rawInput: string): boolean {
  return Boolean(extractDriveFileId(rawInput));
}

export function detectFormatFromDriveMeta(filename: string, mimeType?: string): FileFormat {
  if (mimeType === 'application/vnd.google-apps.document') {
    return 'md';
  }
  const ext = filename.includes('.') ? (filename.split('.').pop()?.toLowerCase() || 'txt') : 'txt';
  const formatMap: Record<string, FileFormat> = {
    txt: 'txt',
    md: 'md',
    markdown: 'md',
    docx: 'docx',
    json: 'json',
    xml: 'xml',
    py: 'py',
    kt: 'kt',
    js: 'js',
    mjs: 'js',
    ts: 'ts',
    tsx: 'ts',
    sh: 'bash',
    bash: 'bash',
    tex: 'tex',
    java: 'java',
    c: 'c',
    cpp: 'cpp',
    h: 'c',
    hpp: 'cpp',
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

export async function resolveAndReadDriveReference(
  rawInput: string,
  accessToken?: string | null,
  options?: { lang?: 'it' | 'en'; allowRawId?: boolean }
): Promise<{
  fileId: string;
  filename: string;
  content: string;
  format: FileFormat;
  mimeType: string;
  rawInput: string;
  modifiedTime: string | null;
  version: string | null;
  headRevisionId: string | null;
  canEdit: boolean;
  parentFolderId: string | null;
}> {
  const lang = options?.lang || 'it';
  const cleanedRaw = (rawInput || '').replace(/^["']|["']$/g, '').trim();
  let fileId = extractDriveFileId(cleanedRaw);
  if (!fileId && options?.allowRawId && /^[a-zA-Z0-9_-]{10,120}$/.test(cleanedRaw)) {
    fileId = cleanedRaw;
  }
  if (!fileId) {
    throw new Error(
      lang === 'it' ? 'URL o ID Google Drive non valido.' : 'Invalid Google Drive URL or ID.'
    );
  }

  const token = accessToken || getAccessToken();
  if (!token) {
    const err = new Error(
      lang === 'it'
        ? 'Autenticazione Google Drive richiesta per aprire questo file.'
        : 'Google Drive sign-in is required to open this file.'
    );
    (err as any).code = 'NO_DRIVE_AUTH';
    throw err;
  }

  let meta = await fetchDriveFileMetadata(token, fileId, lang);

  // Transparently follow a Google Drive shortcut to its target file (1 hop)
  if (meta.mimeType === 'application/vnd.google-apps.shortcut' && meta.shortcutDetails?.targetId) {
    fileId = meta.shortcutDetails.targetId;
    meta = await fetchDriveFileMetadata(token, fileId, lang);
  }

  const resolvedMime: string = meta.mimeType || 'text/plain';
  let resolvedName: string = meta.name || `drive_${fileId.slice(0, 8)}.txt`;

  // Block .docx and proprietary non-text Google formats (Sheets, Slides, Folders, Forms, Drawings, etc.)
  assertSupportedDriveFile(resolvedMime, resolvedName, lang);

  const content = await readFromDrive(token, fileId, resolvedMime, resolvedName, lang);
  const format = detectFormatFromDriveMeta(resolvedName, resolvedMime);
  const parentFolderId = meta.parents && meta.parents.length > 0 ? meta.parents[0] : null;

  const info: ActiveDriveFileInfo = {
    fileId,
    filename: resolvedName,
    mimeType: resolvedMime,
    rawInput: rawInput.trim(),
    baseModifiedTime: meta.modifiedTime,
    baseVersion: meta.version,
    headRevisionId: meta.headRevisionId,
    canEdit: meta.canEdit,
    parentFolderId,
  };
  registerActiveDriveFile(info);
  addRecentDriveRef(info);

  return {
    fileId,
    filename: resolvedName,
    content,
    format,
    mimeType: resolvedMime,
    rawInput: rawInput.trim(),
    modifiedTime: meta.modifiedTime,
    version: meta.version,
    headRevisionId: meta.headRevisionId,
    canEdit: meta.canEdit,
    parentFolderId,
  };
}

export interface SaveToDriveOptions {
  force?: boolean;
  lang?: 'it' | 'en';
  skipConflictCheck?: boolean;
}

export interface SaveToDriveResult {
  id: string;
  name: string;
  modifiedTime: string | null;
  version: string | null;
  headRevisionId: string | null;
  canEdit: boolean;
  parentFolderId: string | null;
}

export async function saveToDrive(
  accessToken: string,
  filename: string,
  content: string,
  fileId?: string | null,
  parentFolderId?: string | null,
  targetMimeType?: string | null,
  options?: SaveToDriveOptions
): Promise<SaveToDriveResult> {
  const lang = options?.lang || 'it';
  const existingDriveInfo = fileId
    ? getActiveDriveInfoById(fileId) || getActiveDriveInfoForFilename(filename)
    : getActiveDriveInfoForFilename(filename);

  const isGoogleDoc =
    targetMimeType === 'application/vnd.google-apps.document' ||
    existingDriveInfo?.mimeType === 'application/vnd.google-apps.document';

  // Never allow writing plain text or overwriting binary .docx files on Google Drive
  if (!isGoogleDoc && isDocxDriveFile(targetMimeType, filename)) {
    assertSupportedDriveFile(DOCX_MIME_TYPE, filename, lang);
  }

  const mimeType = isGoogleDoc
    ? 'application/vnd.google-apps.document'
    : getMimeTypeForFilename(filename);
  const uploadContentType = isGoogleDoc ? 'text/html' : mimeType;
  const boundary = 'livia_drive_boundary_' + Date.now() + '_' + Math.random().toString(36).substring(2);
  const responseFields = encodeURIComponent(
    'id,name,mimeType,modifiedTime,version,headRevisionId,parents,capabilities(canEdit)'
  );

  // Pre-save guard for existing Drive files: check write permissions & concurrent external modifications
  if (fileId && !options?.skipConflictCheck) {
    const remoteMeta = await fetchDriveFileMetadata(accessToken, fileId, lang);

    // Block if the remote file is a .docx or unsupported proprietary Google format
    assertSupportedDriveFile(remoteMeta.mimeType, remoteMeta.name || filename, lang);

    // Block immediately if the signed-in Google account has read-only access
    if (remoteMeta.canEdit === false) {
      if (existingDriveInfo) {
        registerActiveDriveFile({
          ...existingDriveInfo,
          canEdit: false,
          baseModifiedTime: remoteMeta.modifiedTime ?? existingDriveInfo.baseModifiedTime,
          baseVersion: remoteMeta.version ?? existingDriveInfo.baseVersion,
          headRevisionId: remoteMeta.headRevisionId ?? existingDriveInfo.headRevisionId,
          parentFolderId: remoteMeta.parents?.[0] ?? existingDriveInfo.parentFolderId ?? null,
        });
      }
      const roErr = new Error(
        lang === 'it'
          ? `Sola lettura su Google Drive: l'account connesso non può modificare "${remoteMeta.name || filename}". Usa :w nuovo_nome.ext per salvare una copia.`
          : `Read-only on Google Drive: the signed-in account cannot edit "${remoteMeta.name || filename}". Use :w new_name.ext to save a copy.`
      );
      (roErr as any).code = 'DRIVE_READ_ONLY';
      throw roErr;
    }

    // Check for remote modifications made elsewhere (e.g. valed or another PC) unless forced (:w!)
    if (!options?.force && hasDriveVersionConflict(existingDriveInfo, remoteMeta)) {
      const conflictInfo: DriveConflictInfo = {
        fileId,
        filename: remoteMeta.name || filename,
        mimeType: remoteMeta.mimeType || mimeType,
        parentFolderId: remoteMeta.parents?.[0] || existingDriveInfo?.parentFolderId || parentFolderId || null,
        baseModifiedTime: existingDriveInfo?.baseModifiedTime || null,
        baseVersion: existingDriveInfo?.baseVersion || null,
        remoteModifiedTime: remoteMeta.modifiedTime,
        remoteVersion: remoteMeta.version,
        remoteAuthorName: remoteMeta.lastModifyingUser?.displayName || null,
        remoteAuthorEmail: remoteMeta.lastModifyingUser?.emailAddress || null,
      };
      const conflictErr = new Error(
        lang === 'it'
          ? `Conflitto Google Drive: "${conflictInfo.filename}" è stato modificato altrove dopo l'apertura. Ricarica, salva una copia o usa :w! per forzare.`
          : `Google Drive conflict: "${conflictInfo.filename}" was modified elsewhere since you opened it. Reload, save a copy, or use :w! to force.`
      );
      (conflictErr as any).code = 'DRIVE_CONFLICT';
      (conflictErr as any).conflict = conflictInfo;
      throw conflictErr;
    }
  }

  // Build payload blob: HTML for native Google Docs, UTF-8 for text/code/Markdown
  let contentBlob: Blob;
  if (isGoogleDoc) {
    const htmlPayload = convertMarkdownToGoogleDocsHtml(content);
    contentBlob = new Blob([new TextEncoder().encode(htmlPayload)], {
      type: 'text/html; charset=UTF-8',
    });
  } else {
    contentBlob = new Blob([new TextEncoder().encode(content)], {
      type: `${mimeType}; charset=UTF-8`,
    });
  }

  const recordSavedMeta = (
    data: any,
    fallbackId: string,
    fallbackName: string,
    fallbackParent: string | null
  ): SaveToDriveResult => {
    const finalId = data?.id || fallbackId;
    const finalName = data?.name || fallbackName;
    const finalModifiedTime = data?.modifiedTime || null;
    const finalVersion = data?.version !== undefined && data?.version !== null ? String(data.version) : null;
    const finalHeadRev = data?.headRevisionId || null;
    const finalCanEdit = data?.capabilities?.canEdit !== false;
    const finalParent = (Array.isArray(data?.parents) && data.parents[0]) || fallbackParent;

    const info: ActiveDriveFileInfo = {
      fileId: finalId,
      filename: finalName,
      mimeType: data?.mimeType || mimeType,
      rawInput: existingDriveInfo?.rawInput || `gdrive:${finalId}`,
      baseModifiedTime: finalModifiedTime,
      baseVersion: finalVersion,
      headRevisionId: finalHeadRev,
      canEdit: finalCanEdit,
      parentFolderId: finalParent,
    };
    registerActiveDriveFile(info);
    addRecentDriveRef(info);
    return {
      id: finalId,
      name: finalName,
      modifiedTime: finalModifiedTime,
      version: finalVersion,
      headRevisionId: finalHeadRev,
      canEdit: finalCanEdit,
      parentFolderId: finalParent,
    };
  };

  if (fileId) {
    // 1. Update file with multipart PATCH so both content AND metadata are applied atomically
    const metadata = {
      name: filename,
      mimeType: mimeType,
    };

    const multipartBlob = new Blob([
      `--${boundary}\r\n`,
      'Content-Type: application/json; charset=UTF-8\r\n\r\n',
      JSON.stringify(metadata),
      `\r\n--${boundary}\r\n`,
      `Content-Type: ${uploadContentType}; charset=UTF-8\r\n\r\n`,
      contentBlob,
      `\r\n--${boundary}--`,
    ], { type: `multipart/related; boundary=${boundary}` });

    const patchUrl = `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&supportsAllDrives=true&fields=${responseFields}`;
    const res = await fetch(patchUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBlob,
    });

    if (res.status === 401) {
      invalidateStoredDriveToken(false);
      const err = new Error(
        lang === 'it'
          ? "Sessione Google Drive scaduta. Effettua nuovamente l'accesso."
          : 'Google Drive session expired. Please sign in again.'
      );
      (err as any).code = 'NO_DRIVE_AUTH';
      throw err;
    }

    if (res.status === 403) {
      const err = new Error(
        lang === 'it'
          ? `Permessi insufficienti per modificare "${filename}" su Google Drive.`
          : `Insufficient permissions to edit "${filename}" on Google Drive.`
      );
      (err as any).code = 'DRIVE_READ_ONLY';
      throw err;
    }

    // Fallback: If uploadType=multipart on PATCH is not accepted by Drive in any context, fallback cleanly
    if (!res.ok) {
      console.warn('Multipart PATCH non riuscito, fallback su media upload diretto:', res.status);
      const urlContent = `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&supportsAllDrives=true&fields=${responseFields}`;
      const resContent = await fetch(urlContent, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `${uploadContentType}; charset=UTF-8`,
        },
        body: contentBlob,
      });
      if (!resContent.ok) {
        const errText = await resContent.text();
        console.error('Errore saveToDrive content update fallback:', errText);
        if (resContent.status === 401) {
          invalidateStoredDriveToken(false);
          const err = new Error(
            lang === 'it'
              ? "Sessione Google Drive scaduta. Effettua nuovamente l'accesso."
              : 'Google Drive session expired. Please sign in again.'
          );
          (err as any).code = 'NO_DRIVE_AUTH';
          throw err;
        }
        if (resContent.status === 403) {
          const err = new Error(
            lang === 'it'
              ? `Permessi insufficienti per modificare "${filename}" su Google Drive.`
              : `Insufficient permissions to edit "${filename}" on Google Drive.`
          );
          (err as any).code = 'DRIVE_READ_ONLY';
          throw err;
        }
        throw new Error(
          lang === 'it'
            ? 'Errore nel salvataggio del contenuto su Google Drive™'
            : 'Error saving content to Google Drive™'
        );
      }

      const contentData = await resContent.json().catch(() => null);

      // Update metadata (name and mimeType)
      const urlMeta = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=${responseFields}`;
      const resMeta = await fetch(urlMeta, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify(metadata),
      });
      const metaData = resMeta.ok ? await resMeta.json().catch(() => null) : null;

      return recordSavedMeta(
        metaData || contentData,
        fileId,
        filename,
        existingDriveInfo?.parentFolderId || parentFolderId || null
      );
    }

    const data = await res.json();
    return recordSavedMeta(
      data,
      fileId,
      filename,
      existingDriveInfo?.parentFolderId || parentFolderId || null
    );
  } else {
    // Create new file with metadata and content in a single multipart request
    const metadata: any = {
      name: filename,
      mimeType: mimeType,
    };
    if (parentFolderId) {
      metadata.parents = [parentFolderId];
    }

    const multipartBlob = new Blob([
      `--${boundary}\r\n`,
      'Content-Type: application/json; charset=UTF-8\r\n\r\n',
      JSON.stringify(metadata),
      `\r\n--${boundary}\r\n`,
      `Content-Type: ${uploadContentType}; charset=UTF-8\r\n\r\n`,
      contentBlob,
      `\r\n--${boundary}--`,
    ], { type: `multipart/related; boundary=${boundary}` });

    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=${responseFields}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBlob,
      }
    );

    if (res.status === 401) {
      invalidateStoredDriveToken(false);
      const err = new Error(
        lang === 'it'
          ? "Sessione Google Drive scaduta. Effettua nuovamente l'accesso."
          : 'Google Drive session expired. Please sign in again.'
      );
      (err as any).code = 'NO_DRIVE_AUTH';
      throw err;
    }

    if (!res.ok) {
      const errText = await res.text();
      console.error('Errore saveToDrive create:', errText);
      throw new Error(
        lang === 'it'
          ? 'Errore nella creazione del file su Google Drive™'
          : 'Error creating file on Google Drive™'
      );
    }

    const data = await res.json();
    return recordSavedMeta(data, data.id, filename, parentFolderId || null);
  }
}

