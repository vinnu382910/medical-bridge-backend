const axios = require('axios');
const { errorLog } = require('./logger');

const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
const ENFORCED_MODEL = 'gpt-4.1-mini';

const getModel = () => ENFORCED_MODEL;

const callOpenAIChat = async ({ messages, temperature = 0.4, max_tokens = 500 }) => {
  if (!process.env.OPENAI_API_KEY) {
    const keyError = new Error('OPENAI_API_KEY is not configured');
    keyError.code = 'missing_api_key';
    keyError.status = 500;
    throw keyError;
  }

  const payload = {
    model: getModel(),
    messages,
    temperature,
    max_tokens
  };

  try {
    const response = await axios.post(`${OPENAI_BASE_URL}/chat/completions`, payload, {
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json'
      },
      timeout: 45000
    });

    return response.data;
  } catch (error) {
    const providerError = error.response?.data?.error;
    const details = error.response?.data || error.message;
    errorLog('OpenAI chat call failed:', details);

    const wrapped = new Error(providerError?.message || 'Failed to fetch response from OpenAI');
    wrapped.code = providerError?.code || 'openai_request_failed';
    wrapped.type = providerError?.type;
    wrapped.status = error.response?.status || 500;
    throw wrapped;
  }
};

module.exports = {
  callOpenAIChat,
  ENFORCED_MODEL
};
