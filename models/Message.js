const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    receiverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      required: true,
      index: true
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000
    },
    originalLanguage: {
      type: String,
      enum: ['en', 'hi', 'te', 'ta', 'ml'],
      default: 'en'
    },
    translations: {
      type: Map,
      of: String,
      default: {}
    },
    messageType: {
      type: String,
      enum: ['text'],
      default: 'text'
    },
    seen: {
      type: Boolean,
      default: false,
      index: true
    },
    seenAt: {
      type: Date,
      default: null
    }
  },
  { timestamps: true }
);

messageSchema.index({ appointmentId: 1, createdAt: -1 });
messageSchema.index({ receiverId: 1, seen: 1, appointmentId: 1, createdAt: -1 });

module.exports = mongoose.model('Message', messageSchema);