// Режим «С умениями»: два браузера через локальный ретранслятор и игра за одним экраном.
// node test/e2e-powers.mjs [randomNet|randomLocal|dice|net|random|local|reactions|erased|side|sideSkip|sideMate|star|gates|bot|pause|mobile|drop] [--shots папка]
import { SETS, SET_KEYS } from '../src/core/sets.js'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { startRelay } from './relay.mjs'
const require = createRequire(import.meta.url)
let pw; try { pw = require('playwright') } catch { pw = require('playwright-core') }
const args = process.argv.slice(2), shots = args.includes('--shots') && args[args.indexOf('--shots') + 1]
const relay = await startRelay()
const url = 'file://' + path.resolve(process.env.DIST ?? 'dist', 'index.html')
const exe = '/opt/pw-browsers/chromium'
const browser = await pw.chromium.launch({ ...(existsSync(exe) ? {} : { channel: 'chrome' }), args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] })
const BIG = { width: 1240, height: 820 }, SMALL = { width: 900, height: 620 }

function watch(page) {
  page.setDefaultTimeout(8000)
  page.problems = []
  page.on('pageerror', e => page.problems.push(e.message))
  page.on('console', m => m.type() === 'error' && page.problems.push(m.text()))
  return page
}
async function open(query = '', name = '') {
  const ctx = await browser.newContext({ viewport: BIG }), page = watch(await ctx.newPage())
  await page.goto(url + query)
  if (name) await page.fill('#name', name)
  return page
}
const clean = p => assert.deepEqual(p.problems.filter(x => !/WebSocket|ERR_/.test(x)), [])
// Снимок в обычном и в самом маленьком окне. Заодно проверяем, что ничего не вылезло за край.
async function shot(p, name) {
  // Третий размер — содержимое самого маленького окна без рамки и заголовка.
  for (const [tag, size] of [['', BIG], [null, { width: 884, height: 580 }], ['-900', SMALL]]) {
    await p.setViewportSize(size)
    await p.waitForTimeout(260)
    const bad = await p.evaluate(() => [...document.querySelectorAll('.board, .strip, .panel, .panel .btn, .pw-b, .curtain .btn, .dr, .ef li')].filter(e => {
      const r = e.getBoundingClientRect(), wide = e.scrollWidth > e.clientWidth + 1 && !e.matches('.board, .ef li')
      return r.width && (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || (r.bottom > innerHeight + 1 && !e.closest('.power, .body')) || wide)
    }).map(e => e.className + ': ' + e.textContent.slice(0, 40)))
    assert.deepEqual(bad, [], `${name} ${size.width}×${size.height}: элементы не помещаются`)
    const cut = await p.evaluate(() => {
      const now = document.querySelector('.moves .now')?.getBoundingClientRect(), list = document.querySelector('.moves')?.getBoundingClientRect(), out = []
      if (now && (now.top < list.top || now.bottom > list.bottom)) out.push('текущий ход обрезан')
      if (document.scrollingElement.scrollHeight > innerHeight || scrollY) out.push('страница прокручивается')
      return out
    })
    assert.deepEqual(cut, [], `${name} ${size.width}×${size.height}`)
    if (shots && tag !== null) await p.screenshot({ path: path.join(shots, name + tag + '.png') })
  }
  await p.setViewportSize(BIG)
  await p.waitForTimeout(120)
}
const spot = async (p, sq, n = 0) => {
  const b = p.locator('.board').nth(n), box = await b.boundingBox(), flipped = (await b.locator('.squares .file').first().textContent()) === 'h'
  let x = sq.charCodeAt(0) - 97, y = 8 - sq[1]
  if (flipped) { x = 7 - x; y = 7 - y }
  return [box.x + (x + 0.5) * box.width / 8, box.y + (y + 0.5) * box.height / 8]
}
const click = async (p, sq, n) => p.mouse.click(...await spot(p, sq, n))
const move = async (p, uci, n) => { await click(p, uci.slice(0, 2), n); await click(p, uci.slice(2, 4), n) }
const btn = (p, name) => p.getByRole('button', { name, exact: true })
const power = (p, name) => p.locator('.pw-b', { has: p.getByText(name, { exact: true }) })
const count = (p, n) => p.waitForFunction(n => document.querySelectorAll('.moves button').length === n, n, { timeout: 8000 })
const pieces = (p, n = 0) => p.locator('.board').nth(n).locator('.layer .piece').count()
const boardsNow = (p, n) => p.waitForFunction(n => document.querySelectorAll('.board').length === n, n)
// Где стоят фигуры на самом деле: цвет и клетка, без оглядки на поворот доски.
const layout = p => p.evaluate(() => {
  const b = document.querySelector('.board'), flipped = b.querySelector('.squares .file').textContent === 'h'
  return [...b.querySelectorAll('.layer .piece')].map(e => {
    const [x, y] = e.style.transform.match(/-?[\d.]+/g).map(v => v / 100), c = flipped ? 7 - x : x, r = flipped ? y : 7 - y
    return e.firstChild.classList[1] + '@' + 'abcdefgh'[c] + (r + 1)
  }).sort().join(' ')
})
const until = async (p, want) => { for (let i = 0; i < 80; i++) { if (await layout(p) === want) return; await p.waitForTimeout(100) } assert.equal(await layout(p), want) }
const saved = (p, k) => p.evaluate(k => JSON.parse(localStorage.getItem('rokada.' + k)), k)
const calm = p => p.mouse.click(5, 5) // нажатие мимо всего завершает сцену
const ready = async (p, end = true) => { await p.locator('.curtain .btn').click(); await p.locator('.curtain').waitFor({ state: 'detached' }); if (end) await calm(p) }
const scenes = p => p.locator('.vfx').count()
const closeSets = async p => { await p.getByText(/Партия начинается|Ваш набор: /).waitFor(); await btn(p, 'Играть').click(); await p.locator('dialog').waitFor({ state: 'detached' }) }
const choose = async (p, key, name) => { await p.locator(`[data-set=${key}]`).click(); await btn(p, `Выбрать «${name}»`).click() }

async function startLocal(p, white, black) {
  await p.getByRole('button', { name: /Вдвоём/ }).click()
  await p.getByRole('radio', { name: 'С умениями' }).check()
  await btn(p, 'Начать').click()
  await ready(p); await choose(p, ...white)
  await ready(p); await choose(p, ...black)
  await ready(p)
}
// Обычные ходы за одним экраном: после каждого шторка.
async function play(p, line) {
  for (const uci of line.split(' ')) {
    const n = await p.locator('.moves button').count()
    await move(p, uci)
    await p.locator('.curtain').waitFor()
    await ready(p)
    await count(p, n + 1)
  }
}

