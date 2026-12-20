// Optional AI providers and Free-Rider mode for the RRA VAT Scanner web app.
// Port of AiProviderConfig.kt, MultiProviderAiService.kt and FreeRiderRouter.kt (EBM-App 2.0).
// Keys stay in this browser; they are never written to Firestore.
// Author: Elies Bazine

import { GEMINI_MODEL_OPTIONS, GEMINI_BASE_URL, FALLBACK_GEMINI_MODEL, parseAvailableModels, extractCandidateText, geminiErrorMessage, thinkingOffFor } from './vat-core.js';

const str = (s) => (s == null ? '' : String(s));

// Extracted from AiProviderConfig.kt (extract_providers.py). Gemini's models are the app's GEMINI_MODEL_OPTIONS.
const RAW_PROVIDERS = [
  {
    "id": "gemini",
    "displayName": "Google Gemini",
    "shortName": "Gemini",
    "vendor": "Google",
    "defaultBaseUrl": "https://generativelanguage.googleapis.com/v1beta/models",
    "apiKeyPlaceholder": "AIzaSy...",
    "apiKeyHint": "Create a key in Google AI Studio.",
    "apiKeyGuideUrl": "https://aistudio.google.com/api-keys",
    "apiKeyGuideLabel": "aistudio.google.com/api-keys",
    "apiKeyGuideSteps": "Sign in with Google → accept terms → tap Create API key → copy your AIzaSy… key and paste it above.",
    "bestForSummary": "Default • Best all-round EBM receipt vision OCR, fast VAT QA & live model sync.",
    "defaultModelId": "gemini-2.5-flash",
    "protocol": "GEMINI",
    "defaultSupportsVision": true,
    "defaultSupportsJsonMode": true,
    "isDefault": true,
    "suggestedModels": null
  },
  {
    "id": "claude",
    "displayName": "Anthropic Claude",
    "shortName": "Claude",
    "vendor": "Anthropic",
    "defaultBaseUrl": "https://api.anthropic.com/v1",
    "apiKeyPlaceholder": "sk-ant-api03-...",
    "apiKeyHint": "Create a key in Anthropic Claude Platform.",
    "apiKeyGuideUrl": "https://platform.claude.com/keys/api-keys",
    "apiKeyGuideLabel": "platform.claude.com/keys/api-keys",
    "apiKeyGuideSteps": "Sign in → open API Keys → tap Create Key → copy the key starting with sk-ant-… and paste it above.",
    "bestForSummary": "Top accuracy for dense receipt photos, nuanced tax rules & audit explanations.",
    "defaultModelId": "claude-sonnet-5-5",
    "protocol": "ANTHROPIC",
    "defaultSupportsVision": true,
    "defaultSupportsJsonMode": false,
    "isDefault": false,
    "suggestedModels": [
      {
        "id": "claude-sonnet-5-5",
        "displayName": "Claude Sonnet 5.5",
        "tierTag": "Recommended",
        "description": "Best balance of receipt vision accuracy, speed & cost for RRA VAT QA",
        "supportsVision": true,
        "isRecommended": true
      },
      {
        "id": "claude-opus-5-5",
        "displayName": "Claude Opus 5.5",
        "tierTag": "Deep Audit",
        "description": "Maximum reasoning depth for multi-invoice audits & tricky mixed bills",
        "supportsVision": true,
        "isRecommended": false
      },
      {
        "id": "claude-haiku-5-5",
        "displayName": "Claude Haiku 5.5",
        "tierTag": "Fast & Low Cost",
        "description": "Quick high-volume receipt summaries & bulk QA screening",
        "supportsVision": true,
        "isRecommended": false
      },
      {
        "id": "claude-fable-5-2",
        "displayName": "Claude Fable 5.2",
        "tierTag": "Flagship",
        "description": "Top-tier complex domain reasoning & long-horizon compliance reviews",
        "supportsVision": true,
        "isRecommended": false
      }
    ]
  },
  {
    "id": "openai",
    "displayName": "OpenAI",
    "shortName": "OpenAI",
    "vendor": "OpenAI",
    "defaultBaseUrl": "https://api.openai.com/v1",
    "apiKeyPlaceholder": "sk-proj-...",
    "apiKeyHint": "Create a key in OpenAI Platform.",
    "apiKeyGuideUrl": "https://platform.openai.com/api-keys",
    "apiKeyGuideLabel": "platform.openai.com/api-keys",
    "apiKeyGuideSteps": "Sign in → open API keys → tap Create new secret key → copy your sk-proj-… key and paste it above.",
    "bestForSummary": "Strong multimodal receipt extraction & strict JSON output reliability.",
    "defaultModelId": "gpt-6.2-sol",
    "protocol": "OPENAI_COMPATIBLE",
    "defaultSupportsVision": true,
    "defaultSupportsJsonMode": true,
    "isDefault": false,
    "suggestedModels": [
      {
        "id": "gpt-6.2-sol",
        "displayName": "GPT-6.2 Sol",
        "tierTag": "Recommended",
        "description": "Ideal balance of vision OCR precision, speed & API cost",
        "supportsVision": true,
        "isRecommended": true
      },
      {
        "id": "gpt-6.3-astra",
        "displayName": "GPT-6.3 Astra",
        "tierTag": "Deep Audit",
        "description": "Flagship reasoning for complex VAT reconciliations & anomalies",
        "supportsVision": true,
        "isRecommended": false
      },
      {
        "id": "gpt-6-luna",
        "displayName": "GPT-6 Luna",
        "tierTag": "Budget / Bulk",
        "description": "Economical high-throughput model for goods categorization & batch QA",
        "supportsVision": true,
        "isRecommended": false
      },
      {
        "id": "gpt-4.1-mini",
        "displayName": "GPT-4.1 Mini",
        "tierTag": "Classic Fast",
        "description": "Widely available legacy-compatible fast vision & JSON model",
        "supportsVision": true,
        "isRecommended": false
      }
    ]
  },
  {
    "id": "mistral",
    "displayName": "Mistral AI",
    "shortName": "Mistral",
    "vendor": "Mistral",
    "defaultBaseUrl": "https://api.mistral.ai/v1",
    "apiKeyPlaceholder": "Your Mistral API key",
    "apiKeyHint": "Create a key in Mistral Console.",
    "apiKeyGuideUrl": "https://console.mistral.ai/api-keys",
    "apiKeyGuideLabel": "console.mistral.ai/api-keys",
    "apiKeyGuideSteps": "Sign in → open API Keys → tap Create new key → copy your generated key and paste it above.",
    "bestForSummary": "Strong French & English receipt understanding with efficient multimodal MoE models.",
    "defaultModelId": "mistral-small-4",
    "protocol": "OPENAI_COMPATIBLE",
    "defaultSupportsVision": true,
    "defaultSupportsJsonMode": true,
    "isDefault": false,
    "suggestedModels": [
      {
        "id": "mistral-small-4",
        "displayName": "Mistral Small 4",
        "tierTag": "Recommended",
        "description": "Unified vision + reasoning model — fast, economical & strong on receipts",
        "supportsVision": true,
        "isRecommended": true
      },
      {
        "id": "mistral-large-4",
        "displayName": "Mistral Large 4",
        "tierTag": "Flagship",
        "description": "Top Mistral reasoning & multimodal precision for deep batch VAT QA",
        "supportsVision": true,
        "isRecommended": false
      },
      {
        "id": "mistral-large-latest",
        "displayName": "Mistral Large Latest",
        "tierTag": "Auto-Alias",
        "description": "Always tracks Mistral's newest flagship model on your key",
        "supportsVision": true,
        "isRecommended": false
      },
      {
        "id": "mistral-small-latest",
        "displayName": "Mistral Small Latest",
        "tierTag": "Fast Alias",
        "description": "Lightweight alias for quick goods summaries & everyday QA",
        "supportsVision": true,
        "isRecommended": false
      }
    ]
  },
  {
    "id": "deepseek",
    "displayName": "DeepSeek",
    "shortName": "DeepSeek",
    "vendor": "DeepSeek",
    "defaultBaseUrl": "https://api.deepseek.com",
    "apiKeyPlaceholder": "sk-...",
    "apiKeyHint": "Create a key in DeepSeek Platform.",
    "apiKeyGuideUrl": "https://platform.deepseek.com/api_keys",
    "apiKeyGuideLabel": "platform.deepseek.com/api_keys",
    "apiKeyGuideSteps": "Sign in → open API Keys → tap Create new API key → copy your sk-… key (photo OCR runs offline via ML Kit).",
    "bestForSummary": "Ultra-cost-effective VAT math & audit QA reasoning (photo OCR stays on-device via ML Kit).",
    "defaultModelId": "deepseek-flash",
    "protocol": "OPENAI_COMPATIBLE",
    "defaultSupportsVision": false,
    "defaultSupportsJsonMode": true,
    "isDefault": false,
    "suggestedModels": [
      {
        "id": "deepseek-flash",
        "displayName": "DeepSeek Flash",
        "tierTag": "Recommended",
        "description": "Fast, very low-cost 1M-context model for VAT QA & goods categories",
        "supportsVision": false,
        "isRecommended": true
      },
      {
        "id": "deepseek-v4-pro",
        "displayName": "DeepSeek V4 Pro",
        "tierTag": "Deep Audit",
        "description": "Top math & tax-rule reasoning for large monthly invoice batches",
        "supportsVision": false,
        "isRecommended": false
      },
      {
        "id": "deepseek-chat",
        "displayName": "DeepSeek Chat",
        "tierTag": "Legacy Alias",
        "description": "Compatible non-thinking chat alias for accounts using older IDs",
        "supportsVision": false,
        "isRecommended": false
      },
      {
        "id": "deepseek-reasoner",
        "displayName": "DeepSeek Reasoner",
        "tierTag": "Reasoning",
        "description": "Step-by-step thinking mode for anomaly detection & tax cross-checks",
        "supportsVision": false,
        "isRecommended": false
      }
    ]
  },
  {
    "id": "grok",
    "displayName": "xAI Grok",
    "shortName": "Grok",
    "vendor": "xAI",
    "defaultBaseUrl": "https://api.x.ai/v1",
    "apiKeyPlaceholder": "xai-...",
    "apiKeyHint": "Create a key in xAI Console.",
    "apiKeyGuideUrl": "https://console.x.ai/api-keys",
    "apiKeyGuideLabel": "console.x.ai/api-keys",
    "apiKeyGuideSteps": "Sign in → open API Keys → create a new key → copy your xai-… key and paste it above.",
    "bestForSummary": "Low-hallucination reasoning & tool-grade structured JSON extraction.",
    "defaultModelId": "grok-4.7",
    "protocol": "OPENAI_COMPATIBLE",
    "defaultSupportsVision": true,
    "defaultSupportsJsonMode": true,
    "isDefault": false,
    "suggestedModels": [
      {
        "id": "grok-4.7",
        "displayName": "Grok 4.7",
        "tierTag": "Recommended",
        "description": "Flagship low-hallucination model for receipt checks & VAT audits",
        "supportsVision": true,
        "isRecommended": true
      },
      {
        "id": "grok-4.6",
        "displayName": "Grok 4.6",
        "tierTag": "Balanced",
        "description": "High-capability reasoning & coding model with 500k context window",
        "supportsVision": true,
        "isRecommended": false
      }
    ]
  },
  {
    "id": "kimi",
    "displayName": "Moonshot Kimi",
    "shortName": "Kimi",
    "vendor": "Moonshot AI",
    "defaultBaseUrl": "https://api.moonshot.ai/v1",
    "apiKeyPlaceholder": "sk-...",
    "apiKeyHint": "Create a key in Kimi Platform.",
    "apiKeyGuideUrl": "https://platform.kimi.ai",
    "apiKeyGuideLabel": "platform.kimi.ai",
    "apiKeyGuideSteps": "Sign in → open Organization → API Keys → create a new key → copy your sk-… key and paste it above.",
    "bestForSummary": "Native visual receipt understanding & 1M-token context for huge filing histories.",
    "defaultModelId": "kimi-k3.1-pro",
    "protocol": "OPENAI_COMPATIBLE",
    "defaultSupportsVision": true,
    "defaultSupportsJsonMode": true,
    "isDefault": false,
    "suggestedModels": [
      {
        "id": "kimi-k3.1-pro",
        "displayName": "Kimi K3.1 Pro",
        "tierTag": "Recommended",
        "description": "Native vision + 1M-token reasoning for large ledger cross-checks",
        "supportsVision": true,
        "isRecommended": true
      },
      {
        "id": "kimi-k3.1-pro-highspeed",
        "displayName": "Kimi K3.1 Pro Highspeed",
        "tierTag": "High Speed",
        "description": "Faster variant of Kimi K3.1 Pro for interactive receipt scans",
        "supportsVision": true,
        "isRecommended": false
      },
      {
        "id": "kimi-k3",
        "displayName": "Kimi K3",
        "tierTag": "Balanced",
        "description": "Reliable long-horizon model for multi-period VAT reviews",
        "supportsVision": true,
        "isRecommended": false
      }
    ]
  },
  {
    "id": "glm",
    "displayName": "Zhipu GLM (Z.ai)",
    "shortName": "GLM",
    "vendor": "Zhipu AI",
    "defaultBaseUrl": "https://api.z.ai/api/paas/v4",
    "apiKeyPlaceholder": "Your Z.ai / BigModel key",
    "apiKeyHint": "Create a key in Z.ai Console.",
    "apiKeyGuideUrl": "https://z.ai",
    "apiKeyGuideLabel": "z.ai",
    "apiKeyGuideSteps": "Sign in at z.ai → open API Keys in your dashboard console → generate a key and paste it above.",
    "bestForSummary": "Strong multimodal visual parsing & cost-efficient reasoning across large receipts.",
    "defaultModelId": "glm-5.4",
    "protocol": "OPENAI_COMPATIBLE",
    "defaultSupportsVision": true,
    "defaultSupportsJsonMode": true,
    "isDefault": false,
    "suggestedModels": [
      {
        "id": "glm-5.4",
        "displayName": "GLM-5.4",
        "tierTag": "Recommended",
        "description": "Flagship GLM reasoning model for accurate RRA VAT compliance QA",
        "supportsVision": false,
        "isRecommended": true
      },
      {
        "id": "glm-5.3-flash",
        "displayName": "GLM-5.3 Flash",
        "tierTag": "Best Vision",
        "description": "Fast multimodal model suited for receipt photos & visual layout parsing",
        "supportsVision": true,
        "isRecommended": false
      },
      {
        "id": "glm-5.3",
        "displayName": "GLM-5.3",
        "tierTag": "Balanced",
        "description": "General-purpose reasoning model for monthly invoice batch checks",
        "supportsVision": false,
        "isRecommended": false
      }
    ]
  },
  {
    "id": "openrouter",
    "displayName": "OpenRouter",
    "shortName": "OpenRouter",
    "vendor": "OpenRouter",
    "defaultBaseUrl": "https://openrouter.ai/api/v1",
    "apiKeyPlaceholder": "sk-or-v1-...",
    "apiKeyHint": "One key unlocks 100+ models from every major AI lab.",
    "apiKeyGuideUrl": "https://openrouter.ai/settings/keys",
    "apiKeyGuideLabel": "openrouter.ai/settings/keys",
    "apiKeyGuideSteps": "Sign in → open Settings → Keys → tap Create Key → copy your sk-or-v1-… key and paste it above.",
    "bestForSummary": "Single gateway key to switch across 100+ models from every major AI lab.",
    "defaultModelId": "google/gemini-2.5-flash",
    "protocol": "OPENAI_COMPATIBLE",
    "defaultSupportsVision": true,
    "defaultSupportsJsonMode": true,
    "isDefault": false,
    "suggestedModels": [
      {
        "id": "google/gemini-2.5-flash",
        "displayName": "Gemini 2.5 Flash (via OR)",
        "tierTag": "Recommended",
        "description": "Fast, reliable multimodal OCR & VAT QA via OpenRouter",
        "supportsVision": true,
        "isRecommended": true
      },
      {
        "id": "anthropic/claude-sonnet-4.5",
        "displayName": "Claude Sonnet 4.5 (via OR)",
        "tierTag": "High Accuracy",
        "description": "Strong receipt reading & structured compliance explanations",
        "supportsVision": true,
        "isRecommended": false
      },
      {
        "id": "openai/gpt-4.1-mini",
        "displayName": "GPT-4.1 Mini (via OR)",
        "tierTag": "Fast & Low Cost",
        "description": "Affordable multimodal extraction & JSON summaries",
        "supportsVision": true,
        "isRecommended": false
      },
      {
        "id": "deepseek/deepseek-chat",
        "displayName": "DeepSeek Chat (via OR)",
        "tierTag": "Text QA",
        "description": "Very economical batch VAT QA & goods categorization",
        "supportsVision": false,
        "isRecommended": false
      },
      {
        "id": "qwen/qwen2.5-vl-72b-instruct",
        "displayName": "Qwen 2.5 VL 72B (via OR)",
        "tierTag": "Open Vision",
        "description": "Strong open-weights OCR & receipt layout extraction",
        "supportsVision": true,
        "isRecommended": false
      }
    ]
  },
  {
    "id": "groq",
    "displayName": "Groq",
    "shortName": "Groq",
    "vendor": "Groq",
    "defaultBaseUrl": "https://api.groq.com/openai/v1",
    "apiKeyPlaceholder": "gsk_...",
    "apiKeyHint": "Create a key in Groq Console.",
    "apiKeyGuideUrl": "https://console.groq.com/keys",
    "apiKeyGuideLabel": "console.groq.com/keys",
    "apiKeyGuideSteps": "Sign in → tap Create API Key → enter a name → copy your gsk_… key and paste it above.",
    "bestForSummary": "Blazing-fast goods categorization, quick QA checks & Llama 4 Scout vision.",
    "defaultModelId": "meta-llama/llama-4-scout-17b-16e-instruct",
    "protocol": "OPENAI_COMPATIBLE",
    "defaultSupportsVision": true,
    "defaultSupportsJsonMode": true,
    "isDefault": false,
    "suggestedModels": [
      {
        "id": "meta-llama/llama-4-scout-17b-16e-instruct",
        "displayName": "Llama 4 Scout 17B",
        "tierTag": "Recommended Vision",
        "description": "Ultra-fast multimodal model supporting receipt photos & JSON",
        "supportsVision": true,
        "isRecommended": true
      },
      {
        "id": "llama-3.3-70b-versatile",
        "displayName": "Llama 3.3 70B",
        "tierTag": "Text QA",
        "description": "Fast text reasoning for goods summaries & invoice QA checks",
        "supportsVision": false,
        "isRecommended": false
      }
    ]
  },
  {
    "id": "custom",
    "displayName": "Custom / Other",
    "shortName": "Custom",
    "vendor": "OpenAI-Compatible",
    "defaultBaseUrl": "",
    "apiKeyPlaceholder": "API key (optional for local Ollama)",
    "apiKeyHint": "Works with Qwen DashScope, Together AI, Fireworks, Perplexity, SiliconFlow, vLLM, or Ollama.",
    "apiKeyGuideUrl": "",
    "apiKeyGuideLabel": "",
    "apiKeyGuideSteps": "Generate a key in your chosen provider's dashboard and paste both its OpenAI-compatible Base URL and key above. Local Ollama needs no key.",
    "bestForSummary": "Connect any OpenAI-compatible cloud or self-hosted endpoint with your chosen model ID.",
    "defaultModelId": "qwen-vl-max",
    "protocol": "OPENAI_COMPATIBLE",
    "defaultSupportsVision": false,
    "defaultSupportsJsonMode": true,
    "isDefault": false,
    "suggestedModels": [
      {
        "id": "qwen-vl-max",
        "displayName": "Qwen VL Max",
        "tierTag": "Alibaba Vision",
        "description": "Strong OCR & table understanding on DashScope compatible-mode/v1",
        "supportsVision": true,
        "isRecommended": true
      },
      {
        "id": "qwen-plus",
        "displayName": "Qwen Plus",
        "tierTag": "Text QA",
        "description": "Balanced multilingual reasoning on DashScope",
        "supportsVision": false,
        "isRecommended": false
      },
      {
        "id": "llama3.2-vision",
        "displayName": "Llama 3.2 Vision",
        "tierTag": "Local Ollama",
        "description": "Self-hosted vision model on http://<lan-ip>:11434/v1",
        "supportsVision": true,
        "isRecommended": false
      }
    ]
  }
];

