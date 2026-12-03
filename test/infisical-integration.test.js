const { expect } = require('chai');
const Fastify = require('fastify');
const path = require('node:path');
const os = require('node:os');
const fs = require('fs-extra');

/**
 * 整套链路在 infisical 后端下的集成测试：
 * 子应用机器身份 -> accessToken -> 按 env 拉取 Infisical 中的密钥
 * 本地数据库只存机器身份与审计，不存任何密钥明文/密文。
 */
describe('env-distribution with infisical backend', function () {
  this.timeout(30000);
  let upstream;
  let fastify;
  let dir;
  const secrets = new Map([
    ['DATABASE_URL', 'postgres://remote/db'],
    ['API_TOKEN', 'remote-token']
  ]);

  beforeEach(async () => {
    upstream = Fastify({ logger: false });
    upstream.post('/api/v1/auth/universal-auth/login', async request => {
      if (request.body.clientId !== 'machine-id' || request.body.clientSecret !== 'machine-secret') {
        return upstream.code(401).send({ message: 'bad credentials' });
      }
      return { accessToken: 'remote-token', expiresIn: 7200, tokenType: 'Bearer' };
    });
    upstream.get('/api/v4/secrets', async request => {
      if (request.headers.authorization !== 'Bearer remote-token') {
        return upstream.code(401).send({ message: 'unauthorized' });
      }
      const view = request.query.viewSecretValue === 'true';
      return {
        secrets: [...secrets.entries()].map(([secretKey, secretValue]) => ({
          secretKey,
          secretValue: view ? secretValue : undefined,
          secretValueHidden: !view,
          version: 1,
          environment: request.query.environment
        })),
        imports: []
      };
    });
    await upstream.listen({ port: 0, host: '127.0.0.1' });

    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dist-infisical-'));
    fastify = Fastify({ logger: false });
    await fastify.register(require('@kne/fastify-sequelize'), {
      db: { dialect: 'sqlite', storage: path.join(dir, 'test.sqlite'), logging: false }
    });
    await fastify.register(require('@kne/fastify-app-env-audit'));
    await fastify.register(require('@kne/fastify-app-secrets'), {
      backend: 'infisical',
      enableController: false,
      infisical: {
        siteUrl: `http://127.0.0.1:${upstream.server.address().port}`,
        clientId: 'machine-id',
        clientSecret: 'machine-secret',
        projectId: 'proj-1'
      }
    });
    await fastify.register(require('..'), {
      tokenSecret: 'integration-test-token-secret',
      secretsNamespace: 'appSecrets'
    });
    await fastify.sequelize.sync();
    await fastify.ready();
  });

  afterEach(async () => {
    await fastify.close();
    await upstream.close();
    await fs.remove(dir);
  });

  it('签发身份 -> 换 token -> 按 env 拉到 Infisical 密钥，本地不落密钥表', async () => {
    expect(fastify.appSecrets.services.secrets.backend).to.equal('infisical');
    expect(fastify.appSecrets.models).to.deep.equal({});

    const identity = await fastify.appEnvDistribution.services.distribution.createIdentity({
      appName: 'demo',
      scopes: ['app:demo:env:prod:read']
    });
    const auth = await fastify.appEnvDistribution.services.distribution.authenticate(identity);
    expect(auth.tokenType).to.equal('Bearer');

    const resolved = await fastify.appEnvDistribution.services.distribution.resolveEnv({
      token: auth.accessToken,
      env: 'prod'
    });
    expect(resolved.env).to.deep.equal({
      DATABASE_URL: 'postgres://remote/db',
      API_TOKEN: 'remote-token'
    });
    expect(resolved.secrets[0].secretValueHidden).to.equal(false);

    const models = Object.keys((fastify.sequelize?.sequelize?.models) || {});
    expect(models.some(name => /secret/i.test(name))).to.equal(false);

    const logs = await fastify.appEnvAudit.services.audit.query({ appName: 'demo' });
    expect(logs.pageData.length).to.be.at.least(2);
    expect(logs.pageData.map(item => item.action)).to.include('identity:create');
    expect(logs.pageData.map(item => item.action)).to.include('env:resolve');
  });

  it('scope 不匹配时拒绝读取', async () => {
    const identity = await fastify.appEnvDistribution.services.distribution.createIdentity({
      appName: 'demo',
      scopes: ['app:demo:env:dev:read']
    });
    const auth = await fastify.appEnvDistribution.services.distribution.authenticate(identity);
    let error = null;
    try {
      await fastify.appEnvDistribution.services.distribution.resolveEnv({ token: auth.accessToken, env: 'prod' });
    } catch (err) {
      error = err;
    }
    expect(error).to.be.instanceOf(Error);
    expect(error.statusCode).to.equal(403);
  });
});
