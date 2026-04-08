const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const DoctorProfile = require('../models/DoctorProfile');
const TimeSlot = require('../models/TimeSlot');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');

const toMinutes = (time) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

const getDoctors = asyncHandler(async (req, res) => {
  const { specialization, name, date, time, minExperience, sortBy = 'availability' } = req.query;

  const userQuery = { role: 'doctor', isActive: true };
  if (name) {
    userQuery.name = { $regex: name, $options: 'i' };
  }

  const doctors = await User.find(userQuery).select('name email role').lean();
  const doctorIds = doctors.map((d) => d._id);

  if (!doctorIds.length) {
    return res.status(200).json({ doctors: [] });
  }

  const profileQuery = { user: { $in: doctorIds } };
  if (specialization) {
    profileQuery.specialization = { $regex: specialization, $options: 'i' };
  }
  if (minExperience !== undefined && minExperience !== '') {
    profileQuery.experience = { $gte: Number(minExperience) || 0 };
  }

  const profiles = await DoctorProfile.find(profileQuery).lean();
  const allowedDoctorIds = new Set(profiles.map((p) => p.user.toString()));

  const slotQuery = {
    doctor: { $in: doctorIds },
    isBooked: false
  };

  if (date) {
    const start = new Date(date);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    slotQuery.date = { $gte: start, $lt: end };
  }

  const slots = await TimeSlot.find(slotQuery)
    .select('doctor date startTime endTime slotDuration isBooked')
    .sort({ date: 1, startTime: 1 })
    .lean();

  const slotMap = new Map();

  slots.forEach((slot) => {
    const doctorId = slot.doctor.toString();

    if (time) {
      const selected = toMinutes(time);
      const slotStart = toMinutes(slot.startTime);
      const slotEnd = toMinutes(slot.endTime);
      if (!(selected >= slotStart && selected < slotEnd)) {
        return;
      }
    }

    if (!slotMap.has(doctorId)) slotMap.set(doctorId, []);
    slotMap.get(doctorId).push(slot);
  });

  const profileMap = new Map(profiles.map((p) => [p.user.toString(), p]));

  const result = doctors
    .filter((doctor) => allowedDoctorIds.has(doctor._id.toString()))
    .map((doctor) => {
      const doctorId = doctor._id.toString();
      return {
        ...doctor,
        profile: profileMap.get(doctorId) || null,
        availableSlots: slotMap.get(doctorId) || []
      };
    })
    .filter((doctor) => {
      if (!date && !time) return true;
      return doctor.availableSlots.length > 0;
    })
    .sort((a, b) => {
      if (sortBy === 'experience') {
        return (b.profile?.experience || 0) - (a.profile?.experience || 0);
      }
      if (sortBy === 'name') {
        return (a.name || '').localeCompare(b.name || '');
      }
      return (b.availableSlots?.length || 0) - (a.availableSlots?.length || 0);
    });

  res.status(200).json({ doctors: result });
});

const getDoctorSlots = asyncHandler(async (req, res) => {
  const { doctorId } = req.params;
  const { date } = req.query;

  if (!mongoose.Types.ObjectId.isValid(doctorId)) {
    res.status(400);
    throw new Error('Invalid doctorId');
  }

  const query = { doctor: doctorId };

  if (date) {
    const start = new Date(date);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    query.date = { $gte: start, $lt: end };
  }

  const slots = await TimeSlot.find(query).sort({ date: 1, startTime: 1 });

  res.status(200).json({ slots });
});

const bookAppointment = asyncHandler(async (req, res) => {
  const { doctorId, slotId } = req.body;

  if (!doctorId || !slotId) {
    res.status(400);
    throw new Error('doctorId and slotId are required');
  }

  if (!mongoose.Types.ObjectId.isValid(doctorId) || !mongoose.Types.ObjectId.isValid(slotId)) {
    res.status(400);
    throw new Error('Invalid doctorId or slotId');
  }

  const doctor = await User.findOne({ _id: doctorId, role: 'doctor' });
  if (!doctor) {
    res.status(404);
    throw new Error('Doctor not found');
  }

  const slot = await TimeSlot.findOneAndUpdate(
    {
      _id: slotId,
      doctor: doctorId,
      isBooked: false
    },
    {
      $set: { isBooked: true }
    },
    {
      new: true
    }
  );

  if (!slot) {
    res.status(409);
    throw new Error('Slot is already booked or invalid');
  }

  try {
    const appointment = await Appointment.create({
      doctor: doctorId,
      patient: req.user._id,
      slot: slot._id,
      status: 'pending'
    });

    const appointmentWithData = await Appointment.findById(appointment._id)
      .populate('doctor', 'name email')
      .populate('patient', 'name email')
      .populate('slot', 'date startTime endTime slotDuration isBooked');

    return res.status(201).json({
      message: 'Appointment booked successfully',
      appointment: appointmentWithData
    });
  } catch (error) {
    await TimeSlot.findByIdAndUpdate(slot._id, { $set: { isBooked: false } });
    throw error;
  }
});

const getUserAppointments = asyncHandler(async (req, res) => {
  const appointments = await Appointment.find({ patient: req.user._id })
    .populate('doctor', 'name email')
    .populate('slot', 'date startTime endTime slotDuration isBooked')
    .sort({ createdAt: -1 });

  res.status(200).json({ appointments });
});

module.exports = {
  getDoctors,
  getDoctorSlots,
  bookAppointment,
  getUserAppointments
};