const GEMINI_RECOMMENDED = new Set(['gemini-2.5-pro', 'gemini-3.8-flash']);
export const PROVIDERS = RAW_PROVIDERS.map((p) => ({
  ...p,
  suggestedModels: p.suggestedModels || GEMINI_MODEL_OPTIONS.map((o, i) => ({
    id: o.id, displayName: o.displayName, tierTag: i === 0 ? 'Default' : o.tierTag, description: o.description,
    supportsVision: true, isRecommended: i === 0 || GEMINI_RECOMMENDED.has(o.id)
  }))
}));
export const DEFAULT_PROVIDER_ID = 'gemini';
export const providerById = (id) => PROVIDERS.find((p) => p.id.toLowerCase() === str(id).trim().toLowerCase()) || PROVIDERS[0];

export function normalizeBaseUrl(raw) {
  const t = str(raw).trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(t)) return t.replace(/\/chat\/completions$/i, '').replace(/\/+$/, '');
  if (/\/messages$/i.test(t)) return t.replace(/\/messages$/i, '').replace(/\/+$/, '');
  return t;
}

export function modelSupportsVision(provider, modelId) {
  const clean = str(modelId).trim();
  const hit = provider.suggestedModels.find((m) => m.id.toLowerCase() === clean.toLowerCase());
  if (hit) return hit.supportsVision;
  const lower = clean.toLowerCase();
  if (provider.id === 'deepseek') return false;
  if (['vision', '-vl', 'pixtral', 'gemini', 'claude', 'gpt-', 'grok', 'kimi', 'llama-4', 'glm-5.3-flash', 'glm-4v', 'mistral-small-4', 'mistral-large-4'].some((t) => lower.includes(t))) return true;
  return provider.defaultSupportsVision;
}

