### 项目概述

`@kne/fastify-app-env-distribution` 是应用中心的机器身份与环境变量分发插件。参考 Infisical Universal Auth 设计：管理端为子应用签发 `clientId/clientSecret`，子应用换取短期 `accessToken` 后按环境与 scope 拉取密钥。密钥源由 `@kne/fastify-app-secrets` 提供，可以是自建平台存储，也可以是 Infisical。

### 核心特性

- **机器身份**：`clientId/clientSecret` 换取短期令牌；secret 只以 SHA-256 哈希入库，签发时仅返回一次明文。
- **scope 隔离**：形如 `app:foo:env:dev:read`，也支持 `app:foo:env:*`；越权返回 403。
- **参考 Infisical**：认证端点与拉取响应结构对齐 `GET /api/v4/secrets`，包含 `secrets[]` / `secretValueHidden`。
- **安全响应**：拉取接口返回 `Cache-Control: no-store`；令牌校验用 `timingSafeEqual`。
- **与后端无关**：只调用 `secrets.resolveForApp`，切换 platform / infisical 后端无需改动。

### 基本用法

```javascript
await fastify.register(require('@kne/fastify-sequelize'), sequelizeConfig);
await fastify.register(require('@kne/fastify-app-secrets'), {
  backend: 'infisical',
  infisical: { clientId, clientSecret, projectId }
});
await fastify.register(require('@kne/fastify-app-env-distribution'), {
  tokenSecret: process.env.APP_ENV_DISTRIBUTION_TOKEN_SECRET
});

// 管理端签发身份（clientSecret 仅返回一次）
const { clientId, clientSecret } =
  await fastify.appEnvDistribution.services.distribution.createIdentity({
    appName: 'demo',
    scopes: ['app:demo:env:prod:read']
  });

// 子应用拉取
const { accessToken } = await fetch('/api/v1/env-distribution/auth/token', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ clientId, clientSecret })
}).then(res => res.json()).then(json => json.data);

const res = await fetch('/api/v1/env-distribution/env/resolve?env=prod', {
  headers: { authorization: `Bearer ${accessToken}` }
});
const { env } = (await res.json()).data;
```

### 使用场景

1. 宿主平台给子应用启动时注入配置，以及运行时按 env 拉取。
2. 多个子应用共享平台，但各自只能读取自己 app + env 的密钥。
3. 密钥变更时配合 `@kne/fastify-app-env-notify` 的 SSE 事件刷新配置，免重启。
