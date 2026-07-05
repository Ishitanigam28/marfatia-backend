// Stub implementations for remaining routes
// Each exports a proper Express router with core CRUD operations

const express = require('express');
const { protect, adminOnly, clientOnly } = require('../middleware/auth');
const { Client, IPO, IPOApplication, MFInvestment, Ticket, Notification, AlgoStrategy } = require('../models');

// ── USERS (client self-service) ───────────────────────────────
const usersRouter = express.Router();
usersRouter.use(protect);

usersRouter.get('/profile', (req,res) => res.json({ success:true, data: req.user }));
usersRouter.patch('/profile', async (req,res,next) => {
  try {
    const { name, phone, address, notifications } = req.body;
    const client = await Client.findByIdAndUpdate(req.user._id, { name,phone,address,notifications }, { new:true }).select('-password');
    res.json({ success:true, message:'Profile updated.', data:client });
  } catch(err){next(err);}
});
usersRouter.patch('/change-password', async (req,res,next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const client = await Client.findById(req.user._id).select('+password');
    if (!(await client.comparePassword(currentPassword)))
      return res.status(400).json({ success:false, message:'Current password incorrect.' });
    client.password = newPassword;
    await client.save();
    res.json({ success:true, message:'Password changed successfully.' });
  } catch(err){next(err);}
});
module.exports.usersRouter = usersRouter;

// ── CLIENTS (for admin use) ────────────────────────────────── 
const clientsRouter = express.Router();
clientsRouter.use(protect);
clientsRouter.get('/', adminOnly, async (req,res,next) => {
  try {
    const clients = await Client.find().select('-password').limit(50).sort({ createdAt:-1 });
    res.json({ success:true, data:clients });
  } catch(err){next(err);}
});
module.exports.clientsRouter = clientsRouter;

// ── STOCKS ────────────────────────────────────────────────────
const stocksRouter = express.Router();
stocksRouter.get('/quote/:symbol', (req,res) => {
  // In production: call NSE/BSE API
  res.json({ success:true, data: { symbol: req.params.symbol, price: +(2000+Math.random()*1000).toFixed(2), change: +(Math.random()*4-2).toFixed(2), volume: Math.floor(Math.random()*5000000) } });
});
stocksRouter.get('/search', (req,res) => {
  const { q='' } = req.query;
  const mockStocks = ['RELIANCE','TCS','HDFCBANK','INFY','WIPRO','SBIN','BAJFINANCE','TATAMOTORS','ICICIBANK','KOTAKBANK'];
  const results = mockStocks.filter(s => s.includes(q.toUpperCase())).map(s => ({ symbol:s, name:s, exchange:'NSE' }));
  res.json({ success:true, data:results });
});
module.exports.stocksRouter = stocksRouter;

// ── IPO ───────────────────────────────────────────────────────
const ipoRouter = express.Router();
ipoRouter.use(protect);
ipoRouter.get('/', async (req,res,next) => {
  try {
    const ipos = await IPO.find({ isActive:true }).sort({ openDate:-1 });
    res.json({ success:true, data:ipos });
  } catch(err){next(err);}
});
ipoRouter.post('/apply', clientOnly, async (req,res,next) => {
  try {
    const { ipoId, lots, bidPrice, upiId } = req.body;
    const ipo = await IPO.findById(ipoId);
    if (!ipo || ipo.status !== 'open') return res.status(400).json({ success:false, message:'IPO is not open for applications.' });
    const existing = await IPOApplication.findOne({ client:req.user._id, ipo:ipoId });
    if (existing) return res.status(400).json({ success:false, message:'You have already applied for this IPO.' });
    const amount = lots * ipo.lotSize * bidPrice;
    const app = await IPOApplication.create({ client:req.user._id, ipo:ipoId, lots, bidPrice, amount, upiId, appId:`APP-${Date.now()}` });
    res.status(201).json({ success:true, message:'IPO application submitted!', data:app });
  } catch(err){next(err);}
});
ipoRouter.get('/my-applications', clientOnly, async (req,res,next) => {
  try {
    const apps = await IPOApplication.find({ client:req.user._id }).populate('ipo','companyName sector openDate closeDate status').sort({ createdAt:-1 });
    res.json({ success:true, data:apps });
  } catch(err){next(err);}
});
module.exports.ipoRouter = ipoRouter;

// ── MUTUAL FUNDS ──────────────────────────────────────────────
const mfRouter = express.Router();
mfRouter.use(protect, clientOnly);
mfRouter.get('/portfolio', async (req,res,next) => {
  try {
    const investments = await MFInvestment.find({ client:req.user._id, isActive:true });
    res.json({ success:true, data:investments });
  } catch(err){next(err);}
});
mfRouter.post('/invest', async (req,res,next) => {
  try {
    const { fundCode, fundName, amc, type, amount, sipDay } = req.body;
    const inv = await MFInvestment.create({ client:req.user._id, fundCode, fundName, amc, type, amount, sipDay, sipStatus:'active', investedAmount:amount, transactions:[{ date:new Date(), type, amount, nav:50, units:amount/50, status:'processed' }] });
    res.status(201).json({ success:true, message:'Investment created.', data:inv });
  } catch(err){next(err);}
});
module.exports.mfRouter = mfRouter;

// ── KYC ───────────────────────────────────────────────────────
const kycRouter = express.Router();
kycRouter.use(protect, clientOnly);
kycRouter.post('/submit', async (req,res,next) => {
  try {
    const { pan, dob, gender, address } = req.body;
    const client = await Client.findByIdAndUpdate(req.user._id, { pan, dob, gender, address, kycStatus:'submitted' }, { new:true });
    res.json({ success:true, message:'KYC submitted for verification.', data:{ kycStatus:client.kycStatus } });
  } catch(err){next(err);}
});
kycRouter.get('/status', async (req,res,next) => {
  try {
    const c = await Client.findById(req.user._id).select('kycStatus dematAccountNo tradingAccountNo kycDocuments');
    res.json({ success:true, data:c });
  } catch(err){next(err);}
});
module.exports.kycRouter = kycRouter;