export const stripThinkingBlocks = (raw) => str(raw).replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

export function extractOpenAiText(json) {
  const content = json?.choices?.[0]?.message?.content;
  if (content == null) return '';
  const text = typeof content === 'string' ? content : Array.isArray(content) ? content.filter((p) => p?.type === 'text').map((p) => str(p.text)).join('') : String(content);
  return stripThinkingBlocks(text);
}

export function extractAnthropicText(json) {
  const blocks = Array.isArray(json?.content) ? json.content : [];
  return stripThinkingBlocks(blocks.filter((b) => b?.type === 'text').map((b) => str(b.text)).join(''));
}

export function providerErrorMessage(provider, status, bodyText = '') {
  if (provider.protocol === 'GEMINI') return geminiErrorMessage(status, bodyText);
  let parsed = '';
  try {
    const root = JSON.parse(bodyText);
    parsed = root?.error && typeof root.error === 'object' ? str(root.error.message) : str(root?.error || root?.message || root?.detail);
  } catch { /* not JSON */ }
  if (status === 401 || status === 403) return `${provider.shortName} access denied (${status}). Check your API key in Settings.`;
  if (status === 404) return `${provider.shortName} model or endpoint not found (404). Sync models or verify the model ID.`;
  if (status === 429) return `${provider.shortName} rate limit or quota reached (429). Wait a moment or try a lighter model.`;
  if (parsed) return `${provider.shortName} API Error (${status}): ${parsed.slice(0, 180)}`;
  return `${provider.shortName} API Error (${status}): Unable to reach ${provider.displayName}.`;
}

