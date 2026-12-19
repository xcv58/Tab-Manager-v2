// Keep the benchmark out of popup, demo and release profiling builds.
import console from 'node:console'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, writeFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import webpack from 'webpack'

const require = createRequire(import.meta.url)
const here = path.dirname(fileURLToPath(import.meta.url))
const extension = path.resolve(here, '../..')
const output = path.resolve(extension, '../../.tmp/workspace-profile')
const { chromium } = createRequire(
  path.resolve(extension, '../integration_test/package.json'),
)('playwright')
const config = require('../../webpack.config')()
const resolve = config.resolve
Object.assign(resolve.alias, {
  'webextension-polyfill$': path.join(extension, 'src/js/demo/browser.ts'),
  'react-dom/client$': require.resolve('react-dom/profiling'),
  'react-dom$': require.resolve('react-dom/profiling'),
})
await mkdir(output, { recursive: true })
await new Promise((done, reject) => {
  webpack(
    {
      context: extension,
      mode: 'production',
      resolve,
      entry: path.join(here, 'profile.tsx'),
      output: { path: output, filename: 'profile.js' },
      module: {
        rules: [
          {
            test: /\.tsx?$/,
            loader: require.resolve('ts-loader'),
            options: {
              transpileOnly: true,
              configFile: path.join(extension, 'tsconfig.json'),
            },
          },
          { test: /\.(png|svg)$/, type: 'asset/inline' },
        ],
      },
      plugins: [
        new webpack.DefinePlugin({
          'process.env.TARGET_BROWSER': JSON.stringify('chrome'),
        }),
      ],
    },
    (error, stats) => {
      if (error || stats.hasErrors())
        reject(error || new Error(stats.toString({ all: false, errors: true })))
      else done()
    },
  )
})
const variants = ['current', 'shallow', 'plain']
const samples = 5
const results = []
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-precise-memory-info'],
})
try {
  const environment = {
    chromium: browser.version(),
    node: process.version,
    cpu: cpus()[0].model,
  }
  console.log(environment)
  const page = await browser.newPage()
  page.on('pageerror', (error) => {
    console.error(error)
    process.exitCode = 1
  })
  await page.route('**/*', (route) =>
    route.request().url() === 'http://localhost/'
      ? route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><body></body>',
        })
      : route.abort(),
  )
  await page.goto('http://localhost/')
  await page.addScriptTag({ path: path.join(output, 'profile.js') })
  const devtools = await page.context().newCDPSession(page)
  async function heap() {
    await devtools.send('HeapProfiler.collectGarbage')
    return (await devtools.send('Runtime.getHeapUsage')).usedSize
  }
  for (const count of [100, 1000, 5000, 10000]) {
    for (const width of [count, 25]) {
      const runs = []
      for (let i = 0; i <= samples; i++) {
        for (let j = 0; j < variants.length; j++) {
          const variant = variants[(i + j) % variants.length]
          await page.evaluate(
            (args) => {
              globalThis.profileRun = globalThis.session(...args)
            },
            [variant, count, width],
          )
          const before = await heap()
          const first = await page.evaluate(() => globalThis.profileRun.load())
          const heapMiB = ((await heap()) - before) / 2 ** 20
          const measurements = await page.evaluate(() =>
            globalThis.profileRun.measure(),
          )
          await page.evaluate(() => {
            globalThis.profileRun.dispose()
            delete globalThis.profileRun
          })
          if (i > 0)
            runs.push({
              variant,
              count,
              width,
              heapMiB,
              ...first,
              ...measurements,
            })
        }
      }
      results.push(...runs)
      for (const variant of variants) {
        const group = runs.filter((run) => run.variant === variant)
        const medians = Object.fromEntries(
          Object.keys(group[0])
            .filter((key) => typeof group[0][key] === 'number')
            .map((key) => [
              key,
              +group
                .map((run) => run[key])
                .sort((a, b) => a - b)
                [Math.floor(samples / 2)].toFixed(3),
            ]),
        )
        console.log(
          JSON.stringify({ variant, ...medians, summary: group[0].summary }),
        )
      }
      await writeFile(
        path.join(output, 'results.json'),
        JSON.stringify({ environment, results }, null, 2),
      )
    }
  }
} finally {
  await browser.close()
}
