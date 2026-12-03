const fp = require('fastify-plugin');
const { success, obj, authResult, identity, resolveResult, revokeResult } = require('../schema/response');

const str = description => ({ type: 'string', description });

module.exports = fp(async (fastify, options) => {
  const { services } = fastify[options.name];
  const prefix = options.prefix || '/api/v1/env-distribution';
  const auth = typeof options.createAuthenticate === 'function' ? options.createAuthenticate() : [];

  /** 子应用免登录换取 token：Universal Auth 风格 */
  fastify.post(
    `${prefix}/auth/token`,
    {
      schema: {
        tags: ['应用中心-机器身份'],
        summary: '机器身份换取 accessToken（参考 Infisical Universal Auth）',
        description: 'clientId/clientSecret 由宿主管理端签发，换取短期令牌后再调用 env/resolve',
        body: {
          type: 'object',
          required: ['clientId', 'clientSecret'],
          properties: { clientId: str('机器身份 clientId'), clientSecret: str('机器身份 clientSecret') }
        },
        response: success('令牌签发结果', obj('响应', { data: authResult }))
      }
    },
    async request => ({ data: await services.distribution.authenticate(request.body) })
  );

  /** 子应用拉取 env：Bearer accessToken */
  fastify.get(
    `${prefix}/env/resolve`,
    {
      schema: {
        tags: ['应用中心-环境变量分发'],
        summary: '按环境与 scope 拉取环境变量（参考 Infisical GET /api/v4/secrets）',
        description: '需 Authorization: Bearer <accessToken>；响应 Cache-Control: no-store；令牌 scope 不足时返回 403',
        query: {
          type: 'object',
          properties: {
            env: { type: 'string', description: '环境 slug，默认 dev' },
            viewSecretValue: { type: 'boolean', description: '是否返回明文，默认 true' },
            expandSecretReferences: { type: 'boolean', description: '是否展开 ${KEY} 引用，默认 true' }
          }
        },
        response: success('环境变量解析结果', obj('响应', { data: resolveResult }))
      }
    },
    async (request, reply) => {
      const authorization = request.headers.authorization || '';
      const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : null;
      const { env, viewSecretValue, expandSecretReferences } = request.query;
      const result = await services.distribution.resolveEnv({
        token,
        env: env || 'dev',
        viewSecretValue: viewSecretValue !== false,
        expandSecretReferences: expandSecretReferences !== false
      });
      reply.header('Cache-Control', 'no-store');
      return { data: result };
    }
  );

  /** 管理端：签发机器身份 */
  fastify.post(
    `${prefix}/identities`,
    {
      onRequest: auth,
      schema: {
        tags: ['应用中心-机器身份'],
        summary: '为子应用签发机器身份（clientSecret 仅本次返回）',
        description: '需管理权限；secret 仅以 SHA-256 哈希入库，请妥善保存本次返回的明文',
        body: {
          type: 'object',
          required: ['appName', 'scopes'],
          properties: {
            appName: str('应用 name'),
            scopes: { type: 'array', description: '可访问的资源权限，如 app:foo:env:dev:read', items: str('权限范围') },
            name: str('身份备注名'),
            ttl: { type: 'integer', description: '身份有效期（秒），不填表示不过期' }
          }
        },
        response: success('机器身份签发结果', obj('响应', { data: identity }))
      }
    },
    async request => {
      const actor = request.userInfo?.username || request.userInfo?.id || null;
      return {
        data: await services.distribution.createIdentity({ ...request.body, actor })
      };
    }
  );

  fastify.post(
    `${prefix}/identities/revoke`,
    {
      onRequest: auth,
      schema: {
        tags: ['应用中心-机器身份'],
        summary: '撤销机器身份',
        description: '撤销后该身份签发的令牌仍可能在有效期内使用，建议同时缩短 accessTokenTtl',
        body: {
          type: 'object',
          required: ['clientId'],
          properties: { clientId: str('机器身份 clientId') }
        },
        response: success('撤销结果', obj('响应', { data: revokeResult }))
      }
    },
    async request => {
      const actor = request.userInfo?.username || request.userInfo?.id || null;
      return { data: await services.distribution.revokeIdentity({ clientId: request.body.clientId, actor }) };
    }
  );
});
