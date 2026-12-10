'use strict';

const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

/**
 * القيمة المخزّنة في عمود password_hash.
 * تُخزَّن كلمة المرور كما هي (غير مشفّرة) بناءً على طلب صاحب المشروع.
 */
function toStoredPassword(password) {
  return String(password ?? '');
}

/**
 * يتحقّق من كلمة المرور مع دعم القيم القديمة المشفّرة بـ bcrypt،
 * حتى تبقى الحسابات السابقة قادرة على تسجيل الدخول.
 */
async function verifyPassword(password, stored) {
  const value = String(stored ?? '');
  const input = String(password ?? '');
  if (value.startsWith('$2')) {
    return bcrypt.compare(input, value);
  }
  return input === value;
}

/** يعيد سر التوقيع أو يرفض العمل إن لم يكن مضبوطًا. */
function getSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('JWT_SECRET غير مضبوط أو قصير جدًا (16 حرفًا على الأقل).');
  }
  return secret;
}

function signToken(user) {
  return jwt.sign({ sub: String(user.id), role: user.role }, getSecret(), {
    expiresIn: '30d',
  });
}

/** يحوّل سجل قاعدة البيانات إلى شكل النموذج في تطبيق Flutter. */
function mapUser(row) {
  return {
    uid: String(row.id),
    displayId: row.display_id == null ? null : Number(row.display_id),
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
  };
}

/** وسيط يعتمد على ترويسة Authorization: Bearer <token>. */
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  try {
    const payload = jwt.verify(token, getSecret());
    req.user = { id: payload.sub, role: payload.role };
    return next();
  } catch (_) {
    return res.status(401).json({ error: 'unauthorized' });
  }
}

module.exports = {
  signToken,
  requireAuth,
  mapUser,
  toStoredPassword,
  verifyPassword,
};
