// Сборка версии для Android (Capacitor вокруг dist/).
//   node scripts/android.mjs sync    — собрать dist/ и перенести его в android/ (npx cap sync android)
//   node scripts/android.mjs apk     — sync + подписанный release-APK → release/PawnPawn-Whimsical-Journeys-<версия>.apk
//   node scripts/android.mjs debug   — sync + debug-APK (подпись отладочным ключом этой машины)
//   node scripts/android.mjs icons   — перерисовать значки и заставку из electron/icon.png и фигур (нужен Chromium Playwright)
// Нужны: Node 24+ (требование @capacitor/cli), JDK 21, Android SDK (ANDROID_HOME или ANDROID_SDK_ROOT).
// Подпись release: переменные ANDROID_KEYSTORE_FILE, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD;
// без них — открытый ключ android/keystore/pawnpawn-public.jks (см. android/keystore/README.md).
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const win = process.platform === 'win32'

function run(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`)
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: root, shell: win, ...opts })
  if (r.status !== 0) process.exit(r.status ?? 1)
}

function sync() {
  run('npm', ['run', 'build'])
  run('npx', ['cap', 'sync', 'android'])
}

function gradle(task) {
  if (!process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT && !existsSync(join(root, 'android/local.properties'))) {
    console.error('Не найден Android SDK: задайте ANDROID_HOME (или android/local.properties с sdk.dir=...).')
    process.exit(1)
  }
  run(win ? 'gradlew.bat' : './gradlew', [task, '--no-daemon', '--stacktrace'], { cwd: join(root, 'android') })
}

async function icons() {
  const require = createRequire(import.meta.url)
  let pw; try { pw = require('playwright') } catch { pw = require('playwright-core') }
  const { pieceSvg } = await import('../src/ui/pieces.js')
  const css = readFileSync(join(root, 'src/ui/pieces.css'), 'utf8')
  const iconPng = 'data:image/png;base64,' + readFileSync(join(root, 'electron/icon.png')).toString('base64')
  const res = join(root, 'android/app/src/main/res')
  const split = 'linear-gradient(90deg,#ff8463 50%,#1b2233 0)'
  // Та же композиция, что в scripts/icon.mjs (король и ладья на холсте 512), масштаб k и сдвиг к центру.
  const pieces = k => `<i style="position:absolute;left:50%;top:50%;width:512px;height:512px;transform:translate(-50%,-50%) scale(${k})">` +
    `<b style="position:absolute;width:350px;height:350px;top:84px;left:-26px">${pieceSvg('K')}</b>` +
    `<b style="position:absolute;width:350px;height:350px;top:84px;left:200px">${pieceSvg('R')}</b></i>`
  const page = (px, body) => `<style>${css}html,body{margin:0;background:transparent}main{position:relative;width:${px}px;height:${px}px;overflow:hidden}</style><main>${body}</main>`
  const DENS = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
  const b = await pw.chromium.launch()
  const shot = async (px, body, file) => {
    const p = await b.newPage({ viewport: { width: px, height: px } })
    await p.setContent(page(px, body))
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, await p.locator('main').screenshot({ omitBackground: true }))
    await p.close()
  }
  for (const [d, m] of Object.entries(DENS)) {
    const legacy = Math.round(48 * m), layer = Math.round(108 * m), dir = join(res, `mipmap-${d}`)
    // Значок для лаунчеров до Android 8: сам electron/icon.png.
    await shot(legacy, `<img src="${iconPng}" style="width:100%;height:100%">`, join(dir, 'ic_launcher.png'))
    // Круглый: тот же фон и фигуры в круге.
    await shot(legacy, `<div style="position:absolute;inset:0;border-radius:50%;overflow:hidden;background:${split}">${pieces(legacy / 512 * 0.86)}</div>`, join(dir, 'ic_launcher_round.png'))
    // Адаптивный значок (Android 8+): фон на весь слой 108dp, фигуры в безопасной зоне 66dp.
    await shot(layer, `<div style="position:absolute;inset:0;background:${split}"></div>`, join(dir, 'ic_launcher_background.png'))
    await shot(layer, pieces(layer / 512 * 0.62), join(dir, 'ic_launcher_foreground.png'))
  }
  mkdirSync(join(res, 'drawable-nodpi'), { recursive: true })
  copyFileSync(join(root, 'electron/icon.png'), join(res, 'drawable-nodpi/splash_icon.png'))
  await b.close()
  console.log('Значки обновлены в android/app/src/main/res')
}

const cmd = process.argv[2]
if (cmd === 'sync') sync()
else if (cmd === 'apk' || cmd === 'debug') {
  sync()
  gradle(cmd === 'apk' ? 'assembleRelease' : 'assembleDebug')
  const src = join(root, 'android/app/build/outputs/apk', cmd === 'apk' ? 'release/app-release.apk' : 'debug/app-debug.apk')
  const out = join(root, 'release', `PawnPawn-Whimsical-Journeys-${pkg.version}${cmd === 'apk' ? '' : '-debug'}.apk`)
  mkdirSync(join(root, 'release'), { recursive: true })
  copyFileSync(src, out)
  console.log(`Готово: ${out}`)
} else if (cmd === 'icons') await icons()
else {
  console.error('Использование: node scripts/android.mjs sync|apk|debug|icons')
  process.exit(1)
}
