// Два игрока в двух отдельных браузерах. node test/e2e.mjs [code|random|local] [--live] [--shots папка]
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { startRelay } from './relay.mjs'
const require = createRequire(import.meta.url)
let pw; try { pw = require('playwright') } catch { pw = require('playwright-core') }
const args = process.argv.slice(2), live = args.includes('--live'), shots = args.includes('--shots') && args[args.indexOf('--shots') + 1]
const only = args.find(a => ['code', 'random', 'local'].includes(a))
const relay = live ? null : await startRelay()
const url = 'file://' + path.resolve(process.env.DIST ?? 'dist', 'index.html') + (relay ? '?relay=' + relay.url : '')
const exe = '/opt/pw-browsers/chromium'
const browser = await pw.chromium.launch({ ...(existsSync(exe) ? {} : { channel: 'chrome' }), args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] })
const player = async (name, view = { width: 1240, height: 820 }) => {
  const ctx = await browser.newContext({ viewport: view }), page = await ctx.newPage()
  page.setDefaultTimeout(8000)
  page.problems = []
  page.on('pageerror', e => page.problems.push(e.message))
  page.on('console', m => m.type() === 'error' && page.problems.push(m.text()))
  await page.goto(url)
  if (name) await page.fill('#name', name)
  return page
}
const shot = (p, n) => shots && p.screenshot({ path: path.join(shots, n + '.png') })
const spot = async (p, sq) => {
  const box = await p.locator('.board').boundingBox(), flipped = (await p.locator('.squares .file').first().textContent()) === 'h'
  let x = sq.charCodeAt(0) - 97, y = 8 - sq[1]
  if (flipped) { x = 7 - x; y = 7 - y }
  return [box.x + (x + 0.5) * box.width / 8, box.y + (y + 0.5) * box.height / 8]
}
const click = async (p, sq) => p.mouse.click(...await spot(p, sq))
const move = async (p, a, b) => { await click(p, a); await click(p, b) }
const drag = async (p, a, b) => { await p.mouse.move(...await spot(p, a)); await p.mouse.down(); await p.mouse.move(...await spot(p, b), { steps: 5 }); await p.mouse.up() }
const count = (p, n, t = 6000) => p.waitForFunction(n => document.querySelectorAll('.moves button').length === n, n, { timeout: t })
const btn = (p, name) => p.getByRole('button', { name, exact: true })
const clean = p => assert.deepEqual(p.problems.filter(x => !/WebSocket|ERR_/.test(x)), [])

