const express  = require('express');
const jwt      = require('jsonwebtoken');
const crypto   = require('crypto');
const { body, validationResult } = require('express-validator');
const { User, Client, OTP } = require('../models');
const { protect } = require('../middleware/auth');
const emailService = require('../services/emailService');
const smsService   = require('../services/smsService');
const logger = require('../config/logger');

const router = express.Router();

// ── Helper: generate tokens ───────────────────────────────────
function generateTokens(id) {
  const accessToken  = jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRE || '7d' });
  const refreshToken = jwt.sign({ id }, process.env.JWT_REFRESH_SECRET, { expiresIn: process.env.JWT_REFRESH_EXPIRE || '30d' });
  return { accessToken, refreshToken };
}

// ── Helper: generate + save OTP ──────────────────────────────
async function createOTP(identifier, type) {
  await OTP.deleteMany({ identifier, type });
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const hash = crypto.createHash('sha256').update(otp).digest('hex');
  await OTP.create({ identifier, type, otp: hash });
  return otp;
}

// ── Validation rules ─────────────────────────────────────────
const registerRules = [
  body('name').trim().isLength({ min:2 }).withMessage('Name min 2 chars'),
  body('email').isEmail().withMessage('Valid email required'),
  body('phone').matches(/^[6-9]\d{9}$/).withMessage('Valid 10-digit Indian mobile required'),
  body('password').isLength({ min:8 }).withMessage('Password min 8 chars')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/).withMessage('Password must have upper, lower, number'),
  body('pan').optional().matches(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/).withMessage('Invalid PAN format'),
];

// ══════════════════════════════════════════════════════════════
// POST /api/auth/register  — Client registration
// ══════════════════════════════════════════════════════════════
router.post('/register', registerRules, async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({ success: false, message: errors.array()[0].msg });

    const { name, email, phone, password, pan } = req.body;

    if (await Client.findOne({ $or: [{ email }, { phone }] }))
      return res.status(400).json({ success: false, message: 'Email or phone already registered.' });

    const client = await Client.create({ name, email, phone, password, pan });

    // Send welcome email
    await emailService.sendWelcome(email, name, client.clientId);

    // Send OTP for verification
    const otp = await createOTP(phone, 'register');
    await smsService.sendOTP(phone, otp);

    const { accessToken, refreshToken } = generateTokens(client._id);
    client.refreshToken = refreshToken;
    await client.save({ validateBeforeSave: false });

    logger.info(`New client registered: ${client.clientId} — ${email}`);
    res.status(201).json({
      success: true,
      message: 'Account created successfully! Please verify your mobile.',
      data: { accessToken, refreshToken, clientId: client.clientId, name: client.name, email: client.email }
    });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// POST /api/auth/login  — Client login
// ══════════════════════════════════════════════════════════════
router.post('/login', [
  body('email').isEmail().withMessage('Valid email required'),
  body('password').notEmpty().withMessage('Password required')
], async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({ success: false, message: errors.array()[0].msg });

    const { email, password } = req.body;
    const client = await Client.findOne({ email }).select('+password +refreshToken');
    if (!client || !(await client.comparePassword(password)))
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });

    if (client.isBlocked)
      return res.status(403).json({ success: false, message: 'Account blocked. Contact support.' });

    // Update login stats
    client.lastLogin  = new Date();
    client.loginCount = (client.loginCount || 0) + 1;

    const { accessToken, refreshToken } = generateTokens(client._id);
    client.refreshToken = refreshToken;
    await client.save({ validateBeforeSave: false });

    res.json({
      success: true, message: 'Login successful',
      data: {
        accessToken, refreshToken,
        user: {
          id: client._id, clientId: client.clientId, name: client.name,
          email: client.email, phone: client.phone, role: 'client',
          kycStatus: client.kycStatus, plan: client.plan,
          mtfEnabled: client.mtfEnabled, algoEnabled: client.algoEnabled
        }
      }
    });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// POST /api/auth/admin/login  — Admin/RM login
// ══════════════════════════════════════════════════════════════
router.post('/admin/login', [
  body('email').isEmail(), body('password').notEmpty()
], async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email }).select('+password');
    if (!user || !(await user.comparePassword(password)))
      return res.status(401).json({ success: false, message: 'Invalid credentials.' });
    if (!user.isActive)
      return res.status(403).json({ success: false, message: 'Account is inactive.' });

    user.lastLogin = new Date();
    user.loginCount = (user.loginCount || 0) + 1;
    const { accessToken, refreshToken } = generateTokens(user._id);
    user.refreshToken = refreshToken;
    await user.save({ validateBeforeSave: false });

    logger.info(`Admin login: ${user.email} [${user.role}]`);
    res.json({
      success: true, message: 'Admin login successful',
      data: {
        accessToken, refreshToken,
        user: { id: user._id, name: user.name, email: user.email, role: user.role, permissions: user.permissions }
      }
    });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// POST /api/auth/send-otp
