const crypto = require('node:crypto');

const TOKEN_PREFIX = 'st_';
const DEFAULT_TOKEN_TTL = 3600;

const hashToken = token => crypto.createHash('sha256').update(String(token)).digest('hex');

const secureEqual = (a, b) => {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (left.length !== right.length) {
    return false;
  }
  return crypto.timingSafeEqual(left, right);
};

const generateClientId = () => `${TOKEN_PREFIX}${crypto.randomBytes(12).toString('hex')}`;
const generateClientSecret = () => crypto.randomBytes(32).toString('hex');

const createAccessToken = (payload, { secret, ttl = DEFAULT_TOKEN_TTL } = {}) => {
  const expiresAt = Math.floor(Date.now() / 1000) + ttl;
  const body = Buffer.from(JSON.stringify({ ...payload, exp: expiresAt })).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return { token: `${body}.${signature}`, expiresAt };
};

const verifyAccessToken = (token, secret) => {
  if (typeof token !== 'string' || !token.includes('.')) {
    return null;
  }
  const [body, signature] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (!secureEqual(signature, expected)) {
    return null;
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch (err) {
    return null;
  }
  if (payload.exp && payload.exp * 1000 <= Date.now()) {
    return null;
  }
  return payload;
};

module.exports = {
  TOKEN_PREFIX,
  DEFAULT_TOKEN_TTL,
  hashToken,
  secureEqual,
  generateClientId,
  generateClientSecret,
  createAccessToken,
  verifyAccessToken
};
