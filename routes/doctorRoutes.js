const express = require('express');
const {
  createSlot,
  getDoctorAppointments,
  updateAppointmentStatus,
  getDoctorProfile,
  updateDoctorProfile
} = require('../controllers/doctorController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(protect, authorizeRoles('doctor'));

router.post('/slots', createSlot);
router.get('/appointments', getDoctorAppointments);
router.put('/appointment/:id/status', updateAppointmentStatus);
router.get('/profile', getDoctorProfile);
router.put('/profile', updateDoctorProfile);

module.exports = router;