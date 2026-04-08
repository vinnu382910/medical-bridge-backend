const mongoose = require('mongoose');
const User = require('../models/User');
const DoctorProfile = require('../models/DoctorProfile');
const Appointment = require('../models/Appointment');
const asyncHandler = require('../utils/asyncHandler');

const getAdminOverview = asyncHandler(async (req, res) => {
  const [doctorCount, patientCount, adminCount, activeUsers, inactiveUsers, statusCounts] = await Promise.all([
    User.countDocuments({ role: 'doctor' }),
    User.countDocuments({ role: 'patient' }),
    User.countDocuments({ role: 'admin' }),
    User.countDocuments({ isActive: true }),
    User.countDocuments({ isActive: false }),
    Appointment.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ])
  ]);

  const appointmentStats = {
    pending: 0,
    accepted: 0,
    rejected: 0,
    completed: 0
  };

  statusCounts.forEach((item) => {
    if (appointmentStats[item._id] !== undefined) {
      appointmentStats[item._id] = item.count;
    }
  });

  const recentAppointments = await Appointment.find({})
    .populate('doctor', 'name email')
    .populate('patient', 'name email')
    .populate('slot', 'date startTime endTime')
    .sort({ createdAt: -1 })
    .limit(8)
    .lean();

  res.status(200).json({
    users: {
      doctorCount,
      patientCount,
      adminCount,
      activeUsers,
      inactiveUsers
    },
    appointments: appointmentStats,
    recentAppointments
  });
});

const getManagedUsers = asyncHandler(async (req, res) => {
  const { role, q, page = 1, limit = 10 } = req.query;

  const parsedPage = Math.max(Number(page) || 1, 1);
  const parsedLimit = Math.min(Math.max(Number(limit) || 10, 1), 50);

  const filter = {};

  if (role && ['doctor', 'patient', 'admin'].includes(role)) {
    filter.role = role;
  }

  if (q) {
    filter.$or = [
      { name: { $regex: q, $options: 'i' } },
      { email: { $regex: q, $options: 'i' } }
    ];
  }

  const [users, total] = await Promise.all([
    User.find(filter)
      .select('name email role isActive createdAt')
      .sort({ createdAt: -1 })
      .skip((parsedPage - 1) * parsedLimit)
      .limit(parsedLimit)
      .lean(),
    User.countDocuments(filter)
  ]);

  const doctorIds = users.filter((u) => u.role === 'doctor').map((u) => u._id);
  const doctorProfiles = doctorIds.length
    ? await DoctorProfile.find({ user: { $in: doctorIds } }).select('user specialization experience').lean()
    : [];

  const profileMap = new Map(doctorProfiles.map((item) => [item.user.toString(), item]));

  const enriched = users.map((user) => ({
    ...user,
    doctorProfile: user.role === 'doctor' ? profileMap.get(user._id.toString()) || null : null
  }));

  res.status(200).json({
    users: enriched,
    pagination: {
      page: parsedPage,
      limit: parsedLimit,
      total,
      totalPages: Math.ceil(total / parsedLimit)
    }
  });
});

const updateUserActiveStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { isActive } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400);
    throw new Error('Invalid user id');
  }

  if (typeof isActive !== 'boolean') {
    res.status(400);
    throw new Error('isActive must be boolean');
  }

  if (req.user._id.toString() === id && !isActive) {
    res.status(400);
    throw new Error('Admin cannot deactivate own account');
  }

  const user = await User.findById(id);

  if (!user) {
    res.status(404);
    throw new Error('User not found');
  }

  user.isActive = isActive;
  await user.save();

  res.status(200).json({
    message: `User ${isActive ? 'activated' : 'deactivated'} successfully`,
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive
    }
  });
});

module.exports = {
  getAdminOverview,
  getManagedUsers,
  updateUserActiveStatus
};
