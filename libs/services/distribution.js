const fp = require('fastify-plugin');
const tokenUtil = require('../utils/token');

module.exports = fp(async (fastify, options) => {
  const { models } = fastify[options.name];
  const tokenSecret = options.tokenSecret || process.env.APP_ENV_DISTRIBUTION_TOKEN_SECRET;
  if (!tokenSecret) {
    throw new Error('[fastify-app-env-distribution] 缺少 tokenSecret：请设置 options.tokenSecret 或环境变量 APP_ENV_DISTRIBUTION_TOKEN_SECRET');
  }

  const emitAudit = async entry => {
    const audit = fastify.appEnvAudit && fastify.appEnvAudit.services && fastify.appEnvAudit.services.audit;
    if (audit && typeof audit.record === 'function') {
      await audit.record(entry);
    }
  };

  /** 签发机器身份：clientId + clientSecret（仅返回一次明文） */
  const createIdentity = async ({ appName, scopes = [], name = null, ttl = null, actor = null } = {}) => {
    if (!appName || !Array.isArray(scopes) || !scopes.length) {
      const err = new Error('appName 与 scopes 必填');
      err.statusCode = 400;
      throw err;
    }
    const clientId = tokenUtil.generateClientId();
    const clientSecret = tokenUtil.generateClientSecret();
    const expiresAt = ttl ? new Date(Date.now() + ttl * 1000) : null;
    await models.appServiceToken.create({
      clientId,
      appName,
      secretHash: tokenUtil.hashToken(clientSecret),
      scopes,
      name,
      expiresAt
    });
    await emitAudit({ action: 'identity:create', appName, actor, details: { clientId, scopes } });
    return { clientId, clientSecret, scopes, expiresAt };
  };

  const revokeIdentity = async ({ clientId, actor = null } = {}) => {
    const row = await models.appServiceToken.findOne({ where: { clientId } });
    if (!row) {
      const err = new Error('机器身份不存在');
      err.statusCode = 404;
      throw err;
    }
    await row.update({ revokedAt: new Date() });
    await emitAudit({ action: 'identity:revoke', appName: row.appName, actor, details: { clientId } });
    return { success: true };
  };

  /** Universal Auth：clientId + clientSecret 换短期 accessToken */
  const authenticate = async ({ clientId, clientSecret } = {}) => {
    const row = await models.appServiceToken.findOne({ where: { clientId } });
    if (!row || row.revokedAt || (row.expiresAt && row.expiresAt.getTime() <= Date.now())) {
      const err = new Error('机器身份无效或已过期');
      err.statusCode = 401;
      throw err;
    }
    if (!tokenUtil.secureEqual(tokenUtil.hashToken(clientSecret), row.secretHash)) {
      const err = new Error('clientSecret 错误');
      err.statusCode = 401;
      throw err;
    }
    await row.update({ lastUsedAt: new Date() });
    const result = tokenUtil.createAccessToken(
      { clientId, appName: row.appName, scopes: row.scopes },
      { secret: tokenSecret, ttl: options.accessTokenTtl || tokenUtil.DEFAULT_TOKEN_TTL }
    );
    await emitAudit({ action: 'identity:auth', appName: row.appName, details: { clientId } });
    return { accessToken: result.token, tokenType: 'Bearer', expiresIn: options.accessTokenTtl || tokenUtil.DEFAULT_TOKEN_TTL };
  };

  const verifyToken = token => tokenUtil.verifyAccessToken(token, tokenSecret);

  /** 参考 Infisical GET /api/v4/secrets：按 token scope 解析 env，返回 secrets 数组 */
  const resolveEnv = async ({ token, env = 'dev', viewSecretValue = true, expandSecretReferences = true } = {}) => {
    const payload = verifyToken(token);
    if (!payload) {
      const err = new Error('accessToken 无效或已过期');
      err.statusCode = 401;
      throw err;
    }
    const requiredScope = `app:${payload.appName}:env:${env}:read`;
    if (!payload.scopes.includes(requiredScope) && !payload.scopes.includes(`app:${payload.appName}:env:*`)) {
      const err = new Error(`无权读取 ${payload.appName}/${env} 的环境变量`);
      err.statusCode = 403;
      throw err;
    }
    const secretsService = fastify[options.secretsNamespace || 'appSecrets']?.services?.secrets;
    if (!secretsService) {
      const err = new Error('缺少 fastify-app-secrets 插件，无法解析密钥');
      err.statusCode = 500;
      throw err;
    }
    const resolved = await secretsService.resolveForApp({ appName: payload.appName, env, expandReferences: expandSecretReferences });
    const result = Object.fromEntries(
      Object.entries(resolved).map(([key, value]) => [key, viewSecretValue ? value : '********'])
    );
    await emitAudit({ action: 'env:resolve', appName: payload.appName, details: { env, count: Object.keys(result).length, clientId: payload.clientId } });
    return {
      appName: payload.appName,
      environment: env,
      secrets: Object.entries(result).map(([key, value]) => ({
        secretKey: key,
        secretValue: value,
        secretValueHidden: !viewSecretValue
      })),
      env: result
    };
  };

  Object.assign(fastify[options.name].services, {
    distribution: {
      createIdentity,
      revokeIdentity,
      authenticate,
      verifyToken,
      resolveEnv
    }
  });
});
