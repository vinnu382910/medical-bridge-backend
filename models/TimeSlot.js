const mongoose = require('mongoose');

const timeSlotSchema = new mongoose.Schema(
  {
    doctor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    date: {
      type: Date,
      required: true,
      index: true
    },
    startTime: {
      type: String,
      required: true
    },
    endTime: {
      type: String,
      required: true
    },
    slotDuration: {
      type: Number,
      min: 5,
      max: 240,
      default: 30
    },
    isBooked: {
      type: Boolean,
      default: false,
      index: true
    }
  },
  { timestamps: true }
);

timeSlotSchema.index(
  { doctor: 1, date: 1, startTime: 1, endTime: 1 },
  { unique: true }
);

module.exports = mongoose.model('TimeSlot', timeSlotSchema);