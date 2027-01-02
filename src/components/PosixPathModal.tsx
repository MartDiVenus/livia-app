import React, { useState, useEffect, useRef } from 'react';
import {
  FolderOpen,
  FolderPlus,
  FileCheck2,
  Terminal,
  ClipboardPaste,
  FileText,
  FilePlus2,
  Scissors,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Clock,
  X,
  HardDrive,
  ShieldCheck,
  RefreshCw,
  Cloud,
  Copy,
  LogIn,
  Download,
  Plug,
  Check,
  KeyRound,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import {
  getPosixRootConfig,
  getSavedRootDirHandle,
  warmUpPosixHandlesCache,
  isRunningInCrossOriginIframe,
  addMountedDirectoryHandle,
  getMountedDirectoriesMeta,
  getMountedDirectoryPermissionState,
  reauthorizeMountedDirectory,
  removeMountedDirectory,
  getBoundPosixFilesMeta,
  removeBoundPosixFile,
  promptAndBindSinglePosixFile,
  resolveBestStartInSync,
  getPosixPathCoverageInfo,
  getDetectedHomePrefix,
  setDetectedHomePrefix,
  detectAndSaveHomePrefix,
  clearPosixRootAuthorization,
  registerFallbackDirectoryFiles,
  hasFallbackFilesInMemory,
  getRecentPosixPaths,
  removeRecentPosixPath,
  normalizePosixPath,
  PosixRootConfig,
  MountedPosixDirectoryMeta,
  BoundPosixFileMeta,
  RecentPosixEntry,
} from '../utils/posixFileSystem';
import {
  extractDriveFileId,
  isDriveReferenceLike,
  getRecentDriveRefs,
  removeRecentDriveRef,
  RecentDriveEntry,
} from '../utils/googleDrive';
import {
  getLocalBridgeConfig,
  saveLocalBridgeConfig,
  regenerateLocalBridgeToken,
  pingLocalBridge,
  generateQuickStartCommand,
  generateSystemdInstallCommand,
  generateLiviaOpenInstallCommand,
  generateSudoSymlinkCommand,
  generateFileManagerApriRules,
  downloadLocalBridgeScript,
  downloadLiviaOpenScript,
  LocalBridgeConfig,
} from '../utils/localPosixBridge';

export type PosixActionType = 'open' | 'read' | 'tear';

interface PosixPathModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPath?: string;
  initialAction?: PosixActionType;
  activePosixPath?: string | null;
  activeDriveFileId?: string | null;
  driveUser?: { displayName: string | null; email: string | null } | null;
  driveSessionRemainingMin?: number | null;
  onDriveSignIn?: () => Promise<boolean | void>;
  currentFilename?: string;
  lang: 'en' | 'it';
  onExecutePosixAction: (posixPathOrDriveRef: string, action: PosixActionType) => Promise<void>;
}

