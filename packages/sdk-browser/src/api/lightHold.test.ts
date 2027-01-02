// A light whose programs still compile stays as it was in the store until they landed, and reads as
// the host wrote it meanwhile (`createLightHold`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../sdk-core/src/scene/light/contracts.ts'
import { createSceneLightStore } from '../../../sdk-core/src/scene/light/store.ts'
import { createLightHold } from './lightHold.ts'

const lamp = (id: string, more: Partial<SceneLight> = {}): SceneLight => ({
  ...{ id, kind: 'point', position: [0, 1, 0], color: [1, 1, 1], intensity: 4, range: 10 },
  ...{ castsShadow: true, ...more },
})

/** A store under a hold whose lights that cast contact rays wait while `compiling`. */
function session() {
  const store = createSceneLightStore()
  const waits: (() => void)[] = []
  const state = { compiling: true, told: 0, asked: 0 }
  const lands = (light: SceneLight, ended: () => void) => {
    state.asked++
    const held = state.compiling && !!light.contactShadowLength
    if (held) waits.push(ended)
    return held
  }
  const hold = createLightHold(
    () => store,
    lands,
    () => state.told++,
  )
  const land = () => {
    state.compiling = false
    for (const ended of waits.splice(0)) ended()
  }
  return { store, hold, state, land }
}
const RAY = { contactShadowLength: 0.1 }

test('a light added while its programs compile reaches the store once they landed, its last values with it', () => {
  const { store, hold, state, land } = session()
  hold.add(lamp('plain'))
  assert.deepEqual([store.count, state.told], [1, 1], 'one that waits for none: at once')
  const mine = lamp('ray', RAY)
  hold.add(mine)
  mine.position![0] = 99
  hold.set('ray', { intensity: 7 })
  assert.deepEqual([store.count, store.contacts, state.told], [1, 0, 1], 'the image without it')
  assert.deepEqual(hold.ids, ['plain', 'ray'], 'read as the host wrote it')
  assert.equal(hold.light('ray')!.intensity, 7)
  assert.throws(() => hold.add(lamp('ray')), /already present/)
  land()
  assert.deepEqual([store.count, store.contacts, state.told], [2, 1, 2], 'landed: told once')
  assert.deepEqual([store.light('ray')!.intensity, store.light('ray')!.position![0]], [7, 0])
})

test('a light changed while its programs compile keeps the record it had, whole, until they landed', () => {
  const { store, hold, land } = session()
  hold.add(lamp('a'))
  hold.set('a', RAY)
  hold.set('a', { intensity: 9 })
  assert.deepEqual([store.light('a')!.intensity, store.contacts], [4, 0], 'as it was')
  assert.deepEqual([hold.light('a')!.intensity, hold.light('a')!.contactShadowLength], [9, 0.1])
  land()
  assert.deepEqual([store.light('a')!.intensity, store.contacts], [9, 1])
})

test('a held change taken back waits for nothing; a held light removed never enters', () => {
  const { store, hold, state, land } = session()
  hold.add(lamp('a'))
  hold.set('a', { ...RAY, intensity: 9 })
  hold.set('a', { contactShadowLength: 0 })
  assert.deepEqual([store.light('a')!.intensity, store.contacts], [9, 0], 'written at once')
  hold.add(lamp('b', RAY))
  hold.remove('b')
  hold.set('a', RAY)
  hold.remove('a')
  const { told } = state
  land()
  assert.deepEqual([store.count, hold.ids.length, state.told], [0, 0, told])
  assert.throws(() => hold.set('b', { intensity: 1 }), /unknown light/)
})

test('a light the store would refuse is refused as it is written, held or not', () => {
  const { store, hold } = session()
  assert.throws(() => hold.add(lamp('a', { ...RAY, intensity: Number.NaN })))
  hold.add(lamp('b', RAY))
  assert.throws(() => hold.set('b', { intensity: Number.NaN }))
  assert.equal(hold.light('b')!.intensity, 4, 'the refused write left nothing')
  assert.deepEqual([store.count, hold.ids], [0, ['b']])
})

test('a lit lamp given a field stays lit as it was until its program landed, then holds its new record alone', () => {
  const { store, hold, land } = session()
  hold.add(lamp('a', { lightGroups: { channel0: true, channel1: true, channel2: false } }))
  hold.replace(lamp('a', RAY))
  assert.deepEqual([store.count, store.unlit, store.contacts], [1, false, 0], 'lit as it was')
  assert.equal(hold.light('a')!.contactShadowLength, 0.1)
  assert.equal(hold.light('a')!.lightGroups, undefined, 'read as written, nothing of the former')
  hold.set('a', { intensity: 9 })
  land()
  assert.deepEqual([store.count, store.contacts, store.light('a')!.intensity], [1, 1, 9])
  assert.equal(store.light('a')!.lightGroups, undefined, 'no member of its former record')
  assert.throws(() => hold.replace(lamp('a', { intensity: Number.NaN })))
  assert.equal(store.count, 1, 'a refused record leaves the lamp lit')
  assert.throws(() => hold.replace(lamp('b')), /unknown light/)
})

test('a write that moves nothing a program is asked by asks none', () => {
  const { store, hold, state } = session()
  hold.add(lamp('a'))
  const { asked } = state
  hold.set('a', { ...lamp('a'), position: [3, 1, 0] })
  assert.deepEqual([state.asked, store.light('a')!.position], [asked, [3, 1, 0]])
  hold.set('a', { castsShadow: false })
  assert.equal(state.asked, asked + 1)
})
