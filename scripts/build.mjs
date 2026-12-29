import { build } from 'esbuild'
import { cp, mkdir, rm } from 'node:fs/promises'
await rm('dist', { recursive: true, force: true })
await mkdir('dist')
await build({
  entryPoints: { app: 'src/ui/main.js' }, outdir: 'dist', bundle: true, minify: true, format: 'iife', target: 'chrome130',
  loader: { '.woff2': 'file', '.woff': 'empty' }, assetNames: 'fonts/[name]', logLevel: 'warning'
})
await cp('src/index.html', 'dist/index.html')