// ══════════════════════════════════════════════════════════════
router.post('/send-otp', async (req, res, next) => {
  try {
    const { phone, type = 'login' } = req.body;
    if (!phone) return res.status(400).json({ success: false, message: 'Phone number required.' });

    const otp = await createOTP(phone, type);
    await smsService.sendOTP(phone, otp);

    res.json({ success: true, message: `OTP sent to +91${phone}` });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// POST /api/auth/verify-otp
// ══════════════════════════════════════════════════════════════
router.post('/verify-otp', async (req, res, next) => {
  try {
    const { phone, otp, type = 'login' } = req.body;
    const hash = crypto.createHash('sha256').update(otp).digest('hex');
    const record = await OTP.findOne({ identifier: phone, type, verified: false });

    if (!record) return res.status(400).json({ success: false, message: 'OTP expired or not found.' });
    if (record.expiresAt < new Date()) {
      await record.deleteOne();
      return res.status(400).json({ success: false, message: 'OTP expired. Please request a new one.' });
    }
    if (record.attempts >= 3) {
      await record.deleteOne();
      return res.status(429).json({ success: false, message: 'Too many attempts. Request a new OTP.' });
    }
    if (record.otp !== hash) {
      record.attempts++;
      await record.save();
      return res.status(400).json({ success: false, message: `Invalid OTP. ${3-record.attempts} attempts remaining.` });
    }

    record.verified = true;
    await record.save();

    res.json({ success: true, message: 'OTP verified successfully.' });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// POST /api/auth/refresh  — Refresh access token
// ══════════════════════════════════════════════════════════════
router.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(401).json({ success: false, message: 'Refresh token required.' });

    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    let actor = await Client.findById(decoded.id).select('+refreshToken')
             || await User.findById(decoded.id).select('+refreshToken');

    if (!actor || actor.refreshToken !== refreshToken)
      return res.status(401).json({ success: false, message: 'Invalid refresh token.' });

    const { accessToken, refreshToken: newRefresh } = generateTokens(actor._id);
    actor.refreshToken = newRefresh;
    await actor.save({ validateBeforeSave: false });

    res.json({ success: true, data: { accessToken, refreshToken: newRefresh } });
  } catch (err) {
    if (err.name === 'TokenExpiredError')
      return res.status(401).json({ success: false, message: 'Refresh token expired. Please login again.' });
    next(err);
  }
});

// ══════════════════════════════════════════════════════════════
// POST /api/auth/forgot-password
// ══════════════════════════════════════════════════════════════
router.post('/forgot-password', async (req, res, next) => {
  try {
    const { email } = req.body;
    const client = await Client.findOne({ email });
    if (!client) return res.json({ success: true, message: 'If this email exists, a reset link has been sent.' });

    const otp = await createOTP(email, 'reset');
    await emailService.sendPasswordReset(email, client.name, otp);

    res.json({ success: true, message: 'Password reset OTP sent to your email.' });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// POST /api/auth/reset-password
// ══════════════════════════════════════════════════════════════
router.post('/reset-password', async (req, res, next) => {
  try {
    const { email, otp, newPassword } = req.body;
    const hash = crypto.createHash('sha256').update(otp).digest('hex');
    const record = await OTP.findOne({ identifier: email, type: 'reset', otp: hash, verified: false });
    if (!record) return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });

    const client = await Client.findOne({ email });
    if (!client) return res.status(404).json({ success: false, message: 'Account not found.' });

    client.password = newPassword;
    await client.save();
    await record.deleteOne();

    await emailService.sendPasswordChanged(email, client.name);
    res.json({ success: true, message: 'Password reset successfully. Please login.' });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// POST /api/auth/logout
// ══════════════════════════════════════════════════════════════
router.post('/logout', protect, async (req, res, next) => {
  try {
    req.user.refreshToken = undefined;
    await req.user.save({ validateBeforeSave: false });
    res.json({ success: true, message: 'Logged out successfully.' });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// GET /api/auth/me  — Get current user
// ══════════════════════════════════════════════════════════════
router.get('/me', protect, (req, res) => {
  res.json({ success: true, data: req.user });
});

module.exports = router;
