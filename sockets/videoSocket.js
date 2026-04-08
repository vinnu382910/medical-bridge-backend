const { validateChatAccess } = require('../utils/chatAccess');
const { processSubtitleInput } = require('../utils/speechService');
const { debugLog, errorLog } = require('../utils/logger');

const callParticipants = new Map();
const subtitleThrottle = new Map();

const getCallRoom = (appointmentId) => `call:${appointmentId}`;

const upsertParticipant = (appointmentId, userId) => {
  if (!callParticipants.has(appointmentId)) {
    callParticipants.set(appointmentId, new Set());
  }

  callParticipants.get(appointmentId).add(userId);
};

const removeParticipant = (appointmentId, userId) => {
  if (!callParticipants.has(appointmentId)) return;

  const set = callParticipants.get(appointmentId);
  set.delete(userId);

  if (!set.size) {
    callParticipants.delete(appointmentId);
  }
};

const setupVideoSocket = (io) => {
  io.on('connection', (socket) => {
    if (!socket.data.callRooms) {
      socket.data.callRooms = new Set();
    }

    const userId = socket.user?._id?.toString();
    if (!userId) return;

    socket.on('join-call', async ({ appointmentId }, callback) => {
      try {
        const access = await validateChatAccess(socket.user._id, appointmentId);

        if (!access.allowed) {
          if (callback) callback({ ok: false, message: access.reason });
          return;
        }

        const roomId = getCallRoom(appointmentId);
        socket.join(roomId);
        socket.data.callRooms.add(appointmentId);
        upsertParticipant(appointmentId, userId);

        const participantCount = callParticipants.get(appointmentId)?.size || 1;

        socket.to(roomId).emit('call-user-joined', {
          appointmentId,
          userId
        });

        debugLog('join-call success', { appointmentId, userId, participantCount });

        if (callback) {
          callback({
            ok: true,
            appointmentId,
            participantCount,
            remoteOnline: participantCount > 1
          });
        }
      } catch (error) {
        errorLog('join-call failed', error.message);
        if (callback) callback({ ok: false, message: 'Unable to join call room' });
      }
    });

    socket.on('call-user', async ({ appointmentId, offer, audioOnly }, callback) => {
      try {
        const access = await validateChatAccess(socket.user._id, appointmentId);

        if (!access.allowed) {
          if (callback) callback({ ok: false, message: access.reason });
          return;
        }

        const roomId = getCallRoom(appointmentId);
        const participantCount = callParticipants.get(appointmentId)?.size || 0;

        if (participantCount < 2) {
          if (callback) callback({ ok: false, message: 'User is offline' });
          return;
        }

        socket.to(roomId).emit('incoming-call', {
          appointmentId,
          offer,
          from: userId,
          audioOnly: Boolean(audioOnly)
        });

        if (callback) callback({ ok: true });
      } catch (error) {
        errorLog('call-user failed', error.message);
        if (callback) callback({ ok: false, message: 'Call initiation failed' });
      }
    });

    socket.on('answer-call', async ({ appointmentId, answer }, callback) => {
      try {
        const access = await validateChatAccess(socket.user._id, appointmentId);

        if (!access.allowed) {
          if (callback) callback({ ok: false, message: access.reason });
          return;
        }

        socket.to(getCallRoom(appointmentId)).emit('call-answered', {
          appointmentId,
          answer,
          from: userId
        });

        if (callback) callback({ ok: true });
      } catch (error) {
        errorLog('answer-call failed', error.message);
        if (callback) callback({ ok: false, message: 'Failed to answer call' });
      }
    });

    socket.on('ice-candidate', async ({ appointmentId, candidate }) => {
      try {
        const access = await validateChatAccess(socket.user._id, appointmentId);

        if (!access.allowed) return;

        socket.to(getCallRoom(appointmentId)).emit('ice-candidate', {
          appointmentId,
          candidate,
          from: userId
        });
      } catch (error) {
        // Ignore invalid ICE events
      }
    });

    socket.on('subtitle-chunk', async ({ appointmentId, transcriptText, targetLanguage }) => {
      try {
        const access = await validateChatAccess(socket.user._id, appointmentId);

        if (!access.allowed) return;

        const throttleKey = `${userId}:${appointmentId}`;
        const now = Date.now();
        const last = subtitleThrottle.get(throttleKey) || 0;

        if (now - last < 1200) {
          return;
        }

        subtitleThrottle.set(throttleKey, now);

        debugLog('subtitle input received', {
          appointmentId,
          userId,
          transcriptText
        });

        const { transcript, translatedText, language } = await processSubtitleInput({
          transcriptText,
          targetLanguage
        });

        if (!transcript) return;

        io.to(getCallRoom(appointmentId)).emit('subtitle', {
          appointmentId,
          from: userId,
          text: transcript,
          translatedText,
          language,
          createdAt: new Date().toISOString()
        });
      } catch (error) {
        errorLog('subtitle-chunk failed', error.message);
        socket.emit('subtitle-error', {
          message: 'Subtitle processing failed. Ensure Ollama is running locally.'
        });
      }
    });

    socket.on('end-call', async ({ appointmentId }) => {
      try {
        const access = await validateChatAccess(socket.user._id, appointmentId);

        if (!access.allowed) return;

        const roomId = getCallRoom(appointmentId);
        socket.to(roomId).emit('call-ended', { appointmentId, endedBy: userId });

        socket.leave(roomId);
        socket.data.callRooms.delete(appointmentId);
        removeParticipant(appointmentId, userId);
      } catch (error) {
        // Ignore end-call errors
      }
    });

    socket.on('disconnect', () => {
      socket.data.callRooms.forEach((appointmentId) => {
        const roomId = getCallRoom(appointmentId);
        socket.to(roomId).emit('call-ended', { appointmentId, endedBy: userId });
        removeParticipant(appointmentId, userId);
      });
    });
  });
};

module.exports = setupVideoSocket;