async function code() {
  const a = await player('Аня'), b = await player('Боря')
  await shot(a, 'home')
  await a.getByRole('button', { name: /Создать партию/ }).click()
  await a.getByRole('radio', { name: 'Белые' }).check()
  await shot(a, 'setup')
  await btn(a, 'Создать и получить код').click()
  const id = await a.locator('[data-code]').getAttribute('data-code')
  await shot(a, 'waiting')
  await b.getByRole('button', { name: /Войти по коду/ }).click()
  await b.fill('#code', id.toLowerCase())
  const t0 = Date.now()
  await btn(b, 'Подключиться').click()
  for (const p of [a, b]) await p.waitForSelector('.moves', { timeout: 45000 })
  console.log('  соединение, мс:', Date.now() - t0)
  assert.match(await a.locator('.stage').innerText(), /Боря/)
  await move(a, 'e2', 'e4'); await count(b, 1)
  await drag(b, 'e7', 'e5'); await count(a, 2)
  await move(b, 'b8', 'c6') // предход: ход ещё белых
  assert.equal(await b.locator('.cell.pre').count(), 2)
  await move(a, 'g1', 'f3'); await count(a, 4); await count(b, 4)
  await move(a, 'e1', 'e3'); await count(a, 4)
  await move(a, 'f1', 'b5'); await count(b, 5)
  await shot(a, 'game-white'); await shot(b, 'game-black')
  // возврат хода
  await btn(a, 'Вернуть ход').click(); await btn(b, 'Согласиться').click(); await count(a, 4); await count(b, 4)
  // обрыв: гость закрывает игру и возвращается
  const saved = await b.evaluate(() => JSON.stringify(localStorage)), ctx = b.context()
  await b.close()
  await a.getByText(/Нет связи с соперником/).waitFor({ timeout: 20000 })
  await shot(a, 'lost')
  assert.ok(saved.includes('rokada.session'))
  const c = await ctx.newPage(); c.problems = []; c.on('pageerror', e => c.problems.push(e.message))
  await c.goto(url)
  await btn(c, 'Вернуться').click()
  await a.locator('.card').waitFor({ state: 'detached', timeout: 45000 }); await c.locator('.card').waitFor({ state: 'detached', timeout: 45000 })
  await move(a, 'f1', 'c4'); await count(c, 5); await move(c, 'g8', 'f6'); await count(a, 6)
  // сдача и реванш
  await btn(c, 'Сдаться').click(); await btn(c, 'Точно?').click()
  await a.getByText('Победа', { exact: true }).waitFor(); await c.getByText('Поражение', { exact: true }).waitFor()
  await shot(a, 'result')
  await btn(a, 'Реванш').click(); await btn(c, 'Согласиться').click(); await count(a, 0)
  await move(c, 'd2', 'd4'); await count(a, 1)
  for (const p of [a, c]) clean(p)
}
async function random() {
  const ps = await Promise.all(['Вера', 'Глеб'].map(n => player(n)))
  for (const p of ps) { await p.getByRole('button', { name: /Случайный соперник/ }).click(); await btn(p, 'Искать соперника').click() }
  for (const p of ps) await p.waitForSelector('.moves', { timeout: 50000 })
  assert.match(await ps[0].locator('.stage').innerText(), /Глеб/)
  ps.forEach(clean)
}
async function local() {
  const p = await player('', { width: 1240, height: 820 })
  await p.getByRole('button', { name: /Вдвоём/ }).click(); await btn(p, 'Начать').click()
  let n = 0
  for (const m of 'e2e4 d7d5 e4d5 c7c6 d5c6 a7a6 c6b7 a6a5'.split(' ')) { await move(p, m.slice(0, 2), m.slice(2)); await count(p, ++n) }
  await move(p, 'b7', 'a8'); await p.locator('.promo').waitFor(); await shot(p, 'promotion')
  await btn(p, 'конь').click(); await count(p, 9)
  await p.keyboard.press('ArrowLeft'); assert.equal(await p.locator('.moves .now').innerText(), 'a5')
  await p.keyboard.press('ArrowRight')
  await btn(p, 'Вернуть ход').click(); await count(p, 8)
  await p.locator('.board').focus() // ход с клавиатуры
  await btn(p, 'Настройки').click(); await p.getByRole('radio', { name: 'Глина' }).check(); await shot(p, 'settings'); await btn(p, 'Закрыть').click()
  await btn(p, 'Сдаться').click(); await btn(p, 'Точно?').click(); await p.getByText('Победили чёрные').waitFor()
  await btn(p, 'Ещё партия').click(); await count(p, 0)
  for (const m of 'f2f3 e7e5 g2g4 d8h4'.split(' ')) await move(p, m.slice(0, 2), m.slice(2))
  await p.getByText('Мат', { exact: true }).waitFor(); await shot(p, 'mate')
  clean(p)
}
let bad = 0
await Promise.all(Object.entries({ code, random, local }).filter(([k]) => !only || k === only).map(async ([k, f]) => {
  try { await f(); console.log('ok   ', k) } catch (e) { bad++; console.log('ОШИБКА', k, e.message.slice(0, 900)); if (shots) for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: path.join(shots, `fail-${k}-${i}.png`) }).catch(() => {}) }
}))
await browser.close(); relay?.close()
process.exit(bad ? 1 : 0)
