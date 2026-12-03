const { expect } = require('chai');
const { hashToken, secureEqual, generateClientId, generateClientSecret, createAccessToken, verifyAccessToken } = require('../libs/utils/token');

describe('env-distribution token', () => {
  it('clientId 有 st_ 前缀，clientSecret 为 64 位 hex', () => {
    expect(generateClientId()).to.match(/^st_[0-9a-f]{24}$/);
    expect(generateClientSecret()).to.match(/^[0-9a-f]{64}$/);
  });

  it('hashToken 稳定且 timingSafeEqual 正确', () => {
    const secret = generateClientSecret();
    expect(hashToken(secret)).to.equal(hashToken(secret));
    expect(secureEqual(hashToken(secret), hashToken(secret))).to.equal(true);
    expect(secureEqual(hashToken(secret), hashToken('other'))).to.equal(false);
  });

  it('accessToken 签发与校验，签名错误/过期返回 null', () => {
    const secret = 'test-secret';
    const { token } = createAccessToken({ clientId: 'st_1', appName: 'demo', scopes: ['app:demo:env:dev:read'] }, { secret, ttl: 3600 });
    const payload = verifyAccessToken(token, secret);
    expect(payload.appName).to.equal('demo');
    expect(verifyAccessToken(token, 'wrong-secret')).to.equal(null);
    const expired = createAccessToken({ appName: 'demo' }, { secret, ttl: -1 }).token;
    expect(verifyAccessToken(expired, secret)).to.equal(null);
  });
});
