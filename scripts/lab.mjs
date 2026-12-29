// Страница просмотра сцен: node scripts/lab.mjs → dist-lab/lab.html. С ключом --check ещё и автопроверка в Chromium,
// с --shots <папка> — раскадровки.
import { build } from 'esbuild'
import { cp, mkdir, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

await rm('dist-lab', { recursive: true, force: true })
await mkdir('dist-lab')
await build({
  entryPoints: { lab: 'src/ui/vfx-lab.js' }, outdir: 'dist-lab', bundle: true, format: 'iife', target: 'chrome130', logLevel: 'warning'
})
await build({
  stdin: { contents: '@import "./style.css"; @import "./vfx.css";', resolveDir: 'src/ui', loader: 'css' }, outfile: 'dist-lab/lab.css', bundle: true,
  loader: { '.woff2': 'file', '.woff': 'empty' }, assetNames: 'fonts/[name]', logLevel: 'warning'
})
await cp('src/lab.html', 'dist-lab/lab.html')

const args = process.argv.slice(2), shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null
if (args.includes('--check') || shots) {
  const { chromium } = createRequire(import.meta.url)('playwright')
  const url = pathToFileURL(resolve('dist-lab/lab.html')).href, browser = await chromium.launch(), t0 = Date.now()
  const open = async (size = { width: 1500, height: 900 }) => {
    const page = await browser.newPage({ viewport: size }), errors = []
    page.on('pageerror', e => errors.push(String(e)))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    await page.goto(url)
    await page.evaluate(() => document.fonts.ready)
    return { page, errors }
  }
  const { page, errors } = await open()
  const keys = (await page.evaluate(() => lab.CASES.map(c => c.key))).filter(k => !only || only.some(x => k.startsWith(x)))
  let bad = 0
  if (args.includes('--check')) {
    const jobs = keys.flatMap(key => ['full', 'calm'].flatMap(mode => [false, true].map(flipped => ({ key, mode, flipped }))))
    const all = jobs.length, times = {}
    await Promise.all(Array.from({ length: 6 }, async () => {
      const own = await open()
      while (jobs.length) {
        const job = jobs.shift(), out = await own.page.evaluate(check, job)
        if (job.mode === 'full' && !job.flipped) times[job.key] = out.total
        for (const text of [...out.fails, ...own.errors.splice(0)]) { bad++; console.log(`✗ ${job.key} ${job.mode}${job.flipped ? ' за чёрных' : ''}: ${text}`) }
      }
    }))
    // Чужая мина: на пяти пешках одна и та же картина по времени, числу элементов и стилям.
    for (const text of await page.evaluate(secrets)) { bad++; console.log('✗ чужая мина: ' + text) }
    // Итог в спокойном режиме приходит не позже 150 мс по часам: лучшая из трёх попыток, чтобы не мерить загрузку машины.
    const late = await page.evaluate(async () => {
      const out = {}
      lab.vfx.setMode('calm')
      for (const key of ['parallel2', 'sideClose', 'sideClose-check', 'pause2', 'gates2']) {
        const { board, boardB, vfx } = lab, tries = []
        for (let k = 0; k < 3; k++) {
          lab.show(lab.CASES.findIndex(c => c.key === key))
          const t = performance.now()
          await vfx.play({ ...lab.data, board, boardB, settle: () => { tries.push(performance.now() - t); lab.draw(lab.data.after, lab.data.rec) } })
          vfx.clear()
        }
        out[key] = Math.round(Math.min(...tries))
      }
      return out
    })
    for (const [k, v] of Object.entries(late)) if (v > 150) { bad++; console.log(`✗ ${k}: в спокойном режиме итог через ${v} мс`) }
    console.log('Спокойный итог, мс: ' + Object.entries(late).map(x => x.join(' ')).join(', '))
    console.log(Object.entries(times).map(([k, v]) => `${k} ${v}`).join(', '))
    console.log(`${bad ? 'Ошибок: ' + bad : 'Все сцены чистые'}: ${all} показов, ${((Date.now() - t0) / 1000).toFixed(1)} с`)
  }
  if (shots) {
    await mkdir(shots, { recursive: true })
    await Promise.all(Array.from({ length: 4 }, async (_, w) => {
      const { page } = await open({ width: 1640, height: 700 })
      const sheet = await browser.newPage({ viewport: { width: 1240, height: 100 } })
      for (let i = w; i < keys.length; i += 4) {
        const frames = [], total = await page.evaluate(k => { document.querySelector('main').style.setProperty('--size', '400px'); const i = lab.CASES.findIndex(c => c.key === k); lab.show(i); lab.go(); const r = lab.vfx.dev.run; r.seek(0); return r.total }, keys[i])
        const at = args.includes('--at') ? args[args.indexOf('--at') + 1].split(',').map(Number) : [.06, .18, .3, .42, .54, .68, .84].map(x => x * total)
        for (const t of at) {
          await page.evaluate(t => lab.vfx.dev.run.seek(t), t)
          frames.push({ t: Math.round(t), src: 'data:image/png;base64,' + (await page.locator('.box').screenshot()).toString('base64') })
        }
        await page.evaluate(() => lab.vfx.skip())
        frames.push({ t: 'итог', src: 'data:image/png;base64,' + (await page.locator('.box').screenshot()).toString('base64') })
        await sheet.setContent(`<body style="margin:0;background:#131824;color:#f1ebdd;font:15px sans-serif;display:flex;flex-wrap:wrap;align-content:flex-start;gap:6px;width:1240px">${frames.map(f => `<figure style="margin:0;width:305px"><img src="${f.src}" style="display:block;width:305px"><figcaption>${keys[i]} · ${f.t}</figcaption></figure>`).join('')}</body>`)
        await sheet.locator('body').screenshot({ path: `${shots}/${keys[i]}.png` })
      }
    }))
  }
  if (errors.length) { bad++; console.log(errors.join('\n')) }
  await browser.close()
  process.exitCode = bad ? 1 : 0
}

// Выполняется на странице: одна сцена до конца и одна с пропуском на середине.
async function check({ key, mode, flipped }) {
  const { vfx, board, boardB } = lab, fails = [], i = lab.CASES.findIndex(c => c.key === key), pair = document.querySelector('.box')
  vfx.setMode(mode)
  lab.flip(flipped)
  const html = () => pair.innerHTML
  lab.show(i)
  const before = html()
  lab.draw(lab.data.after, lab.data.rec)
  const want = html()
  lab.show(i)
  if (html() !== before) fails.push('исходный кадр не повторяется')
  const clean = when => {
    if (lab.calls !== 1) fails.push(`${when}: settle вызван ${lab.calls} раз`)
    if (html() !== want) fails.push(`${when}: разметка отличается от мгновенного применения`)
    if (document.querySelector('.vfx, .vfx-card, .vfx-note')) fails.push(`${when}: остался слой`)
    const left = document.getAnimations().filter(a => !(a instanceof CSSTransition))
    if (left.length) fails.push(`${when}: остались анимации ${left.length}`)
    if (vfx.active) fails.push(`${when}: сцена считается активной`)
  }
  const done = lab.go(), run = vfx.dev.run
  if (!run) return { fails: ['сцена не началась'], total: 0 }
  const total = run.total
  if (mode === 'calm' && (total < 100 || total > 150)) fails.push(`спокойный режим длится ${total}`)
  await new Promise(r => setTimeout(r, total / 2))
  // Слои не ловят ввод: под каждой точкой доски сама доска.
  if (vfx.active) for (const b of [board, boardB]) {
    if (!b.el.isConnected) continue
    const r = b.el.getBoundingClientRect()
    for (const [u, v] of [[.2, .3], [.5, .5], [.8, .7], [.06, .94]]) if (document.elementFromPoint(r.left + r.width * u, r.top + r.height * v)?.closest('.vfx')) fails.push('слой ловит ввод')
  }
  await done
  // В спокойном режиме табличка с причиной живёт дольше сцены, но ничего не держит.
  const note = () => document.querySelector('.vfx-note'), said = mode === 'calm' && /^(parallel2|sideClose)/.test(key)
  if (!!note() !== said) fails.push(said ? 'табличка с причиной не осталась' : 'лишняя табличка')
  if (said) {
    if (!run.over || lab.calls !== 1 || vfx.active) fails.push('табличка задержала итог')
    const r = note().getBoundingClientRect()
    if (document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.vfx-note')) fails.push('табличка ловит ввод')
    vfx.clear()
    if (note()) fails.push('clear не убрал табличку')
  }
  clean('конец')
  // Пропуск на середине, затем повторный пропуск и очистка ничего не добавляют.
  const again = lab.go()
  vfx.dev.run.seek(total / 2)
  vfx.skip()
  vfx.skip()
  vfx.clear()
  await again
  clean('пропуск')
  // Нажатие завершает сцену сразу.
  vfx.dev.input = true
  const third = lab.go()
  dispatchEvent(new PointerEvent('pointerdown'))
  if (lab.calls !== 1) fails.push('нажатие не завершило сцену')
  vfx.dev.input = false
  await third
  clean('нажатие')
  // Повтор из истории: доска только что стояла в другом положении, смотрит другая сторона.
  const { data } = lab, viewer = data.viewer === 'w' ? 'b' : 'w'
  lab.draw(data.after, data.rec)
  const goal = board.position.join()
  lab.draw(data.before)
  let calls = 0
  const replay = vfx.play({ ...data, viewer, board, boardB, badge: document.querySelector('.foe').firstChild, settle: () => { calls++; lab.draw(data.after, data.rec) } })
  if (vfx.active) {
    vfx.dev.run.seek(0)
    const layer = [...board.el.querySelectorAll('.vfx')].find(x => getComputedStyle(x).opacity === '1')
    const men = [...layer.children[2].children[1].children].filter(g => getComputedStyle(g).opacity === '1').length
    // Выбор ветки сразу рисует обе позиции снимками, отдельных фигур в нём нет.
    if (key !== 'forkPick' && men !== board.position.filter(Boolean).length) fails.push(`повтор: в первом кадре фигур ${men}`)
    vfx.dev.run.seek(total / 2)
    vfx.skip()
  }
  await replay
  if (calls !== 1 || board.position.join() !== goal || document.querySelector('.vfx, .vfx-card, .vfx-note')) fails.push('повтор закончился неверно')
  // Табличку убирают: skip, нажатие, новое положение на доске, новая сцена и время.
  if (said) for (const [how, act] of Object.entries({
    skip: () => vfx.skip(),
    'нажатие': () => dispatchEvent(new PointerEvent('pointerdown')),
    'клавиша': () => dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })),
    'новое положение': async () => { board.set(board.position.map((x, s) => (s === 0 ? null : x)), { animate: false }); await null },
    'новая сцена': () => { lab.show(0); lab.go(); vfx.dev.run.seek(0) },
    'время': () => new Promise(r => setTimeout(r, 2100))
  })) {
    lab.show(i)
    vfx.dev.input = true
    await lab.go()
    vfx.dev.input = false
    if (!note()) fails.push(`${how}: таблички не было`)
    await act()
    if (note()) fails.push(`${how}: табличка осталась`)
    vfx.clear()
  }
  return { fails, total }
}

