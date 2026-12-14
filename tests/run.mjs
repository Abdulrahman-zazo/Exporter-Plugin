// Bundle tests/*.test.ts for Node with esbuild, then run them with node --test.
import * as esbuild from 'esbuild'
import { spawnSync } from 'node:child_process'
import { readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outdir = join(root, '.tmp-tests')
rmSync(outdir, { recursive: true, force: true })

const entries = readdirSync(join(root, 'tests'))
  .filter((f) => f.endsWith('.test.ts'))
  .map((f) => join(root, 'tests', f))

await esbuild.build({
  entryPoints: entries,
  bundle: true,
  platform: 'node',
  format: 'esm',
  outdir,
  outExtension: { '.js': '.mjs' },
  target: 'node20',
  logLevel: 'warning',
})

const files = readdirSync(outdir).map((f) => join(outdir, f))
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' })
rmSync(outdir, { recursive: true, force: true })
process.exit(result.status ?? 1)
