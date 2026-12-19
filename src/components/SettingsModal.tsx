/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  testGeminiConnection,
  AiModelTier,
  DEFAULT_GEMINI_MODEL_ID,
  GeminiModelOption,
  normalizeAiModelTier,
  getAvailableGeminiModels,
  fetchLiveGeminiModels,
  saveCustomGeminiModel,
  removeCustomGeminiModel,
  setActiveGeminiModel,
  getAiModelDisplayName,
  getLastModelsSyncTime,
} from '../utils/geminiClient';
import { 
  X, 
  Key, 
  Sparkles, 
  ExternalLink, 
  Check, 
  Trash2, 
  Eye, 
  EyeOff, 
  Settings, 
  Globe, 
  Hash, 
  Code,
  Sliders,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Zap,
  Cpu,
  Plus,
  WifiOff
} from 'lucide-react';
import { PWAInstallSection } from './PWAInstallSection';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: 'it' | 'en';
  setLang: (lang: 'it' | 'en') => void;
  showLineNumbers: boolean;
  setShowLineNumbers: (val: boolean) => void;
  syntaxHighlightOn: boolean;
  setSyntaxHighlightOn: (val: boolean) => void;
  onOpenAiProfilesModal: () => void;
  editorFontSize: number;
  setEditorFontSize: (val: number) => void;
  showToast: (msg: string, type: 'success' | 'info' | 'error') => void;
  isOnline?: boolean;
  isOfflineReady?: boolean;
  needPwaRefresh?: boolean;
  onApplyPwaUpdate?: () => void;
}

