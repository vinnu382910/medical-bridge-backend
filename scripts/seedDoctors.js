const dotenv = require('dotenv');
const connectDB = require('../config/db');
const User = require('../models/User');
const DoctorProfile = require('../models/DoctorProfile');
const TimeSlot = require('../models/TimeSlot');

dotenv.config();

const specializations = [
  'Cardiologist',
  'Dermatologist',
  'Neurologist',
  'General Physician',
  'Pediatrician',
  'Orthopedic',
  'Psychiatrist',
  'ENT Specialist',
  'Gynecologist',
  'Pulmonologist'
];

const names = [
  'Aarav Mehta', 'Isha Sharma', 'Rohan Verma', 'Ananya Rao', 'Vikram Patel',
  'Neha Kulkarni', 'Karan Gupta', 'Sanya Bhat', 'Dev Malhotra', 'Mira Reddy',
  'Arjun Nair', 'Kavya Singh', 'Rahul Sethi', 'Priya Menon', 'Nitin Joshi',
  'Riya Chawla', 'Amit Tandon', 'Pooja Kapoor', 'Siddharth Jain', 'Meera Das'
];

const getFutureDate = (offsetDays) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(0, 0, 0, 0);
  return d;
};

const formatTime = (date) => {
  const hours = `${date.getHours()}`.padStart(2, '0');
  const minutes = `${date.getMinutes()}`.padStart(2, '0');
  return `${hours}:${minutes}`;
};

const addMinutes = (date, minutes) => {
  const d = new Date(date);
  d.setMinutes(d.getMinutes() + minutes);
  return d;
};

const buildSlotTemplates = () => {
  const now = new Date();
  const liveStart = addMinutes(now, -10);
  const liveEnd = addMinutes(now, 20);

  return [
    { startTime: formatTime(liveStart), endTime: formatTime(liveEnd) },
    { startTime: '09:00', endTime: '09:30' },
    { startTime: '10:00', endTime: '10:30' },
    { startTime: '11:00', endTime: '11:30' }
  ];
};

const seedDoctors = async () => {
  await connectDB();

  const emails = names.map((_, index) => `doctor${index + 1}@medibridge.com`);

  const existingDoctors = await User.find({ email: { $in: emails }, role: 'doctor' });
  const existingIds = existingDoctors.map((doc) => doc._id);

  if (existingIds.length) {
    await TimeSlot.deleteMany({ doctor: { $in: existingIds } });
    await DoctorProfile.deleteMany({ user: { $in: existingIds } });
    await User.deleteMany({ _id: { $in: existingIds } });
  }

  const slotTemplates = buildSlotTemplates();

  for (let index = 0; index < 20; index += 1) {
    const user = await User.create({
      name: names[index],
      email: `doctor${index + 1}@medibridge.com`,
      password: 'Doctor@123',
      role: 'doctor'
    });

    await DoctorProfile.create({
      user: user._id,
      specialization: specializations[index % specializations.length],
      experience: Math.floor(Math.random() * 16) + 3
    });

    const slots = [];
    for (let day = 0; day < 3; day += 1) {
      slotTemplates.forEach((slot) => {
        slots.push({
          doctor: user._id,
          date: getFutureDate(day),
          startTime: slot.startTime,
          endTime: slot.endTime,
          slotDuration: 30,
          isBooked: false
        });
      });
    }

    await TimeSlot.insertMany(slots, { ordered: false });
  }

  console.log('Seeded 20 doctors with profiles and slots');
  process.exit(0);
};

seedDoctors().catch((error) => {
  console.error('Seeding failed:', error.message);
  process.exit(1);
});