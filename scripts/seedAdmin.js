const dotenv = require('dotenv');
const connectDB = require('../config/db');
const User = require('../models/User');

dotenv.config({ path: './.env' });

const run = async () => {
  try {
    await connectDB();

    const email = process.env.ADMIN_EMAIL || 'admin@medibridge.com';
    const password = process.env.ADMIN_PASSWORD || 'Admin@12345';
    const name = process.env.ADMIN_NAME || 'Medi Bridge Admin';

    const existing = await User.findOne({ email: email.toLowerCase().trim() });

    if (existing) {
      existing.role = 'admin';
      existing.isActive = true;
      await existing.save();
      console.log('Admin user updated:', existing.email);
    } else {
      const admin = await User.create({
        name,
        email,
        password,
        role: 'admin',
        isActive: true
      });
      console.log('Admin user created:', admin.email);
    }

    process.exit(0);
  } catch (error) {
    console.error('Failed to seed admin user:', error.message);
    process.exit(1);
  }
};

run();