async function net() {
  const q = '?relay=' + relay.url, a = await open(q, 'Аня'), b = await open(q, 'Боря')
  await a.getByRole('button', { name: /Создать партию/ }).click()
  await a.getByRole('radio', { name: 'С умениями' }).check()
  await a.getByRole('radio', { name: 'Белые' }).check()
  await btn(a, 'Создать и получить код').click()
  const id = await a.locator('[data-code]').getAttribute('data-code')
  await b.getByRole('button', { name: /Войти по коду/ }).click()
  await b.fill('#code', id)
  await btn(b, 'Подключиться').click()
  for (const p of [a, b]) await p.locator('.sp').waitFor({ timeout: 45000 })
  assert.equal(await a.locator('.sp-card').count(), SET_KEYS.length)
  await a.locator('[data-set=charge]').click()
  await shot(a, 'pick')
  await btn(a, 'Выбрать «Killer Queen»').click()
  await a.getByText('Ждём выбор соперника').waitFor()
  await b.getByText('набор готов').waitFor()
  assert.ok(!JSON.stringify(await saved(b, 'session')).includes('charge'), 'выбор раскрыт раньше времени')
  await choose(b, 'pause', 'The World')
  for (const p of [a, b]) {
    await p.getByText('Партия начинается').waitFor()
    assert.match(await p.locator('dialog').innerText(), p === a ? /Killer Queen[\s\S]*Скрыт до его/ : /The World[\s\S]*Скрыт до его/)
    assert.doesNotMatch(await p.locator('body').innerText(), p === a ? /The World/ : /Killer Queen/)
  }
  await shot(a, 'sets')
  for (const p of [a, b]) await closeSets(p)
  let n = 0
  const both = async () => { n++; await count(a, n); await count(b, n) }
  const go = async line => { for (const uci of line.split(' ')) { await move(n % 2 ? b : a, uci); await both() } }
  await go('e2e4 e7e5')
  // обычные ходы возвращаются по согласию
  await btn(a, 'Вернуть ход').click(); await btn(b, 'Согласиться').click()
  n = 0; await count(a, 0); await count(b, 0)
  await go('e2e4 e7e5 g1f3 b8c6 a2a3 a7a6')
  // звезда закрыта, пока потери меньше 13 очков
  assert.match(await power(a, 'Bites the Dust').innerText(), /0 из 13/)
  assert.equal(await power(a, 'Bites the Dust').getAttribute('aria-disabled'), 'true')
  await power(a, 'Первая бомба').click()
  await a.getByText('Выберите свою фигуру или пустое поле').waitFor()
  await shot(a, 'target')
  await click(a, 'd2')
  await a.keyboard.press('Escape'); await a.getByText('Выберите свою фигуру или пустое поле').waitFor()
  await btn(a, 'Отмена').click()
  await count(a, n); await count(b, n)
  assert.equal(await power(a, 'Первая бомба').getAttribute('data-state'), 'ready')
  assert.equal(await a.locator('.fx-badge').count(), 0)
  await power(a, 'Первая бомба').click(); await click(a, 'd2'); await move(a, 'd2d4')
  await btn(a, 'Шаг назад').click(); await move(a, 'd2d4')
  const mined = await layout(a), start = mined.replace('pc-w@d4', 'pc-w@d2').split(' ').sort().join(' ')
  // Пока у соперника идёт сцена, собираем всё, что появляется на его доске.
  await b.evaluate(() => {
    window.seen = []
    new MutationObserver(list => { for (const m of list) { for (const x of m.addedNodes) window.seen.push(x.outerHTML ?? ''); if (m.type === 'attributes') window.seen.push(m.target.outerHTML) } })
      .observe(document.querySelector('.boards'), { childList: true, subtree: true, attributes: true })
  })
  await btn(a, 'Подтвердить').click(); await both()
  await b.getByText('Соперник раскрыл набор: Killer Queen').waitFor()
  assert.match(await a.locator('.strip').nth(0).innerText(), /Набор скрыт/)
  // под указателем появилось умение, но описание ждёт движения мыши
  await a.waitForTimeout(600)
  assert.equal(await a.evaluate(() => [...document.querySelectorAll('.pw-tip')].filter(e => getComputedStyle(e).visibility === 'visible').length), 0)
  await until(a, mined); await until(b, mined)
  await a.locator('[data-kind=mine]').waitFor()
  assert.doesNotMatch(await b.evaluate(() => window.seen.join('\n')), /data-kind="mine"|"mine"|мина|(?:data-sq|data-cell)/i)
  // соперник знает о мине, но не видит, где она
  assert.equal(await b.locator('[data-kind=mine]').count(), 0)
  assert.match(await b.locator('.moves').innerText(), /Мина\sпоставлена\s·\sd4/)
  assert.match(await b.locator('.ef').innerText(), /Мина соперника · клетка скрыта/)
  assert.doesNotMatch(await b.locator('.power').innerText(), /взорвётся/)
  assert.equal((await saved(b, 'session')).snap.moves.at(-1).k[0], null)
  assert.equal(await power(a, 'Первая бомба').getAttribute('data-state'), 'wait')
  assert.ok(await btn(a, 'Вернуть ход').isDisabled())
  assert.equal(await btn(a, 'Вернуть ход').getAttribute('title'), 'В последних ходах было умение')
  await shot(a, 'game')
  await power(a, 'Bites the Dust').hover()
  await a.waitForTimeout(500)
  const over = await a.evaluate(() => {
    const t = document.querySelectorAll('.pw-tip')[2], r = t.getBoundingClientRect(), hit = e => { const q = e.getBoundingClientRect(); return q.top < r.bottom && q.bottom > r.top }
    return [getComputedStyle(t).visibility, getComputedStyle(t).opacity, ...[...document.querySelectorAll('.nav, .info, .actions, .ef')].filter(hit).map(e => e.className)]
  })
  assert.deepEqual(over, ['visible', '1'], 'описание умения перекрывает панель')
  await shot(a, 'game-tip')
  await a.mouse.move(5, 5)
  await move(b, 'e5d4'); await both()
  // клик посреди сцены сразу показывает итог
  const blown = start.split(' ').filter(x => !['pc-w@d2', 'pc-b@e5', 'pc-w@e4'].includes(x)).join(' ')
  await a.waitForTimeout(150)
  await a.mouse.click(5, 5)
  assert.equal(await layout(a), blown)
  await until(b, blown)
  for (const p of [a, b]) {
    await p.waitForFunction(() => document.querySelectorAll('.layer .piece').length === 29)
    await p.locator('.events', { hasText: 'Взрыв: d4' }).waitFor()
  }
  assert.ok(await btn(b, 'Вернуть ход').isDisabled())
  // незавершённый выбор переживает перезагрузку
  await move(a, 'f3e5'); await both()
  await power(b, 'Подготовка').click(); await click(b, 'f8')
  await b.getByText('Выберите соседнее поле').waitFor()
  await b.reload()
  await a.locator('.opening', { hasText: 'Нет связи' }).waitFor({ timeout: 30000 })
  await shot(a, 'lost')
  await btn(b, 'Вернуться').click()
  await b.getByText('Выберите соседнее поле').waitFor({ timeout: 45000 })
  await click(b, 'e7'); await move(b, 'c6e5'); await btn(b, 'Подтвердить').click(); await both()
  assert.match(await a.locator('.moves').innerText(), /Подготовка/)
  await btn(b, 'Сдаться').click(); await btn(b, 'Точно?').click()
  await a.getByText('Победа', { exact: true }).waitFor()
  await a.getByText('Наборы: Аня — Killer Queen, Боря — The World').waitFor()
  await shot(a, 'result')
  await btn(a, 'Реванш').click(); await btn(b, 'Согласиться').click()
  for (const p of [a, b]) { await p.locator('.sp').waitFor(); clean(p) }
}

