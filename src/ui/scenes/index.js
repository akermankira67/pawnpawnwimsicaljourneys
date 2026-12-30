// Сборка сцен из модулей наборов. Каждый модуль отдаёт { scenes, dur, words, sounds? }; общего файла у авторов нет.
// Порядок не важен: одна сцена — ровно в одном модуле, иначе ошибка при загрузке, а не тихая подмена.
import * as extra from './extra.js'
import * as common from './common.js'
import * as pause from './pause.js'
import * as repair from './repair.js'
import * as charge from './charge.js'
import * as shift from './shift.js'
import * as foresight from './foresight.js'
import * as gates from './gates.js'
import * as gravity from './gravity.js'
import * as parallel from './parallel.js'

export const MODULES = { common, pause, repair, charge, shift, foresight, gates, gravity, parallel, extra }

export const SCENES = {}, WORDS = {}, OWNER = {}, SOUNDS = {}
export const DURS = { loud: {}, full: {} }
for (const [key, m] of Object.entries(MODULES)) {
  for (const [id, fn] of Object.entries(m.scenes ?? {})) {
    if (OWNER[id]) throw new Error(`Сцена ${id} есть и в ${OWNER[id]}, и в ${key}`)
    OWNER[id] = key
    SCENES[id] = fn
    // Без длительности сцена не попадёт в sceneTime и обрежется: лучше упасть сразу.
    for (const mode of ['loud', 'full']) {
      const v = m.dur?.[mode]?.[id]
      if (!(v >= 0)) throw new Error(`${key}: нет dur.${mode}.${id}`)
      DURS[mode][id] = v
    }
  }
  for (const [id, fn] of Object.entries(m.words ?? {})) WORDS[id] = fn
  for (const [name, fn] of Object.entries(m.sounds ?? {})) {
    if (SOUNDS[name]) throw new Error(`Голос ${name} есть и в ${SOUNDS[name].key}, и в ${key}`)
    SOUNDS[name] = Object.assign(fn, { key })
  }
}

// Что сцены должны сказать словами. Показывается табличкой после сцены, а не мельком внутри.
export const wordsOf = list => list.flatMap(p => WORDS[p.id]?.(p) ?? [])
