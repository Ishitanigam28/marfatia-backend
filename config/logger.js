const fs = require('fs');
const path = require('path');

// Ensure logs directory exists
const logsDir = path.join(__dirname, '../logs');
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });

const timestamp = () => new Date().toISOString();

const logger = {
  info:  (...args) => { const msg = `[${timestamp()}] INFO:  ${args.join(' ')}`; console.log('\x1b[32m%s\x1b[0m', msg);  appendLog(msg); },
  warn:  (...args) => { const msg = `[${timestamp()}] WARN:  ${args.join(' ')}`; console.warn('\x1b[33m%s\x1b[0m', msg); appendLog(msg); },
  error: (...args) => { const msg = `[${timestamp()}] ERROR: ${args.join(' ')}`; console.error('\x1b[31m%s\x1b[0m', msg); appendLog(msg, 'error'); },
  debug: (...args) => { if (process.env.NODE_ENV === 'development') { console.log('\x1b[36m%s\x1b[0m', `[${timestamp()}] DEBUG: ${args.join(' ')}`); } },
};

function appendLog(msg, type = 'app') {
  const file = path.join(logsDir, `${type === 'error' ? 'error' : 'app'}.log`);
  fs.appendFileSync(file, msg + '\n', 'utf8');
}

module.exports = logger;
