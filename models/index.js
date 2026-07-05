const mongoose = require('mongoose');
const mongoosePaginate = require('mongoose-paginate-v2');
const bcrypt = require('bcryptjs');

// ─────────────────────────────────────────────────────────────
// USER MODEL  (Admin / RM / Analyst)
// ─────────────────────────────────────────────────────────────
const userSchema = new mongoose.Schema({
  name:       { type: String, required: true, trim: true },
  email:      { type: String, required: true, unique: true, lowercase: true },
  password:   { type: String, required: true, minlength: 8, select: false },
  role:       { type: String, enum: ['superadmin','admin','rm','analyst','compliance'], default: 'rm' },
  phone:      { type: String },
  avatar:     { type: String },
  isActive:   { type: Boolean, default: true },
  lastLogin:  { type: Date },
  loginCount: { type: Number, default: 0 },
  permissions: [{ type: String }],
  twoFactorEnabled: { type: Boolean, default: false },
  twoFactorSecret:  { type: String, select: false },
  refreshToken:     { type: String, select: false },
}, { timestamps: true });

userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});
userSchema.methods.comparePassword = async function(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};
userSchema.plugin(mongoosePaginate);
const User = mongoose.model('User', userSchema);

// ─────────────────────────────────────────────────────────────
// CLIENT MODEL  (Retail Investor / Trader)
// ─────────────────────────────────────────────────────────────
const clientSchema = new mongoose.Schema({
  clientId:   { type: String, unique: true }, // MRF-XXXXXX
  name:       { type: String, required: true },
  email:      { type: String, required: true, unique: true, lowercase: true },
  phone:      { type: String, required: true },
  password:   { type: String, required: true, minlength: 8, select: false },
  role:       { type: String, default: 'client' },

  // KYC Fields
  pan:        { type: String, uppercase: true },
  aadhaar:    { type: String, select: false },
  dob:        { type: Date },
  gender:     { type: String, enum: ['male','female','other'] },
  address: {
    line1:    String, line2: String, city: String,
    state:    String, pincode: String, country: { type: String, default: 'India' }
  },
  kycStatus:  { type: String, enum: ['pending','submitted','verified','rejected'], default: 'pending' },
  kycDocuments: [{
    type:     { type: String },
    url:      String,
    verified: { type: Boolean, default: false },
    uploadedAt: Date
  }],

  // Demat & Trading Account
  dematAccountNo: String,
  tradingAccountNo: String,
  cdslDpId: String,
  accountType: { type: String, enum: ['equity','equity_fno','commodity','currency','all'], default: 'equity' },

  // Financial
  bankAccounts: [{
    bankName: String, accountNo: String, ifsc: String,
    accountType: { type: String, enum: ['savings','current'] },
    isPrimary:   { type: Boolean, default: false },
    verified:    { type: Boolean, default: false }
  }],
  nominee: {
    name: String, relation: String, dob: Date, percentage: { type: Number, default: 100 }
  },

  // Plan & RM
  plan:       { type: String, enum: ['starter','active','pro'], default: 'starter' },
  rm:         { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

  // Settings & Status
  isActive:   { type: Boolean, default: true },
  isBlocked:  { type: Boolean, default: false },
  blockReason: String,
  tradingPin: { type: String, select: false },
  twoFactorEnabled: { type: Boolean, default: false },
  refreshToken: { type: String, select: false },
  lastLogin:  Date,
  loginCount: { type: Number, default: 0 },

  // Services
  mtfEnabled:  { type: Boolean, default: false },
  algoEnabled: { type: Boolean, default: false },
  slbEnabled:  { type: Boolean, default: false },

  // Notifications
  notifications: {
    email:    { type: Boolean, default: true },
    sms:      { type: Boolean, default: true },
    whatsapp: { type: Boolean, default: false },
    push:     { type: Boolean, default: true }
  },
}, { timestamps: true });

clientSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  // Auto-generate client ID
  if (!this.clientId) {
    const count = await mongoose.model('Client').countDocuments();
    this.clientId = `MRF-${String(count + 100001).slice(-6)}`;
  }
  next();
});
clientSchema.methods.comparePassword = async function(pass) {
  return bcrypt.compare(pass, this.password);
};
clientSchema.plugin(mongoosePaginate);
const Client = mongoose.model('Client', clientSchema);