// ── TICKETS ───────────────────────────────────────────────────
const ticketRouter = express.Router();
ticketRouter.use(protect);
ticketRouter.get('/', async (req,res,next) => {
  try {
    const filter = req.userType === 'client' ? { client:req.user._id } : {};
    const result = await Ticket.paginate(filter, { page:+(req.query.page||1), limit:20, sort:{ createdAt:-1 }, populate:{ path:'client', select:'name clientId' } });
    res.json({ success:true, data:result });
  } catch(err){next(err);}
});
ticketRouter.post('/', clientOnly, async (req,res,next) => {
  try {
    const { subject, description, category='general', priority='medium' } = req.body;
    const ticket = await Ticket.create({ client:req.user._id, subject, description, category, priority, messages:[{ sender:req.user._id, senderModel:'Client', message:description }] });
    res.status(201).json({ success:true, message:'Ticket raised.', data:ticket });
  } catch(err){next(err);}
});
ticketRouter.post('/:id/reply', async (req,res,next) => {
  try {
    const { message } = req.body;
    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) return res.status(404).json({ success:false, message:'Ticket not found.' });
    ticket.messages.push({ sender:req.user._id, senderModel:req.userType==='client'?'Client':'User', message });
    if (req.userType === 'user') ticket.status = 'in_progress';
    await ticket.save();
    res.json({ success:true, message:'Reply added.', data:ticket });
  } catch(err){next(err);}
});
module.exports.ticketRouter = ticketRouter;

// ── NOTIFICATIONS ─────────────────────────────────────────────
const notifRouter = express.Router();
notifRouter.use(protect);
notifRouter.get('/', async (req,res,next) => {
  try {
    const result = await Notification.paginate({ recipient:req.user._id }, { page:+(req.query.page||1), limit:20, sort:{ createdAt:-1 } });
    res.json({ success:true, data:result });
  } catch(err){next(err);}
});
notifRouter.patch('/mark-all-read', async (req,res,next) => {
  try {
    await Notification.updateMany({ recipient:req.user._id, isRead:false }, { isRead:true, readAt:new Date() });
    res.json({ success:true, message:'All notifications marked as read.' });
  } catch(err){next(err);}
});
module.exports.notifRouter = notifRouter;

// ── MARKET DATA ───────────────────────────────────────────────
const marketRouter = express.Router();
marketRouter.get('/indices', (req,res) => {
  res.json({ success:true, data:[
    { name:'NIFTY 50', value:25124.00, change:98.45, changeP:0.39, up:true },
    { name:'SENSEX',   value:82497.35, change:340.12, changeP:0.41, up:true },
    { name:'NIFTY BANK', value:53672.80, change:-124.30, changeP:-0.23, up:false },
  ]});
});
marketRouter.get('/heatmap', (req,res) => {
  res.json({ success:true, data:[] }); // Replace with live NSE data
});
module.exports.marketRouter = marketRouter;

// ── ALGO TRADING ──────────────────────────────────────────────
const algoRouter = express.Router();
algoRouter.use(protect, clientOnly);
algoRouter.get('/strategies', async (req,res,next) => {
  try {
    const strategies = await AlgoStrategy.find({ client:req.user._id }).sort({ createdAt:-1 });
    res.json({ success:true, data:strategies });
  } catch(err){next(err);}
});
algoRouter.post('/strategies', async (req,res,next) => {
  try {
    const { name, description, type, segment, symbols, parameters, capital } = req.body;
    if (!req.user.algoEnabled) return res.status(403).json({ success:false, message:'Algo Trading not enabled on your account. Contact support.' });
    const strategy = await AlgoStrategy.create({ client:req.user._id, name, description, type, segment, symbols, parameters, capital });
    res.status(201).json({ success:true, message:'Strategy created.', data:strategy });
  } catch(err){next(err);}
});
algoRouter.patch('/strategies/:id/status', async (req,res,next) => {
  try {
    const { status } = req.body;
    const s = await AlgoStrategy.findOneAndUpdate({ _id:req.params.id, client:req.user._id }, { status, isActive: status==='live' }, { new:true });
    if (!s) return res.status(404).json({ success:false, message:'Strategy not found.' });
    res.json({ success:true, message:`Strategy ${status}.`, data:s });
  } catch(err){next(err);}
});
module.exports.algoRouter = algoRouter;

// ── MTF ───────────────────────────────────────────────────────
const mtfRouter = express.Router();
mtfRouter.use(protect, clientOnly);
mtfRouter.get('/eligibility', (req,res) => {
  res.json({ success:true, data: { eligible:req.user.mtfEnabled, maxLeverage:4, interestRate:12, eligibleStocks:750 } });
});
module.exports.mtfRouter = mtfRouter;

// ── REPORTS ───────────────────────────────────────────────────
const reportRouter = express.Router();
reportRouter.use(protect);
reportRouter.get('/contract-note/:tradeId', async (req,res,next) => {
  try {
    // In production: generate PDF contract note
    const trade = await require('../models').Trade.findOne({ tradeId:req.params.tradeId, client:req.user._id });
    if (!trade) return res.status(404).json({ success:false, message:'Trade not found.' });
    res.json({ success:true, message:'Contract note generated.', data: trade });
  } catch(err){next(err);}
});
module.exports.reportRouter = reportRouter;
