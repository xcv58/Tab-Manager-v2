const config = require('../../jest.config')
const path = require('node:path')
const variant = process.env.WORKSPACE_COMPARISON
if (!['plain', 'shallow'].includes(variant))
  throw Error('Set WORKSPACE_COMPARISON to plain or shallow')
module.exports = {
  ...config,
  rootDir: path.resolve(__dirname, '../..'),
  globals: { __PLAIN_RECORDS__: variant === 'plain' },
  moduleNameMapper: {
    ...config.moduleNameMapper,
    '^stores/tabData$': '<rootDir>/experiments/workspace/tabData.ts',
  },
}
