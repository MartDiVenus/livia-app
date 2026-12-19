import { GoogleGenAI } from '@google/genai';

export type AiModelTier = string;

export const DEFAULT_GEMINI_MODEL_ID = 'gemini-helium';

const STORAGE_KEY_ACTIVE_MODEL = 'livia_gemini_model';
const STORAGE_KEY_DEFAULT_MODEL = 'livia_default_model';
const STORAGE_KEY_API_MODELS_CACHE = 'livia_gemini_models_cache';
const STORAGE_KEY_API_MODELS_SYNCED_AT = 'livia_gemini_models_synced_at';
const STORAGE_KEY_CUSTOM_MODELS = 'livia_gemini_custom_models';

export interface GeminiModelOption {
  id: string;
  label: string;
  shortLabel: string;
  descriptionIt?: string;
  descriptionEn?: string;
  badge?: 'free' | 'pro' | 'reasoning' | 'fast' | 'api' | 'custom';
  source: 'builtin' | 'api' | 'custom';
}

export const BUILTIN_GEMINI_MODELS: GeminiModelOption[] = [
  {
    id: 'gemini-helium',
    label: 'Gemini Helium (Elio)',
    shortLabel: 'HELIUM',
    descriptionIt: 'Consigliato / Free Tier — veloce ed equilibrato (sostituisce Hydrogen).',
    descriptionEn: 'Recommended / Free Tier — fast and balanced (replaces Hydrogen).',
    badge: 'free',
    source: 'builtin',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    shortLabel: '4.0 NEON',
    descriptionIt: 'Testi complessi, codice e analisi STEM avanzata.',
    descriptionEn: 'Complex text, coding, and advanced STEM analysis.',
    badge: 'pro',
    source: 'builtin',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    shortLabel: '4.0 CARBON',
    descriptionIt: 'Modello ammiraglia per ragionamento profondo, architettura e debugging.',
    descriptionEn: 'Flagship model for deep reasoning, architecture, and complex debugging.',
    badge: 'reasoning',
    source: 'builtin',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    shortLabel: '3.5 LITE',
    descriptionIt: 'Ultra veloce e leggero per modifiche rapide e traduzioni brevi.',
    descriptionEn: 'Ultra-fast and lightweight for quick edits and short translations.',
    badge: 'fast',
    source: 'builtin',
  },
];

const NON_TEXT_MODEL_PATTERNS = [
  'embedding',
  'text-embedding',
  'imagen',
  'veo',
  'lyria',
  'tts',
  'native-audio',
  'live',
  'aqa',
  'robotics',
  'computer-use',
  'image-generation',
  'image-preview',
  '-image',
  'whisper',
  'chirp',
];

