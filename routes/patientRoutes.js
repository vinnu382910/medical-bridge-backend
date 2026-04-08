const express = require('express');
const {
  getDoctors,
  getDoctorSlots,
  bookAppointment,
  getUserAppointments
} = require('../controllers/patientController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/doctors', protect, getDoctors);
router.get('/doctors/:doctorId/slots', protect, getDoctorSlots);
router.post('/appointments', protect, authorizeRoles('patient'), bookAppointment);
router.get('/user/appointments', protect, authorizeRoles('patient'), getUserAppointments);

module.exports = router;