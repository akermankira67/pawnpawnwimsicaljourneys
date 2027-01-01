// Просмотр сцен для разработки: готовые позиции, пауза, покадровый шаг, смена стороны. В игру не входит.
import * as P from '../core/powers.js'
import * as Kit from '../core/kit.js'
import { parseSq as q } from '../core/chess.js'
import { SETS } from '../core/sets.js'
import { h } from './dom.js'
import { Board } from './board.js'
import { vfx, sfx } from './vfx.js'
import { plan, sceneTime, timeline } from './vfx-plan.js'
import { readMs } from './vfx-scenes.js'
import { wordsOf, OWNER } from './scenes/index.js'
import { effectsFor } from './power-flow.js'
import { setBadge } from './power-view.js'
import { sha256 } from '../core/sha256.js'

const MID = 'r2q1rk1/pp2bppp/2n1bn2/3p4/3P4/2N1BN2/PP2BPPP/R2Q1RK1 w - - 0 1'
const MIDB = MID.replace(' w ', ' b ')
// Толчок: белый слон e3, рядом чёрный конь e4, за ним через клетку чёрный слон e6.
const CRASH = 'r2q1rk1/pp2bppp/2n1b3/3p4/3Pn3/2N1BN2/PP2BPPP/R2Q1RK1 w - - 0 1'
const K = list => list.map(x => (typeof x === 'string' && /^[a-h][1-8]$/.test(x) ? q(x) : x))
const W = (t, home) => ({ c: 'w', t, home })
// Случай: имя, наборы, позиция, что сыграно до, показываемое действие, глазами кого.
// showB: доска B уже на экране, когда сцена начинается (так бывает в игре, если экран открыл её раньше сцены).
// make: готовый ход { before, after, rec } без движка умений — сами умения пишутся по наборам отдельно, а сцены от них не зависят.
const c = (key, title, w, b, acts, last, { fen = MID, lost = [], viewer = 'w', secret = false, showB = false, make = null } = {}) => ({ key, title, w, b, acts, last, fen, lost, viewer, secret, showB, make })
const SALT = 'соль', reveal = set => ({ reveal: { set, s: SALT } })

