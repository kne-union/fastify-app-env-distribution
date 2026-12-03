# fastify-app-env-distribution

### 描述

应用中心环境变量分发插件：机器身份、env/resolve 接口

### 安装

```shell
npm i --save @kne/fastify-app-env-distribution
```

### 概述

#### 项目概述

`@kne/fastify-app-env-distribution` 是应用中心的机器身份与环境变量分发插件。参考 Infisical Universal Auth 设计：管理端为子应用签发 `clientId/clientSecret`，子应用换取短期 `accessToken` 后按环境与 scope 拉取密钥。密钥源由 `@kne/fastify-app-secrets` 提供，可以是自建平台存储，也可以是 Infisical。

#### 核心特性

- **机器身份**：`clientId/clientSecret` 换取短期令牌；secret 只以 SHA-256 哈希入库，签发时仅返回一次明文。
- **scope 隔离**：形如 `app:foo:env:dev:read`，也支持 `app:foo:env:*`；越权返回 403。
- **参考 Infisical**：认证端点与拉取响应结构对齐 `GET /api/v4/secrets`，包含 `secrets[]` / `secretValueHidden`。
- **安全响应**：拉取接口返回 `Cache-Control: no-store`；令牌校验用 `timingSafeEqual`。
- **与后端无关**：只调用 `secrets.resolveForApp`，切换 platform / infisical 后端无需改动。

#### 基本用法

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

#### 使用场景

1. 宿主平台给子应用启动时注入配置，以及运行时按 env 拉取。
2. 多个子应用共享平台，但各自只能读取自己 app + env 的密钥。
3. 密钥变更时配合 `@kne/fastify-app-env-notify` 的 SSE 事件刷新配置，免重启。


### 示例

### API

#### 配置项

| 属性名 | 类型 | 必填 | 默认值 | 说明 |
|--------|------|------|--------|------|
| `name` | string | 否 | `'appEnvDistribution'` | 命名空间，挂载为 `fastify[name]` |
| `prefix` | string | 否 | `'/api/v1/env-distribution'` | 路由前缀 |
| `dbTableNamePrefix` | string | 否 | `'t_app_env_dist_'` | 机器身份表名前缀 |
| `tokenSecret` | string | 是 | `null` | HMAC 签名密钥；也可用 `APP_ENV_DISTRIBUTION_TOKEN_SECRET` |
| `accessTokenTtl` | number | 否 | `3600` | accessToken 有效期（秒） |
| `secretsNamespace` | string | 否 | `'appSecrets'` | 密钥插件挂载的 namespace |
| `createAuthenticate` | function | 否 | `() => []` | 管理端路由的 `onRequest` 钩子数组 |

#### 插件接口

`fastify.appEnvDistribution.services.distribution`：

| 方法 | 说明 |
|------|------|
| `createIdentity({ appName, scopes, name, ttl, actor })` | 签发机器身份，`clientSecret` 仅返回一次 |
| `revokeIdentity({ clientId, actor })` | 撤销身份（写 `revokedAt`） |
| `authenticate({ clientId, clientSecret })` | 换取 `{ accessToken, tokenType, expiresIn }` |
| `verifyToken(token)` | 校验 accessToken，返回 payload 或 `null` |
| `resolveEnv({ token, env, viewSecretValue, expandSecretReferences })` | 校验 scope 后拉取 env，返回 `{ appName, environment, secrets, env }` |

#### HTTP 接口

| 方法 | 路径 | 认证 | 说明 |
|------|------|------|------|
| `POST` | `{prefix}/auth/token` | 免登录 | `clientId` + `clientSecret` 换短期令牌 |
| `GET` | `{prefix}/env/resolve` | Bearer token | 按 env + scope 拉取环境变量，响应 `Cache-Control: no-store` |
| `POST` | `{prefix}/identities` | 管理端 | 为子应用签发机器身份 |
| `POST` | `{prefix}/identities/revoke` | 管理端 | 撤销机器身份 |

##### 请求与响应要点

| 接口 | 请求 | 成功响应 |
|------|------|----------|
| `POST /auth/token` | body：`clientId`, `clientSecret` | `data: { accessToken, tokenType, expiresIn }` |
| `GET /env/resolve` | query：`env`（默认 dev）、`viewSecretValue`、`expandSecretReferences`；header：`Authorization: Bearer <token>` | `data: { appName, environment, secrets: [{ secretKey, secretValue, secretValueHidden }], env: { key: value } }` |
| `POST /identities` | body：`appName`, `scopes`, `name?`, `ttl?` | `data: { clientId, clientSecret, scopes, expiresAt }` |
| `POST /identities/revoke` | body：`clientId` | `data: { success }` |

错误码：401 身份无效 / secret 错误 / token 过期；403 scope 不足；500 未安装密钥插件。

#### 数据模型

| 表 | 关键字段 |
|----|----------|
| `appServiceToken` | `clientId`, `appName`, `secretHash`, `scopes`, `name`, `expiresAt`, `revokedAt`, `lastUsedAt` |

`clientSecret` 明文不入库；撤销身份后其已签发令牌仍可能在有效期内使用，建议配合较短的 `accessTokenTtl`。
