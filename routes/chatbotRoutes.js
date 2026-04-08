const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');
const { sendChatbotMessage, getChatbotHistory } = require('../controllers/chatbotController');

const router = express.Router();

const chatbotLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many chatbot requests. Please try again in a minute.' }
});

router.use(protect, authorizeRoles('doctor', 'patient', 'admin'));

router.post('/', chatbotLimiter, sendChatbotMessage);
router.get('/history', getChatbotHistory);

module.exports = router;