// ---------- синтетические ходы ----------
const idAt = (pos, s) => pos.at[typeof s === 'number' ? s : q(s)]
const game = (w, b, { fen = MID, lost = [] } = {}) => P.newGame({ sets: { w, b }, unlock: true, fen, lost })
// Конец очереди как у движка: сроки меток, смена хода, запись в линию.
function close(S, pos, m = null, extra = {}) {
  const c = S.pos.turn
  return { ...S, pos: P.X.closed(S, S.pos, pos, m), led: P.X.passed(S.led, c), shown: { ...S.shown, [c]: true }, line: [...S.line, { c, pos: S.pos, mv: m?.str ?? null, star: false, ordinary: !m, power: null }], ...extra }
}
// Умение i набора key: edit(q, pos) правит копию позиции (или возвращает новую), then — обычный ход после умения.
export function fakePower(key, i, k, edit, { foe = 'gravity', fen = MID, lost = [], then = null, x } = {}) {
  return () => {
    const S = game(key, foe, { fen, lost }), turn = S.pos.turn
    const qq = Kit.edit(S.pos)
    // edit может и вернуть новую позицию (например, после цепочки ходов).
    let pos = Kit.fixRights(edit?.(qq, S.pos) ?? qq), m = null
    if (then) { m = Kit.find(pos, turn, then); if (!m) throw new Error('нет хода ' + then); pos = Kit.doMove(pos, m) }
    const act = { p: i, k: [...K(k), ...(then ? [then] : [])], ...(x !== undefined && { x }) }
    return { before: S, after: close(S, pos, m), rec: { act, c: turn } }
  }
}
// Обычный ход движком в позиции с готовыми метками.
function fakeMove(w, b, marks, act, { fen = MID } = {}) {
  return () => {
    let S = game(w, b, { fen })
    S = { ...S, pos: { ...S.pos, fx: marks(S.pos) } }
    const out = P.apply(S, act)
    if (!out?.S) throw new Error('не принято ' + JSON.stringify(act))
    return { before: S, after: out.S, rec: out.rec }
  }
}
const fx = (kind, owner, of, until, extra) => ({ eid: `lab.${kind}.${owner}`, kind, owner, of, until, ...extra })
const mineOn = (pos, s, owner = 'w') => fx('mine', owner, owner === 'w' ? 'b' : 'w', 3, { pid: idAt(pos, s) })
// Мина: своя фигура на клетке s и обычный ход. В случае клетка берётся из last: проверка страницы подменяет её.
// first — мина первым умением: программа соперника знала только хеш набора.
const mine = s => fakePower('charge', 0, [s], (qq, pos) => { qq.fx = [...qq.fx, mineOn(pos, s)] }, { foe: 'gates', then: 'f3e5' })
const mined = (first = false) => x => {
  const d = mine(x.last.k[0])()
  if (!first) return d
  return { ...d, before: { ...d.before, sets: { ...d.before.sets, w: null }, hash: { ...d.before.hash, w: sha256(SALT + ':charge') } }, rec: { ...d.rec, act: { ...d.rec.act, ...reveal('charge') } } }
}
const series = list => (qq, pos) => list.reduce((p, m) => Kit.doMove(p, Kit.find(p, pos.turn, m)), pos)
const lostId = pos => +Object.keys(pos.pc).find(id => pos.pc[id].fate)
// Взятие заминированной фигуры: исполнитель гибнет вместе с ней.
function boom() {
  let S = game('charge', 'gravity', { fen: MIDB })
  S = { ...S, pos: { ...S.pos, fx: [mineOn(S.pos, 'd4')] } }
  const m = Kit.find(S.pos, 'b', 'c6d4'), qq = Kit.edit(Kit.doMove(S.pos, m))
  Kit.qKill(qq, m.id, 'power', idAt(S.pos, 'd4'))
  qq.fx = []
  return { before: S, after: close(S, Kit.fixRights(qq), m), rec: { act: { m: 'c6d4', x: 1, v: { id: idAt(S.pos, 'd4'), s: SALT } }, c: 'b' } }
}
// Доска B доиграна: на ней живы потерянные на A конь b1 и слон c1.
function gifted(ids = ['b1', 'c1']) {
  const S = game('parallel', 'gravity', { lost: [W('n', 'b1'), W('b', 'c1')] }), qq = Kit.edit(S.pos)
  const lost = Object.keys(S.pos.pc).map(Number).filter(id => S.pos.pc[id].fate)
  lost.forEach((id, j) => { if (ids[j]) Kit.qRevive(qq, id, q(ids[j])) })
  return { ...S, gift: { by: 'w', pos: Kit.fixRights(qq) } }
}
function giftAct(n, m) {
  return () => {
    const S = gifted(), t = P.giftOptions(S).slice(0, n).map(x => x.id), out = P.apply(S, { t, m })
    if (!out?.S) throw new Error('перенос не принят')
    return { before: S, after: out.S, rec: out.rec }
  }
}
function giftSkip(none = false) {
  return () => {
    const S = none ? gifted([]) : gifted(), out = P.apply(S, { m: 'h2h3' })
    return { before: S, after: out.S, rec: out.rec }
  }
}
// Доска B на последнем ходу: чёрный слон с d6 бьёт h2 с шахом — переноса не будет.
function sideCheck() {
  let S = game('parallel', 'gravity', { fen: MIDB }), qq = Kit.edit(S.pos)
  Kit.qMove(qq, idAt(S.pos, 'e7'), q('d6'))
  S = { ...S, side: { by: 'w', pos: Kit.fixRights(qq), left: 1 } }
  const out = P.apply(S, { m: 'a7a6', b: 'd6h2' })
  return { before: S, after: out.S, rec: out.rec }
}
// Откат: белые f3e5, чёрные c6e5, белые возвращают начало своего хода и играют e2b5.
function rewind() {
  let S = game('charge', 'gravity')
  for (const m of ['f3e5', 'c6e5']) S = P.apply(S, { m }).S
  const old = S.line[0].pos, m = Kit.find(old, 'w', 'e2b5')
  const after = { ...S, shown: { ...S.shown, w: true }, pos: P.X.closed(S, old, Kit.doMove(old, m), m), led: P.X.passed(S.led, 'w'), line: [{ c: 'w', pos: old, mv: m.str, star: true, power: 2 }] }
  return { before: S, after, rec: { act: { p: 2, k: ['e2b5'] }, c: 'w' } }
}
// Боковая линия: другой ход из начала прошлого собственного хода на доске B.
function side(shut = false) {
  return () => {
    let S = game('parallel', 'gravity')
    for (const m of ['f3e5', 'a7a6']) S = P.apply(S, { m }).S
    const B = S.line[0].pos, m = Kit.find(B, 'w', 'e2d3')
    const after = { ...S, shown: { ...S.shown, w: true }, pos: P.X.closed(S, S.pos, S.pos, null), led: P.X.passed(S.led, 'w'), side: shut ? null : { by: 'w', pos: Kit.doMove(B, m), left: 3 } }
    return { before: S, after, rec: { act: { p: 2, k: ['e2d3'] }, c: 'w' } }
  }
}
// Развилка: построение, общий ответ, выбор ветки.
const forkMoves = ['f3e5', 'd1b3']
function fork(stage, pick = 1, moves = forkMoves, reply = 'd8d7') {
  return () => {
    const S = game('foresight', 'gravity')
    if (stage === 0) return { before: S, after: { ...S, shown: { ...S.shown, w: true }, fork: { by: 'w', moves, replies: [reply], reply: null } }, rec: { act: { p: 2, k: moves }, c: 'w' } }
    const F = { ...S, fork: { by: 'w', moves, replies: [reply], reply: stage === 2 ? reply : null } }
    if (stage === 1) return { before: F, after: { ...F, fork: { ...F.fork, reply } }, rec: { act: { r: reply }, c: 'b' } }
    let A = P.apply(S, { m: moves[pick] }).S
    A = P.apply(A, { m: reply }).S
    return { before: F, after: A, rec: { act: { c: pick }, c: 'w' } }
  }
}
// Набор раскрыт первым умением: программа соперника знала только хеш.
function unveiling() {
  const d = fakePower('gates', 1, ['b5', 'g4'], (qq, pos) => { qq.fx = [...qq.fx, fx('gates', 'w', 'w', 1, { a: q('b5'), b: q('g4') })] }, { then: 'f3e5' })()
  const before = { ...d.before, sets: { ...d.before.sets, w: null }, hash: { ...d.before.hash, w: sha256(SALT + ':gates') } }
  return { ...d, before, rec: { ...d.rec, act: { ...d.rec.act, ...reveal('gates') } } }
}