export const PosixPathModal: React.FC<PosixPathModalProps> = ({
  isOpen,
  onClose,
  initialPath = '',
  initialAction = 'open',
  activePosixPath,
  activeDriveFileId,
  driveUser,
  driveSessionRemainingMin,
  onDriveSignIn,
  currentFilename,
  lang,
  onExecutePosixAction,
}) => {
  const [posixInput, setPosixInput] = useState(initialPath);
  const [action, setAction] = useState<PosixActionType>(initialAction);
  const [config, setConfig] = useState<PosixRootConfig>(() => getPosixRootConfig());
  const [mountedDirs, setMountedDirs] = useState<MountedPosixDirectoryMeta[]>(() => getMountedDirectoriesMeta());
  const [boundFiles, setBoundFiles] = useState<BoundPosixFileMeta[]>(() => getBoundPosixFilesMeta());
  const [detectedHome, setDetectedHome] = useState<string>(() => getDetectedHomePrefix());
  const [hasFsHandle, setHasFsHandle] = useState(false);
  const [recentPaths, setRecentPaths] = useState<RecentPosixEntry[]>([]);
  const [recentDriveRefs, setRecentDriveRefs] = useState<RecentDriveEntry[]>([]);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [needsUniversalFolderUnlock, setNeedsUniversalFolderUnlock] = useState(false);
  const [reauthMount, setReauthMount] = useState<{ id: string; name: string } | null>(null);
  const [staleFallbackMount, setStaleFallbackMount] = useState<{ id: string; name: string } | null>(null);
  const [pendingDriveRetry, setPendingDriveRetry] = useState<{ path: string; action: PosixActionType } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [bridgeConfig, setBridgeConfig] = useState<LocalBridgeConfig>(() => getLocalBridgeConfig());
  const [bridgeStatus, setBridgeStatus] = useState<'idle' | 'checking' | 'connected' | 'disconnected'>('idle');
  const [bridgeHomeDir, setBridgeHomeDir] = useState<string>('');
  const [bridgeLiveFullFs, setBridgeLiveFullFs] = useState<boolean | null>(null);
  const [copiedBridgeCmd, setCopiedBridgeCmd] = useState<'quick' | 'systemd' | 'livia-open' | 'apri' | 'sudo-link' | null>(null);
  const [browserFallbackExpanded, setBrowserFallbackExpanded] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const fallbackDirInputRef = useRef<HTMLInputElement>(null);

  const refreshMetadataState = () => {
    const currentCfg = getPosixRootConfig();
    setConfig(currentCfg);
    setMountedDirs(getMountedDirectoriesMeta());
    setBoundFiles(getBoundPosixFilesMeta());
    setDetectedHome(getDetectedHomePrefix());
    setRecentPaths(getRecentPosixPaths());
    setRecentDriveRefs(getRecentDriveRefs());
  };

  useEffect(() => {
    if (isOpen) {
      if (initialPath) {
        setPosixInput(initialPath);
        if (!isDriveReferenceLike(initialPath)) {
          detectAndSaveHomePrefix(initialPath);
        }
      }
      setStatusMessage(null);
      setNeedsUniversalFolderUnlock(false);
      setReauthMount(null);
      setStaleFallbackMount(null);
      setPendingDriveRetry(null);
      setBrowserFallbackExpanded(false);
      setAction(initialAction);

      warmUpPosixHandlesCache().then(() => {
        refreshMetadataState();
        if (initialPath && !isDriveReferenceLike(initialPath)) {
          const cov = getPosixPathCoverageInfo(initialPath.trim());
          if (
            cov.coveredByMount &&
            cov.coveredByMount.mode === 'fs_api' &&
            getMountedDirectoryPermissionState(cov.coveredByMount.id) === 'prompt'
          ) {
            setReauthMount({ id: cov.coveredByMount.id, name: cov.coveredByMount.name });
            setStatusMessage({
              type: 'info',
              text:
                lang === 'it'
                  ? `La cartella "${cov.coveredByMount.name}" è già montata: clicca qui sotto per riattivare l'accesso in 1 clic (senza aprire il file browser) e aprire subito il file.`
                  : `Folder "${cov.coveredByMount.name}" is already mounted: click below to re-enable access in 1 click (no file browser) and open the file immediately.`,
            });
          } else if (cov.coveredByMount && cov.coveredByMount.mode === 'fallback') {
            setStaleFallbackMount({ id: cov.coveredByMount.id, name: cov.coveredByMount.name });
            setStatusMessage({
              type: 'info',
              text:
                lang === 'it'
                  ? `La cartella "${cov.coveredByMount.name}" è già autorizzata ma non include ancora questo file. Clicca "Aggiorna ${cov.coveredByMount.name}" o "Apri file singolo" qui sotto.`
                  : `Folder "${cov.coveredByMount.name}" is already authorized but does not include this file yet. Click "Refresh ${cov.coveredByMount.name}" or "Open single file" below.`,
            });
          }
        }
        getSavedRootDirHandle().then((handle) => {
          setHasFsHandle(Boolean(handle));
        });
      });

      const currentBridge = getLocalBridgeConfig();
      setBridgeConfig(currentBridge);
      if (currentBridge.enabled) {
        setBridgeStatus('checking');
        pingLocalBridge(800, currentBridge).then((res) => {
          if (res.ok) {
            setBridgeStatus('connected');
            setBridgeLiveFullFs(typeof res.allowFullFilesystem === 'boolean' ? res.allowFullFilesystem : false);
            if (res.homeDir) {
              setBridgeHomeDir(res.homeDir);
              setDetectedHomePrefix(res.homeDir);
              setDetectedHome(res.homeDir);
            }
          } else {
            setBridgeStatus('disconnected');
            setBridgeLiveFullFs(null);
          }
        });
      } else {
        setBridgeStatus('idle');
      }

      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 60);
    }
  }, [isOpen, initialPath, initialAction]);

  if (!isOpen) return null;

  const isIt = lang === 'it';
  const detectedDriveId = extractDriveFileId(posixInput);
  const isDriveInput = Boolean(detectedDriveId);

  const coverageInfo =
    posixInput.trim() && !isDriveInput ? getPosixPathCoverageInfo(posixInput.trim()) : null;

  const handleInputChange = (val: string) => {
    setPosixInput(val);
    setNeedsUniversalFolderUnlock(false);
    setReauthMount(null);
    setStaleFallbackMount(null);
    if (val.trim() && !isDriveReferenceLike(val)) {
      const home = detectAndSaveHomePrefix(val);
      if (home && home !== detectedHome) {
        setDetectedHome(home);
      }
    }
  };

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const currentAppUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname.replace(/\/index\.html$/, '').replace(/\/+$/, '')}`
      : '';

  const handleCheckAndConnectBridge = async (openInputIfReady = true) => {
    setBridgeStatus('checking');
    setStatusMessage(null);
    const res = await pingLocalBridge(1500, bridgeConfig);
    if (res.ok) {
      const updated = saveLocalBridgeConfig({
        enabled: true,
        port: bridgeConfig.port,
        token: bridgeConfig.token,
        allowFullFilesystem: bridgeConfig.allowFullFilesystem,
      });
      setBridgeConfig(updated);
      setBridgeStatus('connected');
      setBridgeLiveFullFs(typeof res.allowFullFilesystem === 'boolean' ? res.allowFullFilesystem : false);
      if (res.homeDir) {
        setBridgeHomeDir(res.homeDir);
        setDetectedHomePrefix(res.homeDir);
        setDetectedHome(res.homeDir);
      }
      setStatusMessage({
        type: 'success',
        text: isIt
          ? `Bridge Locale connesso su 127.0.0.1:${updated.port}${res.allowFullFilesystem ? ' · Tutto il filesystem (permessi Linux)' : res.homeDir ? ` (HOME=${res.homeDir})` : ''}!`
          : `Local Bridge connected on 127.0.0.1:${updated.port}${res.allowFullFilesystem ? ' · Full filesystem (Linux permissions)' : res.homeDir ? ` (HOME=${res.homeDir})` : ''}!`,
      });
      if (openInputIfReady && posixInput.trim() && !isDriveInput) {
        await executePath(posixInput.trim(), action);
      }
    } else {
      setBridgeStatus('disconnected');
      setBridgeLiveFullFs(null);
      setStatusMessage({
        type: 'error',
        text:
          res.error ||
          (isIt
            ? `Bridge Locale non in ascolto su 127.0.0.1:${bridgeConfig.port}. Copia e incolla il comando nel terminale (xterm) e riprova.`
            : `Local Bridge not reachable on 127.0.0.1:${bridgeConfig.port}. Paste the command into your terminal and retry.`),
      });
    }
  };

  const handleCopyBridgeCommand = async (kind: 'quick' | 'systemd' | 'livia-open' | 'apri' | 'sudo-link') => {
    const cmd =
      kind === 'quick'
        ? generateQuickStartCommand({
            port: bridgeConfig.port,
            token: bridgeConfig.token,
            origin: currentOrigin,
            appUrl: currentAppUrl,
            allowFullFilesystem: bridgeConfig.allowFullFilesystem,
          })
        : kind === 'systemd'
        ? generateSystemdInstallCommand({
            port: bridgeConfig.port,
            token: bridgeConfig.token,
            origin: currentOrigin,
            appUrl: currentAppUrl,
            allowFullFilesystem: bridgeConfig.allowFullFilesystem,
          })
        : kind === 'livia-open'
        ? generateLiviaOpenInstallCommand({ port: bridgeConfig.port, origin: currentAppUrl })
        : kind === 'sudo-link'
        ? generateSudoSymlinkCommand()
        : generateFileManagerApriRules();
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedBridgeCmd(kind);
      setTimeout(() => setCopiedBridgeCmd(null), 2500);
      setStatusMessage({
        type: 'info',
        text:
          kind === 'quick'
            ? isIt
              ? 'Comando copiato! Incollalo in xterm/terminale per avviare il Bridge e installare livia-open, poi clicca "Verifica & Connetti".'
              : 'Command copied! Paste it into your terminal to start the Bridge and install livia-open, then click "Verify & Connect".'
            : kind === 'systemd'
            ? isIt
              ? 'Comando systemd copiato! Incollalo nel terminale per aggiornare/installare Bridge + livia-open (con supporto Full-FS e sudo), poi clicca "Verifica & Connetti".'
              : 'systemd install command copied! Paste it into your terminal to install/update Bridge + livia-open (with Full-FS & sudo support), then click "Verify & Connect".'
            : kind === 'livia-open'
            ? isIt
              ? 'Comando installazione livia-open copiato! Incollalo nel terminale per installare ~/.local/bin/livia-open.'
              : 'livia-open install command copied! Paste it into your terminal to install ~/.local/bin/livia-open.'
            : kind === 'sudo-link'
            ? isIt
              ? 'Comando symlink copiato! Incollalo nel terminale: abilita "sudo livia-open" e il file manager lanciato con sudo su Debian/Ubuntu.'
              : 'Symlink command copied! Paste it in terminal: enables "sudo livia-open" and sudo-launched file managers on Debian/Ubuntu.'
            : isIt
            ? 'Regole [apri] copiate! Incollale nel file di configurazione del tuo file manager ed esegui :apri.'
            : '[apri] rules copied! Paste them into your file manager config and run :apri.',
      });
    } catch {
      setStatusMessage({
        type: 'error',
        text: isIt
          ? 'Impossibile copiare automaticamente negli appunti. Usa il pulsante di download.'
          : 'Could not copy to clipboard automatically. Use the download button.',
      });
    }
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        const trimmed = text.trim();
        handleInputChange(trimmed);
        setStatusMessage({
          type: 'info',
          text: isIt
            ? 'Percorso / URL / ID incollato dagli appunti.'
            : 'Path / URL / ID pasted from clipboard.',
        });
        inputRef.current?.focus();
      }
    } catch {
      setStatusMessage({
        type: 'error',
        text: isIt
          ? 'Impossibile leggere gli appunti automaticamente. Usa Ctrl+V / Incolla nel campo testo.'
          : 'Cannot read clipboard automatically. Use Ctrl+V / Paste in the input field.',
      });
      inputRef.current?.focus();
    }
  };

  const handleAuthorizeNativeDirectory = async () => {
    setStatusMessage(null);
    setNeedsUniversalFolderUnlock(false);
    setReauthMount(null);
    setStaleFallbackMount(null);
    const win = window as any;
    const targetForInference = !isDriveInput && posixInput.trim() ? posixInput.trim() : undefined;

    const isDirectDownloadsFolderPath = Boolean(
      targetForInference && /(?:^|\/)(scaricati|downloads?)\/?$/i.test(targetForInference.trim())
    );

    // 1. If the user explicitly typed ~/Scaricati (or ~/Downloads) itself, authorize that folder immediately
    if (isDirectDownloadsFolderPath) {
      fallbackDirInputRef.current?.click();
      return;
    }

    // 2. Direct $HOME root file (e.g. ~/nota.md): use multi-file selector directly in $HOME
    if (coverageInfo && coverageInfo.classification.isDirectHomeRootFile) {
      await handleBindMultipleHomeFiles();
      return;
    }

    // 3. For $HOME/Scaricati ($HOME/Downloads), system directories, or environments without showDirectoryPicker:
    //    Trigger unrestricted folder selection (<input webkitdirectory>) synchronously on Tick 0 — ZERO permission blocks!
    if (
      isRunningInCrossOriginIframe() ||
      typeof win.showDirectoryPicker !== 'function' ||
      (coverageInfo && coverageInfo.classification.isSystemBlockedDirectoryMount)
    ) {
      fallbackDirInputRef.current?.click();
      return;
    }

    try {
      const startIn = resolveBestStartInSync(targetForInference || detectedHome || '~');
      let dirHandle: any = null;
      try {
        dirHandle = await win.showDirectoryPicker({
          mode: 'read',
          startIn,
        });
      } catch (innerErr: any) {
        if (innerErr?.name === 'AbortError') return;
        if (innerErr instanceof TypeError) {
          dirHandle = await win.showDirectoryPicker({
            mode: 'read',
            startIn: 'documents',
          });
        } else {
          throw innerErr;
        }
      }

      if (!dirHandle) return;

      const meta = await addMountedDirectoryHandle(dirHandle, undefined, targetForInference);
      refreshMetadataState();
      setHasFsHandle(true);
      setStatusMessage({
        type: 'success',
        text: isIt
          ? `Cartella "${meta.name}" (${meta.basePrefix || meta.name}) autorizzata! Tutti i file al suo interno sono ora sbloccati per :e, :r, :tear e :w.`
          : `Folder "${meta.name}" (${meta.basePrefix || meta.name}) authorized! All files inside are now unlocked for :e, :r, :tear, and :w.`,
      });

      if (targetForInference) {
        await executePath(targetForInference, action);
      }
      return;
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      // If showDirectoryPicker rejected the chosen folder (e.g. user picked Scaricati from an empty path),
      // immediately fall back to unrestricted folder selection (<input webkitdirectory>) with zero scary errors!
      setNeedsUniversalFolderUnlock(true);
      setStatusMessage({
        type: 'info',
        text: isIt
          ? 'Seleziona la cartella con il selettore universale qui sotto (funziona anche su ~/Scaricati) oppure scegli i file direttamente.'
          : 'Select the folder with the universal folder selector below (works on ~/Downloads too) or pick files directly.',
      });
    }
  };

  const handleReauthorizeMount = async (mountId: string, retryCurrentPath = false) => {
    setStatusMessage(null);
    setIsLoading(true);
    try {
      const granted = await reauthorizeMountedDirectory(mountId);
      refreshMetadataState();
      if (granted) {
        setReauthMount(null);
        setStatusMessage({
          type: 'success',
          text: isIt
            ? 'Permesso cartella riattivato istantaneamente!'
            : 'Folder permission reauthorized instantly!',
        });
        if (retryCurrentPath && posixInput.trim()) {
          await executePath(posixInput, action);
        }
      } else {
        setStatusMessage({
          type: 'error',
          text: isIt
            ? 'Permesso non concesso dal browser. Riprova o rimonta la cartella.'
            : 'Permission not granted by the browser. Try again or remount the folder.',
        });
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setStatusMessage({
          type: 'error',
          text: err?.message || (isIt ? 'Impossibile riattivare il permesso.' : 'Could not reauthorize permission.'),
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleBindMultipleHomeFiles = async () => {
    setStatusMessage(null);
    setNeedsUniversalFolderUnlock(false);
    setIsLoading(true);
    try {
      const targetPath = !isDriveInput && posixInput.trim() ? normalizePosixPath(posixInput.trim()) : undefined;
      const resolved = await promptAndBindSinglePosixFile(targetPath, { multiple: true });
      refreshMetadataState();
      setPosixInput(resolved.posixPath);
      await onExecutePosixAction(resolved.posixPath, action);
      onClose();
    } catch (err: any) {
      if (err?.name === 'AbortError' || String(err?.message || '').includes('annullat')) {
        return;
      }
      setStatusMessage({
        type: 'error',
        text:
          err?.message ||
          (isIt
            ? 'Impossibile agganciare i file selezionati.'
            : 'Could not bind the selected files.'),
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleFallbackDirectorySelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setNeedsUniversalFolderUnlock(false);
    const targetForInference = !isDriveInput && posixInput.trim() ? posixInput.trim() : undefined;
    const updated = registerFallbackDirectoryFiles(files, undefined, targetForInference);
    refreshMetadataState();
    setStatusMessage({
      type: 'success',
      text: isIt
        ? `Cartella "${updated.rootName}" (${updated.basePrefix || updated.rootName}) montata e salvata in IndexedDB (${updated.indexedFileCount} file sbloccati)!`
        : `Folder "${updated.rootName}" (${updated.basePrefix || updated.rootName}) mounted and saved in IndexedDB (${updated.indexedFileCount} files unlocked)!`,
    });
    e.target.value = '';

    if (targetForInference) {
      await executePath(targetForInference, action);
    }
  };

  const handleDisconnectAllRoots = async () => {
    await clearPosixRootAuthorization();
    refreshMetadataState();
    setHasFsHandle(false);
    setNeedsUniversalFolderUnlock(false);
    setStatusMessage({
      type: 'info',
      text: isIt ? 'Tutte le cartelle e i file autorizzati sono stati scollegati.' : 'All authorized folders and files disconnected.',
    });
  };

  const executePath = async (targetPath: string, targetAction: PosixActionType) => {
    const rawTrimmed = (targetPath || '').trim();
    const isDriveTarget = isDriveReferenceLike(rawTrimmed);
    const cleaned = isDriveTarget ? rawTrimmed : normalizePosixPath(rawTrimmed);

    if (!cleaned) {
      setStatusMessage({
        type: 'error',
        text: isIt
          ? 'Inserisci un percorso POSIX valido oppure un URL / ID di Google Drive.'
          : 'Please enter a valid POSIX path or Google Drive URL / ID.',
      });
      return;
    }

    if (!isDriveTarget) {
      detectAndSaveHomePrefix(cleaned);
    }

    setIsLoading(true);
    setStatusMessage(null);
    setNeedsUniversalFolderUnlock(false);
    setReauthMount(null);
    setStaleFallbackMount(null);
    setPendingDriveRetry(null);
    try {
      await onExecutePosixAction(cleaned, targetAction);
      refreshMetadataState();
      onClose();
    } catch (err: any) {
      if (err?.name === 'AbortError' || String(err?.message || '').includes('annullat')) {
        setStatusMessage({
          type: 'info',
          text: isIt
            ? 'Selezione cartella o file annullata.'
            : 'Folder or file selection cancelled.',
        });
      } else if (err?.code === 'PERMISSION_REAUTH_NEEDED' && err?.mountId) {
        setReauthMount({ id: err.mountId, name: err.mountName || 'cartella' });
        setStatusMessage({
          type: 'info',
          text: isIt
            ? `La cartella "${err.mountName || ''}" è già montata, ma dopo il ricaricamento della pagina Chrome richiede 1 clic di conferma (senza aprire il file browser).`
            : `Folder "${err.mountName || ''}" is already mounted, but after page reload Chrome requires 1 click to re-enable access (no file browser opened).`,
        });
      } else if (err?.code === 'FALLBACK_STALE_OR_MISSING' && err?.mountId) {
        setStaleFallbackMount({ id: err.mountId, name: err.mountName || 'cartella' });
        setStatusMessage({
          type: 'info',
          text: isIt
            ? `La cartella "${err.mountName || ''}" è autorizzata ma non include ancora questo file. Aggiorna la cartella oppure apri il file direttamente qui sotto.`
            : `Folder "${err.mountName || ''}" is authorized but does not include this file yet. Refresh the folder or open the file directly below.`,
        });
      } else if (
        err?.code === 'DIRECTORY_PICKER_BLOCKED' ||
        err?.code === 'NO_ROOT_AUTHORIZED' ||
        err?.name === 'SecurityError' ||
        err?.name === 'NotAllowedError'
      ) {
        const cov = getPosixPathCoverageInfo(cleaned);
        if (!cov.classification.isDirectHomeRootFile) {
          setNeedsUniversalFolderUnlock(true);
        }
        setStatusMessage({
          type: 'info',
          text: cov.classification.isDirectHomeRootFile
            ? isIt
              ? 'Seleziona il file in $HOME qui sotto per aprirlo e collegarlo a :e e :w.'
              : 'Select the file in $HOME below to open and link it to :e and :w.'
            : isIt
            ? `Autorizza la cartella "${cov.classification.parentDirName}" (indicizza tutti i file testo/codice al suo interno) oppure scegli il file direttamente.`
            : `Authorize folder "${cov.classification.parentDirName}" (indexes all text/code files inside) or pick the file directly.`,
        });
      } else if (err?.code === 'NO_DRIVE_AUTH') {
        setPendingDriveRetry({ path: cleaned, action: targetAction });
        setStatusMessage({
          type: 'info',
          text: isIt
            ? 'Sessione Google Drive richiesta o scaduta (rinnovo silenzioso bloccato dal browser). Clicca qui sotto per riconnetterti in 1 clic e aprire subito questo file.'
            : 'Google Drive sign-in required or session expired (silent refresh blocked by browser). Click below to reconnect in 1 click and open this file right away.',
        });
      } else {
        setStatusMessage({
          type: 'error',
          text:
            err?.message ||
            (isIt
              ? 'Errore durante la lettura del percorso POSIX o URL/ID Google Drive.'
              : 'Error reading POSIX path or Google Drive URL/ID.'),
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handlePrimarySubmit = () => {
    const trimmed = posixInput.trim();
    if (!trimmed) return;
    if (!isDriveInput && coverageInfo && !coverageInfo.isCovered) {
      if (coverageInfo.classification.isDirectHomeRootFile) {
        handleBindMultipleHomeFiles();
        return;
      }
      if (coverageInfo.classification.isSystemBlockedDirectoryMount) {
        fallbackDirInputRef.current?.click();
        return;
      }
      handleAuthorizeNativeDirectory();
      return;
    }
    executePath(trimmed, action);
  };

  const isRootReady =
    mountedDirs.length > 0 ||
    boundFiles.length > 0 ||
    (config.mode === 'fs_api' && hasFsHandle) ||
    (config.mode === 'fallback' && hasFallbackFilesInMemory());

  return (
    <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-3 sm:p-4 backdrop-blur-sm">
      <div className="bg-zinc-900 border border-zinc-700 rounded-xl max-w-2xl w-full overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between bg-zinc-950/60">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
              <Terminal size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-zinc-100 flex items-center gap-2 flex-wrap">
                {isIt
                  ? 'Apri / Importa da Percorso POSIX ($HOME) o URL/ID Google Drive'
                  : 'Open / Import via POSIX Path ($HOME) or Google Drive URL/ID'}
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-zinc-800 text-emerald-400 border border-zinc-700">
                  :e &bull; :r &bull; :tear &bull; :w
                </span>
              </h2>
              <p className="text-xs text-zinc-400">
                {isIt
                  ? 'Monta la cartella madre (inclusa $HOME/Scaricati) per sbloccare tutti i suoi file, o usa selezione multipla in $HOME.'
                  : 'Mounts parent folder (including $HOME/Downloads) to unlock all its files, or uses multi-select in $HOME.'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors"
            title={isIt ? 'Chiudi (Esc)' : 'Close (Esc)'}
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-sm">
          {/* Active File POSIX or Google Drive Status Banners */}
          {activePosixPath && (
            <div className="px-3.5 py-2.5 rounded-lg bg-emerald-950/30 border border-emerald-800/50 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                <span className="text-zinc-300 truncate">
                  {isIt ? 'File corrente collegato a POSIX:' : 'Current file linked to POSIX:'}{' '}
                  <code className="text-emerald-300 font-mono">{activePosixPath}</code>
                </span>
              </div>
              <span className="text-[11px] font-mono text-emerald-400 shrink-0">
                {currentFilename} (:w attivo)
              </span>
            </div>
          )}

          {activeDriveFileId && (
            <div className="px-3.5 py-2.5 rounded-lg bg-blue-950/30 border border-blue-800/50 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Cloud size={15} className="text-blue-400 shrink-0" />
                <span className="text-zinc-300 truncate">
                  {isIt ? 'File corrente collegato a Drive ID:' : 'Current file linked to Drive ID:'}{' '}
                  <code className="text-blue-300 font-mono">{activeDriveFileId}</code>
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(`gdrive:${activeDriveFileId}`).catch(() => {});
                    setStatusMessage({
                      type: 'info',
                      text: isIt ? `Copiato gdrive:${activeDriveFileId}` : `Copied gdrive:${activeDriveFileId}`,
                    });
                  }}
                  className="px-2 py-0.5 rounded bg-blue-900/50 hover:bg-blue-800/60 text-blue-200 border border-blue-700/50 flex items-center gap-1 text-[11px] font-mono"
                  title={isIt ? 'Copia riferimento gdrive:ID' : 'Copy gdrive:ID reference'}
                >
                  <Copy size={11} />
                  gdrive:ID
                </button>
                <span className="text-[11px] font-mono text-blue-400">
                  :w sovrascrive Drive
                </span>
              </div>
            </div>
          )}

          {/* Section 1: POSIX Path or Drive URL/ID Input & Action */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                {isIt
                  ? '1. Percorso POSIX (/home/user/Scaricati/file, ~/file), URL Google Drive o ID'
                  : '1. POSIX Path (/home/user/Downloads/file, ~/file), Google Drive URL or ID'}
              </label>
              {posixInput.trim() && (
                <span
                  className={`text-[11px] font-mono px-2 py-0.5 rounded border flex items-center gap-1.5 ${
                    isDriveInput
                      ? 'bg-blue-500/10 border-blue-500/40 text-blue-300'
                      : coverageInfo?.isCovered
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                      : 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                  }`}
                >
                  {isDriveInput ? (
                    <>
                      <Cloud size={12} />
                      Drive ID: {detectedDriveId?.slice(0, 18)}
                      {(detectedDriveId?.length || 0) > 18 ? '…' : ''}
                    </>
                  ) : coverageInfo?.isCovered ? (
                    <>
                      <CheckCircle2 size={12} />
                      {coverageInfo.coveredByLocalBridge
                        ? isIt
                          ? 'Bridge Locale attivo (Diretto · Zero finestre)'
                          : 'Local Bridge active (Direct · Zero dialogs)'
                        : coverageInfo.coveredByMount
                        ? isIt
                          ? `Coperto da cartella "${coverageInfo.coveredByMount.name}" (Istantaneo)`
                          : `Covered by folder "${coverageInfo.coveredByMount.name}" (Instant)`
                        : isIt
                        ? 'File già autorizzato in $HOME (Istantaneo)'
                        : 'File already authorized in $HOME (Instant)'}
                    </>
                  ) : coverageInfo?.classification.isDirectHomeRootFile ? (
                    <>
                      <FileCheck2 size={12} />
                      {isIt
                        ? 'File in radice $HOME (Selettore Multiplo)'
                        : 'File in $HOME root (Multi-File Selector)'}
                    </>
                  ) : (
                    <>
                      <FolderPlus size={12} />
                      {isIt
                        ? `Monterà cartella madre "${coverageInfo?.classification.parentDirName}"`
                        : `Will mount parent folder "${coverageInfo?.classification.parentDirName}"`}
                    </>
                  )}
                </span>
              )}
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  ref={inputRef}
                  type="text"
                  value={posixInput}
                  onChange={(e) => handleInputChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handlePrimarySubmit();
                    } else if (e.key === 'Escape') {
                      onClose();
                    }
                  }}
                  placeholder={
                    isIt
                      ? '/home/user/Scaricati/miofile.md  o  ~/nota.txt  o  https://drive.google.com/file/d/...'
                      : '/home/user/Downloads/myfile.md  or  ~/note.txt  or  https://drive.google.com/file/d/...'
                  }
                  className="w-full bg-zinc-950 border border-zinc-700 focus:border-emerald-500 rounded-lg px-3.5 py-2.5 text-zinc-100 font-mono text-xs sm:text-sm outline-none transition-colors"
                />
              </div>
              <button
                type="button"
                onClick={handlePasteFromClipboard}
                className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg border border-zinc-700 flex items-center gap-1.5 text-xs font-medium shrink-0 transition-colors"
                title={isIt ? 'Incolla dagli Appunti' : 'Paste from Clipboard'}
              >
                <ClipboardPaste size={15} className="text-emerald-400" />
                <span className="hidden sm:inline">{isIt ? 'Incolla' : 'Paste'}</span>
              </button>
            </div>

            {/* Action Mode Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAction('open')}
                className={`px-3 py-2 rounded-lg border text-left transition-all flex items-center gap-2 ${
                  action === 'open'
                    ? 'bg-emerald-600/20 border-emerald-500 text-emerald-200'
                    : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                <FileText size={15} className={action === 'open' ? 'text-emerald-400' : 'text-zinc-500'} />
                <div>
                  <div className="text-xs font-semibold">{isIt ? 'Apri Editor (:e)' : 'Open Editor (:e)'}</div>
                  <div className="text-[10px] opacity-75">
                    {isIt ? 'Sostituisce il documento attivo' : 'Replaces active document'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setAction('read')}
                className={`px-3 py-2 rounded-lg border text-left transition-all flex items-center gap-2 ${
                  action === 'read'
                    ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                    : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                <FilePlus2 size={15} className={action === 'read' ? 'text-blue-400' : 'text-zinc-500'} />
                <div>
                  <div className="text-xs font-semibold">{isIt ? 'Inserisci al Cursore (:r)' : 'Insert at Cursor (:r)'}</div>
                  <div className="text-[10px] opacity-75">
                    {isIt ? 'Incolla sotto la riga corrente' : 'Inserts below current line'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setAction('tear')}
                className={`px-3 py-2 rounded-lg border text-left transition-all flex items-center gap-2 ${
                  action === 'tear'
                    ? 'bg-amber-600/20 border-amber-500 text-amber-200'
                    : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                <Scissors size={15} className={action === 'tear' ? 'text-amber-400' : 'text-zinc-500'} />
                <div>
                  <div className="text-xs font-semibold">{isIt ? 'Copia Appunti (:tear)' : 'Copy Clipboard (:tear)'}</div>
                  <div className="text-[10px] opacity-75">
                    {isIt ? 'Estrae testo negli appunti' : 'Copies file text to clipboard'}
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Status / Error Feedback + 1-Click Universal Folder Unlock when Scaricati/System folder is selected */}
          {statusMessage && (
            <div
              className={`p-3.5 rounded-lg border flex flex-col gap-2.5 text-xs ${
                statusMessage.type === 'error'
                  ? 'bg-red-950/40 border-red-800/70 text-red-200'
                  : statusMessage.type === 'success'
                  ? 'bg-emerald-950/40 border-emerald-800/70 text-emerald-200'
                  : 'bg-emerald-950/30 border-emerald-700/60 text-zinc-100'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle size={15} className="shrink-0 mt-0.5 text-emerald-400" />
                <span>{statusMessage.text}</span>
              </div>
              {pendingDriveRetry && onDriveSignIn && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    id="posix-drive-reconnect-retry-btn"
                    disabled={isLoading}
                    onClick={async () => {
                      const retry = pendingDriveRetry;
                      setIsLoading(true);
                      try {
                        const signedIn = await onDriveSignIn();
                        if (signedIn !== false) {
                          await executePath(retry.path, retry.action);
                        }
                      } finally {
                        setIsLoading(false);
                      }
                    }}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-2 shadow-lg shadow-blue-950/50 transition-colors cursor-pointer"
                  >
                    <LogIn size={14} />
                    {isIt
                      ? 'Accedi a Google Drive e apri subito'
                      : 'Sign in to Google Drive & continue'}
                  </button>
                </div>
              )}
              {reauthMount && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleReauthorizeMount(reauthMount.id, true)}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-2 shadow-lg shadow-emerald-950/50 transition-colors cursor-pointer"
                  >
                    <ShieldCheck size={15} />
                    {isIt
                      ? `Riattiva accesso a "${reauthMount.name}" (1 clic, senza file browser)`
                      : `Re-enable access to "${reauthMount.name}" (1 click, no file browser)`}
                  </button>
                </div>
              )}
              {staleFallbackMount && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => fallbackDirInputRef.current?.click()}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-2 shadow-lg shadow-emerald-950/50 transition-colors cursor-pointer"
                  >
                    <RefreshCw size={14} />
                    {isIt
                      ? `Aggiorna "${staleFallbackMount.name}"`
                      : `Refresh "${staleFallbackMount.name}"`}
                  </button>
                  <button
                    type="button"
                    onClick={handleBindMultipleHomeFiles}
                    className="px-3.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-emerald-300 border border-emerald-500/40 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <FileCheck2 size={14} />
                    {isIt ? 'Apri file singolo' : 'Open single file'}
                  </button>
                </div>
              )}
              {needsUniversalFolderUnlock && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => fallbackDirInputRef.current?.click()}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-2 shadow-lg shadow-emerald-950/50 transition-colors cursor-pointer"
                  >
                    <FolderPlus size={15} />
                    {coverageInfo && !coverageInfo.classification.isDirectHomeRootFile
                      ? isIt
                        ? `Autorizza "${coverageInfo.classification.parentDirName}" (Tutti i file testo/codice)`
                        : `Authorize "${coverageInfo.classification.parentDirName}" (All text/code files)`
                      : isIt
                      ? 'Autorizza Cartella (inclusa ~/Scaricati)'
                      : 'Authorize Folder (including ~/Downloads)'}
                  </button>
                  <button
                    type="button"
                    onClick={handleBindMultipleHomeFiles}
                    className="px-3.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-emerald-300 border border-emerald-500/40 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <FileCheck2 size={14} />
                    {isIt ? 'Apri file singolo / multiplo' : 'Pick single / multiple files'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Section 2A: Native Local POSIX Bridge (Zero browser dialogs, true Vim :e / :r / :w) */}
          <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-700/40 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Plug size={16} className={bridgeStatus === 'connected' ? 'text-emerald-400' : 'text-zinc-400'} />
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-200">
                  {isIt
                    ? 'Modalità Vim Diretta — Bridge Locale Linux / macOS (Zero Finestre)'
                    : 'Direct Vim Mode — Local Linux / macOS Bridge (Zero Dialogs)'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded border ${
                    bridgeStatus === 'connected'
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                      : bridgeStatus === 'checking'
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                  }`}
                >
                  {bridgeStatus === 'connected'
                    ? `127.0.0.1:${bridgeConfig.port} · ${isIt ? 'Connesso' : 'Connected'}`
                    : bridgeStatus === 'checking'
                    ? isIt ? 'Verifica...' : 'Checking...'
                    : bridgeConfig.enabled
                    ? `127.0.0.1:${bridgeConfig.port} · ${isIt ? 'Offline' : 'Offline'}`
                    : isIt ? 'Non attivo' : 'Inactive'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const nextEnabled = !bridgeConfig.enabled;
                    const updated = saveLocalBridgeConfig({ enabled: nextEnabled });
                    setBridgeConfig(updated);
                    if (!nextEnabled) {
                      setBridgeStatus('idle');
                    } else {
                      handleCheckAndConnectBridge(false);
                    }
                  }}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer ${
                    bridgeConfig.enabled
                      ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-600/30'
                      : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700'
                  }`}
                >
                  {bridgeConfig.enabled ? (isIt ? 'Attivo' : 'On') : (isIt ? 'Spento' : 'Off')}
                </button>
              </div>
            </div>

            <p className="text-xs text-zinc-300 leading-relaxed">
              {isIt
                ? 'Avvia una volta questo micro-servizio Python locale (solo 127.0.0.1, protetto da token 256-bit e origine esclusiva): :e, :r, :tear e :w apriranno e salveranno file su tutto il filesystem (inclusi ~/Scaricati, /mnt, /media) rispettando i permessi Linux dell\'utente e bloccando ~/.ssh e ~/.gnupg.'
                : 'Run this tiny local Python service once (127.0.0.1 only, protected by a 256-bit token and strict origin check): :e, :r, :tear, and :w open and save files across the filesystem (including ~/Downloads, /mnt, /media) respecting Linux user permissions while blocking ~/.ssh and ~/.gnupg.'}
            </p>

            {bridgeStatus === 'connected' && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-emerald-300/90">
                {bridgeHomeDir && <span>$HOME = {bridgeHomeDir}</span>}
                <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200">
                  {bridgeLiveFullFs
                    ? isIt ? 'Ambito attivo: Tutto il filesystem' : 'Active scope: Full filesystem'
                    : isIt ? 'Ambito attivo: Solo $HOME (aggiorna Bridge per /mnt)' : 'Active scope: $HOME only (update Bridge for /mnt)'}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCheckAndConnectBridge(true)}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-emerald-950/50 transition-colors cursor-pointer"
              >
                <RefreshCw size={13} className={bridgeStatus === 'checking' ? 'animate-spin' : ''} />
                {isIt ? 'Verifica & Connetti' : 'Verify & Connect'}
              </button>

              <button
                type="button"
                onClick={() => handleCopyBridgeCommand('quick')}
                className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-emerald-300 border border-emerald-500/40 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                title={isIt ? 'Copia comando da incollare in xterm per avviare subito il bridge' : 'Copy terminal command to start the bridge immediately'}
              >
                {copiedBridgeCmd === 'quick' ? <Check size={13} /> : <Terminal size={13} />}
                {copiedBridgeCmd === 'quick'
                  ? isIt ? 'Copiato!' : 'Copied!'
                  : isIt ? 'Copia comando xterm' : 'Copy terminal command'}
              </button>

              <button
                type="button"
                onClick={() => handleCopyBridgeCommand('systemd')}
                className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                title={isIt ? 'Installa come servizio utente systemd (avvio automatico a ogni login Linux)' : 'Install as systemd user service (auto-starts on every Linux login)'}
              >
                {copiedBridgeCmd === 'systemd' ? <Check size={13} className="text-emerald-400" /> : <ShieldCheck size={13} className="text-emerald-400" />}
                {copiedBridgeCmd === 'systemd'
                  ? isIt ? 'Copiato!' : 'Copied!'
                  : isIt ? 'Auto-avvio systemd' : 'systemd auto-start'}
              </button>

              <button
                type="button"
                onClick={() =>
                  downloadLocalBridgeScript({
                    port: bridgeConfig.port,
                    token: bridgeConfig.token,
                    origin: currentOrigin,
                    allowFullFilesystem: bridgeConfig.allowFullFilesystem,
                  })
                }
                className="px-3 py-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-700 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download size={13} />
                livia-bridge.py
              </button>
            </div>

            <div className="pt-2 border-t border-emerald-800/30 flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
              <label className="flex items-center gap-1.5">
                <span>{isIt ? 'Porta:' : 'Port:'}</span>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={bridgeConfig.port}
                  onChange={(e) => {
                    const updated = saveLocalBridgeConfig({ port: Number(e.target.value) });
                    setBridgeConfig(updated);
                  }}
                  className="w-20 bg-zinc-950 border border-zinc-700 rounded px-2 py-0.5 font-mono text-zinc-200 text-[11px] outline-none"
                />
              </label>

              <label className="inline-flex items-center gap-1.5 text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={bridgeConfig.allowFullFilesystem}
                  onChange={(e) => {
                    const nextVal = e.target.checked;
                    const updated = saveLocalBridgeConfig({ allowFullFilesystem: nextVal });
                    setBridgeConfig(updated);
                    setStatusMessage({
                      type: 'info',
                      text: isIt
                        ? nextVal
                          ? 'Ambito impostato su Tutto il filesystem (/mnt, /media, ecc.): riesegui "Auto-avvio systemd" o "Copia comando xterm" per applicare al servizio.'
                          : 'Ambito limitato a $HOME + /tmp:/mnt:/media: riesegui il comando in terminale per applicare al servizio.'
                        : nextVal
                        ? 'Scope set to Full filesystem (/mnt, /media, etc.): re-run "systemd auto-start" or "Copy terminal command" to apply.'
                        : 'Scope restricted to $HOME + /tmp:/mnt:/media: re-run the terminal command to apply.',
                    });
                  }}
                  className="rounded border-zinc-600 bg-zinc-950 text-emerald-500 focus:ring-emerald-500/40"
                />
                <span>
                  {isIt
                    ? 'Tutto il filesystem (rispettando permessi Linux, es. /mnt)'
                    : 'Full filesystem (respecting Linux permissions, e.g. /mnt)'}
                </span>
              </label>

              <button
                type="button"
                onClick={() => {
                  const updated = regenerateLocalBridgeToken();
                  setBridgeConfig(updated);
                  setBridgeStatus('disconnected');
                  setStatusMessage({
                    type: 'info',
                    text: isIt
                      ? 'Nuovo token generato: riesegui il comando in terminale per aggiornare livia-bridge.py.'
                      : 'New token generated: re-run the terminal command to update livia-bridge.py.',
                  });
                }}
                className="inline-flex items-center gap-1 text-zinc-400 hover:text-emerald-300 transition-colors cursor-pointer"
                title={
                  isIt
                    ? 'Ruota la chiave segreta 256-bit condivisa tra LiViA e livia-bridge.py (impedisce ad altri siti/processi locali di usare il bridge). Utile solo se sospetti che il token sia stato esposto: dopo la rigenerazione riesegui "Auto-avvio systemd" o "Copia comando xterm".'
                    : 'Rotates the shared 256-bit secret key between LiViA and livia-bridge.py (blocks other local websites/processes from using the bridge). Only needed if exposed; re-run "systemd auto-start" or "Copy terminal command" afterwards.'
                }
              >
                <KeyRound size={12} />
                {isIt ? 'Rigenera token' : 'Regenerate token'}
              </button>
            </div>

            {/* File Manager Integration Sub-panel ([apri] {} + livia-open + sudo) */}
            <div className="pt-3 border-t border-emerald-800/30 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <Terminal size={13} className="text-emerald-400" />
                  {isIt
                    ? 'Apertura da File Manager ([apri]) & Modalità SUDO'
                    : 'File Manager Launch ([apri]) & SUDO Mode'}
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">
                  ~/.local/bin/livia-open {'{}'}
                </span>
              </div>

              <p className="text-[11px] text-zinc-300 leading-relaxed">
                {isIt
                  ? 'Se hai già usato "Auto-avvio systemd" o "Copia comando xterm" sopra, il file eseguibile ~/.local/bin/livia-open (è un file Python eseguibile, NON una cartella) è già stato installato automaticamente insieme a livia-bridge.py. Di default libera subito il terminale; con -f (--foreground / --wait) attende la chiusura di tutte le finestre aperte (ideale per script ed EDITOR="livia-open -f"; Ctrl+C libera il terminale lasciando LiViA aperta). Per file di root usa "sudo livia-open [-f] file" o il file manager con sudo.'
                  : 'If you already ran "systemd auto-start" or "Copy terminal command" above, the executable file ~/.local/bin/livia-open (an executable Python file, NOT a folder) was already installed alongside livia-bridge.py. By default it detaches immediately; with -f (--foreground / --wait) it waits until all opened windows close (ideal for scripts and EDITOR="livia-open -f"; Ctrl+C frees the terminal while keeping LiViA open). For root files, use "sudo livia-open [-f] file" or a sudo file manager.'}
              </p>

              <pre className="p-2.5 rounded-lg bg-zinc-950/90 border border-zinc-800 text-[11px] font-mono text-emerald-200 overflow-x-auto leading-relaxed select-all">
                {generateFileManagerApriRules()}
              </pre>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyBridgeCommand('livia-open')}
                  className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-emerald-300 border border-emerald-500/40 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  id="copy-livia-open-install-btn"
                >
                  {copiedBridgeCmd === 'livia-open' ? <Check size={13} /> : <Terminal size={13} />}
                  {copiedBridgeCmd === 'livia-open'
                    ? isIt ? 'Copiato!' : 'Copied!'
                    : isIt ? 'Copia installa livia-open' : 'Copy install livia-open'}
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyBridgeCommand('sudo-link')}
                  className="px-3 py-1.5 bg-amber-950/50 hover:bg-amber-900/50 text-amber-300 border border-amber-500/40 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  id="copy-sudo-symlink-btn"
                  title={isIt ? 'Crea /usr/local/bin/livia-open così sudo trova livia-open anche con secure_path' : 'Creates /usr/local/bin/livia-open so sudo finds livia-open under secure_path'}
                >
                  {copiedBridgeCmd === 'sudo-link' ? <Check size={13} /> : <ShieldCheck size={13} />}
                  {copiedBridgeCmd === 'sudo-link'
                    ? isIt ? 'Copiato!' : 'Copied!'
                    : isIt ? 'Abilita sudo livia-open (/usr/local/bin)' : 'Enable sudo livia-open (/usr/local/bin)'}
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyBridgeCommand('apri')}
                  className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  id="copy-apri-rules-btn"
                >
                  {copiedBridgeCmd === 'apri' ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} className="text-emerald-400" />}
                  {copiedBridgeCmd === 'apri'
                    ? isIt ? 'Copiato!' : 'Copied!'
                    : isIt ? 'Copia regole [apri]' : 'Copy [apri] rules'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    downloadLiviaOpenScript({
                      port: bridgeConfig.port,
                      origin: currentAppUrl,
                    })
                  }
                  className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-700 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                  id="download-livia-open-btn"
                >
                  <Download size={13} />
                  livia-open
                </button>
              </div>

              <p className="text-[10px] text-zinc-400 leading-relaxed">
                {isIt
                  ? 'Terminale: "livia-open file.md" (staccato) · "livia-open -f file.md" (attende chiusura) · "livia-open {id}" oppure "livia-open -d {id}" (Google Drive / file manager Drive [x]) · "sudo livia-open -f /etc/fstab" · EDITOR="livia-open -f". Su Debian/Ubuntu clicca "Abilita sudo livia-open" una volta sola.'
                  : 'Terminal: "livia-open file.md" (detached) · "livia-open -f file.md" (waits until closed) · "livia-open {id}" or "livia-open -d {id}" (Google Drive / Drive file manager [x]) · "sudo livia-open -f /etc/fstab" · EDITOR="livia-open -f". On Debian/Ubuntu click "Enable sudo livia-open" once.'}
              </p>
            </div>
          </div>

          {/* Section 2B: Google Drive Direct URL/ID Status */}
          <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <Cloud size={16} className={driveUser ? 'text-blue-400 shrink-0' : 'text-zinc-500 shrink-0'} />
              <div className="min-w-0">
                <div className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
                  <span>{isIt ? 'Google Drive™ (URL / gdrive:ID / CLI livia-open -d {id})' : 'Google Drive™ (URL / gdrive:ID / CLI livia-open -d {id})'}</span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  {driveUser
                    ? isIt
                      ? `Connesso come ${driveUser.displayName || driveUser.email || 'Utente Google'}${driveSessionRemainingMin != null ? ` (~${driveSessionRemainingMin} min · rinnovo auto)` : ''} — controllo conflitti & sola lettura attivo su :w/:wq (:w! forza, :e! ricarica, .docx bloccato su Drive)`
                      : `Connected as ${driveUser.displayName || driveUser.email || 'Google User'}${driveSessionRemainingMin != null ? ` (~${driveSessionRemainingMin} min · auto-refresh)` : ''} — remote conflict & read-only guard active on :w/:wq (:w! forces, :e! reloads, .docx blocked on Drive)`
                    : isIt
                    ? 'Accedi a Google Drive per aprire/salvare tramite link, ID o da CLI (livia-open -d {id}, con controllo conflitti e blocco .docx).'
                    : 'Sign in to Google Drive to open/save via link, ID, or CLI (livia-open -d {id}, with conflict guard and .docx block).'}
                </p>
              </div>
            </div>

            {driveUser ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-md bg-blue-500/10 text-blue-300 border border-blue-500/30 shrink-0">
                <ShieldCheck size={13} />
                {driveSessionRemainingMin != null
                  ? isIt
                    ? `Drive Attivo · ~${driveSessionRemainingMin}m`
                    : `Drive Active · ~${driveSessionRemainingMin}m`
                  : isIt
                  ? 'Drive Attivo (:e / :r / :w)'
                  : 'Drive Active (:e / :r / :w)'}
              </span>
            ) : (
              onDriveSignIn && (
                <button
                  type="button"
                  onClick={async () => {
                    const retry = pendingDriveRetry;
                    const signedIn = await onDriveSignIn();
                    if (signedIn !== false && retry) {
                      await executePath(retry.path, retry.action);
                    }
                  }}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
                >
                  <LogIn size={13} />
                  {isIt ? 'Accedi con Google Drive' : 'Sign in with Google Drive'}
                </button>
              )
            )}
          </div>

          {/* Section 2B: Multi-Folder Virtual $HOME & Multi-File Binding (auto-collapsed when Local POSIX Bridge is connected) */}
          {(() => {
            const isBridgeConnected = bridgeConfig.enabled && bridgeStatus === 'connected';
            const isSection2Expanded = !isBridgeConnected || browserFallbackExpanded;
            return (
          <div className="p-4 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-3.5">
            <button
              type="button"
              onClick={() => {
                if (isBridgeConnected) {
                  setBrowserFallbackExpanded((prev) => !prev);
                }
              }}
              className={`w-full flex items-center justify-between gap-2 flex-wrap text-left ${
                isBridgeConnected ? 'cursor-pointer hover:opacity-90' : 'cursor-default'
              }`}
              aria-expanded={isSection2Expanded}
            >
              <div className="flex items-center gap-2">
                {isBridgeConnected && (
                  isSection2Expanded
                    ? <ChevronDown size={15} className="text-zinc-400 shrink-0" />
                    : <ChevronRight size={15} className="text-zinc-400 shrink-0" />
                )}
                <HardDrive size={16} className={isRootReady ? 'text-emerald-400' : 'text-amber-400'} />
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  {isIt
                    ? isBridgeConnected
                      ? '2. Fallback Solo-Browser (Cartelle Montate & $HOME)'
                      : '2. Cartelle Madri Montate & File in Radice $HOME'
                    : isBridgeConnected
                    ? '2. Browser-Only Fallback (Mounted Folders & $HOME)'
                    : '2. Mounted Parent Folders & $HOME Root Files'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {isBridgeConnected && !isSection2Expanded && (
                  <span className="text-[11px] text-zinc-400">
                    {isIt ? 'Non necessario con POSIX Bridge · Clicca per aprire' : 'Not needed with POSIX Bridge · Click to expand'}
                  </span>
                )}
                {detectedHome && isSection2Expanded && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                    <ShieldCheck size={13} />
                    $HOME = {detectedHome} (~)
                  </span>
                )}
              </div>
            </button>

            {/* Hidden fallback input for webkitdirectory */}
            <input
              ref={fallbackDirInputRef}
              type="file"
              {...({ webkitdirectory: '', directory: '' } as any)}
              multiple
              className="hidden"
              onChange={handleFallbackDirectorySelected}
            />

            {isSection2Expanded && (
            <>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {isIt
                ? 'Fallback senza demone Python (Windows/macOS/Android): quando apri un file dentro una sottocartella (inclusa $HOME/Scaricati), LiViA monta la sua cartella madre sbloccando tutti gli altri file al suo interno.'
                : 'No-daemon browser fallback (Windows/macOS/Android): when you open a file inside a subfolder (including $HOME/Downloads), LiViA mounts its parent folder unlocking all other files inside it.'}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAuthorizeNativeDirectory}
                className="px-3.5 py-2 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 rounded-lg border border-emerald-500/40 flex items-center gap-2 text-xs font-semibold transition-colors cursor-pointer"
                title={
                  isIt
                    ? 'Monta una cartella madre (es. Documenti, Progetti, Scaricati o qualsiasi sottocartella) sbloccando tutti i file al suo interno'
                    : 'Mount a parent folder (e.g. Documents, Projects, Downloads, or any subfolder) unlocking all files inside it'
                }
              >
                <FolderPlus size={15} className="text-emerald-400" />
                {coverageInfo && !coverageInfo.isCovered && !coverageInfo.classification.isDirectHomeRootFile
                  ? isIt
                    ? `+ Monta Cartella Madre (${coverageInfo.classification.parentDirName})`
                    : `+ Mount Parent Folder (${coverageInfo.classification.parentDirName})`
                  : isIt
                  ? '+ Monta Cartella Madre / Sottocartella...'
                  : '+ Mount Parent Folder / Subfolder...'}
              </button>

              <button
                type="button"
                onClick={() => fallbackDirInputRef.current?.click()}
                className="px-3.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-emerald-300 rounded-lg border border-emerald-500/30 flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer"
                title={
                  isIt
                    ? 'Sblocca e monta qualsiasi cartella (inclusa $HOME/Scaricati e cartelle con permessi di sola lettura) salvandola in IndexedDB'
                    : 'Unlock and mount any folder (including $HOME/Downloads and read-only folders) saving it in IndexedDB'
                }
              >
                <RefreshCw size={13} className="text-emerald-400" />
                {isIt ? 'Monta $HOME/Scaricati / Universale' : 'Mount $HOME/Downloads / Universal'}
              </button>

              <button
                type="button"
                onClick={handleBindMultipleHomeFiles}
                className="px-3.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-lg border border-zinc-700 flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer"
                title={
                  isIt
                    ? 'Seleziona uno o più file contemporaneamente (Ctrl/Shift) direttamente nella radice di $HOME'
                    : 'Select one or multiple files at once (Ctrl/Shift) directly inside $HOME root'
                }
              >
                <FileCheck2 size={15} className="text-emerald-400" />
                {isIt
                  ? 'Seleziona File in $HOME (Multiplo)...'
                  : 'Select Files in $HOME (Multiple)...'}
              </button>

              {(mountedDirs.length > 0 || boundFiles.length > 0) && (
                <button
                  type="button"
                  onClick={handleDisconnectAllRoots}
                  className="px-2.5 py-2 text-zinc-400 hover:text-red-400 hover:bg-red-950/30 rounded-lg text-xs transition-colors ml-auto cursor-pointer"
                >
                  {isIt ? 'Scollega Tutto' : 'Disconnect All'}
                </button>
              )}
            </div>

            {/* Mounted Subdirectories List */}
            {mountedDirs.length > 0 && (
              <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <FolderOpen size={12} className="text-emerald-400" />
                  {isIt
                    ? `Cartelle Madri Montate (${mountedDirs.length}) — Tutti i file interni sono sbloccati:`
                    : `Mounted Parent Folders (${mountedDirs.length}) — All internal files unlocked:`}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {mountedDirs.map((dir) => {
                    const needsReauth = dir.mode === 'fs_api' && getMountedDirectoryPermissionState(dir.id) === 'prompt';
                    const isSnapshot = dir.mode === 'fallback';
                    return (
                      <div
                        key={dir.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-zinc-900 border border-zinc-700 text-xs font-mono text-zinc-200"
                      >
                        <span className="text-emerald-400 font-semibold">{dir.name}</span>
                        {dir.basePrefix && (
                          <span className="text-[10px] text-zinc-400">({dir.basePrefix})</span>
                        )}
                        <span
                          className={`text-[9px] font-sans px-1.5 py-0.5 rounded border ${
                            isSnapshot
                              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                              : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                          }`}
                        >
                          {isSnapshot
                            ? dir.indexedFileCount !== undefined
                              ? `${dir.indexedFileCount} file`
                              : isIt ? 'Attiva' : 'Active'
                            : 'Live'}
                        </span>
                        {needsReauth && (
                          <button
                            type="button"
                            onClick={() => handleReauthorizeMount(dir.id, false)}
                            className="ml-1 px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[10px] font-sans font-semibold cursor-pointer"
                            title={isIt ? 'Riattiva permesso con 1 clic (senza aprire il file browser)' : 'Re-enable permission with 1 click (no file browser)'}
                          >
                            {isIt ? 'Riattiva' : 'Re-enable'}
                          </button>
                        )}
                        {isSnapshot && (
                          <button
                            type="button"
                            onClick={() => fallbackDirInputRef.current?.click()}
                            className="ml-1 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 text-[10px] font-sans font-semibold cursor-pointer"
                            title={isIt ? 'Aggiorna elenco file nella cartella' : 'Refresh files in folder'}
                          >
                            {isIt ? 'Aggiorna' : 'Refresh'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await removeMountedDirectory(dir.id);
                            refreshMetadataState();
                          }}
                          className="text-zinc-500 hover:text-red-400 ml-1"
                          title={isIt ? 'Rimuovi cartella' : 'Remove folder'}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Bound Single/Multi Files in $HOME List */}
            {boundFiles.length > 0 && (
              <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <FileCheck2 size={12} className="text-emerald-400" />
                  {isIt
                    ? `File Agganciati in $HOME / Disco (${boundFiles.length}):`
                    : `Bound Files in $HOME / Disk (${boundFiles.length}):`}
                </div>
                <div className="max-h-28 overflow-y-auto divide-y divide-zinc-800/50 border border-zinc-800 rounded-lg bg-zinc-900/50">
                  {boundFiles.map((bf) => (
                    <div
                      key={bf.posixPath}
                      className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs hover:bg-zinc-900"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setPosixInput(bf.posixPath);
                          executePath(bf.posixPath, action);
                        }}
                        className="flex-1 text-left font-mono text-emerald-300 hover:underline truncate"
                      >
                        {bf.posixPath}
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {bf.canWriteDisk && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            :w
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await removeBoundPosixFile(bf.posixPath);
                            refreshMetadataState();
                          }}
                          className="p-0.5 text-zinc-500 hover:text-red-400"
                          title={isIt ? 'Rimuovi permesso file' : 'Remove file permission'}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Detected $HOME Prefix Display/Override */}
            <div className="pt-2 border-t border-zinc-800/80 flex flex-col sm:flex-row sm:items-center gap-2">
              <label className="text-[11px] text-zinc-400 shrink-0">
                {isIt ? 'Percorso $HOME rilevato automaticamente (~):' : 'Auto-detected $HOME path (~):'}
              </label>
              <div className="flex gap-1.5 flex-1">
                <input
                  type="text"
                  value={detectedHome}
                  onChange={(e) => {
                    setDetectedHome(e.target.value);
                    setDetectedHomePrefix(e.target.value);
                  }}
                  placeholder="/home/user"
                  className="flex-1 bg-zinc-900 border border-zinc-800 focus:border-zinc-600 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 outline-none"
                />
              </div>
            </div>
            </>
            )}
          </div>
            );
          })()}

          {/* Section 3A: Recent Google Drive URLs / IDs */}
          {recentDriveRefs.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-blue-400 flex items-center gap-1.5">
                  <Cloud size={13} />
                  {isIt ? 'File Google Drive Recenti (URL / ID)' : 'Recent Google Drive Files (URL / ID)'}
                </span>
              </div>
              <div className="max-h-36 overflow-y-auto divide-y divide-zinc-800/60 border border-zinc-800 rounded-lg bg-zinc-950/50">
                {recentDriveRefs.map((item) => (
                  <div
                    key={item.fileId}
                    className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-zinc-900/80 transition-colors group"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setPosixInput(`gdrive:${item.fileId}`);
                        executePath(`gdrive:${item.fileId}`, action);
                      }}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="font-mono text-xs text-blue-400 truncate group-hover:underline">
                        {item.filename}
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono truncate">
                        gdrive:{item.fileId}
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => executePath(`gdrive:${item.fileId}`, 'open')}
                        className="px-2 py-1 text-[11px] font-mono bg-zinc-800 hover:bg-emerald-600 text-zinc-200 hover:text-white rounded transition-colors"
                        title={isIt ? 'Apri (:e)' : 'Open (:e)'}
                      >
                        :e
                      </button>
                      <button
                        type="button"
                        onClick={() => executePath(`gdrive:${item.fileId}`, 'read')}
                        className="px-2 py-1 text-[11px] font-mono bg-zinc-800 hover:bg-blue-600 text-zinc-200 hover:text-white rounded transition-colors"
                        title={isIt ? 'Inserisci al cursore (:r)' : 'Insert at cursor (:r)'}
                      >
                        :r
                      </button>
                      <button
                        type="button"
                        onClick={() => executePath(`gdrive:${item.fileId}`, 'tear')}
                        className="px-2 py-1 text-[11px] font-mono bg-zinc-800 hover:bg-amber-600 text-zinc-200 hover:text-white rounded transition-colors"
                        title={isIt ? 'Copia negli appunti (:tear)' : 'Copy to clipboard (:tear)'}
                      >
                        :tear
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          removeRecentDriveRef(item.fileId);
                          setRecentDriveRefs(getRecentDriveRefs());
                        }}
                        className="p-1 text-zinc-500 hover:text-red-400 rounded transition-colors"
                        title={isIt ? 'Rimuovi dalla cronologia' : 'Remove from history'}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Section 3B: Recent POSIX Paths */}
          {recentPaths.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Clock size={13} />
                  {isIt ? 'Percorsi POSIX Recenti' : 'Recent POSIX Paths'}
                </span>
              </div>
              <div className="max-h-40 overflow-y-auto divide-y divide-zinc-800/60 border border-zinc-800 rounded-lg bg-zinc-950/50">
                {recentPaths.map((item) => (
                  <div
                    key={item.posixPath}
                    className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-zinc-900/80 transition-colors group"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setPosixInput(item.posixPath);
                        executePath(item.posixPath, action);
                      }}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="font-mono text-xs text-emerald-400 truncate group-hover:underline">
                        {item.posixPath}
                      </div>
                      <div className="text-[11px] text-zinc-500 truncate">
                        {item.filename}
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => executePath(item.posixPath, 'open')}
                        className="px-2 py-1 text-[11px] font-mono bg-zinc-800 hover:bg-emerald-600 text-zinc-200 hover:text-white rounded transition-colors"
                        title={isIt ? 'Apri (:e)' : 'Open (:e)'}
                      >
                        :e
                      </button>
                      <button
                        type="button"
                        onClick={() => executePath(item.posixPath, 'read')}
                        className="px-2 py-1 text-[11px] font-mono bg-zinc-800 hover:bg-blue-600 text-zinc-200 hover:text-white rounded transition-colors"
                        title={isIt ? 'Inserisci al cursore (:r)' : 'Insert at cursor (:r)'}
                      >
                        :r
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          removeRecentPosixPath(item.posixPath);
                          setRecentPaths(getRecentPosixPaths());
                        }}
                        className="p-1 text-zinc-500 hover:text-red-400 rounded transition-colors"
                        title={isIt ? 'Rimuovi dalla cronologia' : 'Remove from history'}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-zinc-950 border-t border-zinc-800 flex items-center justify-between gap-3">
          <div className="text-[11px] text-zinc-500 font-mono hidden sm:block">
            {isIt
              ? 'Vim: :e ~/Scaricati/file  o  :e /home/user/file  o  :e gdrive:<ID>'
              : 'Vim: :e ~/Downloads/file  or  :e /home/user/file  or  :e gdrive:<ID>'}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-xs font-medium transition-colors"
            >
              {isIt ? 'Annulla' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={isLoading || !posixInput.trim()}
              onClick={handlePrimarySubmit}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-lg shadow-emerald-950/50 cursor-pointer"
            >
              {isDriveInput ? <Cloud size={14} /> : <Terminal size={14} />}
              {action === 'open'
                ? isIt
                  ? isDriveInput
                    ? 'Apri da Drive (:e)'
                    : coverageInfo && !coverageInfo.isCovered && !coverageInfo.classification.isDirectHomeRootFile
                    ? `Monta "${coverageInfo.classification.parentDirName}" e Apri (:e)`
                    : 'Apri Percorso (:e)'
                  : isDriveInput
                  ? 'Open from Drive (:e)'
                  : coverageInfo && !coverageInfo.isCovered && !coverageInfo.classification.isDirectHomeRootFile
                  ? `Mount "${coverageInfo.classification.parentDirName}" & Open (:e)`
                  : 'Open Path (:e)'
                : action === 'read'
                ? isIt
                  ? 'Inserisci al Cursore (:r)'
                  : 'Insert at Cursor (:r)'
                : isIt
                ? 'Copia negli Appunti (:tear)'
                : 'Copy to Clipboard (:tear)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
