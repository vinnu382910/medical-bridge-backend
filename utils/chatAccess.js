const Appointment = require('../models/Appointment');

const combineSlotDateAndTime = (dateValue, timeValue) => {
  const date = new Date(dateValue);
  const [hours, minutes] = timeValue.split(':').map(Number);
  date.setHours(hours, minutes, 0, 0);
  return date;
};

const validateChatAccess = async (userId, appointmentId) => {
  const appointment = await Appointment.findById(appointmentId)
    .populate('slot', 'date startTime endTime')
    .populate('doctor', 'name role')
    .populate('patient', 'name role');

  if (!appointment || !appointment.slot) {
    return { allowed: false, reason: 'Appointment not found' };
  }

  const userIdString = userId.toString();
  const doctorId = appointment.doctor?._id?.toString();
  const patientId = appointment.patient?._id?.toString();

  if (userIdString !== doctorId && userIdString !== patientId) {
    return { allowed: false, reason: 'You are not part of this appointment' };
  }

  if (appointment.status === 'rejected') {
    return { allowed: false, reason: 'Chat not available for rejected appointments' };
  }

  const start = combineSlotDateAndTime(appointment.slot.date, appointment.slot.startTime);
  const end = combineSlotDateAndTime(appointment.slot.date, appointment.slot.endTime);
  const now = new Date();

  const withinSlot = now >= start && now <= end;

  return {
    allowed: withinSlot,
    reason: withinSlot ? null : 'Chat is only available during your booked slot time',
    appointment,
    participants: {
      doctorId,
      patientId
    },
    slotWindow: {
      start,
      end,
      now
    }
  };
};

module.exports = {
  validateChatAccess
};