export const CASES = [
  c('pause0', 'Общая сцена: сдвиг и обычный ход', 'pause', 'gravity', [], null, { make: fakePower('pause', 0, ['c3', 'b5'], (qq, pos) => Kit.qMove(qq, idAt(pos, 'c3'), q('b5')), { then: 'f3e5' }) }),
  c('pause1-foe', 'Общая сцена: два хода подряд, вид соперника', 'pause', 'gravity', [], null, { viewer: 'b', make: fakePower('pause', 1, ['d1b3'], (qq, pos) => Kit.qMove(qq, idAt(pos, 'd1'), q('b3')), { then: 'c3d5' }) }),
  c('pause1', 'Общая сцена: два хода подряд, второй со взятием', 'pause', 'gravity', [], null, { make: fakePower('pause', 1, ['d1b3'], series(['d1b3']), { then: 'c3d5' }) }),
  c('pause2', 'Общая сцена: серия из трёх ходов со взятиями', 'pause', 'gravity', [], null, { make: fakePower('pause', 2, ['c3d5', 'd5c7'], series(['c3d5', 'd5c7']), { then: 'c7a8' }) }),
  c('shift2', 'Общая сцена: два стирания', 'shift', 'gravity', [], null, { make: fakePower('shift', 2, ['d4', 'd5', 'e6'], (qq, pos) => { Kit.qKill(qq, idAt(pos, 'd5')); Kit.qKill(qq, idAt(pos, 'e6')) }) }),
  c('gates2', 'Общая сцена: обмен — враг в потери, своя потеря на его поле', 'gates', 'gravity', [], null, { lost: [W('b', 'c1')], make: fakePower('gates', 2, ['e6', 'c1'], (qq, pos) => { Kit.qKill(qq, idAt(pos, 'e6')); Kit.qRevive(qq, lostId(pos), q('e6')) }, { lost: [W('b', 'c1')] }) }),
  c('shift0', 'Общая сцена: стирание врага', 'shift', 'gravity', [], null, { make: fakePower('shift', 0, ['e3', 'e6'], (qq, pos) => Kit.qKill(qq, idAt(pos, 'e6'))) }),
  c('repair1', 'Общая сцена: возвращение потери и ход ею', 'repair', 'gravity', [], null, { lost: [W('n', 'b1')], make: fakePower('repair', 1, ['b1'], (qq, pos) => Kit.qRevive(qq, lostId(pos), q('b1')), { lost: [W('n', 'b1')], then: 'b1d2' }) }),
  c('flame2', 'Общая сцена: огненная полоса со стеной', 'flame', 'gravity', [], null, { make: fakePower('flame', 2, ['c6', 'f6'], (qq, pos) => { for (const s of ['c6', 'e6', 'f6']) Kit.qKill(qq, idAt(pos, s)); qq.fx = [...qq.fx, fx('lab.wall', 'w', 'b', 2, { cells: K(['c6', 'd6', 'e6', 'f6']) })] }) }),
  c('gravity0', 'Общая сцена: метка на враге и обычный ход', 'gravity', 'pause', [], null, { make: fakePower('gravity', 0, ['d8'], (qq, pos) => { qq.fx = [...qq.fx, fx('lab.mark', 'w', 'b', 1, { pid: idAt(pos, 'd8') })] }, { foe: 'pause', then: 'f3e5' }) }),
  c('speed1', 'Общая сцена без клеток', 'speed', 'gravity', [], null, { make: fakePower('speed', 1, ['y'], null) }),
  c('gates1', 'Ворота и сразу проход', 'gates', 'gravity', [], null, { make: fakePower('gates', 1, ['b5', 'g4'], (qq, pos) => { qq.fx = [...qq.fx, fx('gates', 'w', 'w', 1, { a: q('b5'), b: q('g4') })] }, { then: 'c3b5@' }) }),
  c('gatePass', 'Проход через ворота со взятием на выходе', 'gates', 'gravity', [], null, { make: fakeMove('gates', 'gravity', pos => [fx('gates', 'w', 'w', 1, { a: q('b5'), b: q('e6') })], { m: 'c3b5@' }) }),
  c('charge0', 'Мина, вид владельца', 'charge', 'gates', [], { p: 0, k: K(['d4', 'f3e5']) }, { make: mined() }),
  c('charge0-foe', 'Мина, вид соперника', 'charge', 'gates', [], { p: 0, k: K(['d4', 'f3e5']) }, { viewer: 'b', make: mined() }),
  c('charge0-foe-first', 'Мина первым умением: набор раскрыт', 'charge', 'gates', [], { p: 0, k: K(['d4', 'f3e5']) }, { viewer: 'b', secret: true, make: mined(true) }),
  c('boom', 'Мина сработала', 'charge', 'gravity', [], null, { viewer: 'b', make: boom }),
  c('reveal', 'Набор раскрыт первым умением', 'gates', 'gravity', [], null, { viewer: 'b', make: unveiling }),
  c('reveal-only', 'Набор раскрыт без хода', 'parallel', 'gravity', [], reveal('parallel'), { viewer: 'b', secret: true }),
  c('charge2', 'Откат', 'charge', 'gravity', [], null, { make: rewind }),
  c('foresight2', 'Стёртое время', 'foresight', 'gravity', [], { p: 2, k: K(['c3', 'b5', 'move', 'f3', 'a4', 'b5c3']) }),
  c('forkAnswer', 'Развилка: общий ответ', 'foresight', 'gravity', [], null, { viewer: 'b', make: fork(1) }),
  c('forkPick', 'Развилка: выбор будущего', 'foresight', 'gravity', [], null, { make: fork(2, 1) }),
  c('forkPick-take', 'Развилка: сбылась ветка со взятием', 'foresight', 'gravity', [], null, { make: fork(2, 0, ['c3d5', 'd1b3'], 'a7a6') }),
  c('parallel2', 'Боковая линия', 'parallel', 'gravity', [], null, { make: side() }),
  c('parallel2-shown', 'Боковая линия, доска B уже видна', 'parallel', 'gravity', [], null, { showB: true, make: side() }),
  c('gift', 'Перенос одной фигуры с доски B и ход', 'parallel', 'gravity', [], null, { make: giftAct(1, 'b1d2') }),
  c('gift-two', 'Перенос двух фигур с доски B и ход', 'parallel', 'gravity', [], null, { make: giftAct(2, 'h2h3') }),
  c('sideClose', 'Перенос не выбран', 'parallel', 'gravity', [], null, { make: giftSkip() }),
  c('sideClose-none', 'Переносить некого', 'parallel', 'gravity', [], null, { make: giftSkip(true) }),
  c('sideClose-check', 'Шах на доске B закрывает её', 'parallel', 'gravity', [], null, { viewer: 'b', make: sideCheck }),
  c('end-mine', 'Мина истекла, вид владельца', 'charge', 'gravity', [], null, { make: fakeMove('charge', 'gravity', pos => [{ ...mineOn(pos, 'd4'), until: 1 }], { m: 'a7a6' }, { fen: MIDB }) }),
  c('end-cells', 'Метка на клетках снята', 'flame', 'gravity', [], null, { make: fakeMove('flame', 'gravity', () => [fx('lab.wall', 'w', 'b', 1, { cells: K(['c4', 'd4']) })], { m: 'a7a6' }, { fen: MIDB }) }),
  c('end-pid', 'Метка на фигуре снята', 'gravity', 'pause', [], null, { make: fakeMove('gravity', 'pause', pos => [fx('lab.mark', 'w', 'b', 1, { pid: idAt(pos, 'd8') })], { m: 'a7a6' }, { fen: MIDB }) }),
  // Гибель по смыслу умения (таблица DEATH в vfx-plan.js, постановки в scenes/deaths.js).
  c('repel0', 'Гибель: толчок — враг врезается в фигуру и раскалывается', 'repel', 'gravity', [], null, { fen: CRASH, make: fakePower('repel', 0, ['e3', 'e4'], (qq, pos) => Kit.qKill(qq, idAt(pos, 'e4'), 'power', idAt(pos, 'e3')), { fen: CRASH }) }),
  c('repel2', 'Гибель: инверсия — удары о фигуры и о край доски', 'repel', 'gravity', [], null, { make: fakePower('repel', 2, ['e4'], (qq, pos) => { for (const s of ['d5', 'c6', 'e6', 'e7']) Kit.qKill(qq, idAt(pos, s)) }) }),
  c('magnet2', 'Гибель: коллапс — притянутые разбиваются о центр, центр раздавлен', 'magnet', 'gravity', [], null, { make: fakePower('magnet', 2, ['e6', 'c6', 'f7'], (qq, pos) => { for (const s of ['e6', 'c6', 'f7']) Kit.qKill(qq, idAt(pos, s)) }) }),
  c('gravity1', 'Гибель: якорь — раздавлен сверху', 'gravity', 'pause', [], null, { make: fakePower('gravity', 1, ['d5'], (qq, pos) => Kit.qKill(qq, idAt(pos, 'd5')), { foe: 'pause' }) }),
  c('flame0', 'Гибель: искра — сгорает', 'flame', 'gravity', [], null, { make: fakePower('flame', 0, ['e3', 'e6'], (qq, pos) => Kit.qKill(qq, idAt(pos, 'e6'))) }),
  c('thread0', 'Гибель: буксир душит соседнего врага', 'thread', 'gravity', [], null, { make: fakePower('thread', 0, ['d4', 'd5'], (qq, pos) => Kit.qKill(qq, idAt(pos, 'd5'))) }),
  c('pack0', 'Гибель: коготь — укус пешки', 'pack', 'gravity', [], null, { make: fakePower('pack', 0, ['d4', 'd5'], (qq, pos) => { Kit.qKill(qq, idAt(pos, 'd5'), 'capture', idAt(pos, 'd4')); Kit.qMove(qq, idAt(pos, 'd4'), q('d5')) }) }),
  c('blade0', 'Гибель: выпад — разрез', 'blade', 'gravity', [], null, { make: fakePower('blade', 0, ['c3', 'd5'], (qq, pos) => { Kit.qKill(qq, idAt(pos, 'd5'), 'capture', idAt(pos, 'c3')); Kit.qMove(qq, idAt(pos, 'c3'), q('d5')) }) }),
  c('charge1', 'Гибель: подрыв — взрыв пешки и соседа', 'charge', 'gravity', [], null, { make: fakePower('charge', 1, ['d4', 'd5'], (qq, pos) => { Kit.qKill(qq, idAt(pos, 'd5')); Kit.qKill(qq, idAt(pos, 'd4'), 'sacrifice') }) }),
  c('script1', 'Гибель: вычеркнуть', 'script', 'gravity', [], null, { make: fakePower('script', 1, ['d4', 'd5'], (qq, pos) => Kit.qKill(qq, idAt(pos, 'd5'))) }),
  c('bubble2', 'Гибель: сквозной удар — пузыри', 'bubble', 'gravity', [], null, { make: fakePower('bubble', 2, ['d1', 'd5', 'd8'], (qq, pos) => { Kit.qKill(qq, idAt(pos, 'd5')); Kit.qKill(qq, idAt(pos, 'd8')) }) }),
  c('void2', 'Гибель: поглощение — воронка', 'void', 'gravity', [], null, { make: fakePower('void', 2, ['c3', 'd5', 'e6'], (qq, pos) => { Kit.qKill(qq, idAt(pos, 'd5'), 'power', idAt(pos, 'c3'), 'erased'); Kit.qKill(qq, idAt(pos, 'e6'), 'power', idAt(pos, 'c3'), 'erased'); Kit.qMove(qq, idAt(pos, 'c3'), q('e6')) }) }),
  c('calamity2', 'Гибель: расплата — молнии', 'calamity', 'gravity', [], null, { make: fakePower('calamity', 2, ['c6', 'f6'], (qq, pos) => { Kit.qKill(qq, idAt(pos, 'c6')); Kit.qKill(qq, idAt(pos, 'f6')) }) }),
  c('haze1', 'Гибель: облако — растворение', 'haze', 'gravity', [], null, { make: fakePower('haze', 1, ['e6', 'f6'], (qq, pos) => Kit.qKill(qq, idAt(pos, 'f6'))) }),
  c('bloom1', 'Гибель: прививка — пешка угасает, на её месте конь', 'bloom', 'gravity', [], null, { lost: [W('n', 'b1')], make: fakePower('bloom', 1, ['a2', 'b1'], (qq, pos) => { Kit.qKill(qq, idAt(pos, 'a2'), 'sacrifice'); Kit.qRevive(qq, lostId(pos), q('a2')) }, { lost: [W('n', 'b1')] }) }),
  c('parallel1', 'Гибель: двойник — копия врага из соседнего мира, взаимное исчезновение, на месте двойника своя пешка', 'parallel', 'gravity', [], null, { lost: [W('p', 'c2')], make: fakePower('parallel', 1, ['d5', 'c5', 'y'], (qq, pos) => { Kit.qKill(qq, idAt(pos, 'd5')); Kit.qRevive(qq, lostId(pos), q('c5')) }, { lost: [W('p', 'c2')] }) }),
  c('aftermath-spore', 'Гибель после хода: спора сработала', 'haze', 'gravity', [], null, { viewer: 'b', make: fakeMove('haze', 'gravity', pos => [fx('haze.spore', 'w', 'b', 1, { pid: idAt(pos, 'd5'), sq: q('d5') })], { m: 'a7a6' }, { fen: MIDB }) }),
  c('end-gates', 'Ворота закрылись', 'gates', 'gravity', [], null, { make: fakeMove('gates', 'gravity', () => [fx('gates', 'w', 'w', 1, { a: q('b5'), b: q('g4') })], { m: 'a2a3' }) })
]

