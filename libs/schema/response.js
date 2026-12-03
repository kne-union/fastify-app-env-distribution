/** 响应 schema 仅用于 OpenAPI 文档：字段可空、对象允许额外字段，避免序列化改变实际输出 */

const str = description => ({ type: 'string', nullable: true, description });
const num = description => ({ type: 'number', nullable: true, description });
const bool = description => ({ type: 'boolean', nullable: true, description });
const any = description => ({ description });
const obj = (description, properties) => ({
  type: 'object',
  nullable: true,
  additionalProperties: true,
  description,
  properties: properties || {}
});
const success = (description, schema) => ({
  200: Object.assign({}, schema || { type: 'object', additionalProperties: true }, { description })
});
const empty = description => success(description || '操作成功，返回空对象');

const authResult = obj('认证结果', {
  accessToken: str('短期 accessToken，供子应用调用拉取接口'),
  tokenType: str('令牌类型，固定 Bearer'),
  expiresIn: num('有效期（秒）')
});

const identity = obj('机器身份', {
  clientId: str('机器身份 ID'),
  clientSecret: str('机器身份密钥，仅签发时返回一次'),
  scopes: { type: 'array', description: '可访问的资源权限，如 app:foo:env:dev:read', items: str('权限范围') },
  name: str('身份备注名'),
  expiresAt: any('身份过期时间，为空表示不过期')
});

const resolvedSecret = obj('解析后的密钥', {
  secretKey: str('密钥名'),
  secretValue: str('密钥值，viewSecretValue=false 时为掩码'),
  secretValueHidden: bool('是否隐藏了密钥值')
});

const resolveResult = obj('环境变量解析结果', {
  appName: str('应用名称'),
  environment: str('环境 slug'),
  secrets: { type: 'array', description: '密钥条目列表', items: resolvedSecret },
  env: obj('按 key/value 组装的环境变量映射')
});

const revokeResult = obj('撤销结果', { success: bool('是否撤销成功') });

module.exports = { str, num, bool, any, obj, success, empty, authResult, identity, resolveResult, revokeResult };
