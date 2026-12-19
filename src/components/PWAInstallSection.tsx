import React, { useState } from 'react';
import { CheckCircle2, Download, HardDrive, RefreshCw, Smartphone, Wifi, WifiOff } from 'lucide-react';
import { usePWAInstall } from '../hooks/useOfflinePwa';

interface PWAInstallSectionProps {
  lang: 'it' | 'en';
  isOnline: boolean;
  isOfflineReady: boolean;
  needRefresh?: boolean;
  onApplyUpdate?: () => void;
}

export const PWAInstallSection: React.FC<PWAInstallSectionProps> = ({
  lang,
  isOnline,
  isOfflineReady,
  needRefresh = false,
  onApplyUpdate,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  return (
    <div className="bg-slate-50 dark:bg-zinc-900/40 border border-gray-200 dark:border-[#2D2D2D] rounded-xl p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="font-bold text-gray-800 dark:text-zinc-100 flex items-center gap-1.5 text-xs">
          <HardDrive size={14} className="text-emerald-500" />
          <span>{lang === 'it' ? 'Modalità Offline & Web App (PWA)' : 'Offline Mode & Web App (PWA)'}</span>
        </h3>
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
            isOnline
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/50'
              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/50'
          }`}
        >
          {isOnline ? <Wifi size={10} /> : <WifiOff size={10} />}
          <span>{isOnline ? 'Online' : 'Offline'}</span>
        </span>
      </div>

      <div className="space-y-1.5 text-[11px] text-gray-600 dark:text-zinc-300 leading-relaxed">
        <div className="flex items-center gap-1.5">
          <CheckCircle2
            size={13}
            className={isOfflineReady ? 'text-emerald-500 shrink-0' : 'text-gray-400 shrink-0'}
          />
          <span>
            {isOfflineReady
              ? lang === 'it'
                ? 'Cache offline attiva: interfaccia, editor Vim, anteprime, esportazioni e Local POSIX Bridge funzionano senza internet.'
                : 'Offline cache active: UI, Vim editor, previews, exports, and Local POSIX Bridge work without internet.'
              : lang === 'it'
                ? 'Preparazione cache offline nel browser in corso (richiede un primo avvio online).'
                : 'Preparing browser offline cache (requires an initial online load).'}
          </span>
        </div>

        <p className="text-[10.5px] text-gray-500 dark:text-zinc-400">
          {lang === 'it'
            ? 'Quando manca la connessione, i servizi cloud (Gemini AI, Google Drive, Import URL) vengono disattivati automaticamente e riattivati al ritorno online.'
            : 'When offline, cloud services (Gemini AI, Google Drive, URL Import) are automatically disabled and re-enabled once reconnected.'}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        {isInstalled && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
            <CheckCircle2 size={12} />
            <span>{lang === 'it' ? 'Installata come Web App' : 'Installed as Web App'}</span>
          </span>
        )}

        {!isInstalled && isInstallable && (
          <button
            type="button"
            onClick={install}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
            id="settings-pwa-install-btn"
          >
            <Download size={13} />
            <span>{lang === 'it' ? 'Installa Web App' : 'Install Web App'}</span>
          </button>
        )}

        {!isInstalled && !isInstallable && isIOS && (
          <button
            type="button"
            onClick={() => setShowIOSGuide((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-zinc-700 bg-white dark:bg-[#0D0F12] text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 text-xs font-bold transition-colors cursor-pointer"
            id="settings-pwa-ios-btn"
          >
            <Smartphone size={13} />
            <span>{lang === 'it' ? 'Installa su iOS' : 'Install on iOS'}</span>
          </button>
        )}

        {needRefresh && isOnline && onApplyUpdate && (
          <button
            type="button"
            onClick={onApplyUpdate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
            id="settings-pwa-update-btn"
          >
            <RefreshCw size={12} />
            <span>{lang === 'it' ? 'Aggiorna Cache Offline' : 'Update Offline Cache'}</span>
          </button>
        )}
      </div>

      {showIOSGuide && (
        <div className="p-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/40 text-[11px] text-blue-900 dark:text-blue-200 space-y-1">
          <p className="font-bold">
            {lang === 'it' ? 'Installazione su iPhone / iPad (Safari):' : 'Install on iPhone / iPad (Safari):'}
          </p>
          <p>
            {lang === 'it'
              ? '1. Tocca il pulsante Condividi nella barra di Safari. 2. Scorri e seleziona "Aggiungi alla schermata Home".'
              : '1. Tap the Share button in the Safari toolbar. 2. Scroll down and tap "Add to Home Screen".'}
          </p>
        </div>
      )}
    </div>
  );
};