const act = (S, a) => (typeof a === 'string' ? { m: a } : a)
export function build(x) {
  if (x.make) return { ...x.make(x), viewer: x.viewer }
  // secret: набор белых этой программе ещё неизвестен, есть только хеш.
  let S = P.newGame({ sets: { w: x.secret ? null : x.w, b: x.b }, ...(x.secret && { hash: { w: sha256(SALT + ':' + x.w) } }), unlock: true, fen: x.fen, lost: x.lost }), out = null, before = null
  for (const a of [...x.acts, x.last]) {
    before = S
    out = P.apply(S, act(S, a))
    if (!out?.S) throw new Error(`${x.key}: не принято ${JSON.stringify(a)}`)
    S = out.S
  }
  return { before, after: S, rec: out.rec, viewer: x.viewer }
}

// ---------- страница ----------
const FRAME = 1000 / 60
function charsOf(S, tag) {
  if (S.fork) return S.fork.moves.map(m => {
    const at = P.chars(S.pos), go = s => { const a = q(s.slice(0, 2)), b = q(s.slice(2, 4)); at[b] = at[a]; at[a] = null }
    go(m)
    if (S.fork.reply) go(S.fork.reply)
    return at
  })[tag === 'A' ? 0 : 1]
  const pos = tag === 'A' ? S.pos : (S.side ?? S.gift)?.pos
  return pos ? P.chars(pos) : null
}

