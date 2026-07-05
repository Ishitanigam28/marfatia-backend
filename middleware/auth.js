const jwt    = require('jsonwebtoken');
const { User, Client, AuditLog } = require('../models');
const logger = require('../config/logger');

// ─── Verify JWT token ─────────────────────────────────────────
exports.protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer '))
      return res.status(401).json({ success: false, message: 'No token provided. Please log in.' });

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Try User (admin) first, then Client
    let actor = await User.findById(decoded.id).select('-password -refreshToken');
    let actorType = 'user';
    if (!actor) {
      actor = await Client.findById(decoded.id).select('-password -refreshToken -tradingPin');
      actorType = 'client';
    }

    if (!actor) return res.status(401).json({ success: false, message: 'Token invalid. User not found.' });
    if (actor.isBlocked) return res.status(403).json({ success: false, message: 'Your account is blocked. Contact support.' });
    if (!actor.isActive) return res.status(403).json({ success: false, message: 'Account is inactive.' });

    req.user     = actor;
    req.userType = actorType;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError')
      return res.status(401).json({ success: false, message: 'Session expired. Please log in again.' });
    if (err.name === 'JsonWebTokenError')
      return res.status(401).json({ success: false, message: 'Invalid token.' });
    logger.error('Auth middleware error:', err);
    res.status(500).json({ success: false, message: 'Authentication error.' });
  }
};

// ─── Role-based access ────────────────────────────────────────
exports.authorize = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role))
    return res.status(403).json({
      success: false,
      message: `Role "${req.user.role}" is not authorized to access this resource.`
    });
  next();
};

// ─── Admin only ───────────────────────────────────────────────
exports.adminOnly = (req, res, next) => {
  if (req.userType !== 'user')
    return res.status(403).json({ success: false, message: 'Admin access required.' });
  if (!['superadmin','admin','compliance'].includes(req.user.role))
    return res.status(403).json({ success: false, message: 'Insufficient privileges.' });
  next();
};

// ─── Client only ─────────────────────────────────────────────
exports.clientOnly = (req, res, next) => {
  if (req.userType !== 'client')
    return res.status(403).json({ success: false, message: 'Client access only.' });
  next();
};

// ─── Audit logger ────────────────────────────────────────────
exports.auditLog = (action, resource) => async (req, res, next) => {
  res.on('finish', async () => {
    try {
      if (req.user) {
        await AuditLog.create({
          actor:      req.user._id,
          actorModel: req.userType === 'user' ? 'User' : 'Client',
          action,
          resource,
          resourceId: req.params.id,
          ip:         req.ip,
          userAgent:  req.get('User-Agent'),
          details:    { method: req.method, url: req.url, statusCode: res.statusCode },
          severity:   res.statusCode >= 400 ? 'warning' : 'info',
        });
      }
    } catch (err) {
      logger.error('Audit log error:', err);
    }
  });
  next();
};
