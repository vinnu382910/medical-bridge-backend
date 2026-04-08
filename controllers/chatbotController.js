const mongoose = require('mongoose');
const asyncHandler = require('../utils/asyncHandler');
const ChatbotConversation = require('../models/ChatbotConversation');
const { generateMedicalAssistantReply } = require('../utils/chatbotService');
const { isUserOnline } = require('../sockets/chatSocket');
const { debugLog, errorLog } = require('../utils/logger');

const mapAiErrorToResponse = (error) => {
  if (error?.code === 'insufficient_quota') {
    return {
      status: 503,
      body: {
        message:
          'AI quota exceeded on provider account. Add credits or configure another provider in .env.',
        code: 'insufficient_quota'
      }
    };
  }

  if (error?.code === 'invalid_api_key') {
    return {
      status: 503,
      body: {
        message: 'AI provider authentication failed. Check API key in .env.',
        code: 'invalid_api_key'
      }
    };
  }

  if (error?.code === 'rate_limit') {
    return {
      status: 429,
      body: {
        message: 'AI provider rate limit reached. Please retry in a few seconds.',
        code: 'rate_limit'
      }
    };
  }

  if (error?.code === 'provider_not_configured') {
    return {
      status: 503,
      body: {
        message:
          'No free AI provider is configured. Add HUGGINGFACE_API_KEY or OPENROUTER_API_KEY in backend/.env.',
        code: 'provider_not_configured'
      }
    };
  }

  return {
    status: 503,
    body: {
      message: 'AI service temporarily unavailable. Please try again shortly.',
      code: error?.code || 'ai_unavailable'
    }
  };
};

const sendChatbotMessage = asyncHandler(async (req, res) => {
  const { message, conversationId, doctorId } = req.body;

  if (!message || !message.trim()) {
    res.status(400);
    throw new Error('Message is required');
  }

  if (
    req.user.role === 'patient' &&
    doctorId &&
    mongoose.Types.ObjectId.isValid(doctorId) &&
    isUserOnline(doctorId)
  ) {
    return res.status(409).json({
      message: 'Doctor is online. Please consult directly.',
      doctorOnline: true
    });
  }

  let conversation;

  if (conversationId) {
    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      res.status(400);
      throw new Error('Invalid conversationId');
    }

    conversation = await ChatbotConversation.findOne({
      _id: conversationId,
      userId: req.user._id
    });
  }

  if (!conversation) {
    conversation = await ChatbotConversation.create({
      userId: req.user._id,
      messages: []
    });
  }

  const userMessage = message.trim();
  const history = conversation.messages || [];

  let reply;

  try {
    reply = await generateMedicalAssistantReply({
      history,
      userMessage
    });
  } catch (error) {
    errorLog('Chatbot generation failed:', {
      message: error.message,
      code: error.code,
      status: error.status,
      provider: error.provider
    });

    const mapped = mapAiErrorToResponse(error);

    return res.status(mapped.status).json({
      ...mapped.body,
      conversationId: conversation._id
    });
  }

  debugLog('Chatbot request processed', {
    userId: req.user._id.toString(),
    conversationId: conversation._id.toString(),
    inputLength: userMessage.length,
    outputLength: reply.length
  });

  conversation.messages.push({ role: 'user', content: userMessage });
  conversation.messages.push({ role: 'assistant', content: reply });
  await conversation.save();

  res.status(200).json({
    reply,
    disclaimer: 'This response is informational only and not a diagnosis.',
    conversationId: conversation._id,
    history: conversation.messages
  });
});

const getChatbotHistory = asyncHandler(async (req, res) => {
  const conversation = await ChatbotConversation.findOne({ userId: req.user._id }).sort({ updatedAt: -1 });

  if (!conversation) {
    return res.status(200).json({ history: [], conversationId: null });
  }

  return res.status(200).json({
    conversationId: conversation._id,
    history: conversation.messages
  });
});

module.exports = {
  sendChatbotMessage,
  getChatbotHistory
};
