const User = require('../models/User');
const DoctorProfile = require('../models/DoctorProfile');
const generateToken = require('../utils/generateToken');
const asyncHandler = require('../utils/asyncHandler');

const emailRegex = /^\S+@\S+\.\S+$/;

const normalizeDoctorSpecialization = ({ specialization, newSpecialization }) => {
  if (!specialization) return '';

  if (specialization === 'Other') {
    return (newSpecialization || '').trim();
  }

  return String(specialization).trim();
};

const buildUserResponse = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  isActive: user.isActive,
  preferredLanguage: user.preferredLanguage,
  translationEnabled: user.translationEnabled,
  subtitlesEnabled: user.subtitlesEnabled
});

const register = asyncHandler(async (req, res) => {
  const { name, email, password, role, specialization, experience, adminInviteCode, newSpecialization } = req.body;

  if (!name || !email || !password || !role) {
    res.status(400);
    throw new Error('Name, email, password and role are required');
  }

  if (!emailRegex.test(email)) {
    res.status(400);
    throw new Error('Please provide a valid email address');
  }

  if (!['doctor', 'patient', 'admin'].includes(role)) {
    res.status(400);
    throw new Error('Role must be doctor, patient or admin');
  }

  if (role === 'admin') {
    if (!process.env.ADMIN_INVITE_CODE || adminInviteCode !== process.env.ADMIN_INVITE_CODE) {
      res.status(403);
      throw new Error('Admin registration is restricted');
    }
  }

  const normalizedSpecialization = normalizeDoctorSpecialization({ specialization, newSpecialization });

  if (role === 'doctor') {
    if (!normalizedSpecialization || experience === undefined) {
      res.status(400);
      throw new Error('Doctor specialization and experience are required');
    }
  }

  const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
  if (existingUser) {
    res.status(409);
    throw new Error('User already exists with this email');
  }

  const user = await User.create({ name, email, password, role });
  let doctorProfile = null;

  try {
    if (role === 'doctor') {
      doctorProfile = await DoctorProfile.create({
        user: user._id,
        specialization: normalizedSpecialization,
        experience
      });
    }
  } catch (error) {
    await User.findByIdAndDelete(user._id);
    throw error;
  }

  return res.status(201).json({
    message: 'Registration successful',
    token: generateToken(user._id, user.role),
    user: buildUserResponse(user),
    doctorProfile
  });
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    res.status(400);
    throw new Error('Email and password are required');
  }

  const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+password');

  if (!user || !(await user.comparePassword(password))) {
    res.status(401);
    throw new Error('Invalid email or password');
  }

  if (!user.isActive) {
    res.status(403);
    throw new Error('Account is deactivated. Contact administrator.');
  }

  const doctorProfile =
    user.role === 'doctor' ? await DoctorProfile.findOne({ user: user._id }) : null;

  return res.status(200).json({
    message: 'Login successful',
    token: generateToken(user._id, user.role),
    user: buildUserResponse(user),
    doctorProfile
  });
});

module.exports = { register, login };