function start() {
  const board = new Board(), boardB = new Board(), pair = h('div', { class: 'pair' }, board.el), foe = h('div', { class: 'foe' }), box = h('div', { class: 'box' }, foe, pair)
  // Карточка соперника, как в панели игры: до раскрытия «Набор скрыт».
  const card = S => foe.replaceChildren(setBadge(S.sets[data.viewer === 'w' ? 'b' : 'w']))
  let now = 0, data = null, calls = 0, flipped = false, speed = 1
  const draw = (S, rec) => {
    card(S)
    const b = charsOf(S, 'B'), fx = effectsFor(S, data.viewer)
    pair.classList.toggle('two', !!b)
    if (!!b !== boardB.el.isConnected) pair.replaceChildren(...(b ? [board.el, boardB.el] : [board.el]))
    const last = rec && rec.from !== null && rec.to !== null ? { from: rec.from, to: rec.to } : null
    board.set(charsOf(S, 'A'), { animate: false, last, check: P.inCheck(S.pos, S.pos.turn) ? P.kingSq(S.pos, S.pos.turn) : null })
    board.setTag(b ? 'A' : null)
    board.setBadges(S.fork ? [] : fx.badges)
    board.setZones(S.fork ? [] : fx.zones)
    if (b) { boardB.set(b, { animate: false }); boardB.setTag('B') }
  }
  const show = i => {
    vfx.clear()
    now = (i + CASES.length) % CASES.length
    data = build(CASES[now])
    calls = 0
    for (const x of [board, boardB]) { x.set(Array(64).fill(null), { animate: false }); x.flip(flipped) }
    draw(data.before)
    if (CASES[now].showB) {
      pair.classList.add('two')
      pair.replaceChildren(board.el, boardB.el)
      boardB.set(charsOf(data.after, 'B'), { animate: false })
      boardB.setTag('B')
    }
    note.textContent = `${CASES[now].title} · глазами ${data.viewer === 'w' ? 'белых' : 'чёрных'}`
    code.textContent = JSON.stringify(plan(data), null, 1)
    list.value = now
  }
  const go = (badge = true) => { show(now); card(data.after); const done = vfx.play({ ...data, board, boardB, badge: badge ? foe.firstChild : null, settle: () => { calls++; draw(data.after, data.rec) } }); const r = vfx.dev.run; if (r) for (const a of r.time.anims) a.playbackRate = speed; return done }
  const step = d => { const r = vfx.dev.run; if (r) { r.seek(r.at() + d * FRAME) } }
  const btn = (label, onclick) => h('button', { type: 'button', onclick }, label)
  const list = h('select', { onchange: e => show(+e.target.value) }, CASES.map((x, i) => h('option', { value: String(i) }, `${x.key} · ${x.title}`)))
  const note = h('b'), code = h('pre'), line = h('input', { type: 'range', min: '0', max: '1000', value: '0', oninput: e => { const r = vfx.dev.run ?? (go(), vfx.dev.run); r?.seek(r.total * e.target.value / 1000) } }), clock = h('span')
  const pause = () => { const r = vfx.dev.run; if (!r) { go(); vfx.dev.run?.seek(0) } else r.paused ? r.resume() : r.pause() }
  document.body.append(h('main', {}, box, h('aside', {},
    h('h1', {}, 'Сцены'), list, note,
    h('div', { class: 'bar' }, btn('‹', () => show(now - 1)), btn('Показать', () => go()), btn('Пауза', pause), btn('Кадр −', () => step(-1)), btn('Кадр +', () => step(1)), btn('Пропустить', () => vfx.skip()), btn('›', () => show(now + 1))),
    line, clock,
    h('div', { class: 'bar' },
      btn('Другая сторона', () => { flipped = !flipped; show(now) }),
      h('select', { onchange: e => vfx.setMode(e.target.value) }, [['loud', 'Яркие'], ['full', 'Обычные'], ['calm', 'Спокойные']].map(([v, l]) => h('option', { value: v }, l))),
      h('label', {}, h('input', { type: 'checkbox', checked: true, onchange: e => sfx.setMuted(!e.target.checked) }), 'Звук'),
      h('select', { onchange: e => { speed = +e.target.value } }, [1, .5, .25, .1].map(x => h('option', { value: String(x) }, `×${x}`))),
      h('select', { onchange: e => { document.documentElement.dataset.board = e.target.value } }, ['mist', 'clay', 'plum', 'slate'].map(x => h('option', { value: x }, x)))),
    code)))
  vfx.dev.input = false // кнопки страницы не должны завершать сцену
  const tick = () => { const r = vfx.dev.run; clock.textContent = r ? `${Math.round(r.at())} / ${r.total} мс` : 'итог'; if (r && document.activeElement !== line) line.value = String(1000 * r.at() / r.total); requestAnimationFrame(tick) }
  tick()
  show(Math.max(0, CASES.findIndex(x => x.key === location.hash.slice(1))))
  // Ручки для автопроверки.
  // owners(i) — модули scenes/*, чьи сцены есть в случае i: по ним работает --set.
  window.lab = { owners: i => [...new Set(plan(build(CASES[i])).map(x => OWNER[x.id]))], plan, sceneTime, timeline, sfx, wordsOf, readMs, CASES, SETS, show, go, board, boardB, vfx, draw, get data() { return data }, get calls() { return calls }, flip: v => { flipped = v }, viewer: v => { data.viewer = v } }
}
if (typeof document !== 'undefined') start()