function secrets() {
  const { vfx, CASES } = lab, fails = []
  for (const key of ['charge0-foe', 'charge0-foe-first']) for (const mode of ['full', 'calm']) for (const badge of [true, false]) {
    const i = CASES.findIndex(c => c.key === key), was = CASES[i].last, seen = []
    vfx.setMode(mode)
    lab.flip(false)
    for (const cell of [8, 9, 27, 13, 15]) {
      CASES[i].last = { ...was, k: [cell, was.k[1]] }
      lab.show(i)
      lab.go(badge)
      const run = vfx.dev.run, card = document.querySelectorAll('.vfx-card').length, frames = []
      if (card !== +badge) fails.push(`${key} ${mode}: слоёв на карточке ${card}`)
      for (let t = 0; t <= run.total; t += 30) {
        run.seek(t)
        frames.push([...document.querySelectorAll('.vfx, .vfx *, .vfx-card, .vfx-card *, .foe *')].map(e => { const c = getComputedStyle(e); return [e.outerHTML.length, c.opacity, c.translate, c.scale, c.rotate, c.clipPath].join() }).join('|'))
      }
      seen.push(JSON.stringify([run.total, run.time.anims.length, document.querySelector('.vfx').outerHTML.replace(/vs-sheet\d+/g, ''), document.querySelector('.vfx-card')?.outerHTML, frames]))
      vfx.skip()
    }
    CASES[i].last = was
    if (new Set(seen).size !== 1) fails.push(`${key} ${mode}${badge ? '' : ' без карточки'}: сцены различаются`)
  }
  return fails
}