// ─────────────────────────────────────────────────────────────
// TRADE MODEL
// ─────────────────────────────────────────────────────────────
const tradeSchema = new mongoose.Schema({
  tradeId:    { type: String, unique: true },
  client:     { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true },
  symbol:     { type: String, required: true, uppercase: true },
  exchange:   { type: String, enum: ['NSE','BSE','MCX','NCDEX','CDS'], default: 'NSE' },
  segment:    { type: String, enum: ['equity','fno','commodity','currency','slb'], default: 'equity' },
  orderType:  { type: String, enum: ['market','limit','sl','slm','amo'] },
  tradeType:  { type: String, enum: ['buy','sell'], required: true },
  productType:{ type: String, enum: ['delivery','intraday','margin','mtf'], default: 'delivery' },
  quantity:   { type: Number, required: true, min: 1 },
  price:      { type: Number },
  avgPrice:   { type: Number },
  amount:     { type: Number },
  brokerage:  { type: Number, default: 0 },
  stt:        { type: Number, default: 0 },
  otherCharges: { type: Number, default: 0 },
  netAmount:  { type: Number },
  status:     { type: String, enum: ['pending','open','executed','partial','rejected','cancelled'], default: 'pending' },
  orderId:    String,  // Exchange order ID
  rejectionReason: String,
  executedAt: Date,
  isMTF:      { type: Boolean, default: false },
  mtfInterest: { type: Number, default: 0 },
  isAlgo:     { type: Boolean, default: false },
  algoStrategy: String,
  notes:      String,
}, { timestamps: true });

tradeSchema.pre('save', async function(next) {
  if (!this.tradeId) {
    const count = await mongoose.model('Trade').countDocuments();
    this.tradeId = `TRD-${Date.now()}-${count+1}`;
  }
  next();
});
tradeSchema.plugin(mongoosePaginate);
const Trade = mongoose.model('Trade', tradeSchema);

// ─────────────────────────────────────────────────────────────
// IPO MODEL
// ─────────────────────────────────────────────────────────────
const ipoSchema = new mongoose.Schema({
  companyName:  { type: String, required: true },
  symbol:       String,
  sector:       String,
  issueType:    { type: String, enum: ['fresh','ofs','mixed'], default: 'mixed' },
  priceMin:     Number,
  priceMax:     Number,
  lotSize:      Number,
  issueSize:    Number,  // in crores
  openDate:     Date,
  closeDate:    Date,
  listingDate:  Date,
  listingPrice: Number,
  gmp:          Number,  // Grey Market Premium
  subscription: {
    retail:    { type: Number, default: 0 },
    qib:       { type: Number, default: 0 },
    nii:       { type: Number, default: 0 },
    total:     { type: Number, default: 0 }
  },
  status:       { type: String, enum: ['upcoming','open','allotment','listed','closed'], default: 'upcoming' },
  registrar:    String,
  leadManagers: [String],
  prospectusUrl: String,
  description:  String,
  isActive:     { type: Boolean, default: true },
}, { timestamps: true });
ipoSchema.plugin(mongoosePaginate);
const IPO = mongoose.model('IPO', ipoSchema);

// ─────────────────────────────────────────────────────────────
// IPO APPLICATION MODEL
// ─────────────────────────────────────────────────────────────
const ipoApplicationSchema = new mongoose.Schema({
  appId:    { type: String, unique: true },
  client:   { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true },
  ipo:      { type: mongoose.Schema.Types.ObjectId, ref: 'IPO', required: true },
  category: { type: String, enum: ['retail','hni','employee'], default: 'retail' },
  lots:     { type: Number, required: true, min: 1 },
  bidPrice: Number,
  amount:   Number,
  upiId:    String,
  status:   { type: String, enum: ['submitted','pending','allotted','not_allotted','refunded'], default: 'submitted' },
  allottedShares: { type: Number, default: 0 },
  refundAmount:   { type: Number, default: 0 },
}, { timestamps: true });
const IPOApplication = mongoose.model('IPOApplication', ipoApplicationSchema);

// ─────────────────────────────────────────────────────────────
// MUTUAL FUND INVESTMENT MODEL
// ─────────────────────────────────────────────────────────────
const mfInvestmentSchema = new mongoose.Schema({
  client:     { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true },
  fundCode:   { type: String, required: true },
  fundName:   String,
  amc:        String,
  type:       { type: String, enum: ['sip','lumpsum','swp','stp'] },
  amount:     Number,
  sipDay:     { type: Number, min:1, max:28 },   // For SIP
  sipStatus:  { type: String, enum: ['active','paused','completed','cancelled'] },
  units:      { type: Number, default: 0 },
  navAtPurchase: Number,
  currentNav:    Number,
  investedAmount: Number,
  currentValue:   Number,
  returns:        Number,
  transactions: [{
    date:   Date, type: { type: String }, amount: Number,
    nav:    Number, units: Number, status: String
  }],
  folioNumber: String,
  isActive:   { type: Boolean, default: true },
}, { timestamps: true });
mfInvestmentSchema.plugin(mongoosePaginate);
const MFInvestment = mongoose.model('MFInvestment', mfInvestmentSchema);

// ─────────────────────────────────────────────────────────────
// KYC AUDIT LOG MODEL
// ─────────────────────────────────────────────────────────────
const kycLogSchema = new mongoose.Schema({
  client:       { type: mongoose.Schema.Types.ObjectId, ref: 'Client' },
  action:       { type: String, enum: ['submitted','approved','rejected','updated','escalated'] },
  performedBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  previousStatus: String,
  newStatus:      String,
  notes:          String,
  documents:      [String],
}, { timestamps: true });
const KYCLog = mongoose.model('KYCLog', kycLogSchema);