async function local() {
  const p = await open()
  // доска с показательной партией не задерживает клавишу Tab
  assert.deepEqual(await p.evaluate(() => { const b = document.querySelector('.board'); return [b.tabIndex, b.getAttribute('role')] }), [-1, 'img'])
  await p.getByRole('button', { name: /Вдвоём/ }).click()
  await p.getByRole('radio', { name: 'С умениями' }).check()
  await shot(p, 'setup')
  await btn(p, 'Начать').click()
  await shot(p, 'curtain')
  await ready(p); await choose(p, 'charge', 'Killer Queen')
  await p.getByText('Чёрные выбирают набор').waitFor()
  // перезагрузка посреди выбора наборов: чужой выбор остаётся скрытым
  await p.reload()
  await btn(p, 'Продолжить').click()
  assert.doesNotMatch(await p.locator('body').innerText(), /Killer Queen/)
  await ready(p); await p.locator('[data-set=foresight]').click()
  await p.reload(); await btn(p, 'Продолжить').click(); await ready(p)
  await btn(p, 'Выбрать «King Crimson»').click()
  await p.getByText('Набор соперника скрыт до его первого умения').waitFor()
  await ready(p)
  assert.match(await p.locator('.strip').nth(0).innerText(), /Набор скрыт/)
  assert.doesNotMatch(await p.locator('body').innerText(), /King Crimson/)
  await play(p, 'e2e4 e7e5')
  await btn(p, 'Вернуть ход').click(); await p.getByText('Ход чёрных').first().waitFor(); await ready(p); await count(p, 1)
  await play(p, 'e7e5 g1f3 b8c6 a2a3 a7a6')
  await power(p, 'Первая бомба').click(); await click(p, 'd2')
  await p.reload()
  await btn(p, 'Продолжить').click()
  assert.equal(await p.locator('[data-kind=mine], .dr').count(), 0)
  await ready(p)
  await p.getByText('Сделайте').or(p.getByText('Выберите обычный ход')).first().waitFor()
  await move(p, 'd2d4'); await btn(p, 'Подтвердить').click()
  await p.locator('.curtain').waitFor()
  assert.equal(await p.locator('[data-kind=mine]').count(), 0)
  assert.ok(await p.evaluate(() => document.getElementById('app').inert))
  await ready(p); await count(p, 7)
  assert.equal(await p.locator('[data-kind=mine]').count(), 0)
  assert.ok(await btn(p, 'Вернуть ход').isDisabled())
  assert.match(await p.locator('.ef').innerText(), /Мина соперника · клетка скрыта/)
  // предварительный показ не выдаёт чужую мину
  await power(p, 'Эпитафия').click(); await click(p, 'f3'); await move(p, 'e5d4')
  assert.equal(await pieces(p), 31)
  assert.equal(await btn(p, 'Вернуть ход').getAttribute('title'), 'Сначала закончите или отмените умение')
  await btn(p, 'Подтвердить').click()
  // получивший устройство видит сцену хода соперника, нажатие на умение её прерывает и срабатывает
  await ready(p, false); await count(p, 8)
  await p.getByText('Чёрные раскрыли набор: King Crimson').waitFor()
  if (shots) await p.screenshot({ path: path.join(shots, 'unveil.png') })
  await p.waitForTimeout(80)
  assert.equal(await scenes(p) > 0, true, 'после шторки нет сцены')
  assert.equal(await p.locator('.board [data-kind=forecast]').count(), 0)
  await btn(p, 'Наборы').click(); await p.locator('dialog').waitFor()
  await btn(p, 'Закрыть').click()
  assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Наборы')
  assert.equal(await scenes(p), 0)
  assert.match(await p.locator('.sb-box').allInnerTexts().then(t => t.join(' | ')), /King Crimson/, 'после раскрытия метка чёрных осталась скрытой')
  assert.equal(await pieces(p), 29)
  // Шаги в обе стороны показывают сцену, длинные переходы — эффект перемотки.
  const end = await layout(p)
  await btn(p, 'Ход назад').click(); await p.waitForFunction(() => !document.querySelector('.vfx')); assert.equal(await pieces(p), 32)
  await btn(p, 'Ход вперёд').click(); await p.waitForTimeout(80); assert.equal(await scenes(p) > 0, true, 'шаг вперёд без сцены')
  await until(p, end); await p.waitForFunction(() => !document.querySelector('.vfx'))
  await btn(p, 'В начало').click(); await btn(p, 'К текущей позиции').click(); await p.waitForTimeout(80); assert.ok(await scenes(p) > 0)
  await btn(p, 'Повторить сцену').click(); await p.waitForTimeout(80); assert.equal(await scenes(p) > 0, true, 'повтор без сцены')
  await calm(p); assert.equal(await layout(p), end)
  await btn(p, 'Ход назад').click(); await btn(p, 'Ход назад').click()
  assert.ok(await btn(p, 'Повторить сцену').isDisabled())
  await btn(p, 'К текущей позиции').click()
  assert.equal(await p.locator('.board [data-kind=forecast]').count(), 0)
  clean(p)
}

