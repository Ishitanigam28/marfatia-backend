const express = require('express');
const { protect, adminOnly, authorize } = require('../middleware/auth');
const { Client, User, Trade, IPO, Ticket, KYCLog, Notification, AuditLog, AlgoStrategy } = require('../models');
const logger = require('../config/logger');

const router = express.Router();
router.use(protect, adminOnly);

// ══════════════════════════════════════════════════════════════
// DASHBOARD STATS
// ══════════════════════════════════════════════════════════════
router.get('/dashboard', async (req, res, next) => {
  try {
    const [
      totalClients, activeClients, kycPending, kycVerified,
      totalTrades, openTickets, pendingKYC,
      newClientsToday, recentTrades
    ] = await Promise.all([
      Client.countDocuments(),
      Client.countDocuments({ isActive: true }),
      Client.countDocuments({ kycStatus: 'submitted' }),
      Client.countDocuments({ kycStatus: 'verified' }),
      Trade.countDocuments(),
      Ticket.countDocuments({ status: { $in: ['open','in_progress'] } }),
      Client.countDocuments({ kycStatus: 'pending' }),
      Client.countDocuments({ createdAt: { $gte: new Date(new Date().setHours(0,0,0,0)) } }),
      Trade.find().sort({ createdAt: -1 }).limit(10)
        .populate('client', 'name clientId email')
        .lean()
    ]);

    // Revenue calculation (mock — replace with real brokerage sum)
    const brokerageResult = await Trade.aggregate([
      { $match: { status: 'executed' } },
      { $group: { _id: null, total: { $sum: '$brokerage' } } }
    ]);
    const totalRevenue = brokerageResult[0]?.total || 0;

    // Monthly new clients (last 6 months)
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
    const clientGrowth = await Client.aggregate([
      { $match: { createdAt: { $gte: sixMonthsAgo } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]);

    // Trade volume by segment
    const volumeBySegment = await Trade.aggregate([
      { $match: { status: 'executed' } },
      { $group: { _id: '$segment', volume: { $sum: '$amount' }, count: { $sum: 1 } } }
    ]);

    res.json({
      success: true,
      data: {
        stats: {
          totalClients, activeClients, kycPending, kycVerified,
          totalTrades, openTickets, pendingKYC,
          newClientsToday, totalRevenue: totalRevenue.toFixed(2)
        },
        recentTrades,
        clientGrowth,
        volumeBySegment
      }
    });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// CLIENT MANAGEMENT
// ══════════════════════════════════════════════════════════════
router.get('/clients', async (req, res, next) => {
  try {
    const { page=1, limit=20, search='', kycStatus, plan, isActive, rm } = req.query;
    const filter = {};
    if (search) filter.$or = [
      { name: new RegExp(search,'i') }, { email: new RegExp(search,'i') },
      { clientId: new RegExp(search,'i') }, { phone: new RegExp(search,'i') }
    ];
    if (kycStatus) filter.kycStatus = kycStatus;
    if (plan)      filter.plan = plan;
    if (isActive !== undefined) filter.isActive = isActive === 'true';
    if (rm)        filter.rm = rm;

    const result = await Client.paginate(filter, {
      page: +page, limit: +limit,
      sort: { createdAt: -1 },
      populate: { path: 'rm', select: 'name email' },
      select: '-password -refreshToken -tradingPin -aadhaar'
    });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
});

router.get('/clients/:id', async (req, res, next) => {
  try {
    const client = await Client.findById(req.params.id)
      .select('-password -refreshToken -tradingPin -aadhaar')
      .populate('rm', 'name email phone');
    if (!client) return res.status(404).json({ success: false, message: 'Client not found.' });

    // Get client's trade summary
    const tradeSummary = await Trade.aggregate([
      { $match: { client: client._id } },
      { $group: { _id: '$status', count: { $sum: 1 }, volume: { $sum: '$amount' } } }
    ]);
    const kycHistory = await KYCLog.find({ client: client._id })
      .populate('performedBy','name').sort({ createdAt: -1 });

    res.json({ success: true, data: { client, tradeSummary, kycHistory } });
  } catch (err) { next(err); }
});

router.patch('/clients/:id', async (req, res, next) => {
  try {
    const allowed = ['plan','rm','mtfEnabled','algoEnabled','slbEnabled','isActive','isBlocked','blockReason'];
    const updates = {};
    allowed.forEach(f => { if (req.body[f] !== undefined) updates[f] = req.body[f]; });

    const client = await Client.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true })
      .select('-password -refreshToken');
    if (!client) return res.status(404).json({ success: false, message: 'Client not found.' });

    logger.info(`Admin ${req.user.email} updated client ${client.clientId}`);
    res.json({ success: true, message: 'Client updated.', data: client });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// KYC MANAGEMENT
// ══════════════════════════════════════════════════════════════
router.get('/kyc/queue', async (req, res, next) => {
  try {
    const { status = 'submitted', page=1, limit=20 } = req.query;
    const result = await Client.paginate(
      { kycStatus: status },
      { page:+page, limit:+limit, sort:{ updatedAt:1 }, select:'name email phone pan clientId kycStatus kycDocuments createdAt address' }
    );
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
});

router.patch('/kyc/:clientId/verify', async (req, res, next) => {
  try {
    const { status, notes } = req.body;
    if (!['verified','rejected'].includes(status))
      return res.status(400).json({ success: false, message: 'Status must be verified or rejected.' });

    const client = await Client.findOne({ clientId: req.params.clientId });
    if (!client) return res.status(404).json({ success: false, message: 'Client not found.' });

    const prev = client.kycStatus;
    client.kycStatus = status;
    if (status === 'verified') {
      // Auto-generate account numbers
      if (!client.dematAccountNo) client.dematAccountNo = `1234${Date.now().toString().slice(-8)}`;
      if (!client.tradingAccountNo) client.tradingAccountNo = `MRF${Date.now().toString().slice(-7)}`;
    }
    await client.save({ validateBeforeSave: false });

    await KYCLog.create({ client: client._id, action: status === 'verified' ? 'approved' : 'rejected', performedBy: req.user._id, previousStatus: prev, newStatus: status, notes });

    // Notify client
    const notifMsg = status === 'verified'
      ? `Your KYC has been verified! Demat: ${client.dematAccountNo}, Trading: ${client.tradingAccountNo}`
      : `KYC rejected: ${notes || 'Please resubmit documents.'}`;
    await Notification.create({ recipient: client._id, recipientModel: 'Client', type: 'kyc', title: `KYC ${status === 'verified' ? 'Approved' : 'Rejected'}`, message: notifMsg });

    res.json({ success: true, message: `KYC ${status} successfully.`, data: { kycStatus: client.kycStatus, dematAccountNo: client.dematAccountNo, tradingAccountNo: client.tradingAccountNo } });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// TRADE MANAGEMENT
// ══════════════════════════════════════════════════════════════
router.get('/trades', async (req, res, next) => {
  try {
    const { page=1, limit=20, status, segment, clientId, dateFrom, dateTo } = req.query;
    const filter = {};
    if (status)   filter.status = status;
    if (segment)  filter.segment = segment;
    if (clientId) filter.client = clientId;
    if (dateFrom || dateTo) {
      filter.createdAt = {};
      if (dateFrom) filter.createdAt.$gte = new Date(dateFrom);
      if (dateTo)   filter.createdAt.$lte = new Date(dateTo);
    }
    const result = await Trade.paginate(filter, {
      page:+page, limit:+limit, sort:{createdAt:-1},
      populate: { path:'client', select:'name clientId email' }
    });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// STAFF MANAGEMENT (User CRUD)
// ══════════════════════════════════════════════════════════════
router.get('/staff', authorize('superadmin','admin'), async (req, res, next) => {
  try {
    const staff = await User.find().select('-password -refreshToken').sort({ createdAt: -1 });
    res.json({ success: true, data: staff });
  } catch (err) { next(err); }
});

router.post('/staff', authorize('superadmin','admin'), async (req, res, next) => {
  try {
    const { name, email, password, role, phone } = req.body;
    if (await User.findOne({ email }))
      return res.status(400).json({ success: false, message: 'Email already exists.' });
    const user = await User.create({ name, email, password, role, phone });
    logger.info(`New staff created: ${user.email} [${user.role}] by ${req.user.email}`);
    res.status(201).json({ success: true, message: 'Staff member created.', data: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (err) { next(err); }
});

router.patch('/staff/:id', authorize('superadmin','admin'), async (req, res, next) => {
  try {
    const { name, phone, role, isActive, permissions } = req.body;
    const user = await User.findByIdAndUpdate(req.params.id, { name, phone, role, isActive, permissions }, { new: true }).select('-password');
    if (!user) return res.status(404).json({ success: false, message: 'Staff not found.' });
    res.json({ success: true, message: 'Staff updated.', data: user });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// ANALYTICS
// ══════════════════════════════════════════════════════════════
router.get('/analytics/revenue', async (req, res, next) => {
  try {
    const { period = '30d' } = req.query;
    const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
    const from = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const daily = await Trade.aggregate([
      { $match: { status:'executed', createdAt:{ $gte: from } } },
      { $group: { _id: { $dateToString: { format:'%Y-%m-%d', date:'$createdAt' } }, brokerage: { $sum:'$brokerage' }, volume: { $sum:'$amount' }, trades: { $sum:1 } } },
      { $sort: { _id:1 } }
    ]);
    res.json({ success:true, data:daily });
  } catch (err) { next(err); }
});

router.get('/analytics/clients', async (req, res, next) => {
  try {
    const [byPlan, byKYC, bySegment] = await Promise.all([
      Client.aggregate([{ $group: { _id:'$plan', count:{ $sum:1 } } }]),
      Client.aggregate([{ $group: { _id:'$kycStatus', count:{ $sum:1 } } }]),
      Trade.aggregate([{ $group: { _id:'$segment', count:{ $sum:1 }, volume:{ $sum:'$amount' } } }]),
    ]);
    res.json({ success:true, data:{ byPlan, byKYC, bySegment } });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// BROADCAST NOTIFICATION
// ══════════════════════════════════════════════════════════════
router.post('/notifications/broadcast', async (req, res, next) => {
  try {
    const { title, message, type='system', filter={}, channel=['push'] } = req.body;
    const clients = await Client.find({ isActive:true, ...filter }).select('_id');
    const notifs  = clients.map(c => ({ recipient:c._id, recipientModel:'Client', type, title, message, channel }));
    await Notification.insertMany(notifs);

    // Push via Socket.IO
    const io = req.app.get('io');
    io.emit('broadcast', { title, message, type });

    logger.info(`Broadcast sent to ${clients.length} clients by ${req.user.email}`);
    res.json({ success:true, message:`Notification sent to ${clients.length} clients.` });
  } catch (err) { next(err); }
});

// ══════════════════════════════════════════════════════════════
// AUDIT LOGS
// ══════════════════════════════════════════════════════════════
router.get('/audit-logs', authorize('superadmin','compliance'), async (req, res, next) => {
  try {
    const { page=1, limit=50, severity, actorId } = req.query;
    const filter = {};
    if (severity) filter.severity = severity;
    if (actorId)  filter.actor = actorId;
    const result = await AuditLog.paginate(filter, { page:+page, limit:+limit, sort:{ createdAt:-1 } });
    res.json({ success:true, data:result });
  } catch (err) { next(err); }
});

module.exports = router;
