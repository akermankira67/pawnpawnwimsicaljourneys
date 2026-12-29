// Режим «С наборами»: два браузера через локальный ретранслятор и игра за одним экраном.
// node test/e2e-powers.mjs [randomNet|randomLocal|dice|net|random|local|fork|side|sideMate|star|gates] [--shots папка]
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
  await p.getByRole('radio', { name: 'С наборами' }).check()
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
  await a.getByRole('radio', { name: 'С наборами' }).check()
  await a.getByRole('radio', { name: 'Белые' }).check()
  await btn(a, 'Создать и получить код').click()
  const id = await a.locator('[data-code]').getAttribute('data-code')
  await b.getByRole('button', { name: /Войти по коду/ }).click()
  await b.fill('#code', id)
  await btn(b, 'Подключиться').click()
  for (const p of [a, b]) await p.locator('.sp').waitFor({ timeout: 45000 })
  assert.equal(await a.locator('.sp-card').count(), 8)
  await a.locator('[data-set=charge]').click()
  await shot(a, 'pick')
  await btn(a, 'Выбрать «Заряд»').click()
  await a.getByText('Ждём выбор соперника').waitFor()
  await b.getByText('набор готов').waitFor()
  assert.ok(!JSON.stringify(await saved(b, 'session')).includes('charge'), 'выбор раскрыт раньше времени')
  await choose(b, 'pause', 'Пауза')
  for (const p of [a, b]) {
    await p.getByText('Партия начинается').waitFor()
    assert.match(await p.locator('dialog').innerText(), p === a ? /Заряд[\s\S]*Скрыт до его/ : /Пауза[\s\S]*Скрыт до его/)
    assert.doesNotMatch(await p.locator('body').innerText(), p === a ? /Пауза/ : /Заряд/)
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
  // звезда закрыта и показывает потери
  assert.match(await power(a, 'Откат').innerText(), /0 из 13/)
  assert.equal(await power(a, 'Откат').getAttribute('aria-disabled'), 'true')
  await power(a, 'Мина').click()
  await a.getByText('Выберите свою пешку').waitFor()
  await shot(a, 'target')
  await click(a, 'd2')
  await a.keyboard.press('Escape'); await a.getByText('Выберите свою пешку').waitFor()
  await btn(a, 'Отмена').click()
  await count(a, n); await count(b, n)
  assert.equal(await power(a, 'Мина').getAttribute('data-state'), 'ready')
  assert.equal(await a.locator('.fx-badge').count(), 0)
  await power(a, 'Мина').click(); await click(a, 'd2'); await move(a, 'd2d4')
  await btn(a, 'Шаг назад').click(); await move(a, 'd2d4')
  const mined = await layout(a), start = mined.replace('pc-w@d4', 'pc-w@d2').split(' ').sort().join(' ')
  // Пока у соперника идёт сцена, собираем всё, что появляется на его доске.
  await b.evaluate(() => {
    window.seen = []
    new MutationObserver(list => { for (const m of list) { for (const x of m.addedNodes) window.seen.push(x.outerHTML ?? ''); if (m.type === 'attributes') window.seen.push(m.target.outerHTML) } })
      .observe(document.querySelector('.boards'), { childList: true, subtree: true, attributes: true })
  })
  await btn(a, 'Подтвердить').click(); await both()
  await b.getByText('Соперник раскрыл набор: Заряд').waitFor()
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
  assert.match(await b.locator('.ef').innerText(), /Мина соперника · клетка скрыта · ещё 3/)
  assert.doesNotMatch(await b.locator('.power').innerText(), /взорвётся/)
  assert.equal((await saved(b, 'session')).snap.moves.at(-1).k[0], null)
  assert.equal(await power(a, 'Мина').getAttribute('data-state'), 'wait')
  assert.ok(await btn(a, 'Вернуть ход').isDisabled())
  assert.equal(await btn(a, 'Вернуть ход').getAttribute('title'), 'В последних ходах было умение')
  await shot(a, 'game')
  await power(a, 'Откат').hover()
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
  const blown = start.split(' ').filter(x => !['pc-w@d2', 'pc-b@e5'].includes(x)).join(' ')
  await a.waitForTimeout(150)
  await a.mouse.click(5, 5)
  assert.equal(await layout(a), blown)
  await until(b, blown)
  for (const p of [a, b]) {
    await p.waitForFunction(() => document.querySelectorAll('.layer .piece').length === 30)
    await p.getByText('Мина взорвалась').waitFor()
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
  await a.getByText('Наборы: Аня — Заряд, Боря — Пауза').waitFor()
  await shot(a, 'result')
  await btn(a, 'Реванш').click(); await btn(b, 'Согласиться').click()
  for (const p of [a, b]) { await p.locator('.sp').waitFor(); clean(p) }
}

async function local() {
  const p = await open()
  // доска с показательной партией не задерживает клавишу Tab
  assert.deepEqual(await p.evaluate(() => { const b = document.querySelector('.board'); return [b.tabIndex, b.getAttribute('role')] }), [-1, 'img'])
  await p.getByRole('button', { name: /Вдвоём/ }).click()
  await p.getByRole('radio', { name: 'С наборами' }).check()
  await shot(p, 'setup')
  await btn(p, 'Начать').click()
  await shot(p, 'curtain')
  await ready(p); await choose(p, 'charge', 'Заряд')
  await p.getByText('Чёрные выбирают набор').waitFor()
  // перезагрузка посреди выбора наборов: чужой выбор остаётся скрытым
  await p.reload()
  await btn(p, 'Продолжить').click()
  assert.doesNotMatch(await p.locator('body').innerText(), /Заряд/)
  await ready(p); await p.locator('[data-set=foresight]').click()
  await p.reload(); await btn(p, 'Продолжить').click(); await ready(p)
  await btn(p, 'Выбрать «Предвидение»').click()
  await p.getByText('Набор соперника скрыт до его первого умения').waitFor()
  await ready(p)
  assert.match(await p.locator('.strip').nth(0).innerText(), /Набор скрыт/)
  assert.doesNotMatch(await p.locator('body').innerText(), /Предвидение/)
  await play(p, 'e2e4 e7e5')
  await btn(p, 'Вернуть ход').click(); await p.getByText('Ход чёрных').first().waitFor(); await ready(p); await count(p, 1)
  await play(p, 'e7e5 g1f3 b8c6 a2a3 a7a6')
  await power(p, 'Мина').click(); await click(p, 'd2')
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
  await power(p, 'Прогноз').click(); await click(p, 'f3'); await move(p, 'e5d4')
  assert.equal(await pieces(p), 31)
  assert.equal(await btn(p, 'Вернуть ход').getAttribute('title'), 'Сначала закончите или отмените умение')
  await btn(p, 'Подтвердить').click()
  // получивший устройство видит сцену хода соперника, нажатие на умение её прерывает и срабатывает
  await ready(p, false); await count(p, 8)
  await p.getByText('Чёрные раскрыли набор: Предвидение').waitFor()
  if (shots) await p.screenshot({ path: path.join(shots, 'unveil.png') })
  await p.waitForTimeout(80)
  assert.equal(await scenes(p) > 0, true, 'после шторки нет сцены')
  assert.equal(await p.locator('.board [data-kind=forecast]').count(), 0)
  await btn(p, 'Наборы').click(); await p.locator('dialog').waitFor()
  await btn(p, 'Закрыть').click()
  assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Наборы')
  assert.equal(await scenes(p), 0)
  assert.match(await p.locator('.sb-box').allInnerTexts().then(t => t.join(' | ')), /Предвидение/, 'после раскрытия метка чёрных осталась скрытой')
  assert.equal(await pieces(p), 30)
  // повтор: шаг вперёд и кнопка играют сцену, прыжок в конец нет
  const end = await layout(p)
  await btn(p, 'Ход назад').click(); assert.equal(await pieces(p), 32); assert.equal(await scenes(p), 0)
  await btn(p, 'Ход вперёд').click(); await p.waitForTimeout(80); assert.equal(await scenes(p) > 0, true, 'шаг вперёд без сцены')
  await until(p, end); await p.waitForFunction(() => !document.querySelector('.vfx'))
  await btn(p, 'В начало').click(); await btn(p, 'К текущей позиции').click(); await p.waitForTimeout(80); assert.equal(await scenes(p), 0)
  await btn(p, 'Повторить сцену').click(); await p.waitForTimeout(80); assert.equal(await scenes(p) > 0, true, 'повтор без сцены')
  await calm(p); assert.equal(await layout(p), end)
  await btn(p, 'Ход назад').click(); await btn(p, 'Ход назад').click()
  assert.ok(await btn(p, 'Повторить сцену').isDisabled())
  await btn(p, 'К текущей позиции').click()
  assert.equal(await p.locator('[data-kind=forecast]').count(), 1)
  clean(p)
}

async function fork() {
  const p = await open('?unlock=1')
  await startLocal(p, ['foresight', 'Предвидение'], ['pause', 'Пауза'])
  await power(p, 'Развилка').click()
  await move(p, 'e2e4')
  assert.equal(await p.locator('.board').count(), 2)
  await move(p, 'd2d4', 1)
  await p.getByText(/Общие ответы соперника/).waitFor()
  await shot(p, 'fork-draft')
  await btn(p, 'Подтвердить').click(); await ready(p)
  await p.getByText('Чёрные отвечают на развилку').waitFor()
  await shot(p, 'fork-reply')
  assert.match(await p.locator('.fork').innerText(), /A: e4 · B: d4[\s\S]*Кf6/)
  await click(p, 'g8')
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.board')].map(b => [b.querySelectorAll('.cell.sel').length, b.querySelectorAll('.cell.dot').length])), [[1, 2], [1, 2]])
  await shot(p, 'fork-pick')
  await click(p, 'g8')
  await move(p, 'g8f6', 1); await ready(p)
  await p.getByText('Белые выбирают доску').waitFor()
  await shot(p, 'fork-choice')
  assert.match(await p.locator('.fork').innerText(), /ответ: Кf6/)
  await p.getByRole('button', { name: /Оставить B/ }).click()
  await count(p, 2)
  assert.match(await p.locator('.moves').innerText(), /d4[\s\S]*Кf6/)
  await boardsNow(p, 1)
  await move(p, 'e2e4'); await p.locator('.curtain').waitFor(); await ready(p); await count(p, 3)
  clean(p)
}

async function side() {
  const p = await open('?unlock=1')
  await startLocal(p, ['parallel', 'Параллель'], ['pause', 'Пауза'])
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
  await btn(p, 'Перенести фигуру с доски B').click()
  await click(p, 'b5', 1)
  await shot(p, 'side-gift')
  await btn(p, 'Подтвердить').click(); await ready(p)
  assert.equal(await p.locator('.board').count(), 1)
  assert.match(await p.locator('.moves').innerText(), /Перенос: Кb5/)
  assert.equal(await pieces(p), 32)
  clean(p)
}

// Мат на второй доске: игра предупреждает, но не запрещает.
async function sideMate() {
  const p = await open('?unlock=1'), warn = p.getByText('Вторая доска сразу закроется: на ней мат или пат. Звезда будет потрачена')
  await startLocal(p, ['pause', 'Пауза'], ['parallel', 'Параллель'])
  await play(p, 'f2f3 e7e5 g2g4 a7a6 a2a3')
  await power(p, 'Боковая линия').click()
  await move(p, 'h7h6', 1); await btn(p, 'Подтвердить').waitFor(); assert.equal(await warn.count(), 0)
  await btn(p, 'Шаг назад').click()
  await move(p, 'd8h4', 1); await warn.waitFor()
  await shot(p, 'side-mate')
  await btn(p, 'Подтвердить').click(); await ready(p); await count(p, 6)
  await boardsNow(p, 1)
  clean(p)
}

// Звезда открывается от своих потерь, и узнаёт об этом её владелец после шторки.
async function star() {
  const p = await open()
  await startLocal(p, ['repair', 'Ремонт'], ['shift', 'Сдвиг'])
  await play(p, 'e2e4 d7d5 d1g4 c8g4 g1f3 g4f3 a2a3')
  await move(p, 'd5e4'); await p.locator('.curtain').waitFor()
  assert.equal(await p.locator('.toasts p').count(), 0)
  await ready(p)
  await p.getByText('Звезда открыта', { exact: true }).waitFor()
  if (shots) await p.screenshot({ path: path.join(shots, 'toast.png') })
  assert.deepEqual(await p.evaluate(() => {
    const t = document.querySelector('.toasts p').getBoundingClientRect(), hit = e => { const r = e.getBoundingClientRect(); return r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top }
    return [...document.querySelectorAll('.clock, .nm, .board')].filter(hit).map(e => e.className)
  }), [], 'сообщение закрывает часы, имена или доску')
  await btn(p, 'Наборы').click()
  assert.match(await p.locator('dialog').innerText(), /Звезда открыта\.[\s\S]*Потери для звезды: 0 из 13/)
  await btn(p, 'Закрыть').click()
  await btn(p, 'Настройки').click()
  await p.getByRole('switch', { name: 'Спокойные эффекты' }).check()
  assert.equal((await saved(p, 'prefs')).calm, true)
  await btn(p, 'Закрыть').click()
  await power(p, 'Сборка').click(); await click(p, 'b2'); await click(p, 'g1')
  await btn(p, 'Подтвердить').click(); await ready(p); await count(p, 9)
  clean(p)
}
// Ход через ворота: клик по выходу, при двух способах игра спрашивает.
async function gates() {
  const p = await open('?unlock=1')
  await startLocal(p, ['gates', 'Порталы'], ['gravity', 'Тяжесть'])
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
    await p.getByRole('radio', { name: 'С наборами' }).check()
    await btn(p, 'Искать соперника').click()
  }
  for (const p of ps) { await p.locator('.sp').waitFor({ timeout: 50000 }); clean(p) }
}