async function reactions() {
  for (const forecast of [true, false]) {
    const p = await open('?unlock=1')
    await startLocal(p, ['foresight', 'King Crimson'], ['pause', 'The World'])
    await play(p, 'e2e4 d7d5')
    if (forecast) {
      await power(p, 'Эпитафия').click()
      await click(p, 'd5'); await move(p, 'g1f3')
      await btn(p, 'Подтвердить').click(); await ready(p)
      assert.equal(await p.locator('.board [data-kind="foresight.mark"]').count(), 0)
    } else await play(p, 'g1f3')
    await play(p, 'd5e4')
    if (forecast) {
      await power(p, 'Эпитафия').click()
      await p.getByRole('button', { name: /Спасти: Пешка/ }).click()
      await click(p, 'c4')
    } else {
      await power(p, 'Стирание времени').click(); await click(p, 'e4')
      await btn(p, 'Пешка · e4').click(); await click(p, 'b4')
      await btn(p, 'Переместить фигуру').click()
      await click(p, 'b1'); await click(p, 'd3')
    }
    await move(p, forecast ? 'b1c3' : 'd3f4')
    await btn(p, 'Подтвердить').click(); await ready(p)
    await count(p, 5)
    assert.equal(await pieces(p), 32)
    assert.match(await layout(p), forecast ? /@c4/ : /@b4/)
    if (!forecast) assert.match(await layout(p), /@f4/)
    clean(p)
  }
}

async function erased() {
  const p = await open('?unlock=1')
  await startLocal(p, ['foresight', 'King Crimson'], ['pause', 'The World'])
  await power(p, 'Стёртое время').click()
  await click(p, 'b1'); await click(p, 'c4')
  await btn(p, 'Переместить фигуру').click()
  await click(p, 'g1'); await click(p, 'd4')
  await move(p, 'c4e5')
  await boardsNow(p, 1)
  await shot(p, 'erased-time')
  await btn(p, 'Подтвердить').click(); await ready(p); await count(p, 1)
  assert.match(await p.locator('.moves').innerText(), /Стёртое время/)
  await move(p, 'e7e6'); await ready(p); await count(p, 2)
  clean(p)
}

async function side() {
  const p = await open('?unlock=1')
  await startLocal(p, ['parallel', 'D4C'], ['pause', 'The World'])
  await play(p, 'b1c3 e7e6 c3d5 e6d5')
  await power(p, 'Боковая линия').click()
  assert.equal(await p.locator('.rb .mb-on').count(), 1)
  await shot(p, 'side-start')
  await move(p, 'c3b5', 1)
  await btn(p, 'Подтвердить').click(); await ready(p)
  await move(p, 'a7a5'); await p.getByText('Теперь сходите на доске B').waitFor()
  await shot(p, 'side-two')
  await move(p, 'h7h6', 1); await btn(p, 'Подтвердить').click(); await ready(p)
  await move(p, 'h2h3'); await move(p, 'h2h3', 1); await btn(p, 'Подтвердить').click(); await ready(p)
  await move(p, 'h7h6'); await move(p, 'h6h5', 1); await btn(p, 'Подтвердить').click(); await ready(p)
  await power(p, 'Двойник').hover(); await p.waitForTimeout(600)
  await shot(p, 'side-offer')
  await btn(p, 'Перенести фигуры с доски B').click()
  await click(p, 'b5', 1)
  await btn(p, 'Завершить выбор').click()
  await move(p, 'a2a3')
  await shot(p, 'side-gift')
  await btn(p, 'Подтвердить').click(); await ready(p)
  assert.equal(await p.locator('.board').count(), 1)
  assert.match(await p.locator('.moves').innerText(), /Перенос:/)
  assert.equal(await pieces(p), 32)
  clean(p)
}

// Перенос не выбран: причина закрытия доски B остаётся в панели, а не мелькает.
async function sideSkip() {
  const p = await open('?unlock=1')
  // время показа меряем в самой странице, чтобы нагрузка на тест не мешала
  await p.evaluate(() => {
    const born = new Map()
    window.lives = []
    new MutationObserver(list => {
      for (const x of list) {
        if (!x.target.matches('.toasts')) continue
        for (const n of x.addedNodes) born.set(n, performance.now())
        for (const n of x.removedNodes) window.lives.push(performance.now() - born.get(n))
      }
    }).observe(document.documentElement, { childList: true, subtree: true })
  })
  const why = p.locator('.events', { hasText: 'Доска B закрыта: перенос не выбран' })
  await startLocal(p, ['parallel', 'D4C'], ['pause', 'The World'])
  await play(p, 'b1c3 e7e6 c3d5 e6d5')
  await power(p, 'Боковая линия').click(); await move(p, 'c3b5', 1)
  await btn(p, 'Подтвердить').click(); await ready(p); await boardsNow(p, 2)
  // сообщение о раскрытии живёт не меньше трёх секунд и ждёт, пока на него наведён указатель
  const note = p.locator('.toasts p', { hasText: 'раскрыли набор' })
  await note.waitFor(); await note.hover()
  await p.waitForTimeout(5000); assert.equal(await note.count(), 1, 'сообщение исчезло под указателем')
  await p.mouse.move(5, 5); await note.waitFor({ state: 'detached' })
  for (const x of ['a7a5 h7h6', 'h2h3 h2h3', 'h7h6 h6h5']) {
    const [a, b] = x.split(' ')
    await move(p, a); await move(p, b, 1); await btn(p, 'Подтвердить').click(); await ready(p)
  }
  await p.locator('.events', { hasText: 'Доска B доиграна: можно перенести фигуру' }).waitFor()
  await shot(p, 'side-last')
  await move(p, 'a2a3'); await ready(p)
  await boardsNow(p, 1)
  await p.waitForTimeout(5000)
  assert.ok(await why.isVisible(), 'причина закрытия доски B пропала')
  await shot(p, 'side-closed')
  const lives = await p.evaluate(() => window.lives)
  assert.ok(lives.length && lives.every(t => t >= 3000), `время показа сообщений: ${lives}`)
  assert.match(await p.locator('.moves .now').getAttribute('title'), /перенос не выбран/)
  await play(p, 'b7b6'); assert.ok(await why.isVisible(), 'владелец не увидел причину после шторки')
  await play(p, 'b2b3'); assert.equal(await why.count(), 0)
  clean(p)
}

// Мат на второй доске: игра предупреждает, но не запрещает.
async function sideMate() {
  const p = await open('?unlock=1'), warn = p.getByText('Вторая доска сразу закроется: на ней мат или пат. Звезда будет потрачена')
  await startLocal(p, ['pause', 'The World'], ['parallel', 'D4C'])
  await play(p, 'f2f3 e7e5 g2g4 a7a6 a2a3')
  await power(p, 'Боковая линия').click()
  await move(p, 'h7h6', 1); await btn(p, 'Подтвердить').waitFor(); assert.equal(await warn.count(), 0)
  await btn(p, 'Шаг назад').click()
  await move(p, 'd8h4', 1); await warn.waitFor()
  await shot(p, 'side-mate')
  await btn(p, 'Подтвердить').click(); await ready(p); await count(p, 6)
  await boardsNow(p, 1)
  await p.locator('.events', { hasText: 'Доска B сразу закрыта: на ней мат или пат' }).waitFor()
  clean(p)
}

