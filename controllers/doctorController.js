const Appointment = require('../models/Appointment');
const DoctorProfile = require('../models/DoctorProfile');
const TimeSlot = require('../models/TimeSlot');
const asyncHandler = require('../utils/asyncHandler');

const isValidTime = (value) => /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);

const createSlot = asyncHandler(async (req, res) => {
  const { date, startTime, endTime, slotDuration } = req.body;

  if (!date || !startTime || !endTime) {
    res.status(400);
    throw new Error('date, startTime and endTime are required');
  }

  if (!isValidTime(startTime) || !isValidTime(endTime) || startTime >= endTime) {
    res.status(400);
    throw new Error('Time values must be HH:MM and startTime must be before endTime');
  }

  const createdSlot = await TimeSlot.create({
    doctor: req.user._id,
    date,
    startTime,
    endTime,
    slotDuration: slotDuration || 30
  });

  res.status(201).json({ message: 'Slot created successfully', slot: createdSlot });
});

const getDoctorAppointments = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const filter = { doctor: req.user._id };

  if (status) {
    filter.status = status;
  }

  const appointments = await Appointment.find(filter)
    .populate('patient', 'name email')
    .populate('slot', 'date startTime endTime slotDuration isBooked')
    .sort({ createdAt: -1 });

  res.status(200).json({ appointments });
});

const updateAppointmentStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;

  if (!['accepted', 'rejected', 'completed'].includes(status)) {
    res.status(400);
    throw new Error('Status must be accepted, rejected or completed');
  }

  const appointment = await Appointment.findOne({
    _id: req.params.id,
    doctor: req.user._id
  }).populate('slot');

  if (!appointment) {
    res.status(404);
    throw new Error('Appointment not found');
  }

  appointment.status = status;
  await appointment.save();

  if (status === 'rejected' && appointment.slot) {
    appointment.slot.isBooked = false;
    await appointment.slot.save();
  }

  res.status(200).json({
    message: `Appointment ${status} successfully`,
    appointment
  });
});

const getDoctorProfile = asyncHandler(async (req, res) => {
  const profile = await DoctorProfile.findOne({ user: req.user._id });

  if (!profile) {
    res.status(404);
    throw new Error('Doctor profile not found');
  }

  res.status(200).json({ profile });
});

const updateDoctorProfile = asyncHandler(async (req, res) => {
  const { specialization, experience } = req.body;

  const profile = await DoctorProfile.findOne({ user: req.user._id });

  if (!profile) {
    res.status(404);
    throw new Error('Doctor profile not found');
  }

  if (specialization !== undefined) {
    profile.specialization = specialization;
  }

  if (experience !== undefined) {
    profile.experience = experience;
  }

  await profile.save();

  res.status(200).json({
    message: 'Profile updated successfully',
    profile
  });
});

module.exports = {
  createSlot,
  getDoctorAppointments,
  updateAppointmentStatus,
  getDoctorProfile,
  updateDoctorProfile
};