export function SettingsModal({
  isOpen,
  onClose,
  lang,
  setLang,
  showLineNumbers,
  setShowLineNumbers,
  syntaxHighlightOn,
  setSyntaxHighlightOn,
  editorFontSize,
  setEditorFontSize,
  onOpenAiProfilesModal,
  showToast,
  isOnline = true,
  isOfflineReady = false,
  needPwaRefresh = false,
  onApplyPwaUpdate,
}: SettingsModalProps) {
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [defaultModel, setDefaultModel] = useState<AiModelTier>(DEFAULT_GEMINI_MODEL_ID);
  const [availableModels, setAvailableModels] = useState<GeminiModelOption[]>(() => getAvailableGeminiModels());
  const [isSyncingModels, setIsSyncingModels] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(() => getLastModelsSyncTime());
  const [customModelInput, setCustomModelInput] = useState('');
  const [activeTab, setActiveTab] = useState<'ai' | 'editor' | 'misc'>('ai');
  const [isTestingKey, setIsTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; isCloudDisabled?: boolean } | null>(null);
  const [isKeySaved, setIsKeySaved] = useState(false);

  const handleTestKey = async () => {
    setIsTestingKey(true);
    setTestResult(null);
    try {
      const keyToTest = apiKeyInput.trim();
      const start = Date.now();
      const data = await testGeminiConnection(keyToTest, lang, defaultModel);
      const elapsed = Date.now() - start;
      if (data.ok) {
        setTestResult({
          ok: true,
          message: lang === 'it' 
            ? `API Operativa (${elapsed}ms)! Modello attivo: ${data.model}`
            : `API Working (${elapsed}ms)! Active model: ${data.model}`
        });
      } else {
        setTestResult({
          ok: false,
          message: data.error || (lang === 'it' ? 'Errore test connessione' : 'Connection test error'),
          isCloudDisabled: data.isCloudDisabled
        });
      }
    } catch (e: any) {
      setTestResult({
        ok: false,
        message: e?.message || (lang === 'it' ? 'Errore di rete' : 'Network error')
      });
    } finally {
      setIsTestingKey(false);
    }
  };

  useEffect(() => {
    if (isOpen && typeof window !== 'undefined') {
      const savedKey = localStorage.getItem('livia_custom_gemini_key') || '';
      setApiKeyInput(savedKey);
      const rawModel = localStorage.getItem('livia_gemini_model') || localStorage.getItem('livia_default_model') || DEFAULT_GEMINI_MODEL_ID;
      const sanitizedModel = normalizeAiModelTier(rawModel);
      if (rawModel !== sanitizedModel) {
        localStorage.setItem('livia_gemini_model', sanitizedModel);
        localStorage.setItem('livia_default_model', sanitizedModel);
      }
      setDefaultModel(sanitizedModel);
      setAvailableModels(getAvailableGeminiModels(sanitizedModel));
      setLastSyncAt(getLastModelsSyncTime());
    }
  }, [isOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onModelsUpdated = () => {
      const current = normalizeAiModelTier(localStorage.getItem('livia_gemini_model'));
      setAvailableModels(getAvailableGeminiModels(current));
      setLastSyncAt(getLastModelsSyncTime());
    };
    const onModelChanged = (e: Event) => {
      const ev = e as CustomEvent<{ model?: string }>;
      const m = normalizeAiModelTier(ev.detail?.model || localStorage.getItem('livia_gemini_model'));
      setDefaultModel(m);
      setAvailableModels(getAvailableGeminiModels(m));
    };
    window.addEventListener('livia-models-updated', onModelsUpdated);
    window.addEventListener('livia-model-changed', onModelChanged);
    return () => {
      window.removeEventListener('livia-models-updated', onModelsUpdated);
      window.removeEventListener('livia-model-changed', onModelChanged);
    };
  }, []);

  if (!isOpen) return null;

  const handleSaveApiKey = () => {
    const trimmed = apiKeyInput.trim();
    if (trimmed) {
      localStorage.setItem('livia_custom_gemini_key', trimmed);
      setIsKeySaved(true);
      setTimeout(() => setIsKeySaved(false), 2000);
      showToast(
        lang === 'it' 
          ? 'Chiave API Gemini personale salvata nel browser!' 
          : 'Personal Gemini API Key saved locally!',
        'success'
      );
    } else {
      localStorage.removeItem('livia_custom_gemini_key');
      setIsKeySaved(true);
      setTimeout(() => setIsKeySaved(false), 2000);
      showToast(
        lang === 'it' 
          ? 'Chiave API Gemini rimossa. Verrà usata la chiave di default.' 
          : 'Custom Gemini API Key removed. Default key will be used.',
        'info'
      );
    }
  };

  const handleClearApiKey = () => {
    setApiKeyInput('');
    localStorage.removeItem('livia_custom_gemini_key');
    showToast(
      lang === 'it' 
        ? 'Chiave API personalizzata rimossa con successo.' 
        : 'Custom API Key successfully removed.',
      'info'
    );
  };

  const handleModelChange = (model: AiModelTier) => {
    const normalized = setActiveGeminiModel(model, true);
    setDefaultModel(normalized);
    setAvailableModels(getAvailableGeminiModels(normalized));
    const label = getAiModelDisplayName(normalized);
    showToast(
      lang === 'it'
        ? `Modello AI predefinito impostato su ${label}`
        : `Default AI model set to ${label}`,
      'info'
    );
  };

  const handleSyncModelsFromApi = async () => {
    setIsSyncingModels(true);
    try {
      const keyToUse = apiKeyInput.trim() || undefined;
      const result = await fetchLiveGeminiModels(keyToUse, lang);
      if (result.ok) {
        setAvailableModels(result.models);
        setLastSyncAt(getLastModelsSyncTime());
        showToast(
          lang === 'it'
            ? `Catalogo aggiornato da Gemini API: ${result.apiCount} modelli compatibili trovati.`
            : `Catalog synced from Gemini API: ${result.apiCount} compatible models found.`,
          'success'
        );
      } else {
        showToast(
          result.error || (lang === 'it' ? 'Impossibile aggiornare i modelli da API.' : 'Failed to refresh models from API.'),
          'error'
        );
      }
    } finally {
      setIsSyncingModels(false);
    }
  };

  const handleAddCustomModel = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const raw = customModelInput.trim();
    if (!raw) return;
    const saved = saveCustomGeminiModel(raw);
    if (!saved.ok || !saved.model) {
      showToast(
        saved.error || (lang === 'it' ? 'ID modello non valido.' : 'Invalid model ID.'),
        'error'
      );
      return;
    }
    const active = setActiveGeminiModel(saved.model.id, false);
    setDefaultModel(active);
    setAvailableModels(getAvailableGeminiModels(active));
    setCustomModelInput('');
    showToast(
      lang === 'it'
        ? `Modello personalizzato attivato: ${getAiModelDisplayName(active)}`
        : `Custom model activated: ${getAiModelDisplayName(active)}`,
      'success'
    );
  };

  const handleRemoveCustomModel = (modelId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    removeCustomGeminiModel(modelId);
    const active = normalizeAiModelTier(localStorage.getItem('livia_gemini_model'));
    setDefaultModel(active);
    setAvailableModels(getAvailableGeminiModels(active));
    showToast(
      lang === 'it' ? `Modello "${modelId}" rimosso.` : `Model "${modelId}" removed.`,
      'info'
    );
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg bg-white dark:bg-[#16181D] border border-gray-200 dark:border-[#2D2D2D] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-100 dark:border-[#2D2D2D] bg-gray-50/50 dark:bg-[#0D0F12]/50">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-blue-500/10 text-blue-500">
              <Settings size={18} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-gray-900 dark:text-zinc-100">
                {lang === 'it' ? 'Impostazioni LiViA' : 'LiViA Settings'}
              </h2>
              <p className="text-[11px] text-gray-500 dark:text-zinc-400">
                {lang === 'it' ? 'Personalizza l\'editor e collega le tue chiavi' : 'Customize editor & connect your keys'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex px-2 pt-2 border-b border-gray-100 dark:border-[#2D2D2D] bg-gray-50/50 dark:bg-[#0D0F12]/50">
          <button
            onClick={() => setActiveTab('ai')}
            className={`px-4 py-2 text-xs font-bold transition-colors cursor-pointer border-b-2 flex items-center gap-1.5 ${
              activeTab === 'ai' 
                ? 'border-blue-500 text-blue-600 dark:text-blue-400' 
                : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-zinc-400 dark:hover:text-zinc-300'
            }`}
          >
            <Sparkles size={14} /> AI & API
          </button>
          <button
            onClick={() => setActiveTab('editor')}
            className={`px-4 py-2 text-xs font-bold transition-colors cursor-pointer border-b-2 flex items-center gap-1.5 ${
              activeTab === 'editor' 
                ? 'border-blue-500 text-blue-600 dark:text-blue-400' 
                : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-zinc-400 dark:hover:text-zinc-300'
            }`}
          >
            <Sliders size={14} /> Editor
          </button>
          <button
            onClick={() => setActiveTab('misc')}
            className={`px-4 py-2 text-xs font-bold transition-colors cursor-pointer border-b-2 flex items-center gap-1.5 ${
              activeTab === 'misc' 
                ? 'border-blue-500 text-blue-600 dark:text-blue-400' 
                : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-zinc-400 dark:hover:text-zinc-300'
            }`}
          >
            <Globe size={14} /> Advanced
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 space-y-4 overflow-y-auto text-xs leading-relaxed text-gray-700 dark:text-zinc-300">
          
          {/* TAB: AI & API */}
          {activeTab === 'ai' && (
            <div className="space-y-4">
              
              {/* Gemini Gems (AI Profiles) */}
              <div className="bg-purple-50/50 dark:bg-purple-900/10 border border-purple-200/50 dark:border-purple-800/30 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-purple-800 dark:text-purple-400 flex items-center gap-1.5 text-xs">
                    <Sparkles size={14} className="text-purple-500" />
                    <span>{lang === 'it' ? 'Gemini Gems (Profili AI)' : 'Gemini Gems (AI Profiles)'}</span>
                  </h3>
                  <button
                    type="button"
                    onClick={onOpenAiProfilesModal}
                    className="px-2.5 py-1 bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-bold rounded-lg transition-all cursor-pointer"
                  >
                    {lang === 'it' ? 'Gestisci Profili' : 'Manage Profiles'}
                  </button>
                </div>
                <p className="text-[11px] text-gray-600 dark:text-zinc-400 leading-relaxed">
                  {lang === 'it'
                    ? 'Configura istruzioni di sistema personalizzate (System Prompts) da applicare alle richieste AI.'
                    : 'Configure custom system instructions (System Prompts) to apply to your AI requests.'}
                </p>
              </div>

              {/* API Key */}
              <div className="bg-blue-500/5 border border-blue-500/20 rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-blue-800 dark:text-[#8AB4F8] flex items-center gap-1.5 text-xs">
                    <Key size={14} className="text-blue-500" />
                    <span>{lang === 'it' ? 'Chiave API Google Gemini™ Personale' : 'Personal Google Gemini™ API Key'}</span>
                  </h3>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-bold">
                    {apiKeyInput ? (lang === 'it' ? 'Attiva (Utente)' : 'Active (User)') : (lang === 'it' ? 'Default' : 'Default')}
                  </span>
                </div>
                <p className="text-[11px] text-gray-600 dark:text-zinc-300 leading-relaxed font-sans">
                  {lang === 'it'
                    ? "Genera gratuitamente la tua API Key su Google AI Studio™ per risposte veloci ed evitare limiti di quota. L'uso delle API Key attinge al Free Tier developer."
                    : "Generate a free personal API key on Google AI Studio™ for high-speed AI responses and no quota limits. API usage runs on the developer Free Tier."}
                </p>
                <div className="space-y-2">
                  <div className="relative flex items-center">
                    <input
                      type={showApiKey ? "text" : "password"}
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      placeholder="AIzaSy..."
                      className="w-full pl-3 pr-10 py-2 rounded-xl bg-white dark:bg-[#0D0F12] border border-gray-300 dark:border-[#2D2D2D] text-gray-900 dark:text-zinc-100 font-mono text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden transition-all placeholder:text-gray-400 dark:placeholder:text-zinc-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey(!showApiKey)}
                      className="absolute right-2.5 p-1 text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300 cursor-pointer"
                      title={showApiKey ? "Nascondi" : "Mostra"}
                    >
                      {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSaveApiKey}
                      className={`px-4 py-2 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex-1 flex items-center justify-center gap-1 ${
                        isKeySaved ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'
                      }`}
                    >
                      {isKeySaved && <Check size={14} />}
                      {isKeySaved 
                        ? (lang === 'it' ? 'Salvata!' : 'Saved!') 
                        : (lang === 'it' ? 'Salva Chiave' : 'Save Key')}
                    </button>
                    <button
                      type="button"
                      onClick={handleTestKey}
                      disabled={isTestingKey || !isOnline}
                      className="px-3 py-2 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1 border border-indigo-200 dark:border-indigo-800/40"
                      title={
                        !isOnline
                          ? (lang === 'it' ? 'Modalità offline: test API non disponibile senza connessione' : 'Offline mode: API test unavailable without connection')
                          : (lang === 'it' ? 'Verifica connessione con Gemini API' : 'Test connection with Gemini API')
                      }
                    >
                      <RefreshCw size={12} className={isTestingKey ? "animate-spin" : ""} />
                      <span>{isTestingKey ? (lang === 'it' ? 'Test...' : 'Testing...') : (lang === 'it' ? 'Test API' : 'Test API')}</span>
                    </button>
                    {apiKeyInput && (
                      <button
                        type="button"
                        onClick={handleClearApiKey}
                        className="px-3 py-2 bg-red-100 dark:bg-red-950/30 text-red-600 dark:text-red-400 hover:bg-red-200 dark:hover:bg-red-900/40 text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1"
                        title={lang === 'it' ? 'Rimuovi chiave' : 'Remove key'}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>

                  {/* Diagnostic Test Feedback */}
                  {testResult && (
                    <div className={`p-2.5 rounded-xl text-xs flex items-start gap-2 animate-in fade-in ${
                      testResult.ok 
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300' 
                        : 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                    }`}>
                      {testResult.ok ? (
                        <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle size={14} className="text-amber-500 shrink-0 mt-0.5" />
                      )}
                      <div className="flex-1 text-[11px] leading-relaxed">
                        <p className="font-semibold">{testResult.message}</p>
                        {testResult.isCloudDisabled && (
                          <div className="mt-2">
                            <a
                              href="https://console.cloud.google.com/apis/library/generativelanguage.googleapis.com"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-[10px]"
                            >
                              <span>{lang === 'it' ? 'Abilita Generative Language API in Google Cloud' : 'Enable Generative Language API in Cloud'}</span>
                              <ExternalLink size={10} />
                            </a>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Helpful Cloud & AI Studio Links */}
                <div className="pt-2 flex flex-col items-center gap-1.5 text-center">
                  <a
                    href="https://aistudio.google.com/app/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline hover:text-blue-800 dark:hover:text-blue-300 transition-colors"
                  >
                    <span>{lang === 'it' ? '👉 Crea una nuova API Key gratuita su Google AI Studio' : '👉 Create a free API Key on Google AI Studio'}</span>
                    <ExternalLink size={12} />
                  </a>
                  <a
                    href="https://console.cloud.google.com/apis/library/generativelanguage.googleapis.com"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-[10px] text-gray-500 dark:text-zinc-400 hover:underline hover:text-gray-800 dark:hover:text-zinc-200 transition-colors"
                  >
                    <span>{lang === 'it' ? '💡 Chiave da Google Cloud? Abilita Generative Language API qui' : '💡 Key from Google Cloud? Enable Generative Language API here'}</span>
                    <ExternalLink size={10} />
                  </a>
                </div>
              </div>

              {/* Gemini Model (Dynamic + Custom ID) */}
              <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h3 className="font-bold text-amber-800 dark:text-amber-400 flex items-center gap-1.5 text-xs">
                      <Sparkles size={14} className="text-amber-500" />
                      <span>{lang === 'it' ? 'Modelli Gemini (Aggiornamento Dinamico)' : 'Gemini Models (Dynamic Registry)'}</span>
                    </h3>
                    {lastSyncAt && (
                      <p className="text-[10px] text-gray-500 dark:text-zinc-400 mt-0.5">
                        {lang === 'it' ? 'Ultimo sync API: ' : 'Last API sync: '}
                        {new Date(lastSyncAt).toLocaleString()}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleSyncModelsFromApi}
                    disabled={isSyncingModels || !isOnline}
                    className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-[10px] font-bold rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 shadow-2xs"
                    title={
                      !isOnline
                        ? (lang === 'it' ? 'Modalità offline: sincronizzazione modelli disponibile solo online' : 'Offline mode: model sync requires internet connection')
                        : (lang === 'it' ? 'Interroga Google Gemini API per scoprire automaticamente i nuovi modelli' : 'Query Google Gemini API to discover new models automatically')
                    }
                    id="settings-sync-models-btn"
                  >
                    {!isOnline ? <WifiOff size={11} /> : <RefreshCw size={11} className={isSyncingModels ? 'animate-spin' : ''} />}
                    <span>
                      {!isOnline
                        ? 'Offline'
                        : isSyncingModels
                          ? (lang === 'it' ? 'Aggiornamento...' : 'Syncing...')
                          : (lang === 'it' ? 'Aggiorna da API' : 'Refresh from API')}
                    </span>
                  </button>
                </div>

                {/* Add/use any future custom Gemini model ID directly without touching code */}
                <form onSubmit={handleAddCustomModel} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={customModelInput}
                    onChange={(e) => setCustomModelInput(e.target.value)}
                    placeholder={lang === 'it' ? 'ID modello (es. gemini-helium, gemini-5-flash...)' : 'Custom model ID (e.g. gemini-helium, gemini-5-flash...)'}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0D0F12] border border-gray-300 dark:border-[#2D2D2D] text-gray-900 dark:text-zinc-100 font-mono text-[11px] focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                    id="settings-custom-model-input"
                  />
                  <button
                    type="submit"
                    disabled={!customModelInput.trim()}
                    className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-bold rounded-lg transition-colors cursor-pointer flex items-center gap-1 shrink-0"
                    id="settings-add-custom-model-btn"
                  >
                    <Plus size={12} />
                    <span>{lang === 'it' ? 'Usa' : 'Use'}</span>
                  </button>
                </form>

                <div className="flex flex-col gap-2 max-h-64 overflow-y-auto pr-0.5">
                  {availableModels.map((m) => {
                    const isSelected = defaultModel === m.id;
                    const activeCardClass =
                      m.id === 'gemini-helium'
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700/60'
                        : m.id === 'gemini-4-neon'
                          ? 'bg-indigo-50 dark:bg-indigo-950/30 border-indigo-400 dark:border-indigo-700/60'
                          : 'bg-amber-100 dark:bg-amber-900/30 border-amber-400 dark:border-amber-700/60';
                    return (
                      <div
                        key={m.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleModelChange(m.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleModelChange(m.id);
                          }
                        }}
                        className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                          isSelected
                            ? activeCardClass
                            : 'bg-white dark:bg-[#0D0F12] border-gray-200 dark:border-[#2D2D2D] hover:bg-gray-50 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-bold text-gray-900 dark:text-zinc-100 text-xs">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="truncate">{m.label}</span>
                            <span className="font-mono text-[10px] font-normal text-gray-500 dark:text-zinc-400">
                              ({m.id})
                            </span>
                            {m.source === 'api' && (
                              <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300">
                                API
                              </span>
                            )}
                            {m.source === 'custom' && (
                              <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300">
                                Custom
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {m.source === 'custom' && (
                              <button
                                type="button"
                                onClick={(e) => handleRemoveCustomModel(m.id, e)}
                                className="p-1 rounded text-red-500 hover:bg-red-100 dark:hover:bg-red-950/40 cursor-pointer"
                                title={lang === 'it' ? 'Rimuovi modello personalizzato' : 'Remove custom model'}
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                            {isSelected && <Check size={14} className="text-emerald-600 dark:text-emerald-400" />}
                          </div>
                        </div>
                        {(lang === 'it' ? m.descriptionIt : m.descriptionEn) && (
                          <p className="text-[10px] text-gray-500 dark:text-zinc-400 mt-0.5 line-clamp-2">
                            {lang === 'it' ? m.descriptionIt : m.descriptionEn}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
                <p className="text-[10px] text-gray-500 dark:text-zinc-400">
                  {lang === 'it'
                    ? 'Puoi anche cambiare modello da Vim con :gem model <id> (es. :gem model gemini-helium), aggiornare con :gem models refresh oppure impostarlo in .lvarc (set model=<id>).'
                    : 'You can also switch models from Vim via :gem model <id> (e.g. :gem model gemini-helium), sync with :gem models refresh, or set it in .lvarc (set model=<id>).'}
                </p>
              </div>

            </div>
          )}

          {/* TAB: EDITOR */}
          {activeTab === 'editor' && (
            <div className="bg-gray-50 dark:bg-zinc-900/30 border border-gray-200 dark:border-[#2D2D2D] rounded-xl p-3.5 space-y-2">
              <h3 className="font-bold text-gray-800 dark:text-zinc-200 flex items-center gap-1.5 text-xs mb-3">
                <Sliders size={14} className="text-gray-500" />
                <span>{lang === 'it' ? 'Preferenze Editor' : 'Editor Preferences'}</span>
              </h3>
              <div className="space-y-1">
                
                {/* Numeri di riga */}
                <div className="flex items-center justify-between py-2 border-b border-gray-200 dark:border-[#2D2D2D]">
                  <span className="flex items-center gap-1.5 text-gray-700 dark:text-zinc-300 font-medium">
                    <Hash size={14} className="text-purple-500" />
                    {lang === 'it' ? 'Numeri di Riga (:set number)' : 'Line Numbers (:set number)'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowLineNumbers(!showLineNumbers)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                      showLineNumbers 
                        ? 'bg-emerald-600 text-white' 
                        : 'bg-gray-200 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400'
                    }`}
                  >
                    {showLineNumbers ? (lang === 'it' ? 'ATTIVI' : 'ON') : (lang === 'it' ? 'DISATTIVI' : 'OFF')}
                  </button>
                </div>

                {/* Evidenziazione sintassi */}
                <div className="flex items-center justify-between py-2 border-b border-gray-200 dark:border-[#2D2D2D]">
                  <span className="flex items-center gap-1.5 text-gray-700 dark:text-zinc-300 font-medium">
                    <Code size={14} className="text-amber-500" />
                    {lang === 'it' ? 'Sintassi Colore (:set syntax)' : 'Syntax Color (:set syntax)'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSyntaxHighlightOn(!syntaxHighlightOn)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                      syntaxHighlightOn 
                        ? 'bg-emerald-600 text-white' 
                        : 'bg-gray-200 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400'
                    }`}
                  >
                    {syntaxHighlightOn ? (lang === 'it' ? 'ATTIVA' : 'ON') : (lang === 'it' ? 'DISATTIVA' : 'OFF')}
                  </button>
                </div>

                {/* Dimensione Font Editor */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2 pt-3">
                  <span className="text-gray-700 dark:text-zinc-300 font-medium text-xs sm:text-sm">
                    {lang === 'it' ? 'Dimensione Font Editor:' : 'Editor Font Size:'}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-1">
                    {[12, 14, 18, 24, 30, 32, 36, 40, 48].map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setEditorFontSize(sz)}
                        className={`px-3 py-1.5 sm:px-2 sm:py-1 rounded-xl sm:rounded-lg text-sm sm:text-xs font-mono font-bold cursor-pointer transition-all ${
                          editorFontSize === sz
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-gray-200 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-300 dark:hover:bg-zinc-700'
                        }`}
                      >
                        {sz}px
                      </button>
                    ))}
                  </div>
                </div>

              </div>
            </div>
          )}

          {/* TAB: MISC */}
          {activeTab === 'misc' && (
            <div className="space-y-4">
              
              {/* Lingua */}
              <div className="bg-gray-50 dark:bg-zinc-900/30 border border-gray-200 dark:border-[#2D2D2D] rounded-xl p-3.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-gray-700 dark:text-zinc-300 font-bold text-xs">
                  <Globe size={14} className="text-blue-500" />
                  {lang === 'it' ? 'Lingua dell\'Interfaccia:' : 'Interface Language:'}
                </span>
                <div className="flex items-center gap-1 bg-white dark:bg-[#0D0F12] border border-gray-200 dark:border-[#2D2D2D] p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setLang('it')}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold cursor-pointer transition-all ${
                      lang === 'it' ? 'bg-emerald-600 text-white' : 'text-gray-500 dark:text-zinc-400'
                    }`}
                  >
                    IT
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold cursor-pointer transition-all ${
                      lang === 'en' ? 'bg-emerald-600 text-white' : 'text-gray-500 dark:text-zinc-400'
                    }`}
                  >
                    EN
                  </button>
                </div>
              </div>

              {/* Modalità Offline & Installazione Web App (PWA) */}
              <PWAInstallSection
                lang={lang}
                isOnline={isOnline}
                isOfflineReady={isOfflineReady}
                needRefresh={needPwaRefresh}
                onApplyUpdate={onApplyPwaUpdate}
              />

              {/* Workspace SDK */}
              <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-emerald-800 dark:text-emerald-400 flex items-center gap-1.5 text-xs">
                    <Code size={14} className="text-emerald-500" />
                    <span>Integrazione Google Workspace™</span>
                  </h3>
                </div>
                <div className="text-[11px] text-gray-600 dark:text-zinc-300 leading-relaxed space-y-1.5 pt-1">
                  {lang === 'it' ? (
                    <>
                      <p>Puoi utilizzare <strong>LiViA Editor™</strong> come componente aggiuntivo (add-on) direttamente all'interno dei tuoi documenti e file cloud. Per farlo:</p>
                      <ol className="list-decimal pl-4 space-y-1 text-gray-700 dark:text-zinc-400">
                        <li>Apri <strong>Google Drive™</strong> o un documento in <strong>Google Docs™</strong>.</li>
                        <li>Clicca sull'icona '+' (Installa componenti aggiuntivi) nella barra laterale destra.</li>
                        <li>Cerca "LiViA Editor" all'interno del <strong>Google Workspace™ Marketplace</strong>.</li>
                        <li>Clicca su "Installa" e concedi le autorizzazioni per iniziare a modificare i tuoi file con la potenza di LiViA.</li>
                      </ol>
                    </>
                  ) : (
                    <>
                      <p>You can use <strong>LiViA Editor™</strong> as an add-on directly within your cloud documents and files. To do so:</p>
                      <ol className="list-decimal pl-4 space-y-1 text-gray-700 dark:text-zinc-400">
                        <li>Open <strong>Google Drive™</strong> or a document in <strong>Google Docs™</strong>.</li>
                        <li>Click the '+' icon (Get add-ons) on the right sidebar.</li>
                        <li>Search for "LiViA Editor" inside the <strong>Google Workspace™ Marketplace</strong>.</li>
                        <li>Click "Install" and grant the permissions to start editing your files with the power of LiViA.</li>
                      </ol>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-gray-100 dark:border-zinc-800 text-[10px] text-gray-400 dark:text-zinc-500 text-center">
            Google Drive™, Google Docs™, Google Workspace™ and Gemini™ are trademarks of Google LLC.
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-gray-100 dark:border-[#2D2D2D] bg-gray-50/50 dark:bg-[#0D0F12]/50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-gray-900 dark:bg-zinc-100 text-white dark:text-gray-900 font-bold text-xs hover:opacity-90 transition-opacity cursor-pointer"
          >
            {lang === 'it' ? 'Salva & Chiudi' : 'Save & Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
