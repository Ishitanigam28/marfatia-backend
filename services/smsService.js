const axios  = require('axios');
const logger = require('../config/logger');

module.exports = {
  async sendOTP(phone, otp) {
    if (process.env.NODE_ENV === 'development') {
      logger.info(`[SMS MOCK] To: +91${phone} | OTP: ${otp}`);
      return true;
    }
    try {
      // MSG91 API integration
      const response = await axios.post('https://control.msg91.com/api/v5/otp', {
        template_id: process.env.MSG91_TEMPLATE_ID,
        mobile:      `91${phone}`,
        authkey:     process.env.MSG91_AUTH_KEY,
        otp,
      });
      logger.info(`SMS sent to ${phone}: ${response.data.type}`);
      return true;
    } catch (err) {
      logger.error('SMS error:', err.message);
      return false;
    }
  },

  async sendTradeAlert(phone, message) {
    if (process.env.NODE_ENV === 'development') {
      logger.info(`[SMS MOCK Trade Alert] ${phone}: ${message}`);
      return true;
    }
    // Implement transactional SMS via MSG91
    return true;
  }
};