export function isDeprecatedGeminiModel(rawId: string): boolean {
  const id = rawId.trim().toLowerCase().replace(/^models\//, '');
  if (!id) return false;
  return (
    id === 'gemini-pro' ||
    id === 'gemini-pro-vision' ||
    id.startsWith('gemini-1.0') ||
    id.startsWith('gemini-1.5') ||
    id.startsWith('gemini-2.0') ||
    id.startsWith('lyria-realtime-exp')
  );
}

export function isValidCustomModelId(rawId: string): boolean {
  const cleaned = rawId.trim().replace(/^models\//i, '');
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,79}$/.test(cleaned);
}

export function formatGeminiModelLabel(id: string): string {
  const clean = id.trim().toLowerCase().replace(/^models\//, '');
  const builtin = BUILTIN_GEMINI_MODELS.find((m) => m.id === clean);
  if (builtin) return builtin.label;

  return clean
    .split('-')
    .filter(Boolean)
    .map((part) => {
      if (/^\d+(\.\d+)?$/.test(part)) return part;
      if (part === 'exp' || part === 'preview' || part === 'latest') {
        return part.charAt(0).toUpperCase() + part.slice(1);
      }
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

export function getAiModelShortName(tier: AiModelTier): string {
  const normalized = normalizeAiModelTier(tier);
  const all = getAvailableGeminiModels(normalized);
  const found = all.find((m) => m.id === normalized);
  if (found && found.shortLabel) return found.shortLabel;

  const compact = normalized
    .replace(/^gemini-/, '')
    .replace(/-/g, ' ')
    .toUpperCase();
  return compact.length > 16 ? compact.slice(0, 16) : compact;
}

export function normalizeAiModelTier(raw?: string | null): AiModelTier {
  const val = (raw || '').trim().toLowerCase().replace(/^models\//, '');
  if (!val) return DEFAULT_GEMINI_MODEL_ID;

  // Built-in & legacy aliases -> canonical Gemini model IDs
  if (
    val === 'helium' ||
    val === 'elio' ||
    val === 'gemini-helium' ||
    val === 'gemini-elio' ||
    val === 'hydrogen' ||
    val === 'gemini-4-hydrogen' ||
    val === '4-hydrogen' ||
    val === 'flash' ||
    val === '4' ||
    val === '4.0'
  ) {
    return 'gemini-helium';
  }

  if (
    val === 'carbon' ||
    val === 'gemini-4-carbon' ||
    val === '4-carbon' ||
    val === 'argon' ||
    val === 'gemini-4-argon' ||
    val === '4-argon'
  ) {
    return 'gemini-4-carbon';
  }

  if (
    val === 'neon' ||
    val === 'gemini-4-neon' ||
    val === '4-neon' ||
    val === 'pro' ||
    val === 'pro-thinking' ||
    val.includes('3.1-pro')
  ) {
    return 'gemini-4-neon';
  }

  if (
    val === 'lite' ||
    val === 'flash-lite' ||
    val === '3.5-flash-lite' ||
    val === 'gemini-3.5-flash-lite'
  ) {
    return 'gemini-3.5-flash-lite';
  }

  // Block deprecated/retiring models and upgrade safely to Helium
  if (
    isDeprecatedGeminiModel(val) ||
    val.includes('3.8') ||
    val.includes('3.7')
  ) {
    return DEFAULT_GEMINI_MODEL_ID;
  }

  // Preserve any valid custom or newly released Gemini model ID verbatim!
  if (isValidCustomModelId(val)) {
    return val;
  }

  return DEFAULT_GEMINI_MODEL_ID;
}

export function getAiModelDisplayName(tier: AiModelTier): string {
  const normalized = normalizeAiModelTier(tier);
  const all = getAvailableGeminiModels(normalized);
  const found = all.find((m) => m.id === normalized);
  if (found) {
    return `${found.label} (${found.id})`;
  }
  return `${formatGeminiModelLabel(normalized)} (${normalized})`;
}

function readStoredModels(storageKey: string): GeminiModelOption[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is GeminiModelOption =>
        Boolean(item && typeof item.id === 'string' && isValidCustomModelId(item.id) && !isDeprecatedGeminiModel(item.id))
    );
  } catch {
    return [];
  }
}

export function getLastModelsSyncTime(): number | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(STORAGE_KEY_API_MODELS_SYNCED_AT);
  if (!raw) return null;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function getAvailableGeminiModels(activeModelId?: string): GeminiModelOption[] {
  const map = new Map<string, GeminiModelOption>();

  for (const m of BUILTIN_GEMINI_MODELS) {
    map.set(m.id, m);
  }

  const cachedApi = readStoredModels(STORAGE_KEY_API_MODELS_CACHE);
  for (const m of cachedApi) {
    const id = m.id.trim().toLowerCase().replace(/^models\//, '');
    if (isDeprecatedGeminiModel(id)) continue;
    if (!map.has(id)) {
      map.set(id, {
        ...m,
        id,
        label: m.label || formatGeminiModelLabel(id),
        shortLabel: m.shortLabel || id.replace(/^gemini-/, '').replace(/-/g, ' ').toUpperCase().slice(0, 16),
        source: 'api',
      });
    }
  }

  const customModels = readStoredModels(STORAGE_KEY_CUSTOM_MODELS);
  for (const m of customModels) {
    const id = m.id.trim().toLowerCase().replace(/^models\//, '');
    if (isDeprecatedGeminiModel(id)) continue;
    if (!map.has(id)) {
      map.set(id, {
        ...m,
        id,
        label: m.label || formatGeminiModelLabel(id),
        shortLabel: m.shortLabel || id.replace(/^gemini-/, '').replace(/-/g, ' ').toUpperCase().slice(0, 16),
        source: 'custom',
      });
    }
  }

  if (activeModelId) {
    const normalized = normalizeAiModelTier(activeModelId);
    if (!map.has(normalized)) {
      map.set(normalized, {
        id: normalized,
        label: formatGeminiModelLabel(normalized),
        shortLabel: normalized.replace(/^gemini-/, '').replace(/-/g, ' ').toUpperCase().slice(0, 16),
        descriptionIt: 'Modello personalizzato configurato dall\'utente.',
        descriptionEn: 'Custom model configured by user.',
        badge: 'custom',
        source: 'custom',
      });
    }
  }

  return Array.from(map.values());
}

export function saveCustomGeminiModel(
  rawId: string,
  customLabel?: string
): { ok: boolean; model?: GeminiModelOption; error?: string } {
  const trimmed = (rawId || '').trim().replace(/^models\//i, '');
  if (!trimmed || !isValidCustomModelId(trimmed)) {
    return {
      ok: false,
      error: 'ID modello non valido. Usa solo lettere, numeri, trattini o punti (es. gemini-helium).',
    };
  }

  const normalized = normalizeAiModelTier(trimmed);
  if (isDeprecatedGeminiModel(trimmed)) {
    return {
      ok: false,
      error: `Il modello "${trimmed}" è deprecato e non più supportato. Usa gemini-helium o un modello più recente.`,
    };
  }

  const existing = getAvailableGeminiModels().find((m) => m.id === normalized);
  if (existing) {
    return { ok: true, model: existing };
  }

  const newModel: GeminiModelOption = {
    id: normalized,
    label: (customLabel && customLabel.trim()) || formatGeminiModelLabel(normalized),
    shortLabel: normalized.replace(/^gemini-/, '').replace(/-/g, ' ').toUpperCase().slice(0, 16),
    descriptionIt: 'Modello aggiunto manualmente.',
    descriptionEn: 'Manually added custom model.',
    badge: 'custom',
    source: 'custom',
  };

  if (typeof window !== 'undefined') {
    const currentCustom = readStoredModels(STORAGE_KEY_CUSTOM_MODELS).filter((m) => m.id !== normalized);
    currentCustom.push(newModel);
    localStorage.setItem(STORAGE_KEY_CUSTOM_MODELS, JSON.stringify(currentCustom));
    window.dispatchEvent(new CustomEvent('livia-models-updated', { detail: { models: getAvailableGeminiModels(normalized) } }));
  }

  return { ok: true, model: newModel };
}

export function removeCustomGeminiModel(modelId: string): void {
  if (typeof window === 'undefined') return;
  const clean = modelId.trim().toLowerCase();
  const nextCustom = readStoredModels(STORAGE_KEY_CUSTOM_MODELS).filter((m) => m.id !== clean);
  localStorage.setItem(STORAGE_KEY_CUSTOM_MODELS, JSON.stringify(nextCustom));

  const currentActive = normalizeAiModelTier(localStorage.getItem(STORAGE_KEY_ACTIVE_MODEL));
  if (currentActive === clean) {
    localStorage.setItem(STORAGE_KEY_ACTIVE_MODEL, DEFAULT_GEMINI_MODEL_ID);
    localStorage.setItem(STORAGE_KEY_DEFAULT_MODEL, DEFAULT_GEMINI_MODEL_ID);
    window.dispatchEvent(new CustomEvent('livia-model-changed', { detail: { model: DEFAULT_GEMINI_MODEL_ID } }));
  }
  window.dispatchEvent(new CustomEvent('livia-models-updated', { detail: { models: getAvailableGeminiModels() } }));
}

export function setActiveGeminiModel(rawId: string, registerIfCustom: boolean = true): AiModelTier {
  const normalized = normalizeAiModelTier(rawId);
  if (registerIfCustom) {
    saveCustomGeminiModel(normalized);
  }
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEY_ACTIVE_MODEL, normalized);
    localStorage.setItem(STORAGE_KEY_DEFAULT_MODEL, normalized);
    window.dispatchEvent(new CustomEvent('livia-model-changed', { detail: { model: normalized } }));
  }
  return normalized;
}

export function filterAndMapApiModels(rawModels: any[]): GeminiModelOption[] {
  const seen = new Set<string>();
  const mapped: GeminiModelOption[] = [];

  for (const item of rawModels) {
    const rawName: string = typeof item?.name === 'string' ? item.name : typeof item?.id === 'string' ? item.id : '';
    const id = rawName.trim().toLowerCase().replace(/^models\//, '');
    if (!id || seen.has(id)) continue;
    if (!id.startsWith('gemini-')) continue;
    if (isDeprecatedGeminiModel(id)) continue;
    if (NON_TEXT_MODEL_PATTERNS.some((p) => id.includes(p))) continue;

    // If supportedActions or supportedGenerationMethods is provided by API, ensure generateContent is supported
    const actions: string[] | undefined = Array.isArray(item?.supportedActions)
      ? item.supportedActions
      : Array.isArray(item?.supportedGenerationMethods)
        ? item.supportedGenerationMethods
        : undefined;
    if (actions && actions.length > 0 && !actions.some((a) => String(a).toLowerCase().includes('generatecontent'))) {
      continue;
    }

    seen.add(id);
    const displayName =
      typeof item?.displayName === 'string' && item.displayName.trim().length > 0
        ? item.displayName.trim()
        : formatGeminiModelLabel(id);
    const description =
      typeof item?.description === 'string' && item.description.trim().length > 0
        ? item.description.trim().slice(0, 140)
        : undefined;

    mapped.push({
      id,
      label: displayName,
      shortLabel: id.replace(/^gemini-/, '').replace(/-/g, ' ').toUpperCase().slice(0, 16),
      descriptionIt: description || 'Rilevato automaticamente da Google Gemini API.',
      descriptionEn: description || 'Automatically discovered from Google Gemini API.',
      badge: 'api',
      source: 'api',
    });
  }

  // Prefer newest/named models first
  mapped.sort((a, b) => {
    const rank = (id: string) => {
      if (id === 'gemini-helium') return 0;
      if (id.startsWith('gemini-helium')) return 1;
      if (id.startsWith('gemini-4-')) return 2;
      if (id.startsWith('gemini-3.5-')) return 3;
      if (id.startsWith('gemini-3')) return 4;
      return 5;
    };
    const diff = rank(a.id) - rank(b.id);
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });

  return mapped;
}

export async function fetchLiveGeminiModels(
  apiKeyOverride?: string,
  lang: string = 'it'
): Promise<{ ok: boolean; models: GeminiModelOption[]; apiCount: number; error?: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      models: getAvailableGeminiModels(),
      apiCount: 0,
      error:
        lang === 'it'
          ? 'Modalità offline: impossibile sincronizzare i modelli Gemini senza connessione internet.'
          : 'Offline mode: cannot sync Gemini models without an internet connection.',
    };
  }
  const customKey =
    (apiKeyOverride !== undefined ? apiKeyOverride : typeof window !== 'undefined' ? localStorage.getItem('livia_custom_gemini_key') || '' : '').trim();

  try {
    let discovered: GeminiModelOption[] = [];

    if (customKey) {
      const client = new GoogleGenAI({ apiKey: customKey });
      const rawModels: any[] = [];
      const pager: any = await client.models.list({ config: { pageSize: 100 } });
      let count = 0;
      for await (const m of pager) {
        rawModels.push(m);
        count++;
        if (count >= 200) break;
      }
      discovered = filterAndMapApiModels(rawModels);
    } else {
      const res = await fetch('/api/gemini/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(
          data.error ||
            (lang === 'it'
              ? 'Impossibile recuperare la lista modelli da Gemini API.'
              : 'Failed to fetch model list from Gemini API.')
        );
      }
      discovered = filterAndMapApiModels(Array.isArray(data.models) ? data.models : []);
    }

    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY_API_MODELS_CACHE, JSON.stringify(discovered));
      localStorage.setItem(STORAGE_KEY_API_MODELS_SYNCED_AT, String(Date.now()));
      const merged = getAvailableGeminiModels(localStorage.getItem(STORAGE_KEY_ACTIVE_MODEL) || undefined);
      window.dispatchEvent(new CustomEvent('livia-models-updated', { detail: { models: merged } }));
      return { ok: true, models: merged, apiCount: discovered.length };
    }

    return { ok: true, models: discovered, apiCount: discovered.length };
  } catch (err: any) {
    const msg = err?.message || String(err);
    return {
      ok: false,
      models: getAvailableGeminiModels(),
      apiCount: 0,
      error: msg.includes('JSON') || msg.includes('Unexpected token')
        ? lang === 'it'
          ? 'Inserisci la tua API Key personale nelle Impostazioni per sincronizzare i modelli su questo hosting.'
          : 'Insert your personal API Key in Settings to sync models on this hosting.'
        : msg,
    };
  }
}

export function buildModelFallbackChain(rawTier?: string | null): string[] {
  const normalized = normalizeAiModelTier(rawTier);
  if (normalized === 'gemini-4-carbon') {
    return ['gemini-4-carbon', 'gemini-4-neon', 'gemini-helium'];
  }
  if (normalized === 'gemini-4-neon') {
    return ['gemini-4-neon', 'gemini-helium'];
  }
  if (normalized === 'gemini-helium') {
    return ['gemini-helium'];
  }
  return [normalized, 'gemini-helium'];
}

export async function testGeminiConnection(apiKey: string, lang: string = 'it', preferredModel?: string): Promise<any> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      error:
        lang === 'it'
          ? 'Modalità offline: Gemini API richiede una connessione internet.'
          : 'Offline mode: Gemini API requires an internet connection.',
    };
  }
  const selected = normalizeAiModelTier(
    preferredModel || (typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY_ACTIVE_MODEL) : DEFAULT_GEMINI_MODEL_ID)
  );

  if (apiKey) {
    try {
      const client = new GoogleGenAI({ apiKey });
      const testModels = Array.from(new Set([selected, 'gemini-helium', 'gemini-4-neon', 'gemini-4-carbon']));
      let activeModel = selected;
      let succeeded = false;
      let lastErr: any = null;
      for (const m of testModels) {
        try {
          await client.models.generateContent({
            model: m,
            contents: 'Ping',
            config: { maxOutputTokens: 5 },
          });
          activeModel = m;
          succeeded = true;
          break;
        } catch (e: any) {
          lastErr = e;
        }
      }
      if (succeeded) {
        return { ok: true, model: activeModel, hasCustomKey: true, modelTier: activeModel === 'gemini-helium' ? 'free' : 'custom' };
      }
      throw lastErr;
    } catch (e: any) {
      const errMsg = e.message || String(e);
      const isCloudDisabled =
        errMsg.includes('Generative Language API has not been used in project') ||
        errMsg.includes('it is disabled') ||
        errMsg.includes('SERVICE_DISABLED') ||
        (errMsg.includes('PERMISSION_DENIED') && errMsg.includes('generativelanguage'));

      return { ok: false, error: errMsg, isCloudDisabled };
    }
  } else {
    try {
      const res = await fetch(`/api/gemini/status?model=${encodeURIComponent(selected)}`);
      const data = await res.json();
      return data;
    } catch (e: any) {
      if (e.message.includes('JSON') || e.message.includes('Unexpected token')) {
        return {
          ok: false,
          error:
            lang === 'it'
              ? "Non è possibile usare la chiave di default su questo hosting. Inserisci la tua API Key personale nel campo 'Personal Google Gemini API Key' delle Impostazioni."
              : "Cannot use default key on this hosting. Please insert your personal API Key in the 'Personal Google Gemini API Key' field in Settings.",
        };
      }
      return { ok: false, error: e.message };
    }
  }
}

