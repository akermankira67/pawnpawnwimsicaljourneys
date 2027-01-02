import test from 'node:test'
import assert from 'node:assert/strict'

test('Локальные наборы звуков', async t => {
  const values = new Map()
  // Минимальная имитация транзакций IndexedDB и декодирования Web Audio в Node.
  globalThis.indexedDB = {
    open() {
      const req = { result: {
        close() {},
        transaction() {
          const tx = { objectStore: () => ({
            get: key => ({ result: values.get(key) }),
            getAllKeys: () => ({ result: [...values.keys()] }),
            put: (v, k) => ({ result: values.set(k, v) }),
            add: (v, k) => values.set(k, v),
            delete: k => values.delete(k)
          }) }
          queueMicrotask(() => tx.oncomplete())
          return tx
        }
      } }
      queueMicrotask(() => req.onsuccess())
      return req
    }
  }
  globalThis.OfflineAudioContext = class {
    decodeAudioData(data) {
      if (!data.byteLength) throw Error()
      return { duration: data.byteLength, length: 44100, numberOfChannels: 1 }
    }
  }
  t.after(() => { delete globalThis.indexedDB; delete globalThis.OfflineAudioContext })
  globalThis.STAND_RUSH_WAV = { slam: 'AQID', broken: '' }
  t.after(() => { delete globalThis.STAND_RUSH_WAV })
  const packs = await import('../src/ui/sound-packs.js')
  const clip = n => new File([new Uint8Array(n)], 'clip.wav')
  const move = ['move', clip(1)]
  await packs.selectPack('Один', [move, ['slam', clip(2)]])
  await packs.selectPack('Два', [['check', clip(3)]])
  assert.deepEqual(await packs.names(), ['Один', 'Два'])
  await packs.selectPack('Один')
  for (const bad of [[], [move, move], [['', clip(1)]], [['hit', clip(0)]], [['hit', clip(11)]], [['hit', clip(4194305)]]]) {
    await assert.rejects(packs.selectPack('Ошибка', bad))
    assert.equal(packs.active, 'Один')
    assert.equal(values.has('Ошибка'), false)
  }
  const restored = await import('../src/ui/sound-packs.js?reload')
  await restored.ready
  assert.equal(restored.active, 'Один')
  const bus = {}
  const source = { playbackRate: { value: 1 }, connect(out) { this.out = out }, start(at) { this.at = at } }
  const ctx = { createBufferSource: () => source }
  assert.equal(restored.playSample('check', ctx, bus, 1), false)
  assert.equal(restored.playSample('slam', ctx, bus, 3.2), true)
  assert.equal(source.buffer.duration, 2)
  assert.equal(source.out, bus)
  assert.equal(source.at, 3.2)
  assert.equal(restored.playSample('slam', ctx, bus, 1, { fit: true, dur: 1000 }), true)
  assert.equal(source.playbackRate.value, 2)
  assert.equal(restored.playSample('slam', ctx, bus, 1, { pitch: 1.4 }), true)
  assert.equal(source.playbackRate.value, 1.4)

  await restored.selectPack('', null, true)
  assert.deepEqual(await restored.names(), ['Два'])
  assert.equal(restored.playSample('move', ctx, bus, 1), false)
  assert.equal(values.get(''), '')
  assert.equal(restored.playSample('slam', ctx, bus, 1), true)
  assert.equal(source.buffer.duration, 3)
  assert.equal(restored.playSample('broken', ctx, bus, 1), false)
  await restored.selectPack(restored.CLASSIC)
  const classic = await import('../src/ui/sound-packs.js?classic')
  await classic.ready
  assert.equal(classic.active, classic.CLASSIC)
  assert.equal(classic.playSample('slam', ctx, bus, 1), false)
  await classic.selectPack('')
  assert.equal(classic.playSample('slam', ctx, bus, 1), true)
})

test('Stand Rush Dark: в сборку попадают 40 звуков сцен', async () => {
  const { standRushDefine } = await import('../scripts/stand-rush.mjs')
  const bank = JSON.parse((await standRushDefine()).STAND_RUSH_WAV)
  const expected = 'rise whoosh swish chime tail hit punch blast slam shatter click stamp chargeFuse chargeTick chargeArm chargeBoom chargeFizzle chargeRewind timeStop foreSkip foreGlass foreLock foreShatter gateZip gateGulp parallelCloth parallelSnap parallelStitch parallelPage dieCrunch dieBurn dieSnap diePop dieSlash dieDrip dieZap dieSuck dieFade vetoGlass vetoAppear'.split(' ')
  assert.deepEqual(Object.keys(bank).sort(), expected.sort())
  for (const data of Object.values(bank)) {
    const wav = Buffer.from(data, 'base64')
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
    assert.equal(wav.toString('ascii', 8, 12), 'WAVE')
    assert.equal(wav.readUInt32LE(4) + 8, wav.length)
  }
})