// Случайные наборы: выбора нет, каждый видит свой набор, чужой скрыт.
const NAMES = ['Пауза', 'Ремонт', 'Заряд', 'Сдвиг', 'Предвидение', 'Порталы', 'Тяжесть', 'Параллель']
const mineOf = async p => (await p.getByText(/^Ваш набор: /).innerText()).replace('Ваш набор: ', '')
async function randomNet() {
  const q = '?relay=' + relay.url, a = await open(q, 'Аня'), b = await open(q, 'Боря')
  await a.getByRole('button', { name: /Создать партию/ }).click()
  await a.getByRole('radio', { name: 'С наборами' }).check()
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
  await p.getByRole('radio', { name: 'С наборами' }).check()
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
  await p.getByRole('radio', { name: 'С наборами' }).check()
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

const all = { randomNet, randomLocal, dice, net, random, local, fork, side, sideMate, star, gates }, only = args.find(a => a in all)
let bad = 0
await Promise.all(Object.entries(all).filter(([k]) => !only || k === only).map(async ([k, f]) => {
  const t0 = Date.now()
  try { await f(); console.log('ok   ', k, Math.round((Date.now() - t0) / 1000) + ' с') } catch (e) { bad++; console.log('ОШИБКА', k, (e.stack ?? e.message).slice(0, 1500)) }
}))
if (bad && shots) for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: path.join(shots, `fail-${i}.png`) }).catch(() => {})
await browser.close(); relay.close()
process.exit(bad ? 1 : 0)
