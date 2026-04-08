const express = require('express');
const {
  getAdminOverview,
  getManagedUsers,
  updateUserActiveStatus
} = require('../controllers/adminController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(protect, authorizeRoles('admin'));

router.get('/overview', getAdminOverview);
router.get('/users', getManagedUsers);
router.put('/users/:id/status', updateUserActiveStatus);

module.exports = router;
