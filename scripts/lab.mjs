import { standRushDefine } from './stand-rush.mjs'
// Страница просмотра сцен: node scripts/lab.mjs → dist-lab/lab.html. С ключом --check ещё и автопроверка в Chromium,
// с --shots <папка> — раскадровки.
import { build } from 'esbuild'
import { cp, mkdir, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const args = process.argv.slice(2), shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null
// Прогон (--check, --shots, --flash…) собирает страницу в свою папку dist-lab/run-<pid> и убирает её в конце:
// параллельный прогон другого агента не теряет файлы. Простая сборка для ручного просмотра — в dist-lab.
const running = ['--check', '--shots', '--flash', '--perf', '--density', '--phone-only'].some(x => args.includes(x))
const out = running ? `dist-lab/run-${process.pid}` : 'dist-lab'
await rm(running ? out : `${out}/lab.js`, { recursive: true, force: true })
await mkdir(out, { recursive: true })
await build({
  define: await standRushDefine(),
  entryPoints: { lab: 'src/ui/vfx-lab.js' }, outdir: out, bundle: true, format: 'iife', target: 'chrome130', logLevel: 'warning'
})
await build({
  stdin: { contents: '@import "./style.css"; @import "./vfx.css";', resolveDir: 'src/ui', loader: 'css' }, outfile: `${out}/lab.css`, bundle: true,
  loader: { '.woff2': 'file', '.woff': 'empty' }, assetNames: 'fonts/[name]', logLevel: 'warning'
})
await cp('src/lab.html', `${out}/lab.html`)

const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null
// --set pause,charge — только случаи, где есть сцены этих модулей scenes/*.js (common — общие сцены).
const sets = args.includes('--set') ? args[args.indexOf('--set') + 1].split(',') : null
if (running) {
  const { chromium } = createRequire(import.meta.url)('playwright')
  const url = pathToFileURL(resolve(out, 'lab.html')).href, browser = await chromium.launch(), t0 = Date.now()
  const open = async (size = { width: 1500, height: 900 }) => {
    const page = await browser.newPage({ viewport: size }), errors = []
    page.on('pageerror', e => errors.push(String(e)))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    await page.goto(url)
    await page.evaluate(() => document.fonts.ready)
    return { page, errors }
  }
  const { page, errors } = await open()
  const owned = await page.evaluate(() => lab.CASES.map((c, i) => ({ key: c.key, owners: lab.owners(i), smash: (lab.show(i), lab.plan(lab.data).some(p => p.smash)) })))
  const keys = owned.filter(c => (!only || only.some(x => c.key.startsWith(x))) && (!sets || c.owners.some(o => sets.includes(o)))).map(c => c.key)
  if (!keys.length) { console.log('Нет случаев для ' + (sets ?? only).join(',')); process.exit(1) }
  let bad = 0
  // --phone-only: только проход телефона 390 px по случаям с градом.
  if (args.includes('--check') || args.includes('--phone-only')) {
    const jobs = args.includes('--phone-only') ? [] : keys.flatMap(key => ['loud', 'full', 'calm'].flatMap(mode => [false, true].map(flipped => ({ key, mode, flipped }))))
    // Град ударов ещё и на телефоне 390 px: обе стороны, яркий и обычный режим.
    const phone = owned.filter(c => keys.includes(c.key) && c.smash).flatMap(({ key }) => ['loud', 'full'].flatMap(mode => [false, true].map(flipped => ({ key, mode, flipped, phone: true }))))
    const all = jobs.length, times = {}, stats = { slack: Infinity, sounds: 0, shake: 0 }
    const phones = phone.length
    // Потоков немного: машина общая, шесть страниц Chromium уже упирались в память.
    const workers = Number(args.includes('--workers') ? args[args.indexOf('--workers') + 1] : 3)
    await Promise.all(Array.from({ length: workers }, async () => {
      const own = await open()
      while (jobs.length) {
        const job = jobs.shift()
        if (args.includes('--verbose')) console.log('→', job.key, job.mode, job.flipped ? 'за чёрных' : '')
        const out = await own.page.evaluate(check, job)
        if (job.mode === 'loud' && !job.flipped) times[job.key] = out.total
        if (out.slack !== undefined) stats.slack = Math.min(stats.slack, out.slack)
        stats.shake = Math.max(stats.shake, out.shake ?? 0)
        for (const text of [...out.fails, ...own.errors.splice(0)]) { bad++; console.log(`✗ ${job.key} ${job.mode}${job.flipped ? ' за чёрных' : ''}: ${text}`) }
      }
      await own.page.close()
    }))
    // Телефон — столько же страниц 390 px, сколько потоков.
    await Promise.all(Array.from({ length: Math.min(workers, phone.length) }, async () => {
      const own = await open({ width: 390, height: 844 })
      await own.page.evaluate(() => document.querySelector('main').style.setProperty('--size', 'min(400px, 92vw)'))
      while (phone.length) {
        const job = phone.shift()
        const out = await own.page.evaluate(check, job)
        stats.shake = Math.max(stats.shake, out.shake ?? 0)
        for (const text of [...out.fails, ...own.errors.splice(0)]) { bad++; console.log(`✗ ${job.key} ${job.mode} телефон${job.flipped ? ' за чёрных' : ''}: ${text}`) }
      }
      await own.page.close()
    }))
    // Чужая мина: на пяти пешках одна и та же картина по времени, числу элементов и стилям.
    for (const text of await page.evaluate(secrets)) { bad++; console.log('✗ чужая мина: ' + text) }
    // Итог в спокойном режиме приходит не позже 150 мс по часам: лучшая из шести попыток, чтобы не мерить загрузку машины.
    const late = await page.evaluate(async () => {
      const out = {}
      lab.vfx.setMode('calm')
      for (const key of ['parallel2', 'sideClose', 'sideClose-check', 'pause2', 'gates2']) {
        const { board, boardB, vfx } = lab, tries = []
        for (let k = 0; k < 6; k++) {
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
    console.log('Яркие, мс: ' + Object.entries(times).map(([k, v]) => `${k} ${v}`).join(', '))
    console.log(`Запас хвоста не меньше ${stats.slack} мс, тряска доски до ${stats.shake.toFixed(3)} клетки`)
    for (const text of await page.evaluate(locked)) { bad++; console.log('✗ пауза: ' + text) }
    console.log(`${bad ? 'Ошибок: ' + bad : 'Все сцены чистые'}: ${all + phones} показов (${phones} на телефоне), ${((Date.now() - t0) / 1000).toFixed(1)} с`)
  }
  if (shots) {
    await mkdir(shots, { recursive: true })
    const workers = Number(args.includes('--workers') ? args[args.indexOf('--workers') + 1] : 3)
    await Promise.all(Array.from({ length: workers }, async (_, w) => {
      const { page } = await open({ width: 1640, height: 700 })
      const sheet = await browser.newPage({ viewport: { width: 1240, height: 100 } })
      for (let i = w; i < keys.length; i += workers) {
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
  // Насыщенность: в каждой восьмой части яркой сцены движется не меньше трёх элементов.
  if (args.includes('--density')) {
    const out = await page.evaluate(density, keys)
    const thin = out.filter(x => x.min < 3)
    for (const x of thin) { bad++; console.log(`✗ ${x.key}: в доле ${x.at + 1} из 8 движется ${x.min}`) }
    console.log('Движется элементов (худшая доля): ' + out.map(x => `${x.key} ${x.min}`).join(', '))
  }
  // Вспышки: кадры каждые 33 мс, окна в четверть доски, переходы яркости на 10% и больше у четверти окна.
  if (args.includes('--flash')) {
    const modes = args.includes('--mode') ? [args[args.indexOf('--mode') + 1]] : ['loud']
    const size = Number(args.includes('--width') ? args[args.indexOf('--width') + 1] : 1500)
    const pages = await Promise.all(Array.from({ length: 4 }, () => open({ width: size, height: 900 })))
    const ana = await browser.newPage()
    const todo = keys.flatMap(key => modes.map(mode => ({ key, mode }))), worst = []
    await Promise.all(pages.map(async ({ page: p }) => {
      while (todo.length) {
        const { key, mode } = todo.shift()
        const total = await p.evaluate(([k, m]) => { lab.vfx.setMode(m); document.querySelector('main').style.setProperty('--size', 'min(400px, 92vw)'); lab.show(lab.CASES.findIndex(c => c.key === k)); lab.go(); const r = lab.vfx.dev.run; r?.seek(0); return r?.total ?? 0 }, [key, mode])
        const frames = []
        for (let t = 0; t <= total; t += 33) {
          await p.evaluate(t => lab.vfx.dev.run?.seek(t), t)
          frames.push((await p.locator('.box').screenshot({ type: 'png' })).toString('base64'))
        }
        await p.evaluate(() => lab.vfx.skip())
        const r = await ana.evaluate(flashes, frames)
        worst.push({ key, mode, ...r })
        if (r.max > 6) { bad++; console.log(`✗ ${key} ${mode}: ${r.max} переходов яркости за секунду (${r.max / 2} вспышки)`) }
      }
    }))
    console.log('Переходов яркости за худшую секунду: ' + worst.map(x => `${x.key} ${x.max}`).join(', '))
  }
  // Скорость: Chromium с замедлением процессора в 4 раза, сцены целиком в реальном времени.
  if (args.includes('--perf')) {
    const { page: p } = await open()
    const cdp = await p.context().newCDPSession(p)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    const out = []
    for (const key of keys) out.push({ key, ...await p.evaluate(fps, key) })
    const ok = out.filter(x => x.fps >= 55).length
    console.log('Кадров/с при 4× замедлении: ' + out.map(x => `${x.key} ${x.fps} (p95 ${x.p95} мс)`).join(', '))
    console.log(`Держат 55+ кадров/с: ${ok} из ${out.length} (${Math.round(100 * ok / out.length)}%)`)
    if (ok < out.length * .9) { bad++; console.log('✗ меньше 90% сцен держат 55 кадров/с') }
  }
  if (errors.length) { bad++; console.log(errors.join('\n')) }
  await browser.close()
  await rm(out, { recursive: true, force: true })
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
  const extra = {}
  const list = lab.plan(lab.data), sounds = run.time.events.filter(e => e.type === 'sound')
  if (mode === 'calm' && sounds.length) fails.push('в спокойном режиме есть звук')
  if (mode !== 'calm') {
    const want = lab.timeline(list.filter(p => p.id !== 'reveal' || document.querySelector('.foe').firstChild), mode).total
    if (Math.abs(total - want) > 1) fails.push(`длится ${total}, по таблице ${want}`)
    // Своя гаснущая мина видна только владельцу и в паузу не входит: единственное законное расхождение.
    const own = list.some(p => p.id === 'effectEnd' && p.kind === 'mine')
    if (mode === 'loud' && !own && Math.abs(total - lab.sceneTime(lab.data)) > 50) fails.push(`длится ${total}, sceneTime ${lab.sceneTime(lab.data)}`)
    extra.slack = Math.min(...run.slack.map(x => x.left))
    if (extra.slack < 0) fails.push('постановка не помещается в отведённое время: ' + run.slack.map(x => x.id + ' ' + x.left).join(', '))
    if (list.some(p => /^[a-z]+[012]$/.test(p.id)) && sounds.length < 3) fails.push(`звуков ${sounds.length}`)
    // Тряска: слои доски и сцены до 0,15 клетки (обычные — 0,05) только в граде ударов, иначе слои рисунка — до 0,04.
    // Блок .vfx и саму доску не двигает ничто.
    // Гибель по смыслу умения (p.death) — без града: доска не трясётся, только слои рисунка.
    const smash = list.some(p => p.smash && !p.death), lim = smash ? (mode === 'loud' ? .15 : .05) : .04
    for (const a of run.time.anims) {
      const el = a.effect.target, frames = a.effect.getKeyframes().filter(k => k.translate && k.translate !== '0px 0px')
      if (!frames.length) continue
      if (el === board.el || el === boardB.el || el.classList?.contains('vfx')) { fails.push('сдвигается доска или блок сцены целиком'); continue }
      const html = !(el instanceof SVGElement), host = el.closest('.board'), cell = html ? host.offsetWidth / 8 : 100
      const layer = html ? el.parentNode === host || el.parentNode?.classList.contains('vfx') : el.parentNode?.tagName === 'svg' && el.parentNode.parentNode?.classList.contains('vfx')
      if (!layer) continue
      const max = Math.max(...frames.flatMap(k => k.translate.split(' ').map(v => Math.abs(parseFloat(v)) / cell)))
      if (html || el === el.parentNode.parentNode.querySelector('svg:last-child > g:nth-child(2)')) {
        extra.shake = Math.max(extra.shake ?? 0, max)
        if (!smash) fails.push('доска трясётся без града ударов')
      }
      if (max > lim + 1e-3) fails.push(`слой ${html ? el.className : el.parentNode === el.ownerSVGElement ? 'сцены' : '?'} смещён на ${max.toFixed(3)} клетки`)
    }
    if (smash && !extra.shake && mode !== 'calm') fails.push('град ударов без тряски')
  }
  await new Promise(r => setTimeout(r, total / 2))
  // Слои не ловят ввод: под каждой точкой доски сама доска.
  if (vfx.active) for (const b of [board, boardB]) {
    if (!b.el.isConnected) continue
    const r = b.el.getBoundingClientRect()
    for (const [u, v] of [[.2, .3], [.5, .5], [.8, .7], [.06, .94]]) if (document.elementFromPoint(r.left + r.width * u, r.top + r.height * v)?.closest('.vfx')) fails.push('слой ловит ввод')
  }
  await done
  // Слова после сцены живут дольше неё в обоих режимах, но ничего не держат.
  const note = () => document.querySelector('.vfx-note'), lines = lab.wordsOf(lab.plan(lab.data).filter(p => p.id !== 'reveal')), said = lines.length > 0
  if (!!note() !== said) fails.push(said ? 'табличка с причиной не осталась' : 'лишняя табличка')
  if (said) {
    if (!run.over || lab.calls !== 1 || vfx.active) fails.push('табличка задержала итог')
    const r = note().getBoundingClientRect()
    const own = board.el.getBoundingClientRect(), mid = (r.top + r.height / 2 - own.top) / own.height
    if (r.left < own.left || r.right > own.right || r.top < own.top || r.bottom > own.bottom) fails.push('табличка вышла за доску A')
    if (mid > .34 && mid < .66) fails.push('табличка посередине доски')
    if (note().scrollWidth > note().clientWidth + 1) fails.push('текст не помещается')
    if (note().textContent !== lines.join('')) fails.push('в табличке не тот текст')
    if (note().getAnimations({ subtree: true }).length) fails.push('табличка движется')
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
  if (said && flipped) return { fails, total, lines, ...extra } // уход таблички от стороны не зависит
  // Табличку убирают: skip, нажатие, новое положение на доске, новая сцена и время.
  if (said) for (const [how, act] of Object.entries({
    skip: () => vfx.skip(),
    'нажатие': () => dispatchEvent(new PointerEvent('pointerdown')),
    'клавиша': () => dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })),
    'новое положение': async () => { board.set(board.position.map((x, s) => (s === board.position.findIndex(Boolean) ? null : x)), { animate: false }); await null },
    'новая сцена': () => { lab.show(0); lab.go(); vfx.dev.run.seek(0) },
    clear: () => vfx.clear(),
    'время': async () => {
      const ms = lab.readMs(lines)
      if (ms < Math.max(2500, 1000 + 70 * lines.join(' ').length)) fails.push('на чтение мало времени')
      await new Promise(r => setTimeout(r, ms - 250))
      if (!note()) fails.push('табличка исчезла раньше срока')
      await new Promise(r => setTimeout(r, 500))
    }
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
  return { fails, total, lines, ...extra }
}

function secrets() {
  const { vfx, CASES } = lab, fails = []
  for (const key of ['charge0-foe', 'charge0-foe-first']) for (const mode of ['loud', 'full', 'calm']) for (const badge of [true, false]) {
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
      seen.push(JSON.stringify([run.total, run.time.anims.length, run.time.events.filter(e => e.type === 'sound'), document.querySelector('.vfx').outerHTML.replace(/vs-sheet\d+/g, ''), document.querySelector('.vfx-card')?.outerHTML, frames]))
      vfx.skip()
    }
    CASES[i].last = was
    if (new Set(seen).size !== 1) fails.push(`${key} ${mode}${badge ? '' : ' без карточки'}: сцены различаются`)
  }
  return fails
}

// Режим «пауза»: нажатие не пропускает сцену, skip снаружи — пропускает; длительность как у sceneTime.
async function locked() {
  const { vfx, board, boardB, CASES } = lab, fails = []
  vfx.setMode('loud')
  for (const key of ['pause1', 'boom', 'gates2']) {
    lab.show(CASES.findIndex(c => c.key === key))
    vfx.dev.input = true
    let calls = 0
    const done = vfx.play({ ...lab.data, board, boardB, lock: true, settle: () => { calls++; lab.draw(lab.data.after, lab.data.rec) } })
    const run = vfx.dev.run
    if (Math.abs(run.lock - run.total) > 50) fails.push(`${key}: замок ${run.lock}, сцена ${run.total}`)
    dispatchEvent(new PointerEvent('pointerdown'))
    dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    if (calls || !vfx.active) fails.push(`${key}: нажатие пропустило сцену в режиме паузы`)
    vfx.skip()
    await done
    if (calls !== 1 || vfx.active) fails.push(`${key}: skip не завершил сцену`)
    vfx.dev.input = false
    vfx.clear()
  }
  // Обрыв связи: pause/resume замораживают сцену и пускают дальше с того же места; повторы и skip в паузе безопасны.
  for (const key of ['boom', 'shift2']) {
    lab.show(CASES.findIndex(c => c.key === key))
    let calls = 0
    const done = vfx.play({ ...lab.data, board, boardB, settle: () => { calls++; lab.draw(lab.data.after, lab.data.rec) } })
    const run = vfx.dev.run
    await new Promise(r => setTimeout(r, 200))
    vfx.pause(); vfx.pause()
    const a = run.at()
    await new Promise(r => setTimeout(r, 400))
    if (Math.abs(run.at() - a) > 1 || !vfx.active || !vfx.paused) fails.push(`${key}: пауза не держит сцену (${a} → ${run.at()})`)
    if (document.getAnimations().some(x => x.playState === 'running')) fails.push(`${key}: в паузе идут анимации`)
    vfx.resume(); vfx.resume()
    await new Promise(r => setTimeout(r, 300))
    if (!(run.at() > a + 100) || vfx.paused) fails.push(`${key}: после resume сцена стоит (${a} → ${run.at()})`)
    vfx.pause()
    vfx.skip()
    await done
    if (calls !== 1 || vfx.active) fails.push(`${key}: skip в паузе: settle ${calls} раз`)
    vfx.resume()
  }
  return fails
}

async function density(keys) {
  const { vfx, CASES } = lab, out = []
  vfx.setMode('loud')
  const look = () => [...document.querySelectorAll('.vfx *, .board')].map(e => { const c = getComputedStyle(e); return c.opacity + c.translate + c.scale + c.rotate + c.clipPath + c.strokeDashoffset + c.d })
  for (const key of keys) {
    lab.show(CASES.findIndex(c => c.key === key))
    lab.go()
    const r = vfx.dev.run
    if (!r) continue
    let min = Infinity, at = 0
    for (let i = 0; i < 8; i++) {
      // Лучшая точка из трёх внутри доли: доля «живая», если в ней есть момент с тремя движущимися элементами.
      let best = 0
      for (const q of [.2, .5, .8]) {
        const t = r.total * (i + q) / 8
        r.seek(t); const a = look(); r.seek(t + 40); const b = look()
        best = Math.max(best, a.filter((v, j) => v !== b[j]).length)
      }
      if (best < min) { min = best; at = i }
    }
    vfx.skip()
    out.push({ key, min, at })
  }
  return out
}

async function flashes(frames) {
  const img = await Promise.all(frames.map(src => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.src = 'data:image/png;base64,' + src })))
  const w = Math.min(200, img[0].width), hh = Math.round(w * img[0].height / img[0].width), cv = new OffscreenCanvas(w, hh), cx = cv.getContext('2d', { willReadFrequently: true })
  const lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }
  const L = img.map(i => { cx.drawImage(i, 0, 0, w, hh); const d = cx.getImageData(0, 0, w, hh).data, y = new Float32Array(w * hh); for (let k = 0; k < y.length; k++) y[k] = .2126 * lin(d[4 * k]) + .7152 * lin(d[4 * k + 1]) + .0722 * lin(d[4 * k + 2]); return y })
  let max = 0
  const ww = Math.round(w / 2), wh = Math.round(hh / 2)
  for (let ox = 0; ox + ww <= w; ox += Math.round(w / 4)) for (let oy = 0; oy + wh <= hh; oy += Math.round(hh / 4)) {
    const marks = []
    let lastDir = 0
    for (let f = 2; f < L.length; f++) {
      let up = 0, down = 0
      for (let y = oy; y < oy + wh; y++) for (let x = ox; x < ox + ww; x++) {
        const a = L[f - 2][y * w + x], b = L[f][y * w + x]
        if (Math.min(a, b) < .8 && Math.abs(b - a) >= .1) b > a ? up++ : down++
      }
      const area = ww * wh * .25, dir = up >= area ? 1 : down >= area ? -1 : 0
      if (dir && dir !== lastDir) marks.push(f * 33)
      if (dir) lastDir = dir
    }
    for (let i = 0; i < marks.length; i++) { let n = 0; for (let j = i; j < marks.length && marks[j] - marks[i] < 1000; j++) n++; max = Math.max(max, n) }
  }
  return { max }
}

async function fps(key) {
  const { vfx, CASES } = lab
  vfx.setMode('loud')
  lab.show(CASES.findIndex(c => c.key === key))
  const stamps = []
  let on = true
  const tick = t => { stamps.push(t); if (on) requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
  await new Promise(r => setTimeout(r, 100))
  stamps.length = 0
  await lab.go()
  on = false
  const gaps = stamps.slice(1).map((t, i) => t - stamps[i]).sort((a, b) => a - b)
  const span = stamps.at(-1) - stamps[0]
  return { fps: Math.round(1000 * (stamps.length - 1) / span), p95: Math.round(gaps[Math.floor(gaps.length * .95)] ?? 0) }
}
