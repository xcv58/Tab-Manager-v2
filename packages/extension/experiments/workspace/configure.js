const path = require('node:path')
const webpack = require('webpack')
module.exports = (config, variant) => {
  if (variant === 'current') return
  if (!['plain', 'shallow'].includes(variant))
    throw Error('Invalid comparison variant')
  config.resolve.alias = {
    'stores/tabData$': path.join(__dirname, 'tabData.ts'),
    ...config.resolve.alias,
  }
  const ts = config.module.rules.find(
    (rule) => String(rule.test) === String(/\.(js|ts)x?$/),
  )
  ts.include = [ts.include, __dirname].flat()
  config.plugins.push(
    new webpack.DefinePlugin({
      __PLAIN_RECORDS__: JSON.stringify(variant === 'plain'),
    }),
  )
}
