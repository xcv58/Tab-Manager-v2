const path = require('node:path')

module.exports = (sourceRoot, noErrorOnMissing = false) => ({
  from: path.join(sourceRoot, 'src/js/locales/*.json'),
  to: 'locale-[name][ext]',
  noErrorOnMissing,
  transform: (content) => JSON.stringify(JSON.parse(content.toString())),
})