// ─────────────────────────────────────────────────────────────
// SUPPORT TICKET MODEL
// ─────────────────────────────────────────────────────────────
const ticketSchema = new mongoose.Schema({
  ticketId:   { type: String, unique: true },
  client:     { type: mongoose.Schema.Types.ObjectId, ref: 'Client' },
  category:   { type: String, enum: ['account','trading','kyc','payment','technical','general'] },
  subject:    { type: String, required: true },
  description: { type: String, required: true },
  priority:   { type: String, enum: ['low','medium','high','critical'], default: 'medium' },
  status:     { type: String, enum: ['open','in_progress','waiting','resolved','closed'], default: 'open' },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  messages: [{
    sender: { type: mongoose.Schema.Types.ObjectId, refPath: 'messages.senderModel' },
    senderModel: { type: String, enum: ['User','Client'] },
    message: String,
    attachments: [String],
    createdAt: { type: Date, default: Date.now }
  }],
  resolvedAt: Date,
  rating:     { type: Number, min:1, max:5 },
  feedback:   String,
}, { timestamps: true });
ticketSchema.pre('save', async function(next) {
  if (!this.ticketId) {
    const count = await mongoose.model('Ticket').countDocuments();
    this.ticketId = `TKT-${String(count+1000+1)}`;
  }
  next();
});
ticketSchema.plugin(mongoosePaginate);
const Ticket = mongoose.model('Ticket', ticketSchema);

// ─────────────────────────────────────────────────────────────
// OTP MODEL
// ─────────────────────────────────────────────────────────────
const otpSchema = new mongoose.Schema({
  identifier: { type: String, required: true },  // email or phone
  type:       { type: String, enum: ['login','register','reset','trade_pin','kyc'] },
  otp:        { type: String, required: true },
  attempts:   { type: Number, default: 0 },
  verified:   { type: Boolean, default: false },
  expiresAt:  { type: Date, default: () => new Date(Date.now() + 10*60*1000) },
}, { timestamps: true });
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const OTP = mongoose.model('OTP', otpSchema);

// ─────────────────────────────────────────────────────────────
// ALGO STRATEGY MODEL
// ─────────────────────────────────────────────────────────────
const algoStrategySchema = new mongoose.Schema({
  client:      { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true },
  name:        { type: String, required: true },
  description: String,
  type:        { type: String, enum: ['momentum','mean_reversion','arbitrage','scalping','custom'] },
  segment:     { type: String, enum: ['equity','fno','commodity'] },
  symbols:     [String],
  parameters: {
    entry:     mongoose.Schema.Types.Mixed,
    exit:      mongoose.Schema.Types.Mixed,
    risk:      mongoose.Schema.Types.Mixed,
  },
  backtestResult: {
    winRate:   Number, sharpeRatio: Number, maxDrawdown: Number,
    totalTrades: Number, profitFactor: Number, netPnL: Number,
  },
  status:      { type: String, enum: ['draft','backtesting','paper_trade','live','paused','stopped'], default: 'draft' },
  capital:     Number,
  pnlToday:    { type: Number, default: 0 },
  pnlTotal:    { type: Number, default: 0 },
  tradesCount: { type: Number, default: 0 },
  isActive:    { type: Boolean, default: false },
}, { timestamps: true });
algoStrategySchema.plugin(mongoosePaginate);
const AlgoStrategy = mongoose.model('AlgoStrategy', algoStrategySchema);

// ─────────────────────────────────────────────────────────────
// NOTIFICATION MODEL
// ─────────────────────────────────────────────────────────────
const notificationSchema = new mongoose.Schema({
  recipient:     { type: mongoose.Schema.Types.ObjectId, required: true },
  recipientModel: { type: String, enum: ['User','Client'], default: 'Client' },
  type:          { type: String, enum: ['trade','kyc','ipo','price_alert','system','marketing','ticket'] },
  title:         { type: String, required: true },
  message:       { type: String, required: true },
  data:          mongoose.Schema.Types.Mixed,
  isRead:        { type: Boolean, default: false },
  readAt:        Date,
  channel:       [{ type: String, enum: ['push','email','sms','whatsapp'] }],
}, { timestamps: true });
notificationSchema.plugin(mongoosePaginate);
const Notification = mongoose.model('Notification', notificationSchema);

// ─────────────────────────────────────────────────────────────
// AUDIT LOG MODEL  (for compliance)
// ─────────────────────────────────────────────────────────────
const auditLogSchema = new mongoose.Schema({
  actor:       { type: mongoose.Schema.Types.ObjectId, required: true },
  actorModel:  { type: String, enum: ['User','Client'] },
  action:      { type: String, required: true },
  resource:    String,
  resourceId:  mongoose.Schema.Types.ObjectId,
  ip:          String,
  userAgent:   String,
  details:     mongoose.Schema.Types.Mixed,
  severity:    { type: String, enum: ['info','warning','critical'], default: 'info' },
}, { timestamps: true });
const AuditLog = mongoose.model('AuditLog', auditLogSchema);

module.exports = { User, Client, Trade, IPO, IPOApplication, MFInvestment, KYCLog, Ticket, OTP, AlgoStrategy, Notification, AuditLog };
