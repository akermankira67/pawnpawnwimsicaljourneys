// Пустой ключ хранит выбор. Данные и выбор меняются одной транзакцией.
function openStore() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('pawnpawn-audio', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('packs')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
}

async function transaction(mode, action) {
  const db = await openStore()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('packs', mode)
      tx.onabort = () => reject(tx.error)
      let request
      try { request = action(tx.objectStore('packs')) }
      catch (err) { tx.abort(); reject(err); return }
      tx.oncomplete = () => resolve(request.result)
    })
  } finally { db.close() }
}

const read = key => transaction('readonly', store => store.get(key))
export const names = async () => (await transaction('readonly', store => store.getAllKeys())).filter(Boolean)

export async function decodePack(entries, copies) {
  if (!entries?.length) throw new Error('Выберите звуки.')
  const decoder = new OfflineAudioContext(2, 1, 44100)
  const buffers = new Map()
  let bytes = 0, decoded = 0
  for (const [kind, file] of entries) {
    if (!kind || buffers.has(kind)) throw new Error('Назначьте каждому файлу отдельное событие.')
    bytes += file.size
    if (file.size > 4 * 1024 ** 2 || bytes > 20 * 1024 ** 2) throw new Error('Лимит — 4 МБ на файл и 20 МБ на набор.')
    let buffer
    try {
      const data = await file.arrayBuffer()
      // Декодер забирает ArrayBuffer. Сохраняем независимую копию до декодирования.
      if (copies) copies.push([kind, new File([data], file.name, { type: file.type })])
      buffer = await decoder.decodeAudioData(data)
    }
    catch { throw new Error('Не удалось прочитать файл «' + file.name + '». Попробуйте WAV или MP3.') }
    if (buffer.duration > 10 || buffer.numberOfChannels > 2) throw new Error('«' + file.name + '» — нужны моно или стерео до 10 секунд.')
    decoded += buffer.length * buffer.numberOfChannels * 4
    if (decoded > 48 * 1024 ** 2) throw new Error('Слишком много звука в наборе. Сократите записи.')
    buffers.set(kind, buffer)
  }
  return buffers
}

// В названиях из однострочного поля ввода не бывает перевода строки.
export const CLASSIC = '\nclassic'
const builtIn = new Map()
async function loadStandRush() {
  if (typeof STAND_RUSH_WAV === 'undefined') return
  const decoder = new OfflineAudioContext(2, 1, 44100)
  for (const [kind, data] of Object.entries(STAND_RUSH_WAV)) {
    try {
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
      builtIn.set(kind, await decoder.decodeAudioData(bytes.buffer))
    } catch { /* Для одного недоступного события останется синтез. */ }
  }
}

export let active = ''
let samples = new Map()
async function restore() {
  try {
    const name = await read('')
    if (name === CLASSIC) active = CLASSIC
    else if (name) {
      samples = await decodePack(await read(name))
      active = name
    }
  } catch { return 'Не удалось восстановить набор. Включены стандартные звуки.' }
}

export const ready = Promise.all([restore(), loadStandRush().catch(() => {})])
  .then(([message]) => message)

export async function selectPack(name, entries, remove = false) {
  await ready
  const copies = entries ? [] : null
  const next = name && name !== CLASSIC ? await decodePack(entries ?? await read(name), copies) : new Map()
  await transaction('readwrite', store => {
    if (entries) store.add(copies, name)
    if (remove && active && active !== CLASSIC) store.delete(active)
    return store.put(name, '')
  })
  active = name
  samples = next
}

export function playSample(kind, ctx, output, at, event = {}) {
  const buffer = samples.get(kind) ?? (active === CLASSIC ? undefined : builtIn.get(kind))
  if (!buffer) return false
  try {
    const source = ctx.createBufferSource()
    source.buffer = buffer
    if (event.fit && event.dur > 0) source.playbackRate.value = buffer.duration * 1000 / event.dur
    else if (event.pitch) source.playbackRate.value = event.pitch
    source.connect(output)
    source.start(at)
    return true
  } catch { return false }
}
