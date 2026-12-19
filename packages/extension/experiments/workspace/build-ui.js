// Dedicated local comparison build. Never change a release output directory.
const path = require('node:path')
const webpack = require('webpack')
const { execFileSync } = require('node:child_process')
const variant = process.argv[2]
if (!['current', 'shallow', 'plain'].includes(variant))
  throw Error('Specify current, shallow or plain')
process.env.NODE_ENV = 'production'
process.env.TARGET_BROWSER = 'chrome'
const extension = path.resolve(__dirname, '../..')
const output = path.resolve(extension, '../../.tmp/workspace-ui', variant)
process.chdir(extension)

if (process.argv[3] !== 'extension') {
  execFileSync(process.execPath, ['utils/profile.js'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      PROFILE_SOURCE_ROOT:
        variant === 'current' && process.env.WORKSPACE_BASELINE_ROOT
          ? path.resolve(process.env.WORKSPACE_BASELINE_ROOT)
          : extension,
      PROFILE_OUTPUT: path.join(output, 'profile'),
      PROFILE_REVISION: variant,
      WORKSPACE_COMPARISON: variant,
    },
  })
} else {
  const extensionConfig = require('../../webpack.config')()
  extensionConfig.name = 'extension'
  const preview = require('../../webpack.settings-preview.config')()
  const configure = require('./configure')
  configure(extensionConfig, variant)
  for (const config of [extensionConfig, preview]) {
    config.mode = 'production'
    const Terser = require('terser-webpack-plugin')
    const CssMinimizer = require('css-minimizer-webpack-plugin')
    config.optimization = { minimizer: [new Terser(), new CssMinimizer()] }
    config.output.path = path.join(output, 'extension')
  }
  webpack([extensionConfig, preview], (error, stats) => {
    if (error || stats.hasErrors()) {
      console.error(error || stats.toString({ all: false, errors: true }))
      process.exitCode = 1
    }
  })
}
