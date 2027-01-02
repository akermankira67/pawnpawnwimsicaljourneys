import { h } from './dom.js'
import { sound } from './sound.js'
import * as packs from './sound-packs.js'

const labels = {
  move: 'Ход', capture: 'Взятие', check: 'Шах', start: 'Начало партии', end: 'Конец партии', ask: 'Запрос',
  rise: 'Нарастание', whoosh: 'Взмах', swish: 'Свист', chime: 'Звон', tail: 'Послезвучие',
  hit: 'Удар', punch: 'Серия ударов', blast: 'Взрыв', slam: 'Грохот', shatter: 'Осколки', click: 'Щелчок', stamp: 'Печать', timeStop: 'Остановка времени'
}

export function packSettings(voices) {
  const kinds = [...new Set([...Object.keys(labels), ...voices])]
  const caption = k => labels[k] ? labels[k] + ' · ' + k : k
  const option = (value, label) => h('option', { value }, label)
  const button = (label, onclick) => h('button', { type: 'button', class: 'btn', onclick }, label)
  const status = h('p', { class: 'hint', role: 'status' })
  const list = h('select', { 'aria-label': 'Активный набор' })
  const remove = button('Удалить', () => {
    if (confirm('Удалить набор «' + packs.active + '» с устройства?')) run(() => packs.selectPack('', null, true))
  })
  const title = h('input', { type: 'text', maxlength: '48', placeholder: 'Название нового набора', 'aria-label': 'Название нового набора' })
  const files = h('input', { type: 'file', multiple: true, accept: 'audio/*', 'aria-label': 'Звуковые файлы' })
  const rows = h('div', { class: 'pack-rows' })
  let assignments = [], preview, context, generation = 0
  function stop() {
    generation++
    preview?.stop()
    preview = null
  }
  async function listen(file) {
    stop()
    const token = generation
    status.textContent = ''
    if (!sound.on || !sound.volume) { status.textContent = 'Включите звук и прибавьте громкость.'; return }
    try {
      context ??= new AudioContext()
      await context.resume()
      const buffers = await packs.decodePack([['preview', file]])
      if (token !== generation) return
      preview = context.createBufferSource()
      preview.buffer = buffers.get('preview')
      const gain = context.createGain()
      gain.gain.value = sound.volume
      preview.connect(gain).connect(context.destination)
      preview.start()
    } catch (err) { if (token === generation) status.textContent = err.message }
  }
  files.onchange = () => {
    stop()
    status.textContent = ''
    rows.replaceChildren()
    assignments = []
    if (files.files.length > kinds.length) {
      files.value = ''
      status.textContent = 'Можно выбрать до ' + kinds.length + ' файлов.'
      return
    }
    for (const file of files.files) {
      const field = h('select', { 'aria-label': 'Событие для ' + file.name },
        option('', 'Выберите событие'), kinds.map(k => option(k, caption(k))))
      const stem = file.name.replace(/\.[^.]+$/, '').toLowerCase()
      field.value = kinds.find(k => k.toLowerCase() === stem) ?? ''
      const play = button('Слушать', () => listen(file))
      rows.append(h('div', {}, h('span', {}, file.name), field, play))
      assignments.push([field, file])
    }
  }
  const save = button('Сохранить и включить', () => run(async () => {
    const name = title.value.trim()
    if (!name) throw new Error('Введите название набора.')
    if ([...list.options].some(o => o.value === name)) throw new Error('Такое название уже занято.')
    await packs.selectPack(name, assignments.map(([field, file]) => [field.value, file]))
    title.value = files.value = ''
    assignments = []
    rows.replaceChildren()
  }))
  const panel = h('fieldset', { class: 'pack-panel' },
    h('div', { class: 'pack-choice' }, list, remove),
    h('p', { class: 'hint' }, 'Выберите один или несколько файлов. Имена move.wav, check.mp3 и другие коды событий распознаются автоматически. Для остальных эффектов используется Stand Rush Dark.'),
    title, files, rows, h('p', { class: 'hint' }, 'До 10 секунд и 4 МБ на файл, до 20 МБ на набор. Хранится на этом устройстве.'), save)
  async function run(action) {
    stop()
    panel.disabled = true
    status.textContent = 'Загрузка…'
    try {
      const message = await action()
      list.replaceChildren(option('', 'Stand Rush Dark (по умолчанию)'), option(packs.CLASSIC, 'Классический синтез'), (await packs.names()).map(n => option(n, n)))
      status.textContent = message || ''
    } catch (err) {
      status.textContent = err instanceof DOMException ? 'Не удалось сохранить или прочитать набор. Проверьте доступ к хранилищу и свободное место.' : err.message
    } finally {
      list.value = packs.active
      remove.disabled = !packs.active || packs.active === packs.CLASSIC
      panel.disabled = false
    }
  }
  list.onchange = () => run(() => packs.selectPack(list.value))
  run(() => packs.ready)
  const root = h('details', { class: 'packs', ontoggle: () => { if (!root.open) stop() } },
    h('summary', {}, 'Наборы звуков'), panel, status)
  return { root, stop, close() { stop(); context?.close() } }
}
