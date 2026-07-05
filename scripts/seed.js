// scripts/seed.js — Run: node scripts/seed.js
// Creates initial superadmin and sample data

require('dotenv').config({ path: '../.env' });
const mongoose = require('mongoose');
const { User, Client, IPO } = require('../models');
const logger = require('../config/logger');

async function seed() {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/marfatia_db');
    logger.info('Connected to MongoDB for seeding...');

    // ── Create Super Admin ────────────────────────────────
    const existingAdmin = await User.findOne({ email: 'admin@marfatia.net' });
    if (!existingAdmin) {
      const admin = await User.create({
        name:     'Nishil Marfatia',
        email:    'admin@marfatia.net',
        password: process.env.ADMIN_INITIAL_PASSWORD || 'Admin@123456',
        role:     'superadmin',
        phone:    '9999999999',
        isActive: true,
        permissions: ['all'],
      });
      logger.info(`✅ Super Admin created: ${admin.email}`);
    } else {
      logger.info('ℹ️  Super Admin already exists, skipping.');
    }

    // ── Create RM Staff ───────────────────────────────────
    const rmExists = await User.findOne({ email: 'rm@marfatia.net' });
    if (!rmExists) {
      await User.create({ name:'Amit Shah', email:'rm@marfatia.net', password:'RM@123456', role:'rm', isActive:true });
      logger.info('✅ RM user created: rm@marfatia.net');
    }

    // ── Create Sample Client ──────────────────────────────
    const clientExists = await Client.findOne({ email: 'client@test.com' });
    if (!clientExists) {
      await Client.create({
        name: 'Test Client', email: 'client@test.com',
        phone: '9876543210', password: 'Client@123456',
        pan: 'ABCDE1234F', kycStatus: 'verified',
        dematAccountNo: '1234567890', tradingAccountNo: 'MRF1234567',
        plan: 'active', mtfEnabled: false, algoEnabled: false,
        bankAccounts: [{ bankName:'HDFC Bank', accountNo:'1234567890', ifsc:'HDFC0001234', accountType:'savings', isPrimary:true, verified:true }],
      });
      logger.info('✅ Test client created: client@test.com / Client@123456');
    }

    // ── Create Sample IPOs ────────────────────────────────
    const ipoCount = await IPO.countDocuments();
    if (ipoCount === 0) {
      await IPO.insertMany([
        { companyName:'Ola Electric Mobility', symbol:'OLAELEC', sector:'EV', priceMin:72, priceMax:76, lotSize:195, issueSize:6145, openDate:new Date('2024-08-02'), closeDate:new Date('2024-08-05'), status:'open', gmp:18, subscription:{ retail:4.27, qib:6.32, nii:3.14, total:4.27 }, registrar:'KFin Technologies', description:'Leading electric vehicle company in India.' },
        { companyName:'Digit Insurance', symbol:'GODIGIT', sector:'Insurance', priceMin:258, priceMax:272, lotSize:54, issueSize:2614, openDate:new Date('2024-08-07'), closeDate:new Date('2024-08-09'), status:'upcoming', gmp:32, registrar:'Link Intime', description:'Technology-first general insurance company.' },
        { companyName:'Swiggy Ltd', symbol:'SWIGGY', sector:'Foodtech', priceMin:371, priceMax:390, lotSize:38, issueSize:11327, openDate:new Date('2024-11-06'), closeDate:new Date('2024-11-08'), listingDate:new Date('2024-11-13'), listingPrice:412, status:'listed', gmp:45, subscription:{ retail:3.59, total:3.59 }, registrar:'Link Intime', description:'Food delivery and quick commerce platform.' },
      ]);
      logger.info('✅ Sample IPOs created');
    }

    logger.info('\n🚀 Seed complete! Login credentials:');
    logger.info('   Admin:  admin@marfatia.net / Admin@123456');
    logger.info('   RM:     rm@marfatia.net    / RM@123456');
    logger.info('   Client: client@test.com    / Client@123456');
    logger.info('\n   Admin Panel: http://localhost:3001');
    logger.info('   Client Site: http://localhost:3000\n');

  } catch (err) {
    logger.error('Seed error:', err);
  } finally {
    await mongoose.disconnect();
    process.exit(0);
  }
}

seed();
