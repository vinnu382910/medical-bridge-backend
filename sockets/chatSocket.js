const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const Message = require('../models/Message');
const { validateChatAccess } = require('../utils/chatAccess');
const { translateMessageAllLanguages } = require('../utils/translationService');
const { debugLog, errorLog } = require('../utils/logger');

const onlineUsers = new Map();

const isUserOnline = (userId) => onlineUsers.has(userId?.toString());

const getUserAppointmentIds = async (user) => {
  const query = user.role === 'doctor' ? { doctor: user._id } : { patient: user._id };
  const appointments = await Appointment.find({ ...query, status: { $ne: 'rejected' } }).select('_id');
  return appointments.map((item) => item._id.toString());
};

const getConnectedCounterpartIds = async (user) => {
  const query = user.role === 'doctor' ? { doctor: user._id } : { patient: user._id };
  const appointments = await Appointment.find({ ...query, status: { $ne: 'rejected' } })
    .select('doctor patient')
    .lean();

  const ids = new Set();

  appointments.forEach((item) => {
    const counterpart = user.role === 'doctor' ? item.patient?.toString() : item.doctor?.toString();

    if (counterpart && onlineUsers.has(counterpart)) {
      ids.add(counterpart);
    }
  });

  return Array.from(ids);
};

const setupChatSocket = (io) => {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.split(' ')[1];

      if (!token) {
        return next(new Error('Unauthorized socket connection'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select(
        'name email role preferredLanguage translationEnabled subtitlesEnabled'
      );

      if (!user) {
        return next(new Error('Socket user not found'));
      }

      socket.user = user;
      return next();
    } catch (error) {
      return next(new Error('Invalid socket token'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.user._id.toString();
    onlineUsers.set(userId, socket.id);

    debugLog('Socket connected', { userId, role: socket.user.role });

    const appointmentIds = await getUserAppointmentIds(socket.user);
    appointmentIds.forEach((id) => socket.join(id));
    appointmentIds.forEach((id) => io.to(id).emit('presenceUpdate', { userId, isOnline: true }));

    const onlineCounterparts = await getConnectedCounterpartIds(socket.user);
    socket.emit('onlineUsers', { userIds: onlineCounterparts });

    socket.on('joinAppointmentRoom', async ({ appointmentId }, callback) => {
      try {
        const access = await validateChatAccess(socket.user._id, appointmentId);

        if (!access.allowed) {
          if (callback) callback({ ok: false, message: access.reason });
          return;
        }

        socket.join(appointmentId);
        if (callback) callback({ ok: true, appointmentId });
      } catch (error) {
        if (callback) callback({ ok: false, message: 'Unable to join room' });
      }
    });

    socket.on('sendMessage', async ({ appointmentId, message }, callback) => {
      try {
        if (!message || !message.trim()) {
          if (callback) callback({ ok: false, message: 'Message is required' });
          return;
        }

        const access = await validateChatAccess(socket.user._id, appointmentId);
        if (!access.allowed) {
          if (callback) callback({ ok: false, message: access.reason });
          return;
        }

        const receiverId =
          socket.user._id.toString() === access.participants.doctorId
            ? access.participants.patientId
            : access.participants.doctorId;

        const cleanMessage = message.trim();
        let originalLanguage = socket.user.preferredLanguage || 'en';
        let translations = {
          en: cleanMessage,
          hi: cleanMessage,
          te: cleanMessage,
          ta: cleanMessage,
          ml: cleanMessage
        };

        if (socket.user.translationEnabled !== false) {
          try {
            const translated = await translateMessageAllLanguages(cleanMessage);
            originalLanguage = translated.originalLanguage;
            translations = translated.translations;
            console.log('Translated:', translations);
          } catch (error) {
            errorLog('Socket translation failed:', error.message);
          }
        }

        const created = await Message.create({
          senderId: socket.user._id,
          receiverId,
          appointmentId,
          message: cleanMessage,
          originalLanguage,
          translations,
          messageType: 'text'
        });

        const payload = await Message.findById(created._id)
          .populate('senderId', 'name role')
          .populate('receiverId', 'name role');

        io.to(appointmentId).emit('receiveMessage', payload);

        const unreadCount = await Message.countDocuments({
          appointmentId,
          receiverId,
          seen: false
        });

        io.to(appointmentId).emit('unreadCountUpdate', {
          appointmentId,
          receiverId: receiverId.toString(),
          unreadCount
        });

        if (callback) callback({ ok: true, data: payload });
      } catch (error) {
        errorLog('sendMessage socket handler failed:', error.message);
        if (callback) callback({ ok: false, message: 'Failed to send message' });
      }
    });

    socket.on('typing', async ({ appointmentId, isTyping }) => {
      try {
        const access = await validateChatAccess(socket.user._id, appointmentId);
        if (!access.allowed) return;

        socket.to(appointmentId).emit('typing', {
          appointmentId,
          userId,
          userName: socket.user.name,
          isTyping: Boolean(isTyping)
        });
      } catch (error) {
        // Ignore typing failures silently
      }
    });

    socket.on('markSeen', async ({ appointmentId }) => {
      try {
        const access = await validateChatAccess(socket.user._id, appointmentId);
        if (!access.allowed) return;

        await Message.updateMany(
          { appointmentId, receiverId: socket.user._id, seen: false },
          { $set: { seen: true, seenAt: new Date() } }
        );

        io.to(appointmentId).emit('messagesSeen', {
          appointmentId,
          seenBy: userId
        });

        io.to(appointmentId).emit('unreadCountUpdate', {
          appointmentId,
          receiverId: userId,
          unreadCount: 0
        });
      } catch (error) {
        // Ignore mark seen failures silently
      }
    });

    socket.on('disconnect', () => {
      onlineUsers.delete(userId);
      appointmentIds.forEach((id) => io.to(id).emit('presenceUpdate', { userId, isOnline: false }));
      debugLog('Socket disconnected', { userId });
    });
  });
};

module.exports = setupChatSocket;
module.exports.isUserOnline = isUserOnline;