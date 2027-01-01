import test from 'node:test'
import assert from 'node:assert/strict'
import { Board } from '../src/ui/board.js'

// Две белые пешки. Проверяем, какой именно элемент доска отправит на каждую клетку.
function pawns(a, b) {
  const piece = s => ({ s, p: 'P', el: { classList: { toggle() {} }, style: {} } })
  const board = Object.assign(Object.create(Board.prototype), {
    pieces: [piece(a), piece(b)], ids: { [a]: 'a', [b]: 'b' },
    badges: [], selected: null, paint() {}
  })
  return board
}

function show(board, a, b) {
  const position = Array(64).fill(null)
  position[a] = position[b] = 'P'
  board.set(position, { ids: { [a]: 'a', [b]: 'b' } })
}

test('при перемотке двух ходов пешки не меняются траекториями', () => {
  const board = pawns(8, 9), a = board.pieceEl(8), b = board.pieceEl(9)
  show(board, 24, 17)
  assert.equal(board.pieceEl(24), a)
  assert.equal(board.pieceEl(17), b)
  show(board, 8, 9)
  assert.equal(board.pieceEl(8), a)
  assert.equal(board.pieceEl(9), b)
})

test('на занятую клетку может прийти другая пешка', () => {
  const board = pawns(8, 16), a = board.pieceEl(8), b = board.pieceEl(16)
  show(board, 16, 24)
  assert.equal(board.pieceEl(16), a)
  assert.equal(board.pieceEl(24), b)
})
