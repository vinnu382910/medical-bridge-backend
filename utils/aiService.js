const axios = require('axios');
const { debugLog, warnLog, errorLog } = require('./logger');

class AIServiceError extends Error {
  constructor(message, meta = {}) {
    super(message);
    this.name = 'AIServiceError';
    this.code = meta.code || 'ai_unavailable';
    this.status = meta.status || 503;
    this.provider = meta.provider;
    this.details = meta.details;
  }
}

const SYSTEM_PROMPT = `You are Medi AI Care Companion, a professional medical assistant.
Rules:
- Do NOT provide final diagnosis.
- Suggest likely causes in simple language.
- Recommend safe precautions and when to consult a doctor.
- If severe symptoms are mentioned, advise emergency care immediately.
- Keep response concise, actionable, and patient-friendly.`;

const DEFAULT_PROVIDER_ORDER = ['huggingface', 'openrouter', 'together'];

const getProviderOrder = () => {
  const configured = (process.env.AI_FALLBACK_ORDER || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  const validConfigured = configured.filter((item) => DEFAULT_PROVIDER_ORDER.includes(item));
  const deduped = [...new Set(validConfigured.length ? validConfigured : DEFAULT_PROVIDER_ORDER)];

  const mode = (process.env.AI_PROVIDER || 'auto').trim().toLowerCase();
  if (mode !== 'auto' && DEFAULT_PROVIDER_ORDER.includes(mode)) {
    return [mode, ...deduped.filter((item) => item !== mode)];
  }

  return deduped;
};

const extractText = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item.text === 'string') return item.text;
        if (item && typeof item.content === 'string') return item.content;
        return '';
      })
      .join(' ')
      .trim();
  }
  return '';
};

const normalizeProviderError = (provider, error) => {
  const status = error.response?.status || 503;
  const payload = error.response?.data || {};
  const providerError = payload?.error || {};
  const message = providerError?.message || payload?.message || error.message || 'AI provider request failed';
  const code =
    (typeof providerError?.code === 'string' && providerError.code) ||
    (typeof providerError?.type === 'string' && providerError.type) ||
    (typeof payload?.error === 'string' && payload.error) ||
    error.code ||
    'provider_error';

  if (status === 401 || status === 403) {
    return new AIServiceError(`${provider} authentication failed`, {
      code: 'invalid_api_key',
      status,
      provider,
      details: message
    });
  }

  if (status === 429) {
    return new AIServiceError(`${provider} rate limit reached`, {
      code: 'rate_limit',
      status,
      provider,
      details: message
    });
  }

  return new AIServiceError(message, {
    code,
    status,
    provider,
    details: payload
  });
};

const callOpenRouter = async ({ messages, temperature, maxTokens }) => {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) {
    throw new AIServiceError('OPENROUTER_API_KEY not configured', {
      code: 'provider_not_configured',
      status: 503,
      provider: 'openrouter'
    });
  }

  const model = process.env.OPENROUTER_MODEL || 'liquid/lfm-2.5-1.2b-instruct:free';

  try {
    const response = await axios.post(
      process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1/chat/completions',
      {
        model,
        messages,
        temperature,
        max_tokens: maxTokens
      },
      {
        timeout: Number(process.env.AI_PROVIDER_TIMEOUT_MS || 22000),
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.CLIENT_URL || 'http://localhost:5173',
          'X-Title': process.env.APP_TITLE || 'Medi Bridge'
        }
      }
    );

    const choice = response.data?.choices?.[0]?.message;
    return extractText(choice?.content || choice?.reasoning);
  } catch (error) {
    throw normalizeProviderError('openrouter', error);
  }
};

const callTogether = async ({ messages, temperature, maxTokens }) => {
  const key = process.env.TOGETHER_API_KEY;
  if (!key) {
    throw new AIServiceError('TOGETHER_API_KEY not configured', {
      code: 'provider_not_configured',
      status: 503,
      provider: 'together'
    });
  }

  const model = process.env.TOGETHER_MODEL || 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo';

  try {
    const response = await axios.post(
      process.env.TOGETHER_BASE_URL || 'https://api.together.xyz/v1/chat/completions',
      {
        model,
        messages,
        temperature,
        max_tokens: maxTokens
      },
      {
        timeout: Number(process.env.AI_PROVIDER_TIMEOUT_MS || 22000),
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json'
        }
      }
    );

    return extractText(response.data?.choices?.[0]?.message?.content);
  } catch (error) {
    throw normalizeProviderError('together', error);
  }
};

const callHuggingFace = async ({ messages, temperature, maxTokens }) => {
  const key = process.env.HUGGINGFACE_API_KEY;
  if (!key) {
    throw new AIServiceError('HUGGINGFACE_API_KEY not configured', {
      code: 'provider_not_configured',
      status: 503,
      provider: 'huggingface'
    });
  }

  const model = process.env.HUGGINGFACE_MODEL || 'meta-llama/Llama-3.1-8B-Instruct';
  const endpoint =
    process.env.HUGGINGFACE_BASE_URL || 'https://router.huggingface.co/v1/chat/completions';

  try {
    const response = await axios.post(
      endpoint,
      {
        model,
        messages,
        temperature,
        max_tokens: maxTokens
      },
      {
        timeout: Number(process.env.AI_PROVIDER_TIMEOUT_MS || 22000),
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json'
        }
      }
    );

    return extractText(response.data?.choices?.[0]?.message?.content);
  } catch (error) {
    throw normalizeProviderError('huggingface', error);
  }
};

const providers = {
  huggingface: callHuggingFace,
  openrouter: callOpenRouter,
  together: callTogether
};

const buildMessages = ({ history = [], userMessage }) => {
  const compactHistory = history
    .slice(-12)
    .filter((item) => item?.role && item?.content)
    .map((item) => ({
      role: item.role === 'assistant' ? 'assistant' : 'user',
      content: String(item.content)
    }));

  return [
    { role: 'system', content: SYSTEM_PROMPT },
    ...compactHistory,
    { role: 'user', content: userMessage }
  ];
};

const generateMedicalAssistantReply = async ({ history, userMessage }) => {
  const messages = buildMessages({ history, userMessage });
  const order = getProviderOrder();
  const errors = [];

  for (const providerName of order) {
    const fn = providers[providerName];
    if (!fn) continue;

    try {
      const reply = await fn({
        messages,
        temperature: 0.3,
        maxTokens: Number(process.env.AI_MAX_TOKENS || 340)
      });

      if (reply) {
        debugLog('AI response generated', { provider: providerName, length: reply.length });
        return reply;
      }

      const emptyErr = new AIServiceError('Empty AI response', {
        code: 'empty_ai_response',
        provider: providerName,
        status: 502
      });
      errors.push(emptyErr);
      warnLog('AI provider returned empty response', { provider: providerName });
    } catch (error) {
      const normalized = error instanceof AIServiceError ? error : normalizeProviderError(providerName, error);
      errors.push(normalized);
      warnLog('AI provider failed, trying next', {
        provider: providerName,
        code: normalized.code,
        status: normalized.status
      });
    }
  }

  const last = errors[errors.length - 1];
  errorLog('All AI providers failed', errors.map((item) => ({ provider: item.provider, code: item.code })));

  throw (
    last ||
    new AIServiceError('No AI providers available', {
      code: 'ai_unavailable',
      status: 503
    })
  );
};

module.exports = {
  AIServiceError,
  generateMedicalAssistantReply
};
