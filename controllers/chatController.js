const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const Message = require('../models/Message');
const asyncHandler = require('../utils/asyncHandler');
const { validateChatAccess } = require('../utils/chatAccess');
const { translateMessageAllLanguages } = require('../utils/translationService');
const { debugLog, errorLog } = require('../utils/logger');

const getAppointmentRoleFilter = (user) => {
  return user.role === 'doctor' ? { doctor: user._id } : { patient: user._id };
};

const getChatAppointments = asyncHandler(async (req, res) => {
  const appointmentQuery = {
    ...getAppointmentRoleFilter(req.user),
    status: { $ne: 'rejected' }
  };

  const appointments = await Appointment.find(appointmentQuery)
    .populate('doctor', 'name email preferredLanguage translationEnabled subtitlesEnabled')
    .populate('patient', 'name email preferredLanguage translationEnabled subtitlesEnabled')
    .populate('slot', 'date startTime endTime')
    .sort({ createdAt: -1 })
    .lean();

  const appointmentIds = appointments.map((item) => item._id);

  const [messages, unreadAgg] = await Promise.all([
    appointmentIds.length
      ? Message.find({ appointmentId: { $in: appointmentIds } }).sort({ createdAt: -1 }).lean()
      : [],
    appointmentIds.length
      ? Message.aggregate([
          {
            $match: {
              appointmentId: { $in: appointmentIds },
              receiverId: new mongoose.Types.ObjectId(req.user._id),
              seen: false
            }
          },
          {
            $group: {
              _id: '$appointmentId',
              count: { $sum: 1 }
            }
          }
        ])
      : []
  ]);

  const lastMessageMap = new Map();
  messages.forEach((msg) => {
    const key = msg.appointmentId.toString();
    if (!lastMessageMap.has(key)) {
      lastMessageMap.set(key, msg);
    }
  });

  const unreadMap = new Map(unreadAgg.map((item) => [item._id.toString(), item.count]));

  const now = new Date();

  const list = appointments.map((appointment) => {
    const slotDate = new Date(appointment.slot?.date);
    const [startHour, startMinute] = (appointment.slot?.startTime || '00:00').split(':').map(Number);
    const [endHour, endMinute] = (appointment.slot?.endTime || '00:00').split(':').map(Number);

    const slotStart = new Date(slotDate);
    slotStart.setHours(startHour, startMinute, 0, 0);

    const slotEnd = new Date(slotDate);
    slotEnd.setHours(endHour, endMinute, 0, 0);

    const counterpart = req.user.role === 'doctor' ? appointment.patient : appointment.doctor;

    return {
      ...appointment,
      counterpart,
      canChatNow: now >= slotStart && now <= slotEnd,
      lastMessage: lastMessageMap.get(appointment._id.toString()) || null,
      unreadCount: unreadMap.get(appointment._id.toString()) || 0
    };
  });

  res.status(200).json({ appointments: list });
});

const getChatMessages = asyncHandler(async (req, res) => {
  const { appointmentId } = req.params;
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 30, 1), 100);
  const before = req.query.before ? new Date(req.query.before) : null;

  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    res.status(400);
    throw new Error('Invalid appointmentId');
  }

  const access = await validateChatAccess(req.user._id, appointmentId);

  if (!access.allowed) {
    return res.status(403).json({
      message: access.reason,
      canChatNow: false,
      slotWindow: access.slotWindow
    });
  }

  const query = { appointmentId };
  if (before && !Number.isNaN(before.getTime())) {
    query.createdAt = { $lt: before };
  }

  const descending = await Message.find(query)
    .populate('senderId', 'name role')
    .populate('receiverId', 'name role')
    .sort({ createdAt: -1 })
    .limit(limit + 1);

  const hasMore = descending.length > limit;
  const trimmed = hasMore ? descending.slice(0, limit) : descending;
  const messages = trimmed.reverse();

  res.status(200).json({
    messages,
    canChatNow: true,
    appointment: access.appointment,
    pagination: {
      hasMore,
      nextBefore: messages.length ? messages[0].createdAt : null,
      limit
    }
  });
});

const sendMessage = asyncHandler(async (req, res) => {
  const { appointmentId, message, messageType = 'text' } = req.body;

  if (!appointmentId || !message || !message.trim()) {
    res.status(400);
    throw new Error('appointmentId and message are required');
  }

  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    res.status(400);
    throw new Error('Invalid appointmentId');
  }

  const access = await validateChatAccess(req.user._id, appointmentId);

  if (!access.allowed) {
    return res.status(403).json({
      message: access.reason,
      canChatNow: false,
      slotWindow: access.slotWindow
    });
  }

  const receiverId =
    req.user._id.toString() === access.participants.doctorId
      ? access.participants.patientId
      : access.participants.doctorId;

  const cleanMessage = message.trim();

  let originalLanguage = req.user.preferredLanguage || 'en';
  let translations = {
    en: cleanMessage,
    hi: cleanMessage,
    te: cleanMessage,
    ta: cleanMessage,
    ml: cleanMessage
  };

  if (req.user.translationEnabled !== false) {
    try {
      const translated = await translateMessageAllLanguages(cleanMessage);
      originalLanguage = translated.originalLanguage;
      translations = translated.translations;
      console.log('Translated:', translations);
      debugLog('Message translated successfully', { appointmentId, originalLanguage });
    } catch (error) {
      errorLog('Translation call failed in controller, fallback used', error.message);
    }
  }

  const created = await Message.create({
    senderId: req.user._id,
    receiverId,
    appointmentId,
    message: cleanMessage,
    originalLanguage,
    translations,
    messageType
  });

  const populated = await Message.findById(created._id)
    .populate('senderId', 'name role')
    .populate('receiverId', 'name role');

  if (req.io) {
    req.io.to(appointmentId).emit('receiveMessage', populated);

    const unreadCount = await Message.countDocuments({
      appointmentId,
      receiverId,
      seen: false
    });

    req.io.to(appointmentId).emit('unreadCountUpdate', {
      appointmentId,
      receiverId: receiverId.toString(),
      unreadCount
    });
  }

  res.status(201).json({
    message: 'Message sent',
    data: populated
  });
});

const markMessagesSeen = asyncHandler(async (req, res) => {
  const { appointmentId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    res.status(400);
    throw new Error('Invalid appointmentId');
  }

  const access = await validateChatAccess(req.user._id, appointmentId);

  if (!access.allowed) {
    return res.status(403).json({ message: access.reason, canChatNow: false });
  }

  await Message.updateMany(
    {
      appointmentId,
      receiverId: req.user._id,
      seen: false
    },
    {
      $set: {
        seen: true,
        seenAt: new Date()
      }
    }
  );

  if (req.io) {
    req.io.to(appointmentId).emit('messagesSeen', {
      appointmentId,
      seenBy: req.user._id.toString()
    });

    req.io.to(appointmentId).emit('unreadCountUpdate', {
      appointmentId,
      receiverId: req.user._id.toString(),
      unreadCount: 0
    });
  }

  res.status(200).json({ message: 'Messages marked as seen' });
});

module.exports = {
  getChatAppointments,
  getChatMessages,
  sendMessage,
  markMessagesSeen
};