// Звезда открывается с 8-го собственного хода, и узнаёт об этом её владелец после шторки.
async function star() {
  const p = await open()
  await startLocal(p, ['repair', 'Crazy Diamond'], ['shift', 'The Hand'])
  await play(p, 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 b1c3 g8f6 d2d3 d7d6 c1g5 c8g4 a2a3')
  await move(p, 'a7a6'); await p.locator('.curtain').waitFor()
  assert.equal(await p.locator('.toasts p').count(), 0)
  await ready(p)
  await p.getByText('Звезда открыта', { exact: true }).waitFor()
  if (shots) await p.screenshot({ path: path.join(shots, 'toast.png') })
  assert.deepEqual(await p.evaluate(() => {
    const t = document.querySelector('.toasts p').getBoundingClientRect(), hit = e => { const r = e.getBoundingClientRect(); return r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top }
    return [...document.querySelectorAll('.clock, .nm, .board')].filter(hit).map(e => e.className)
  }), [], 'сообщение закрывает часы, имена или доску')
  await btn(p, 'Наборы').click()
  assert.match(await p.locator('dialog').innerText(), /Звезда открыта\.[\s\S]*Звезда открыта\./)
  await btn(p, 'Закрыть').click()
  await btn(p, 'Настройки').click()
  await p.getByRole('radio', { name: 'Спокойные' }).check()
  assert.equal((await saved(p, 'prefs')).fx, 'calm')
  await btn(p, 'Закрыть').click()
  await power(p, 'Сборка').click(); await click(p, 'b2'); await click(p, 'g1')
  await btn(p, 'Подтвердить').click(); await ready(p); await count(p, 9)
  clean(p)
}
// Ход через ворота: клик по выходу, при двух способах игра спрашивает.
async function gates() {
  const p = await open('?unlock=1')
  await startLocal(p, ['gates', 'Sticky Fingers'], ['gravity', 'Echoes ACT 3'])
  await power(p, 'Ворота').click(); await click(p, 'c3'); await click(p, 'a3')
  await move(p, 'b1a3')
  await p.getByRole('button', { name: /Через ворота/ }).click()
  await shot(p, 'gates')
  await btn(p, 'Подтвердить').click(); await ready(p, false); await count(p, 1)
  // нажатие на умение посреди сцены и завершает её, и срабатывает
  await p.waitForTimeout(80); assert.ok(await scenes(p) > 0)
  assert.match(await p.locator('.moves').innerText(), /c3→a3/)
  await power(p, 'Поле тяжести').click(); await p.getByText('Выберите правый верхний угол').waitFor()
  const mid = await spot(p, 'd4'); await p.mouse.move(...mid)
  await p.waitForTimeout(100)
  await shot(p, 'field-aim')
  await p.mouse.move(mid[0] + 2, mid[1])
  assert.equal(await p.locator('.board .af').count(), 4)
  await click(p, 'd4')
  // подсказка, показ под указателем и решение движка говорят об одном квадрате: d4–e5
  assert.match(await p.locator('.board .fx-zone').getAttribute('title'), /тяжести/)
  await move(p, 'e7e5')
  await btn(p, 'Подтвердить').click(); await ready(p)
  assert.equal(await p.locator('.fx-zone').count(), 1)
  assert.match(await p.locator('.ef').innerText(), /d4–e5/)
  await shot(p, 'field')
  clean(p)
}

async function random() {
  const ps = await Promise.all(['Вера', 'Глеб'].map(n => open('?relay=' + relay.url, n)))
  for (const p of ps) {
    await p.getByRole('button', { name: /Случайный соперник/ }).click()
    await p.getByRole('radio', { name: 'С умениями' }).check()
    await btn(p, 'Искать соперника').click()
  }
  for (const p of ps) { await p.locator('.sp').waitFor({ timeout: 50000 }); clean(p) }
}

// Случайные наборы: выбора нет, каждый видит свой набор, чужой скрыт.
const NAMES = SET_KEYS.map(k => SETS[k].name)
const mineOf = async p => (await p.getByText(/^Ваш набор: /).innerText()).replace('Ваш набор: ', '')
async function randomNet() {
  const q = '?relay=' + relay.url, a = await open(q, 'Аня'), b = await open(q, 'Боря')
  await a.getByRole('button', { name: /Создать партию/ }).click()
  await a.getByRole('radio', { name: 'С умениями' }).check()
  await a.getByRole('radio', { name: 'Случайно' }).first().check()
  assert.equal((await saved(a, 'prefs')).picks, 'random')
  await shot(a, 'random-setup')
  await btn(a, 'Создать и получить код').click()
  const id = await a.locator('[data-code]').getAttribute('data-code')
  await b.getByRole('button', { name: /Войти по коду/ }).click()
  await b.fill('#code', id); await btn(b, 'Подключиться').click()
  const start = async () => {
    for (const p of [a, b]) {
      await p.locator('dialog').waitFor({ timeout: 45000 })
      assert.equal(await p.locator('.sp').count(), 0)
      assert.ok(NAMES.includes(await mineOf(p)))
      assert.match(await p.locator('dialog').innerText(), /Скрыт до его первого умения/)
      assert.match(await p.locator('.strip').nth(0).innerText(), /Набор скрыт/)
    }
  }
  await start()
  await b.getByText('Создатель партии выбрал случайные наборы.').waitFor()
  await shot(b, 'random-start')
  await b.setViewportSize(SMALL)
  const go = await btn(b, 'Играть').boundingBox(); assert.ok(go.y + go.height <= SMALL.height, 'кнопка начала не видна')
  await b.setViewportSize(BIG)
  for (const p of [a, b]) await closeSets(p)
  await btn(b, 'Сдаться').click(); await btn(b, 'Точно?').click()
  await a.getByText(/^Наборы: (Аня|Боря) — /).waitFor()
  await btn(a, 'Реванш').click(); await btn(b, 'Согласиться').click()
  await start()
  for (const p of [a, b]) await closeSets(p)
  // мат стороне со скрытым набором объявляет её программа, в конце открыты оба набора
  const white = (await a.locator('.squares .file').first().textContent()) === 'h' ? b : a, black = white === a ? b : a
  let n = 0
  for (const uci of 'f2f3 e7e5 g2g4 d8h4'.split(' ')) { await move(n % 2 ? black : white, uci); n++; await count(a, n); await count(b, n) }
  await black.getByText('Победа', { exact: true }).waitFor(); await white.getByText('Поражение', { exact: true }).waitFor()
  for (const p of [a, b]) {
    await p.getByText('Мат', { exact: true }).waitFor()
    assert.doesNotMatch(await p.locator('.both').innerText(), /не раскрыт/)
  }
  for (const p of [a, b]) clean(p)
}
async function randomLocal() {
  const p = await open()
  await p.getByRole('button', { name: /Вдвоём/ }).click()
  await p.getByRole('radio', { name: 'С умениями' }).check()
  await p.getByRole('radio', { name: 'Случайно' }).check()
  await btn(p, 'Начать').click(); await ready(p)
  const white = await mineOf(p)
  assert.equal(await p.locator('.sp').count(), 0)
  await shot(p, 'random-local')
  await btn(p, 'Играть').click()
  assert.equal(await p.getByText(/^Ваш набор: /).count(), 0)
  // перезагрузка не раздаёт наборы заново
  const dealt = (await saved(p, 'local')).picks
  await p.reload(); await btn(p, 'Продолжить').click(); await ready(p)
  assert.deepEqual((await saved(p, 'local')).picks, dealt)
  const black = await mineOf(p)
  await btn(p, 'Играть').click(); await ready(p)
  const strips = () => Promise.all([0, 1].map(i => p.locator('.strip').nth(i).innerText()))
  let [top, bottom] = await strips()
  assert.match(top, /Набор скрыт/); assert.ok(bottom.includes(white))
  await play(p, 'e2e4'); [top, bottom] = await strips()
  assert.match(top, /Набор скрыт/); assert.ok(bottom.includes(black))
  await btn(p, 'Сдаться').click(); await btn(p, 'Точно?').click()
  await p.getByText(`Наборы: Белые — ${white}, Чёрные — ${black}`).waitFor()
  await btn(p, 'Ещё партия').click(); await ready(p); await mineOf(p)
  clean(p)
}
// Карточка «Случайный набор» показывает выпавший набор до подтверждения. Старое сохранение не роняет игру.
async function dice() {
  const p = await open()
  await p.evaluate(() => localStorage.setItem('rokada.session', JSON.stringify({ role: 'host', code: 'ABCDEFGH', peerName: 'Боря', mode: 'power', phase: 'play', matchNo: 1, hostColor: 'w', score: { host: 0, guest: 0 }, snap: { tc: null, power: { sets: { w: 'charge', b: 'pause' } }, moves: [], moveClocks: [], clocks: null, result: null } })))
  await p.reload()
  await btn(p, 'Вернуться').click()
  await p.getByText('Сохранённая партия от прежней версии, начните новую').waitFor()
  assert.equal(await saved(p, 'session'), null)
  await p.getByRole('button', { name: /Вдвоём/ }).click()
  await p.getByRole('radio', { name: 'С умениями' }).check()
  await btn(p, 'Начать').click(); await ready(p)
  assert.ok(await btn(p, 'Выберите набор').isDisabled())
  await p.locator('.dice').click()
  const name = (await p.locator('.dice small').innerText()).match(/«(.+)»/)[1]
  await p.locator('.sp-card.on', { hasText: name }).waitFor()
  await shot(p, 'dice')
  await btn(p, `Выбрать «${name}»`).click()
  await p.getByText('Чёрные выбирают набор').waitFor()
  clean(p)
}

// Партия с ботом: ответ, возврат хода, сохранение, сдача, реванш. Обычные правила и наборы.
async function bot() {
  const p = await open(), title = p.locator('.info .opening')
  const start = async (mode, color) => {
    await p.getByRole('button', { name: /Играть с ботом/ }).click()
    await p.getByRole('radio', { name: mode }).check()
    await p.getByRole('radio', { name: 'Лёгкий' }).check()
    await p.getByRole('radio', { name: color }).check()
    if (mode === 'С умениями') { await p.getByRole('radio', { name: 'На выбор' }).check(); await p.getByRole('radio', { name: 'Можно пропустить' }).check() }
    await btn(p, 'Начать партию').click()
  }
  await start('Классика', 'Белые')
  await move(p, 'e2e4'); await p.getByText('Бот думает…').waitFor(); await count(p, 2)
  await btn(p, 'Вернуть ход').click(); await count(p, 0)
  await move(p, 'd2d4'); await count(p, 2)
  await btn(p, 'В меню').click()
  await btn(p, 'Играть дальше').click(); await count(p, 2)
  await btn(p, 'Сдаться').click(); await btn(p, 'Точно?').click()
  await p.getByText('Вы сдались').waitFor()
  await btn(p, 'Реванш').click(); await count(p, 1) // цвета поменялись, бот начинает сам
  await btn(p, 'В меню').click(); await btn(p, 'Удалить').click(); await btn(p, 'Точно удалить?').click()
  await start('С умениями', 'Чёрные')
  await choose(p, 'pause', 'The World')
  await count(p, 1)
  assert.equal(await p.locator('.strip .sb.none').count(), 1, 'набор бота показан раньше времени')
  await shot(p, 'bot')
  for (const [n, uci] of [[1, 'a7a6'], [3, 'h7h6'], [5, 'b7b6']]) {
    await title.getByText('Ваш ход').waitFor(); await calm(p)
    await move(p, uci); await p.waitForFunction(n => document.querySelectorAll('.moves button').length >= n, n + 2)
  }
  clean(p)
}

// Эффекты ставят игру на паузу: сцену не пропустить, часы стоят, ходить нельзя.
async function pause() {
  const p = await open('?unlock=1'), clock = () => p.locator('.clock.on').textContent(), hold = p.locator('.clock[data-hold]')
  await p.getByRole('button', { name: /Вдвоём/ }).click()
  await p.getByRole('radio', { name: 'С умениями' }).check()
  await p.getByRole('radio', { name: 'Ставят игру на паузу' }).check()
  await btn(p, 'Начать').click()
  await ready(p); await choose(p, 'parallel', 'D4C')
  await ready(p); await choose(p, 'pause', 'The World')
  await ready(p)
  await play(p, 'b1c3 e7e6 c3d5 e6d5')
  await power(p, 'Боковая линия').click(); await move(p, 'c3b5', 1)
  await btn(p, 'Подтвердить').click()
  await p.waitForTimeout(300); assert.equal(await scenes(p) > 0, true); await calm(p)
  assert.equal(await p.locator('.curtain').count(), 0, 'сцена пропущена нажатием')
  await p.locator('.curtain').waitFor({ timeout: 15000 })
  await p.locator('.curtain .btn').click(); await hold.waitFor()
  assert.match(await hold.getAttribute('data-hold'), /^Пауза: эффект · \d,\d с$/)
  const was = await clock(); await p.waitForTimeout(500)
  if (shots) await p.screenshot({ path: path.join(shots, 'pause.png') })
  await calm(p); await move(p, 'a7a6')
  assert.ok(await scenes(p) > 0, 'сцена пропущена нажатием')
  assert.ok(await power(p, 'Подготовка').getAttribute('aria-disabled'), 'умение доступно во время сцены')
  assert.ok(await btn(p, 'Сдаться').isEnabled())
  assert.equal(await clock(), was, 'часы идут во время сцены')
  await hold.waitFor({ state: 'detached', timeout: 15000 })
  assert.equal(await p.locator('.moves button').count(), 5)
  await boardsNow(p, 2) // доски встают в итог с последним кадром сцены
  await move(p, 'a7a6'); await move(p, 'h7h6', 1); await btn(p, 'Подтвердить').click()
  await p.locator('.curtain').waitFor({ timeout: 15000 })
  assert.equal(await p.locator('.moves button').count(), 6)
  clean(p)
}

// Обрыв связи посреди сцены: сцена замирает и ждёт, связь вернулась — доигрывает; уход в меню её снимает.
async function drop() {
  const q = '?relay=' + relay.url, a = await open(q, 'Аня'), b = await open(q, 'Боря')
  await a.getByRole('button', { name: /Создать партию/ }).click()
  await a.getByRole('radio', { name: 'С умениями' }).check()
  await a.getByRole('radio', { name: 'Белые' }).check()
  await btn(a, 'Создать и получить код').click()
  const id = await a.locator('[data-code]').getAttribute('data-code')
  await b.getByRole('button', { name: /Войти по коду/ }).click()
  await b.fill('#code', id)
  await btn(b, 'Подключиться').click()
  for (const p of [a, b]) await p.locator('.sp').waitFor({ timeout: 45000 })
  await choose(a, 'charge', 'Killer Queen'); await choose(b, 'pause', 'The World')
  for (const p of [a, b]) await closeSets(p)
  let n = 0
  const both = async () => { n++; await count(a, n); await count(b, n) }
  for (const [p, uci] of [[a, 'e2e4'], [b, 'e7e5'], [a, 'g1f3'], [b, 'b8c6'], [a, 'a2a3'], [b, 'a7a6']]) { await move(p, uci); await both() }
  await power(a, 'Первая бомба').click(); await click(a, 'd2'); await move(a, 'd2d4')
  await btn(a, 'Подтвердить').click(); await both()
  await b.locator('.vfx').first().waitFor({ timeout: 4000 })
  await a.reload()
  await b.locator('.opening', { hasText: 'Нет связи' }).waitFor({ timeout: 30000 })
  assert.ok(await scenes(b) > 0, 'сцена кончилась до обрыва: проверка ничего не покажет')
  // Без паузы сцена кончилась бы за пару секунд; замороженная ждёт связи.
  await b.waitForTimeout(4000)
  assert.ok(await scenes(b) > 0, 'сцена не замерла при обрыве')
  await btn(a, 'Вернуться').click()
  await b.locator('.opening', { hasText: 'Нет связи' }).waitFor({ state: 'detached', timeout: 45000 })
  await b.waitForFunction(() => !document.querySelector('.vfx'), null, { timeout: 15000 })
  await b.locator('.events', { hasText: 'Мина' }).first().waitFor().catch(() => {})
  // Второй обрыв без сцены и уход в меню: следующая сцена не стоит замороженной.
  await move(b, 'h7h6'); n++; await count(b, n); await count(a, n)
  await a.reload()
  await b.locator('.opening', { hasText: 'Нет связи' }).waitFor({ timeout: 30000 })
  await btn(b, 'В меню').click()
  await b.getByText('Незаконченная партия:').waitFor()
  await b.getByRole('button', { name: /Вдвоём/ }).click()
  await b.getByRole('radio', { name: 'С умениями' }).check()
  await btn(b, 'Начать').click()
  await ready(b); await choose(b, 'charge', 'Killer Queen')
  await ready(b); await choose(b, 'pause', 'The World')
  await ready(b)
  await play(b, 'e2e4 e7e5 g1f3 b8c6 a2a3 a7a6')
  await power(b, 'Первая бомба').click(); await click(b, 'd2'); await move(b, 'd2d4'); await btn(b, 'Подтвердить').click()
  await b.locator('.curtain').waitFor({ timeout: 15000 }); await ready(b, false)
  await b.locator('.vfx').first().waitFor({ timeout: 4000 })
  await b.waitForFunction(() => !document.querySelector('.vfx'), null, { timeout: 8000 })
  clean(b)
}

// Телефон: касания вместо мыши, портрет и альбом, две доски, описание по долгому нажатию, кнопка «Назад».
async function mobile() {
  for (const [tag, device] of [['pixel', 'Pixel 7'], ['iphone', 'iPhone 13'], ['small', null]]) {
    const { defaultBrowserType, ...opt } = device ? pw.devices[device] : { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
    const ctx = await browser.newContext(opt), p = watch(await ctx.newPage()), size = p.viewportSize()
    await p.goto(url + '?unlock=1')
    const look = async name => {
      for (const [kind, view] of [['port', size], ['land', { width: size.height, height: size.width }]]) {
        await p.setViewportSize(view)
        await p.waitForTimeout(300)
        const bad = await p.evaluate(() => {
          const out = [], doc = document.scrollingElement
          if (doc.scrollWidth > innerWidth + 1 || doc.scrollHeight > innerHeight + 1) out.push(`страница прокручивается: ${doc.scrollWidth}×${doc.scrollHeight}`)
          const top = document.querySelector('dialog[open]') ?? document.querySelector('.curtain') ?? document
          for (const e of top.querySelectorAll('button, .toggle, .opts label, input.code, .board')) {
            const r = e.getBoundingClientRect()
            if (!r.width) continue
            if (!e.closest('.moves, .rb') && (r.left < -1 || r.right > innerWidth + 1)) out.push('за краем: ' + e.textContent.slice(0, 30))
            if (!e.matches('.sb') && Math.min(r.width, r.height) < 43.5) out.push(`мало для пальца ${Math.round(r.width)}×${Math.round(r.height)}: ` + (e.ariaLabel ?? e.textContent).slice(0, 30))
          }
          const board = document.querySelector('.board:not(.split .board:not(.big))')?.getBoundingClientRect()
          // С двумя досками на невысоком экране доска уступает место карточкам умений.
          if (board?.width && Math.abs(board.width - Math.min(innerWidth, innerHeight)) > 17 && innerHeight > (document.querySelector('.split') ? 720 : 640)) out.push('доска не во всю ширину: ' + board.width)
          // Две доски в портрете: карточки умений целиком над кнопками партии.
          const bar = document.querySelector('.actions')?.getBoundingClientRect()
          if (document.querySelector('.split') && innerHeight > innerWidth) for (const e of document.querySelectorAll('.pw-b')) {
            const r = e.getBoundingClientRect()
            if (r.width && (r.bottom > innerHeight + 1 || (bar?.height && r.bottom > bar.top + 1))) out.push('карточка умения обрезана: ' + e.textContent.slice(0, 20))
          }
          for (const s of ['.panel', '.power', '.info']) { const e = document.querySelector(s); if (e?.clientWidth && e.scrollWidth > e.clientWidth + 1) out.push(s + ' шире экрана') }
          return out
        })
        if (shots) await p.screenshot({ path: path.join(shots, `m-${tag}-${name}-${kind}.png`) })
        assert.deepEqual(bad, [], `${tag} ${name} ${kind}`)
      }
      await p.setViewportSize(size)
      await p.waitForTimeout(200)
    }
    const big = () => p.evaluate(() => [...document.querySelectorAll('.board')].findIndex(e => !document.querySelector('.split') || e.classList.contains('big')))
    const tap = async (uci, n) => { for (const sq of [uci.slice(0, 2), uci.slice(2, 4)]) await p.touchscreen.tap(...await spot(p, sq, n)) }
    const pass = async () => { await p.locator('.curtain .btn').tap(); await p.locator('.curtain').waitFor({ state: 'detached' }); await p.touchscreen.tap(2, 2) }
    const back = () => p.evaluate(() => window.__onBack())
    await look('home')
    assert.equal(await back(), false)
    await p.getByRole('button', { name: /Войти по коду/ }).tap(); await look('join')
    assert.equal(await back(), true); await p.getByRole('button', { name: /Вдвоём/ }).tap()
    await p.getByRole('radio', { name: 'С умениями' }).tap(); await look('setup')
    await btn(p, 'Начать').tap(); await look('curtain'); await pass()
    await p.locator('[data-set=parallel]').tap(); await look('pick'); await btn(p, 'Выбрать «D4C»').tap(); await pass()
    await p.locator('[data-set=pause]').tap(); await btn(p, 'Выбрать «The World»').tap(); await pass()
    await look('game')
    for (const uci of ['b1c3', 'e7e6', 'c3d5', 'e6d5']) { await tap(uci); await pass() }
    // долгое нажатие объясняет умение и не запускает его
    const side = power(p, 'Боковая линия'), box = await side.boundingBox(), cdp = await ctx.newCDPSession(p)
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts })
    await touch('touchStart', [{ x: box.x + 20, y: box.y + 20 }]); await p.waitForTimeout(600); await touch('touchEnd', [])
    const tip = p.locator('.pw-slot.show .pw-tip')
    await tip.waitFor(); await p.waitForTimeout(200)
    assert.equal(await p.locator('.dr').count(), 0, 'долгое нажатие запустило умение')
    const t = await tip.boundingBox()
    assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.width <= size.width && t.y + t.height <= box.y, 'описание не помещается')
    if (shots) await p.screenshot({ path: path.join(shots, `m-${tag}-tip.png`) })
    assert.equal(await back(), true); assert.equal(await tip.count(), 0)
    await side.tap(); await p.locator('.dr').waitFor(); await look('draft')
    assert.equal(await back(), true); assert.equal(await p.locator('.dr').count(), 0)
    await side.tap()
    // выбор на второй доске: кнопка зовёт, но сама доска не меняется
    const swap = p.locator('.swap-btn'), hint = p.locator('.swap-hint')
    assert.equal(await big(), 0); await hint.getByText('Выбор на доске B').waitFor()
    assert.match(await swap.getAttribute('class'), /call/); assert.equal(await swap.getAttribute('aria-label'), 'Доска B: показать крупно')
    await swap.tap(); assert.equal(await big(), 1); assert.doesNotMatch(await swap.getAttribute('class'), /call/)
    await tap('c3b5', 1); await btn(p, 'Подтвердить').tap(); await pass()
    // меняет доски только кнопка, касанием или с клавиатуры; касание миниатюры ничего не делает
    if (await big()) await swap.tap()
    const note = await p.locator('.toasts p').first().boundingBox(), at = await swap.boundingBox()
    assert.ok(note.y + note.height <= at.y + 1, 'сообщение закрывает кнопку смены досок')
    assert.equal(await big(), 0); await look('two')
    await tap('a7a5', 0); await p.waitForTimeout(100)
    assert.equal(await big(), 0); assert.match(await swap.getAttribute('class'), /call/)
    const mini = await p.locator('.board').nth(1).boundingBox()
    await p.touchscreen.tap(mini.x + mini.width / 2, mini.y + mini.height / 2); assert.equal(await big(), 0)
    await swap.focus(); await p.keyboard.press('Enter'); assert.equal(await big(), 1)
    assert.equal(await swap.getAttribute('aria-label'), 'Доска A: показать крупно')
    await tap('h7h6', 1); await btn(p, 'Подтвердить').waitFor(); await look('review')
    await btn(p, 'Подтвердить').tap(); await p.locator('.curtain').waitFor()
    assert.equal(await back(), true); await p.getByText('Выйти в меню?').waitFor()
    assert.equal(await back(), true); await p.locator('dialog').waitFor({ state: 'detached' })
    await pass(); await look('two-white')
    await p.getByRole('button', { name: 'Наборы', exact: true }).tap(); await p.locator('dialog').waitFor(); await look('sets')
    assert.equal(await back(), true)
    await back(); await btn(p, 'Выйти в меню').tap(); await p.getByText('Незаконченная партия:').waitFor()
    clean(p)
    await ctx.close()
  }
}

const all = { randomNet, randomLocal, dice, net, random, local, reactions, erased, side, sideSkip, sideMate, star, gates, bot, pause, mobile, drop }, only = args.find(a => a in all)
let bad = 0
await Promise.all(Object.entries(all).filter(([k]) => !only || k === only).map(async ([k, f]) => {
  const t0 = Date.now()
  try { await f(); console.log('ok   ', k, Math.round((Date.now() - t0) / 1000) + ' с') } catch (e) { bad++; console.log('ОШИБКА', k, (e.stack ?? e.message).slice(0, 1500)) }
}))
if (bad && shots) for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: path.join(shots, `fail-${i}.png`) }).catch(() => {})
await browser.close(); relay.close()
process.exit(bad ? 1 : 0)
