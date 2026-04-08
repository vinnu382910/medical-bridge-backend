const { callOpenAIChat, ENFORCED_MODEL } = require('./openaiClient');
const { debugLog, errorLog } = require('./logger');

const SUPPORTED_LANGS = ['en', 'hi', 'te', 'ta', 'ml'];
const CACHE_TTL_MS = 10 * 60 * 1000;
const translationCache = new Map();

const cacheKeyForText = (text) => text.trim().toLowerCase();

const getCachedTranslation = (text) => {
  const key = cacheKeyForText(text);
  const item = translationCache.get(key);
  if (!item) return null;
  if (Date.now() - item.ts > CACHE_TTL_MS) {
    translationCache.delete(key);
    return null;
  }
  return item.value;
};

const setCachedTranslation = (text, value) => {
  translationCache.set(cacheKeyForText(text), { ts: Date.now(), value });
};

const fallbackTranslation = (text) => ({
  originalLanguage: 'en',
  translations: {
    en: text,
    hi: text,
    te: text,
    ta: text,
    ml: text
  }
});

const cleanJsonBlock = (raw) => {
  if (!raw) return '';
  return raw
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();
};

const safeParseJson = (raw) => {
  const cleaned = cleanJsonBlock(raw);

  try {
    return JSON.parse(cleaned);
  } catch (error) {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');

    if (first >= 0 && last > first) {
      try {
        return JSON.parse(cleaned.slice(first, last + 1));
      } catch (_) {
        return null;
      }
    }

    return null;
  }
};

const translateMessageAllLanguages = async (text) => {
  const clean = text.trim();
  if (!clean) return fallbackTranslation('');

  const cached = getCachedTranslation(clean);
  if (cached) {
    debugLog('Translation cache hit for:', clean);
    return cached;
  }

  try {
    const completion = await callOpenAIChat({
      temperature: 0.2,
      max_tokens: 320,
      messages: [
        {
          role: 'system',
          content:
            'You are a medical chat translation engine. Detect input language and return only strict JSON.'
        },
        {
          role: 'user',
          content:
            `Model: ${ENFORCED_MODEL}. Translate the text into Hindi, Telugu, Tamil, Malayalam. Return ONLY JSON in this exact format: {"originalLanguage":"en|hi|te|ta|ml","hi":"...","te":"...","ta":"...","ml":"..."}. Text: "${clean}"`
        }
      ]
    });

    const raw = completion?.choices?.[0]?.message?.content || '';
    const parsed = safeParseJson(raw);

    console.log('Parsed translation:', parsed);

    if (!parsed) {
      return fallbackTranslation(clean);
    }

    const result = {
      originalLanguage: SUPPORTED_LANGS.includes(parsed.originalLanguage) ? parsed.originalLanguage : 'en',
      translations: {
        en: clean,
        hi: String(parsed.hi || clean).trim(),
        te: String(parsed.te || clean).trim(),
        ta: String(parsed.ta || clean).trim(),
        ml: String(parsed.ml || clean).trim()
      }
    };

    setCachedTranslation(clean, result);
    return result;
  } catch (error) {
    errorLog('translateMessageAllLanguages failed:', error.message);
    return fallbackTranslation(clean);
  }
};

const translateTextToLanguage = async (text, targetLanguage) => {
  if (!text?.trim()) return '';

  if (!SUPPORTED_LANGS.includes(targetLanguage)) {
    return text;
  }

  if (targetLanguage === 'en') {
    return text;
  }

  try {
    const completion = await callOpenAIChat({
      temperature: 0,
      max_tokens: 220,
      messages: [
        {
          role: 'system',
          content: 'Translate subtitle text for healthcare conversation. Return only translated text.'
        },
        {
          role: 'user',
          content: `Translate to ${targetLanguage}: "${text}"`
        }
      ]
    });

    const translated = completion?.choices?.[0]?.message?.content?.trim();
    return translated || text;
  } catch (error) {
    errorLog('translateTextToLanguage failed:', error.message);
    return text;
  }
};

module.exports = {
  SUPPORTED_LANGS,
  translateMessageAllLanguages,
  translateTextToLanguage
};
