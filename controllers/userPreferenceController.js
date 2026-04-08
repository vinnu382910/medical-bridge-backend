const asyncHandler = require('../utils/asyncHandler');
const { SUPPORTED_LANGS } = require('../utils/translationService');

const getUserPreferences = asyncHandler(async (req, res) => {
  res.status(200).json({
    preferredLanguage: req.user.preferredLanguage,
    translationEnabled: req.user.translationEnabled,
    subtitlesEnabled: req.user.subtitlesEnabled
  });
});

const updateUserPreferences = asyncHandler(async (req, res) => {
  const { preferredLanguage, translationEnabled, subtitlesEnabled } = req.body;

  if (preferredLanguage !== undefined) {
    if (!SUPPORTED_LANGS.includes(preferredLanguage)) {
      res.status(400);
      throw new Error('Unsupported language preference');
    }
    req.user.preferredLanguage = preferredLanguage;
  }

  if (translationEnabled !== undefined) {
    req.user.translationEnabled = Boolean(translationEnabled);
  }

  if (subtitlesEnabled !== undefined) {
    req.user.subtitlesEnabled = Boolean(subtitlesEnabled);
  }

  await req.user.save();

  res.status(200).json({
    message: 'Preferences updated',
    preferences: {
      preferredLanguage: req.user.preferredLanguage,
      translationEnabled: req.user.translationEnabled,
      subtitlesEnabled: req.user.subtitlesEnabled
    }
  });
});

module.exports = {
  getUserPreferences,
  updateUserPreferences
};