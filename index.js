const fp = require('fastify-plugin');
const path = require('node:path');

module.exports = fp(
  async (fastify, options) => {
    options = Object.assign(
      {},
      {
        dbTableNamePrefix: 't_app_env_dist_',
        name: 'appEnvDistribution',
        prefix: '/api/v1/env-distribution',
        /** HMAC 签名密钥，用于签发 accessToken；或由 APP_ENV_DISTRIBUTION_TOKEN_SECRET 环境变量提供 */
        tokenSecret: null,
        accessTokenTtl: 3600,
        /** fastify-app-secrets 挂载的 namespace，默认 appSecrets */
        secretsNamespace: 'appSecrets',
        createAuthenticate: () => []
      },
      options
    );

    fastify.register(require('@kne/fastify-namespace'), {
      options,
      name: options.name,
      modules: [
        ['controllers', path.resolve(__dirname, './libs/controllers')],
        [
          'models',
          await fastify.sequelize.addModels(path.resolve(__dirname, './libs/models'), {
            prefix: options.dbTableNamePrefix
          })
        ],
        ['services', path.resolve(__dirname, './libs/services')]
      ]
    });
  },
  {
    name: 'fastify-app-env-distribution',
    dependencies: ['fastify-sequelize']
  }
);
