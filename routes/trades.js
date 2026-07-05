const express = require('express');
const bcrypt   = require('bcryptjs');
const { protect, clientOnly } = require('../middleware/auth');
const { Trade, Client, Notification } = require('../models');

const router = express.Router();
router.use(protect);

// Brokerage calculator
function calcBrokerage(type, segment, amount, qty, price) {
  let brokerage = 0;
  if (segment === 'equity' && type === 'buy' && price > 0) {
    brokerage = 0; // Delivery free — adjust per plan
  } else {
    brokerage = Math.min(amount * 0.0003, 20); // ₹20 cap intraday
  }
  const stt    = segment === 'equity' ? (type === 'sell' ? amount * 0.001 : 0) : 0;
  const stamp  = type === 'buy'  ? amount * 0.00015 : 0;
  const sebi   = amount * 0.000001;
  const gst    = brokerage * 0.18;
  const total  = brokerage + stt + stamp + sebi + gst;
  return { brokerage: +brokerage.toFixed(2), stt: +stt.toFixed(2), stamp: +stamp.toFixed(2), sebi: +sebi.toFixed(4), gst: +gst.toFixed(2), totalCharges: +total.toFixed(2) };
}

// ── GET /api/trades — client's own trades
router.get('/', async (req, res, next) => {
  try {
    const { page=1, limit=20, status, segment, symbol, dateFrom, dateTo } = req.query;
    const filter = { client: req.user._id };
    if (status)   filter.status  = status;
    if (segment)  filter.segment = segment;
    if (symbol)   filter.symbol  = symbol.toUpperCase();
    if (dateFrom || dateTo) {
      filter.createdAt = {};
      if (dateFrom) filter.createdAt.$gte = new Date(dateFrom);
      if (dateTo)   filter.createdAt.$lte = new Date(dateTo);
    }
    const result = await Trade.paginate(filter, { page:+page, limit:+limit, sort:{ createdAt:-1 } });
    res.json({ success:true, data:result });
  } catch (err) { next(err); }
});

// ── POST /api/trades — place order
router.post('/', clientOnly, async (req, res, next) => {
  try {
    const { symbol, exchange='NSE', segment='equity', orderType='market', tradeType, productType='delivery', quantity, price, tradingPin } = req.body;

    // Validate trading PIN
    if (tradingPin) {
      const client = await Client.findById(req.user._id).select('+tradingPin');
      if (client.tradingPin && !(await bcrypt.compare(String(tradingPin), client.tradingPin)))
        return res.status(403).json({ success: false, message: 'Invalid trading PIN.' });
    }

    const amount   = (price || 0) * quantity;
    const charges  = calcBrokerage(tradeType, segment, amount, quantity, price || 0);
    const netAmt   = tradeType === 'buy' ? amount + charges.totalCharges : amount - charges.totalCharges;

    const trade = await Trade.create({
      client:    req.user._id, symbol, exchange, segment, orderType,
      tradeType, productType, quantity, price,
      amount:    +amount.toFixed(2),
      ...charges,
      netAmount: +netAmt.toFixed(2),
      status:    orderType === 'market' ? 'executed' : 'open',
      executedAt: orderType === 'market' ? new Date() : undefined,
    });

    // Real-time push
    const io = req.app.get('io');
    io.to(`client_${req.user._id}`).emit('trade_update', { tradeId: trade.tradeId, status: trade.status, symbol });

    await Notification.create({
      recipient: req.user._id, recipientModel:'Client', type:'trade',
      title: `Order ${trade.status === 'executed' ? 'Executed' : 'Placed'}`,
      message: `${tradeType.toUpperCase()} ${quantity} ${symbol} @ ₹${price || 'MKT'} — ${trade.status}`
    });

    res.status(201).json({ success:true, message:'Order placed successfully.', data:trade });
  } catch (err) { next(err); }
});

// ── DELETE /api/trades/:id — cancel order
router.delete('/:id', clientOnly, async (req, res, next) => {
  try {
    const trade = await Trade.findOne({ _id: req.params.id, client: req.user._id });
    if (!trade) return res.status(404).json({ success: false, message: 'Order not found.' });
    if (!['pending','open'].includes(trade.status))
      return res.status(400).json({ success: false, message: `Cannot cancel ${trade.status} order.` });
    trade.status = 'cancelled';
    await trade.save();
    res.json({ success:true, message:'Order cancelled.', data: trade });
  } catch (err) { next(err); }
});

// ── GET /api/trades/portfolio — holdings
router.get('/portfolio/holdings', clientOnly, async (req, res, next) => {
  try {
    const holdings = await Trade.aggregate([
      { $match: { client: req.user._id, status:'executed', segment:'equity', productType:'delivery' } },
      { $group: {
          _id: '$symbol',
          totalBuy:  { $sum: { $cond: [{ $eq:['$tradeType','buy'] }, '$quantity', 0] } },
          totalSell: { $sum: { $cond: [{ $eq:['$tradeType','sell'] }, '$quantity', 0] } },
          avgBuyPrice: { $avg: { $cond: [{ $eq:['$tradeType','buy'] }, '$price', null] } },
          totalInvested: { $sum: { $cond: [{ $eq:['$tradeType','buy'] }, '$amount', 0] } },
      }},
      { $project: { symbol:'$_id', netQty:{ $subtract:['$totalBuy','$totalSell'] }, avgBuyPrice:1, totalInvested:1 } },
      { $match: { netQty:{ $gt:0 } } }
    ]);
    res.json({ success:true, data: holdings });
  } catch (err) { next(err); }
});

// ── GET /api/trades/pnl — P&L summary
router.get('/pnl/summary', clientOnly, async (req, res, next) => {
  try {
    const result = await Trade.aggregate([
      { $match: { client: req.user._id, status:'executed' } },
      { $group: {
        _id: null,
        totalBrokeragePaid: { $sum:'$brokerage' },
        totalSTTPaid:       { $sum:'$stt' },
        totalChargesPaid:   { $sum:'$totalCharges' },
        totalTrades:        { $sum:1 },
      }}
    ]);
    res.json({ success:true, data: result[0] || {} });
  } catch (err) { next(err); }
});

module.exports = router;
