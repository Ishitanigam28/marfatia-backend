const nodemailer = require('nodemailer');
const logger     = require('../config/logger');

let transporter;

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host:   process.env.SMTP_HOST,
      port:   +process.env.SMTP_PORT || 587,
      secure: +process.env.SMTP_PORT === 465,
      auth:   { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

async function send({ to, subject, html }) {
  if (process.env.NODE_ENV === 'development') {
    logger.info(`[EMAIL MOCK] To: ${to} | Subject: ${subject}`);
    return true;
  }
  try {
    const info = await getTransporter().sendMail({
      from: `"${process.env.FROM_NAME}" <${process.env.FROM_EMAIL}>`,
      to, subject, html,
    });
    logger.info(`Email sent: ${info.messageId}`);
    return true;
  } catch (err) {
    logger.error('Email error:', err.message);
    return false;
  }
}

const BASE = (body) => `
<div style="font-family:Inter,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #E5E7EB;border-radius:12px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#14532D,#16A34A);padding:28px 32px;">
    <h1 style="color:#fff;margin:0;font-size:22px;font-weight:800;">Marfatia Stock Broking</h1>
    <p style="color:rgba(255,255,255,0.7);margin:6px 0 0;font-size:13px;">Since 2002 · Vadodara, Gujarat</p>
  </div>
  <div style="padding:32px;">${body}</div>
  <div style="background:#F9FAFB;padding:20px 32px;font-size:12px;color:#9CA3AF;border-top:1px solid #E5E7EB;">
    <p style="margin:0;">SEBI Registered · NSE: INB261192536 · BSE: INB011192532</p>
    <p style="margin:6px 0 0;">216-219, Glacier Complex, Jetalpur Road, Vadodara · info@marfatia.net</p>
  </div>
</div>`;

module.exports = {
  async sendWelcome(email, name, clientId) {
    return send({ to: email, subject: 'Welcome to Marfatia Stock Broking!', html: BASE(`
      <h2 style="color:#0D2016;margin-bottom:8px;">Welcome, ${name}! 🎉</h2>
      <p style="color:#4B5563;line-height:1.7;">Your account has been created successfully.</p>
      <div style="background:#F0FDF4;border:1px solid #BBF7D0;border-radius:8px;padding:16px;margin:20px 0;">
        <p style="margin:0;font-size:13px;color:#14532D;font-weight:600;">Your Client ID: <strong>${clientId}</strong></p>
      </div>
      <p style="color:#4B5563;">Please complete your KYC to start trading. It takes less than 10 minutes.</p>
      <a href="${process.env.FRONTEND_URL}/kyc" style="display:inline-block;background:linear-gradient(135deg,#14532D,#16A34A);color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:700;margin-top:12px;">Complete KYC →</a>
    `)});
  },

  async sendPasswordReset(email, name, otp) {
    return send({ to: email, subject: 'Password Reset OTP — Marfatia', html: BASE(`
      <h2 style="color:#0D2016;">Password Reset Request</h2>
      <p style="color:#4B5563;">Hi ${name}, use this OTP to reset your password. Valid for 10 minutes.</p>
      <div style="background:#F0FDF4;border:1px solid #BBF7D0;border-radius:12px;padding:24px;text-align:center;margin:24px 0;">
        <span style="font-size:36px;font-weight:800;letter-spacing:8px;color:#16A34A;font-family:monospace;">${otp}</span>
      </div>
      <p style="color:#9CA3AF;font-size:12px;">If you did not request this, please ignore. Do NOT share this OTP with anyone.</p>
    `)});
  },

  async sendPasswordChanged(email, name) {
    return send({ to: email, subject: 'Password Changed — Marfatia', html: BASE(`
      <h2 style="color:#0D2016;">Password Changed Successfully</h2>
      <p style="color:#4B5563;">Hi ${name}, your account password has been changed.</p>
      <p style="color:#DC2626;font-size:13px;">If you did not make this change, contact us immediately at info@marfatia.net</p>
    `)});
  },

  async sendKYCUpdate(email, name, status, notes) {
    const isApproved = status === 'verified';
    return send({ to: email, subject: `KYC ${isApproved ? 'Approved ✅' : 'Update Required'} — Marfatia`, html: BASE(`
      <h2 style="color:${isApproved?'#16A34A':'#DC2626'};">KYC ${isApproved ? 'Verification Successful!' : 'Action Required'}</h2>
      <p style="color:#4B5563;">Hi ${name}, ${isApproved ? 'your KYC has been verified. You can now start trading!' : `Your KYC requires attention: ${notes}`}</p>
      ${isApproved ? '<a href="'+process.env.FRONTEND_URL+'/dashboard" style="display:inline-block;background:linear-gradient(135deg,#14532D,#16A34A);color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:700;margin-top:12px;">Start Trading →</a>' : '<a href="'+process.env.FRONTEND_URL+'/kyc" style="display:inline-block;background:#DC2626;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:700;margin-top:12px;">Resubmit Documents →</a>'}
    `)});
  },
};
