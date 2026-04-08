const express = require('express');
const {
  getChatAppointments,
  getChatMessages,
  sendMessage,
  markMessagesSeen
} = require('../controllers/chatController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(protect, authorizeRoles('doctor', 'patient'));

router.get('/appointments', getChatAppointments);
router.get('/:appointmentId/messages', getChatMessages);
router.post('/send', sendMessage);
router.put('/:appointmentId/seen', markMessagesSeen);

module.exports = router;