const EXCLUDED_MODEL_TOKENS = ['embedding', 'whisper', 'tts', 'dall-e', 'gpt-image', 'moderation', 'realtime', 'transcribe', 'audio-preview', 'babbage', 'davinci', 'rerank', 'veo', 'sora', 'flux', 'stable-diffusion'];

/** The /models list of an OpenAI-compatible or Anthropic API, curated models first. */
export function parseModelsListResponse(provider, json) {
  const data = Array.isArray(json?.data) ? json.data : [];
  const curated = new Map(provider.suggestedModels.map((m) => [m.id.toLowerCase(), m]));
  const seen = new Set();
  const out = [];
  data.forEach((o) => {
    const id = str(o?.id).trim();
    if (!id || seen.has(id)) return;
    const lower = id.toLowerCase();
    if (EXCLUDED_MODEL_TOKENS.some((t) => lower.includes(t))) return;
    seen.add(id);
    const c = curated.get(lower);
    const vision = c ? c.supportsVision : modelSupportsVision(provider, id);
    const tierTag = c ? c.tierTag
      : vision && /pro|large|opus/.test(lower) ? 'Vision • Pro'
        : vision ? 'Vision • API'
          : /flash|mini|haiku|small/.test(lower) ? 'Fast • API'
            : /reason|r1/.test(lower) ? 'Reasoning' : 'Live API';
    out.push({
      id, displayName: c ? c.displayName : (str(o.display_name).trim() || str(o.name).trim() || id),
      tierTag, description: c ? c.description : (str(o.description).trim().slice(0, 95) || `Available on your ${provider.displayName} API key`),
      supportsVision: vision, isRecommended: !!c?.isRecommended, isFromApi: true
    });
  });
  return out.sort((a, b) => (curated.has(b.id.toLowerCase()) - curated.has(a.id.toLowerCase())) || (b.isRecommended - a.isRecommended) || (b.supportsVision - a.supportsVision) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// ---------- requests (MultiProviderAiService.kt)

export function buildGeminiBody({ systemPrompt, userPrompt, image, expectJson, maxTokens, model }) {
  const parts = [{ text: userPrompt }];
  if (image?.data) parts.push({ inlineData: { mimeType: image.mimeType || 'image/jpeg', data: image.data } });
  return {
    ...(systemPrompt ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
    contents: [{ parts }],
    generationConfig: { temperature: 0.1, maxOutputTokens: maxTokens, ...(expectJson ? { responseMimeType: 'application/json' } : {}), ...thinkingOffFor(model) }
  };
}

export function buildAnthropicBody({ systemPrompt, userPrompt, image, maxTokens, model }) {
  const content = [];
  if (image?.data) content.push({ type: 'image', source: { type: 'base64', media_type: image.mimeType || 'image/jpeg', data: image.data } });
  content.push({ type: 'text', text: userPrompt });
  return { model, max_tokens: maxTokens, temperature: 0.1, ...(systemPrompt ? { system: systemPrompt } : {}), messages: [{ role: 'user', content }] };
}

export function buildOpenAiBody({ systemPrompt, userPrompt, image, maxTokens, model }, withJsonMode) {
  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: image?.data ? [{ type: 'text', text: userPrompt }, { type: 'image_url', image_url: { url: `data:${image.mimeType || 'image/jpeg'};base64,${image.data}` } }] : userPrompt });
  return { model, messages, max_tokens: maxTokens, ...(model.startsWith('o1') || model.startsWith('o3') ? {} : { temperature: 0.1 }), ...(withJsonMode ? { response_format: { type: 'json_object' } } : {}) };
}

async function timedFetch(fetchImpl, url, init, timeoutMs, provider) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try { return await fetchImpl(url, { ...init, signal: ctl.signal }); }
  catch (e) {
    if (e?.name === 'AbortError') throw new Error(`${provider.shortName} timed out. Try again or pick a faster model.`);
    throw new Error(`Unable to reach ${provider.displayName} from this browser (network or browser access blocked).`);
  } finally { clearTimeout(timer); }
}

