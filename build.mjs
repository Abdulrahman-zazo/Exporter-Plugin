// Build: sandbox -> release/code.js, UI (+ inlined worker, CSS, logo) -> release/ui.html.
// `node build.mjs --watch` rebuilds on changes under src/ and dev/.
import * as esbuild from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, statSync, watch, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const out = join(root, 'release')
const watchMode = process.argv.includes('--watch')

/** Bundles the GIF worker to a string and exposes it as `virtual:gif-worker`. */
const gifWorkerPlugin = {
  name: 'gif-worker',
  setup(build) {
    build.onResolve({ filter: /^virtual:gif-worker$/ }, () => ({ path: 'gif-worker', namespace: 'virtual' }))
    build.onLoad({ filter: /.*/, namespace: 'virtual' }, async () => {
      const result = await esbuild.build({
        entryPoints: [join(root, 'src/ui/worker/gif.worker.ts')],
        bundle: true,
        write: false,
        format: 'iife',
        target: 'chrome100',
        minify: true,
      })
      return { contents: `export default ${JSON.stringify(result.outputFiles[0].text)}`, loader: 'js' }
    })
  },
}

async function buildSandbox() {
  await esbuild.build({
    entryPoints: [join(root, 'src/code.ts')],
    bundle: true,
    outfile: join(out, 'code.js'),
    format: 'iife',
    target: 'es2017',
    minify: false,
    logLevel: 'warning',
  })
}

async function buildUi() {
  const result = await esbuild.build({
    entryPoints: [join(root, 'src/ui/main.tsx')],
    bundle: true,
    write: false,
    outdir: join(root, '.tmp-ui'),
    format: 'iife',
    target: 'chrome100',
    minify: true,
    jsx: 'automatic',
    jsxImportSource: 'preact',
    loader: { '.svg': 'dataurl', '.png': 'dataurl' },
    plugins: [gifWorkerPlugin],
    logLevel: 'warning',
  })
  const js = result.outputFiles.find((f) => f.path.endsWith('.js')).text
  const cssFile = result.outputFiles.find((f) => f.path.endsWith('.css'))
  const css = cssFile ? cssFile.text : ''
  const template = readFileSync(join(root, 'src/ui/index.html'), 'utf8')
  // Function replacers: `$` sequences in the bundle must not be interpreted.
  const html = template
    .replace('<!--CSS-->', () => `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`)
    .replace('<!--JS-->', () => `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`)
  writeFileSync(join(out, 'ui.html'), html)
}

async function buildHarness() {
  await esbuild.build({
    entryPoints: [join(root, 'dev/harness.ts')],
    bundle: true,
    outfile: join(root, 'dev/harness.js'),
    format: 'iife',
    target: 'chrome100',
    logLevel: 'warning',
  })
}

async function buildAll() {
  const started = Date.now()
  mkdirSync(out, { recursive: true })
  copyFileSync(join(root, 'src/manifest.json'), join(out, 'manifest.json'))
  await Promise.all([buildSandbox(), buildUi(), buildHarness()])
  const sizes = ['manifest.json', 'code.js', 'ui.html']
    .map((f) => `${f} ${(statSync(join(out, f)).size / 1024).toFixed(1)} KB`)
    .join(' | ')
  console.log(`built in ${Date.now() - started} ms: ${sizes}`)
}

try {
  await buildAll()
} catch (e) {
  if (!watchMode) process.exit(1)
}

if (watchMode) {
  let timer = null
  const rebuild = () => {
    clearTimeout(timer)
    timer = setTimeout(() => buildAll().catch(() => undefined), 120)
  }
  for (const dir of ['src', 'dev']) {
    watch(join(root, dir), { recursive: true }, (_event, file) => {
      if (file && !String(file).endsWith('harness.js')) rebuild()
    })
  }
  console.log('watching src/ and dev/ ...')
}
