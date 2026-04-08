const express = require('express');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');
const {
  getUserPreferences,
  updateUserPreferences
} = require('../controllers/userPreferenceController');

const router = express.Router();

router.use(protect, authorizeRoles('doctor', 'patient'));

router.get('/preferences', getUserPreferences);
router.put('/preferences', updateUserPreferences);

module.exports = router;