/**
 * One text (or text + image) completion with a candidate { provider, modelId, apiKey, baseUrl }.
 * Gemini keeps the phone's fallback to Gemini 2.5 Flash on 404, 429, 503 and 504; OpenAI-compatible APIs retry once
 * without JSON mode on 400. Returns { text, model }.
 */
export async function completeWith(candidate, opts, fetchImpl = globalThis.fetch.bind(globalThis)) {
  const { provider, apiKey } = candidate;
  const model = candidate.modelId || provider.defaultModelId;
  const timeoutMs = opts.timeoutMs || 90000;
  if (provider.protocol === 'GEMINI') {
    if (!apiKey) throw Object.assign(new Error('Add your Gemini API key in Settings, AI (Optional).'), { missingKey: true });
    const models = model !== FALLBACK_GEMINI_MODEL ? [model, FALLBACK_GEMINI_MODEL] : [model];
    let last = null;
    for (const m of models) {
      const isLast = m === models[models.length - 1];
      let res;
      try { res = await timedFetch(fetchImpl, `${GEMINI_BASE_URL}/${encodeURIComponent(m)}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify(buildGeminiBody({ ...opts, model: m })) }, timeoutMs, provider); }
      catch (e) { last = e; if (isLast) throw e; continue; }
      const text = await res.text();
      if (!res.ok) {
        const msg = providerErrorMessage(provider, res.status, text);
        if ([404, 429, 503, 504].includes(res.status) && !isLast) { last = new Error(msg); continue; }
        throw Object.assign(new Error(msg), { status: res.status });
      }
      let json;
      try { json = JSON.parse(text); } catch { throw new Error('Gemini sent an answer that could not be read. Please retry.'); }
      return { text: stripThinkingBlocks(extractCandidateText(json)), model: m };
    }
    throw last || new Error('Gemini did not answer.');
  }
  const baseUrl = normalizeBaseUrl(candidate.baseUrl);
  if (provider.id === 'custom' && !baseUrl) throw new Error('Custom AI Base URL is empty.');
  if (provider.id !== 'custom' && !apiKey) throw Object.assign(new Error(`${provider.displayName} API key is not configured.`), { missingKey: true });
  if (provider.protocol === 'ANTHROPIC') {
    const res = await timedFetch(fetchImpl, `${baseUrl}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify(buildAnthropicBody({ ...opts, model }))
    }, timeoutMs, provider);
    const text = await res.text();
    if (!res.ok) throw Object.assign(new Error(providerErrorMessage(provider, res.status, text)), { status: res.status });
    return { text: extractAnthropicText(JSON.parse(text)), model };
  }
  const headers = { 'content-type': 'application/json' };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  if (provider.id === 'openrouter') { headers['X-Title'] = 'KoraVAT'; if (globalThis.location?.origin) headers['HTTP-Referer'] = globalThis.location.origin; }
  const attempts = opts.expectJson ? [true, false] : [false];
  let lastErr = null;
  for (const json of attempts) {
    const res = await timedFetch(fetchImpl, `${baseUrl}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(buildOpenAiBody({ ...opts, model }, json)) }, timeoutMs, provider);
    const text = await res.text();
    if (res.ok) return { text: extractOpenAiText(JSON.parse(text)), model };
    lastErr = Object.assign(new Error(providerErrorMessage(provider, res.status, text)), { status: res.status });
    if (!(json && res.status === 400)) throw lastErr;
  }
  throw lastErr || new Error(`Unable to reach ${provider.displayName}.`);
}

/** Live model list for a key: Gemini's /models, or /models on OpenAI-compatible and Anthropic APIs. */
export async function fetchModels(provider, apiKey, customBaseUrl = '', fetchImpl = globalThis.fetch.bind(globalThis)) {
  if (provider.protocol === 'GEMINI') {
    if (!apiKey) throw new Error('Add a Gemini API key first to load live models.');
    const res = await timedFetch(fetchImpl, `${GEMINI_BASE_URL}?pageSize=100`, { headers: { 'x-goog-api-key': apiKey } }, 30000, provider);
    const text = await res.text();
    if (!res.ok) throw new Error(geminiErrorMessage(res.status, text));
    return parseAvailableModels(JSON.parse(text)).map((o) => ({ ...o, supportsVision: true, isRecommended: o.id === 'gemini-2.5-flash' || o.id === 'gemini-2.5-pro' }));
  }
  const baseUrl = normalizeBaseUrl(provider.id === 'custom' ? customBaseUrl : provider.defaultBaseUrl);
  if (provider.id === 'custom' && !baseUrl) throw new Error('Enter a Base URL first to load live models.');
  if (provider.id !== 'custom' && !apiKey) throw new Error(`Add a ${provider.displayName} API key first to sync live models.`);
  const headers = provider.protocol === 'ANTHROPIC'
    ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }
    : (apiKey ? { authorization: `Bearer ${apiKey}` } : {});
  const res = await timedFetch(fetchImpl, `${baseUrl}/models`, { headers }, 30000, provider);
  const text = await res.text();
  if (!res.ok) throw new Error(providerErrorMessage(provider, res.status, text));
  return parseModelsListResponse(provider, JSON.parse(text));
}

// ---------- Free-Rider mode (FreeRiderRouter.kt)

export const FREE_RIDER_STRATEGIES = {
  failover: { label: 'Failover', description: 'Use your primary provider first, then jump to backup models and providers on rate limits or errors.' },
  round_robin: { label: 'Round-Robin', description: 'Rotate across your configured providers on every request to spread free-tier quotas evenly.' }
};
export const RATE_LIMIT_COOLDOWN_MS = 60000;
export const TRANSIENT_COOLDOWN_MS = 30000;
export const AUTH_COOLDOWN_MS = 300000;

export function isRateLimitOrQuotaError(m) {
  const t = str(m).toLowerCase();
  return ['429', 'rate limit', 'rate_limit', 'too many requests', 'quota', 'resource_exhausted', 'credit', 'insufficient_balance', 'limit reached'].some((x) => t.includes(x));
}
export function isProviderAuthError(m) {
  const t = str(m).toLowerCase();
  return ['401', '403', 'access denied', 'invalid api key', 'api key not valid', 'unauthorized', 'authentication'].some((x) => t.includes(x));
}
export function isRetryableError(m) {
  if (isRateLimitOrQuotaError(m) || isProviderAuthError(m)) return true;
  const t = str(m).toLowerCase();
  return ['500', '502', '503', '504', '404', 'overloaded', 'unavailable', 'timeout', 'timed out', 'temporarily', 'connection reset', 'unable to reach', 'model or endpoint not found', 'model_not_found'].some((x) => t.includes(x));
}

export const candidateKey = (c) => `${c.provider.id}::${c.modelId}`;
export const candidateLabel = (c) => `${c.provider.shortName} • ${c.modelId}`;
export function formatRouteSummary(r) {
  if (r.failedOverFrom && r.failedOverFrom.id !== r.usedCandidate.provider.id) return `${candidateLabel(r.usedCandidate)} (failover from ${r.failedOverFrom.shortName})`;
  if (r.attemptedCount > 1) return `${candidateLabel(r.usedCandidate)} (attempt ${r.attemptedCount})`;
  return candidateLabel(r.usedCandidate);
}

export class FreeRiderRouter {
  constructor(clock = () => Date.now()) { this.clock = clock; this.cooldown = new Map(); this.cursor = 0; }

  /** Providers ready to call: a key saved (custom: a base URL). The primary comes first. */
  configuredProviders({ primaryId, keys = {}, customBaseUrl = '' }) {
    const ready = PROVIDERS.filter((p) => (p.id === 'custom' ? !!normalizeBaseUrl(customBaseUrl) : !!str(keys[p.id]).trim()));
    const primary = ready.find((p) => p.id === primaryId);
    return primary ? [primary, ...ready.filter((p) => p !== primary)] : ready;
  }

  buildCandidates({ primaryId, keys = {}, models = {}, customBaseUrl = '', requiresVision = false, freeRiderEnabled = false, strategy = 'failover', cycleAltModels = true, maxBackupModelsPerProvider = 2, advanceRoundRobin = true }) {
    let providers = this.configuredProviders({ primaryId, keys, customBaseUrl });
    if (!freeRiderEnabled) providers = providers.filter((p) => p.id === primaryId);
    if (!providers.length) return [];
    if (freeRiderEnabled && strategy === 'round_robin' && providers.length > 1) {
      const raw = advanceRoundRobin ? this.cursor++ : this.cursor;
      const start = ((raw % providers.length) + providers.length) % providers.length;
      providers = [...providers.slice(start), ...providers.slice(0, start)];
    }
    const out = [];
    providers.forEach((provider) => {
      const selected = str(models[provider.id]).trim() || provider.defaultModelId;
      const ids = [selected];
      if (freeRiderEnabled && cycleAltModels) {
        provider.suggestedModels.filter((m) => m.id.toLowerCase() !== selected.toLowerCase()).filter((m) => !requiresVision || m.supportsVision)
          .sort((a, b) => b.isRecommended - a.isRecommended).slice(0, maxBackupModelsPerProvider).forEach((m) => ids.push(m.id));
      }
      ids.forEach((modelId) => {
        const supportsVision = modelSupportsVision(provider, modelId);
        if (requiresVision && !supportsVision) return;
        out.push({ provider, modelId, apiKey: str(keys[provider.id]).trim(), baseUrl: provider.id === 'custom' ? normalizeBaseUrl(customBaseUrl) : provider.defaultBaseUrl, supportsVision });
      });
    });
    return out;
  }

  onCooldown(c, now) {
    const until = this.cooldown.get(candidateKey(c));
    if (until == null) return false;
    if (until <= now) { this.cooldown.delete(candidateKey(c)); return false; }
    return true;
  }

  /** Runs block(candidate) across the candidates, cooling down rate-limited, failing or unauthorized ones. */
  async execute(candidates, block) {
    if (!candidates.length) throw new Error('No compatible AI provider is configured. Add an API key in Settings or use offline mode.');
    const now = this.clock();
    const ready = candidates.filter((c) => !this.onCooldown(c, now));
    const order = ready.length ? ready : [candidates.reduce((a, b) => ((this.cooldown.get(candidateKey(b)) ?? 0) < (this.cooldown.get(candidateKey(a)) ?? 0) ? b : a), candidates[0])];
    const failedAuth = new Set();
    let lastError = null, first = null, attempted = 0;
    for (const c of order) {
      if (failedAuth.has(c.provider.id)) continue;
      if (!first) first = c.provider;
      attempted++;
      try {
        const value = await block(c);
        this.cooldown.delete(candidateKey(c));
        return { value, usedCandidate: c, attemptedCount: attempted, failedOverFrom: first.id !== c.provider.id ? first : null };
      } catch (err) {
        lastError = err;
        const msg = str(err?.message);
        if (isProviderAuthError(msg)) {
          failedAuth.add(c.provider.id);
          const until = this.clock() + AUTH_COOLDOWN_MS;
          candidates.filter((x) => x.provider.id === c.provider.id).forEach((x) => this.cooldown.set(candidateKey(x), until));
        } else if (isRateLimitOrQuotaError(msg)) this.cooldown.set(candidateKey(c), this.clock() + RATE_LIMIT_COOLDOWN_MS);
        else if (isRetryableError(msg)) this.cooldown.set(candidateKey(c), this.clock() + TRANSIENT_COOLDOWN_MS);
        else throw err;
      }
    }
    throw lastError || new Error('All configured Free-Rider AI providers are temporarily unavailable.');
  }

  cooldownCount() { const now = this.clock(); [...this.cooldown].forEach(([k, v]) => { if (v <= now) this.cooldown.delete(k); }); return this.cooldown.size; }
  reset() { this.cooldown.clear(); this.cursor = 0; }
}
