const { translateTextToLanguage } = require('./translationService');
const { debugLog } = require('./logger');

const processSubtitleInput = async ({ transcriptText, targetLanguage }) => {
  const text = (transcriptText || '').trim();

  if (!text) {
    return {
      transcript: '',
      translatedText: '',
      language: targetLanguage || 'en'
    };
  }

  const translatedText = await translateTextToLanguage(text, targetLanguage || 'en');

  debugLog('Subtitle processed (manual transcript)', {
    transcript: text,
    translatedText,
    language: targetLanguage || 'en'
  });

  return {
    transcript: text,
    translatedText,
    language: targetLanguage || 'en'
  };
};

module.exports = {
  processSubtitleInput
};