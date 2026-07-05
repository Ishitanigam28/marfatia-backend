const express     = require('express');
const cors        = require('cors');
const helmet      = require('helmet');
const morgan      = require('morgan');
const compression = require('compression');
const rateLimit   = require('express-rate-limit');
const { createServer } = require('http');
const { Server }       = require('socket.io');
require('dotenv').config();

const connectDB  = require('./config/db');
const { errorHandler, notFound } = require('./middleware/errorHandler');
const logger     = require('./config/logger');

// ─── ROUTE IMPORTS ───────────────────────────────────────────
const authRoutes   = require('./routes/auth');
const userRoutes   = require('./routes/users');
const clientRoutes = require('./routes/clients');
const tradeRoutes  = require('./routes/trades');
const stockRoutes  = require('./routes/stocks');
const ipoRoutes    = require('./routes/ipo');
const mfRoutes     = require('./routes/mutualfunds');
const adminRoutes  = require('./routes/admin');
const kycRoutes    = require('./routes/kyc');
const ticketRoutes = require('./routes/tickets');
const reportRoutes = require('./routes/reports');
const notifRoutes  = require('./routes/notifications');
const marketRoutes = require('./routes/market');
const algoRoutes   = require('./routes/algo');
const mtfRoutes    = require('./routes/mtf');

// ─── CONNECT DATABASE ────────────────────────────────────────
connectDB();

const app    = express();
const server = createServer(app);

// ─── ALLOWED ORIGINS ────────────────────────────────────────
// Railway sets RAILWAY_PUBLIC_DOMAIN automatically
// We allow both env var and any railway/netlify subdomain
const getAllowedOrigins = () => {
  const origins = [
    process.env.FRONTEND_URL,
    process.env.ADMIN_URL,
    'http://localhost:3000',
    'http://localhost:3001',
  ].filter(Boolean);
  return origins;
};

// ─── SOCKET.IO ───────────────────────────────────────────────
const io = new Server(server, {
  cors: {
    origin: getAllowedOrigins(),
    methods: ['GET','POST']
  }
});

io.on('connection', socket => {
  logger.info(`Socket connected: ${socket.id}`);
  // Simulate live market tick every 5s
  const interval = setInterval(() => {
    socket.emit('market_tick', {
      NIFTY:  { value:(25000+Math.random()*200).toFixed(2), change:(Math.random()*2-0.5).toFixed(2) },
      SENSEX: { value:(82000+Math.random()*600).toFixed(2), change:(Math.random()*2-0.5).toFixed(2) },
      ts: Date.now()
    });
  }, 5000);
  socket.on('subscribe_stock', symbol => socket.join(`stock_${symbol}`));
  socket.on('disconnect', () => { clearInterval(interval); logger.info(`Socket disconnected: ${socket.id}`); });
});

app.set('io', io);

// ─── MIDDLEWARES ─────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));
app.use(compression());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, Postman)
    if (!origin) return callback(null, true);
    const allowed = getAllowedOrigins();
    // Also allow any *.railway.app and *.netlify.app
    const isRailway = origin.includes('.railway.app');
    const isNetlify = origin.includes('.netlify.app');
    if (allowed.includes(origin) || isRailway || isNetlify)
      return callback(null, true);
    callback(new Error(`CORS blocked: ${origin}`));
  },
  credentials: true,
  methods: ['GET','POST','PUT','DELETE','PATCH','OPTIONS']
}));
app.use(express.json({ limit:'10mb' }));
app.use(express.urlencoded({ extended:true, limit:'10mb' }));

// ─── RATE LIMITING ───────────────────────────────────────────
app.use('/api', rateLimit({ windowMs:15*60*1000, max:200, message:{ success:false, message:'Too many requests.' } }));
app.use('/api/auth', rateLimit({ windowMs:15*60*1000, max:10, message:{ success:false, message:'Too many auth attempts.' } }));

// ─── STATIC FILES ────────────────────────────────────────────
app.use('/uploads', express.static('uploads'));

// ─── HEALTH CHECK ────────────────────────────────────────────
app.get('/', (req, res) => res.json({ name:'Marfatia API', status:'running', version:'1.0.0' }));
app.get('/api/health', (req, res) => res.json({
  status:      'healthy',
  environment:  process.env.NODE_ENV,
  timestamp:    new Date().toISOString(),
  uptime:       Math.round(process.uptime()) + 's',
  database:     'connected'
}));

// ─── API ROUTES ──────────────────────────────────────────────
app.use('/api/auth',          authRoutes);
app.use('/api/users',         userRoutes);
app.use('/api/clients',       clientRoutes);
app.use('/api/trades',        tradeRoutes);
app.use('/api/stocks',        stockRoutes);
app.use('/api/ipo',           ipoRoutes);
app.use('/api/mutual-funds',  mfRoutes);
app.use('/api/admin',         adminRoutes);
app.use('/api/kyc',           kycRoutes);
app.use('/api/tickets',       ticketRoutes);
app.use('/api/reports',       reportRoutes);
app.use('/api/notifications', notifRoutes);
app.use('/api/market',        marketRoutes);
app.use('/api/algo',          algoRoutes);
app.use('/api/mtf',           mtfRoutes);

// ─── ERROR HANDLERS ──────────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

// ─── START SERVER ────────────────────────────────────────────
// Railway injects PORT automatically — always use process.env.PORT
const PORT = process.env.PORT || 5000;
server.listen(PORT, '0.0.0.0', () => {
  logger.info(`🚀 Marfatia API running on port ${PORT}`);
  logger.info(`🌍 Environment: ${process.env.NODE_ENV}`);
  logger.info(`📡 WebSocket active`);
  if (process.env.RAILWAY_PUBLIC_DOMAIN)
    logger.info(`🔗 Public URL: https://${process.env.RAILWAY_PUBLIC_DOMAIN}`);
});

module.exports = { app, io };
