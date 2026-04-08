const mongoose = require('mongoose');

const chatbotMessageSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 4000
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  },
  { _id: false }
);

const chatbotConversationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    messages: {
      type: [chatbotMessageSchema],
      default: []
    }
  },
  { timestamps: true }
);

chatbotConversationSchema.index({ userId: 1, updatedAt: -1 });

module.exports = mongoose.model('ChatbotConversation', chatbotConversationSchema);