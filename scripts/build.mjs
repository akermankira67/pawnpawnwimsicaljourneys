import { standRushDefine } from './stand-rush.mjs'
import { build } from 'esbuild'
import { cp, mkdir, rm, readFile, writeFile } from 'node:fs/promises'
await rm('dist', { recursive: true, force: true })
await mkdir('dist')
await build({
  define: await standRushDefine(),
  entryPoints: { app: 'src/ui/main.js' }, outdir: 'dist', bundle: true, minify: true, format: 'iife', target: 'chrome130',
  loader: { '.woff2': 'file', '.woff': 'empty' }, assetNames: 'fonts/[name]', logLevel: 'warning'
})
await cp('src/index.html', 'dist/index.html')
// Бот: свой движок в отдельном воркере и Stockfish (GPL-3.0) для классики и проверки обычных позиций в режиме с умениями.
await build({ entryPoints: { bot: 'src/core/bot-worker.js' }, outdir: 'dist', bundle: true, minify: true, format: 'iife', target: 'chrome130', logLevel: 'warning' })
await mkdir('dist/stockfish')
for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) await cp(`node_modules/stockfish/bin/${f}`, `dist/stockfish/${f}`)
// Stockfish распространяется по GPL-3.0: текст лицензии, авторы и ссылки на исходники едут вместе со сборкой (exe и APK).
await mkdir('dist/LICENSES', { recursive: true })
await cp('node_modules/stockfish/Copying.txt', 'dist/LICENSES/Stockfish-GPL-3.0.txt')
const sfVersion = JSON.parse(await readFile('node_modules/stockfish/package.json', 'utf8')).version
await writeFile('dist/LICENSES/Stockfish-NOTICE.txt', [
  `Stockfish.js ${sfVersion} (stockfish-19-lite-single.js, stockfish-19-lite-single.wasm в папке stockfish/)`,
  'Шахматный движок Stockfish 19, авторы — The Stockfish developers (см. AUTHORS в репозитории Stockfish).',
  'Сборка WebAssembly — Nathan Rugg и участники проекта stockfish.js.',
  'Лицензия: GNU General Public License v3 (Stockfish-GPL-3.0.txt рядом).',
  'Исходный код Stockfish: https://github.com/official-stockfish/Stockfish',
  `Исходный код сборки stockfish.js: https://github.com/nmrugg/stockfish.js/tree/v${sfVersion}`,
  'Файлы движка поставляются без изменений.', ''].join('\n'))
