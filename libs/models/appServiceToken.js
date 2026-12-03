module.exports = ({ DataTypes }) => {
  return {
    name: 'appServiceToken',
    model: {
      clientId: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: '机器身份 clientId（公开）'
      },
      appName: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: '所属应用 name'
      },
      secretHash: {
        type: DataTypes.STRING,
        allowNull: false,
        comment: 'clientSecret 的 SHA-256 hash（明文不落库）'
      },
      scopes: {
        type: DataTypes.JSON,
        allowNull: false,
        defaultValue: [],
        comment: '权限范围，如 ["app:foo:env:dev:read"]'
      },
      name: {
        type: DataTypes.STRING,
        allowNull: true,
        comment: '身份备注名'
      },
      expiresAt: {
        type: DataTypes.DATE,
        allowNull: true,
        comment: '过期时间，null 表示不过期'
      },
      lastUsedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        comment: '最近一次换取 token 的时间'
      },
      revokedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        comment: '撤销时间'
      }
    },
    options: {
      comment: '子应用机器身份（参考 Infisical Universal Auth）',
      indexes: [
        { name: 'app_service_token_client_id_uk', unique: true, fields: ['client_id'] },
        { fields: ['app_name'] }
      ]
    }
  };
};
