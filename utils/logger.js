const isDebugEnabled = () => {
  const value = (process.env.AI_DEBUG || '').toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
};

const debugLog = (...args) => {
  if (isDebugEnabled()) {
    console.log('[AI-DEBUG]', ...args);
  }
};

const warnLog = (...args) => {
  console.warn('[AI-WARN]', ...args);
};

const errorLog = (...args) => {
  console.error('[AI-ERROR]', ...args);
};

module.exports = {
  debugLog,
  warnLog,
  errorLog
};