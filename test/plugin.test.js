const { expect } = require('chai');
const path = require('node:path');
const os = require('node:os');
const fs = require('fs-extra');
const Fastify = require('fastify');
const crypto = require('node:crypto');

describe('fastify-app-env-distribution plugin', function () {
  this.timeout(30000);
  let fastify;
  let dir;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'env-dist-'));
    fastify = Fastify({ logger: false });
    await fastify.register(require('@kne/fastify-sequelize'), {
      db: { dialect: 'sqlite', storage: path.join(dir, 'test.sqlite'), logging: false }
    });
    await fastify.register(require('@kne/fastify-app-secrets'), {
      cmk: crypto.randomBytes(32).toString('hex'),
      enableController: false
    });
    await fastify.register(require('..'), { tokenSecret: 'integration-test-secret' });
    await fastify.sequelize.sync();
    await fastify.ready();
    await fastify.appSecrets.services.secrets.setSecrets({
      appName: 'child-app',
      env: 'dev',
      secrets: [{ secretKey: 'DB_PASSWORD', secretValue: 's3cret' }]
    });
  });

  afterEach(async () => {
    await fastify.close();
    await fs.remove(dir);
  });

  const asData = res => res.json().data;

  it('完整链路：签发身份 → 换 token → 按 env 拉取密钥', async () => {
    const identity = asData(await fastify.inject({
      method: 'POST',
      url: '/api/v1/env-distribution/identities',
      payload: { appName: 'child-app', scopes: ['app:child-app:env:dev:read'], name: 'ci' }
    }));
    expect(identity.clientSecret).to.be.a('string');
    const auth = asData(await fastify.inject({
      method: 'POST',
      url: '/api/v1/env-distribution/auth/token',
      payload: { clientId: identity.clientId, clientSecret: identity.clientSecret }
    }));
    expect(auth.accessToken).to.be.a('string');
    const resolved = asData(await fastify.inject({
      method: 'GET',
      url: '/api/v1/env-distribution/env/resolve?env=dev',
      headers: { Authorization: `Bearer ${auth.accessToken}` }
    }));
    expect(resolved.env.DB_PASSWORD).to.equal('s3cret');
    expect(resolved.secrets[0].secretKey).to.equal('DB_PASSWORD');
  });

  it('scope 不匹配时拉取被拒绝（403）', async () => {
    const identity = asData(await fastify.inject({
      method: 'POST',
      url: '/api/v1/env-distribution/identities',
      payload: { appName: 'child-app', scopes: ['app:child-app:env:prod:read'] }
    }));
    const auth = asData(await fastify.inject({
      method: 'POST',
      url: '/api/v1/env-distribution/auth/token',
      payload: { clientId: identity.clientId, clientSecret: identity.clientSecret }
    }));
    const res = await fastify.inject({
      method: 'GET',
      url: '/api/v1/env-distribution/env/resolve?env=dev',
      headers: { Authorization: `Bearer ${auth.accessToken}` }
    });
    expect(res.statusCode).to.equal(403);
  });

  it('错误 clientSecret 换 token 返回 401', async () => {
    const identity = asData(await fastify.inject({
      method: 'POST',
      url: '/api/v1/env-distribution/identities',
      payload: { appName: 'child-app', scopes: ['app:child-app:env:dev:read'] }
    }));
    const res = await fastify.inject({
      method: 'POST',
      url: '/api/v1/env-distribution/auth/token',
      payload: { clientId: identity.clientId, clientSecret: 'wrong' }
    });
    expect(res.statusCode).to.equal(401);
  });

  it('撤销身份后再换 token 返回 401', async () => {
    const identity = asData(await fastify.inject({
      method: 'POST',
      url: '/api/v1/env-distribution/identities',
      payload: { appName: 'child-app', scopes: ['app:child-app:env:dev:read'] }
    }));
    await fastify.inject({ method: 'POST', url: '/api/v1/env-distribution/identities/revoke', payload: { clientId: identity.clientId } });
    const res = await fastify.inject({
      method: 'POST',
      url: '/api/v1/env-distribution/auth/token',
      payload: { clientId: identity.clientId, clientSecret: identity.clientSecret }
    });
    expect(res.statusCode).to.equal(401);
  });
});