export async function generateGeminiContent(payload: any, lang: string = 'it'): Promise<any> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      lang === 'it'
        ? 'Modalità offline: Gemini AI non è disponibile senza connessione internet.'
        : 'Offline mode: Gemini AI is unavailable without an internet connection.'
    );
  }
  const customKey = typeof window !== 'undefined' ? localStorage.getItem('livia_custom_gemini_key') || '' : '';
  if (customKey) {
    try {
      const client = new GoogleGenAI({ apiKey: customKey });
      const { action, text, targetLanguage, prompt, theme, modelTier, systemInstruction } = payload;

      const modelsToTry = buildModelFallbackChain(modelTier);

      let contents = '';
      let configOverrides: any = {};

      if (action === 'ping') {
        contents = 'Hello, reply with OK';
        configOverrides = { maxOutputTokens: 10 };
      } else if (action === 'translate') {
        contents = `Translate the following text into ${targetLanguage || 'Italian'}. Return ONLY the translated text. Maintain the original formatting, line breaks, and style as much as possible. Do not add any conversational intro/outro or explanations.\n\nText to translate:\n${text}`;
      } else if (action === 'prompt') {
        contents = `You are an expert text and code assistant embedded inside LiViA Editor™, a lightweight text editor. \nYour task is to process the following text according to the user instructions: "${prompt}". \nIf the instruction asks to rewrite, edit, clean, summarize, or refactor, return ONLY the resulting text. \nIf the instruction is a question or request for information, output the answer cleanly formatted. \nDo not add meta-commentary unless requested.${text ? `\n\nOriginal text:\n${text}` : ''}`;
      } else if (action === 'latin') {
        const searchTheme = theme && theme.trim() !== 'random' ? `themed around "${theme}"` : 'completely random';
        const seed = Math.floor(Math.random() * 1000000);
        contents = `Provide a famous or elegant Latin locution/phrase ${searchTheme}. \nThis is random execution #${seed}. Please avoid the most common mainstream ones (like Carpe Diem, Veni Vidi Vici, or Alea Iacta Est) unless specifically requested. Choose something highly unique, profound, or rare from Latin literature, law, or philosophy.\n\nReturn the output in Italian, formatted exactly as a clean block of lines as follows:\nLine 1: The Latin phrase (e.g., "Audentes fortuna iuvat")\nLine 2: The Italian translation (e.g., "La fortuna aiuta gli audaci")\nLine 3: Elegant, short context, historical origin, or philosophical commentary (max 2 sentences).\n\nMake sure the response contains ONLY these three lines of clean text, with no extra markdown formatting, asterisks, or prefix tags (like "Line 1:"). Just the lines of text.`;
      } else {
        throw new Error('Azione non supportata.');
      }

      let lastError: any = null;
      let usedModel = '';
      let response: any = null;

      for (const m of modelsToTry) {
        try {
          const config = { ...(systemInstruction ? { systemInstruction } : {}), ...configOverrides };
          response = await client.models.generateContent({ model: m, contents, config });
          usedModel = m;
          break;
        } catch (e) {
          lastError = e;
        }
      }

      if (response) {
        if (action === 'ping') {
          return { result: 'OK', status: 'online', model: usedModel };
        }
        return { result: response.text, model: usedModel };
      }

      throw lastError || new Error('Errore generazione IA');
    } catch (err: any) {
      console.error('Gemini API Error (Client):', err.message);
      let errMsg = err.message || '';

      try {
        const parsed = JSON.parse(errMsg);
        if (parsed.error && parsed.error.message) {
          errMsg = parsed.error.message;
        }
      } catch {}

      const isCloudEnableError =
        errMsg.includes('Generative Language API has not been used in project') ||
        errMsg.includes('it is disabled') ||
        errMsg.includes('SERVICE_DISABLED') ||
        errMsg.includes('has not been enabled') ||
        (errMsg.includes('PERMISSION_DENIED') && (errMsg.includes('generativelanguage') || errMsg.includes('Cloud')));

      if (isCloudEnableError) {
        errMsg = "L'API Generative Language (Gemini™) non è abilitata nel progetto Google Cloud associato alla tua chiave. Per abilitarla con 1 clic: 1) Visita https://console.cloud.google.com/apis/library/generativelanguage.googleapis.com e clicca su 'Abilita' (Enable). Oppure 2) Crea una chiave gratuita da zero su https://aistudio.google.com/app/apikey selezionando 'Create API key in new project' (Crea in un nuovo progetto). Poi copia la nuova chiave e incollala nelle Impostazioni dell'editor.";
      } else if (errMsg.includes('limit: 0') || errMsg.includes('limit:0')) {
        errMsg = "La tua API Key in Google AI Studio è associata a un progetto Google Cloud con Quota Gratuita impostata a 0 (limit: 0). Per risolvere: vai su https://aistudio.google.com/app/apikey, clicca su 'Create API key' e seleziona 'Create API key in new project' (Crea in un nuovo progetto). Poi copia la nuova chiave e incollala nelle Impostazioni dell'editor.";
      } else if (errMsg.includes('Quota') || errMsg.includes('429') || errMsg.includes('quota') || errMsg.includes('exhausted')) {
        errMsg = 'Hai superato il limite di richieste (Quota Exceeded). Attendi qualche minuto e riprova.';
      } else if (errMsg.includes('503') || errMsg.includes('UNAVAILABLE') || errMsg.includes('service is currently unavailable') || errMsg.includes('overloaded')) {
        errMsg = 'Il modello Gemini API è attualmente impegnato o sovraccarico (errore 503/alta richiesta). Si prega di riprovare tra qualche secondo.';
      } else if (errMsg.includes('API key not valid') || errMsg.includes('INVALID_ARGUMENT') || errMsg.includes('401')) {
        errMsg = 'Chiave API Gemini non valida. Verifica di aver copiato correttamente la chiave da Google AI Studio e reincollala nelle Impostazioni.';
      }
      throw new Error(errMsg || 'Errore durante la comunicazione con Gemini™ API.');
    }
  } else {
    try {
      const res = await fetch('/api/gemini/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        let errData: any = {};
        try {
          errData = await res.json();
        } catch {}
        const errMsg = errData.error || res.statusText || (lang === 'it' ? 'Errore generazione IA' : 'AI Generation Error');
        throw new Error(errMsg);
      }

      return await res.json();
    } catch (err: any) {
      if (err.message.includes('JSON') || err.message.includes('Unexpected token')) {
        throw new Error(
          lang === 'it'
            ? "Non è possibile usare l'intelligenza artificiale senza una chiave API su questo hosting. Inserisci la tua API Key personale nelle impostazioni."
            : 'Cannot use AI without an API Key on this hosting. Please insert your personal API Key in settings.'
        );
      }
      throw err;
    }
  }
}
