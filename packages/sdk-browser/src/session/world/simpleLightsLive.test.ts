// The simple lights a page hands its world (`world.setSimpleLights`): held by the world, written into
// the open session in place, given to every session opened later, refused at the call, and free for
// a world that hands none.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BasicLightEntry } from '../../../../sdk-core/src/scene/light/simpleLights.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import type { MeasuredWorld } from '../explorer.ts'
import { sessionOptions } from './options.ts'
import { worldSwitches } from './switches.ts'
import { countingRuntime, recording } from './switches.fixture.ts'

const spark = (x = 0): BasicLightEntry => ({ position: [x, 1, 0], radius: 2, color: [4, 2, 1] })

/** A world's switches over an open session that records the lists it is handed. */
function openWorld() {
  const rec = recording('setSimpleLights')
  const { runtime, counts } = countingRuntime()
  runtime.explorer = rec.explorer
  return { ...rec, counts, runtime, switches: worldSwitches({}, () => runtime, { last: null }) }
}

/** The lists a session opened now is handed as it opens. */
function handedAtOpening(switches: ReturnType<typeof worldSwitches>) {
  const { explorer, written } = recording('setSimpleLights')
  switches.apply(explorer, sessionOptions({}, switches.held))
  return written
}

test('a list handed to the running world reaches the open session, and asks one frame', () => {
  const { switches, written, counts } = openWorld()
  switches.setSimpleLights([spark()])
  assert.deepEqual(written, [[[spark()]]])
  assert.equal(counts.invalidated, 1)
  switches.setSimpleLights([spark()])
  assert.equal(written.length, 1, 'the same list writes nothing')
  assert.equal(counts.invalidated, 1, 'and asks no frame')
})

test('a list written in place and handed again is another list', () => {
  const { switches, written } = openWorld()
  const entry = spark()
  const entries = [entry]
  switches.setSimpleLights(entries)
  entry.position[0] = 3
  switches.setSimpleLights(entries)
  assert.deepEqual(written, [[[spark(0)]], [[spark(3)]]])
})

test('a session opened later takes the list held, none once the lights are taken away', () => {
  const { runtime } = countingRuntime()
  const switches = worldSwitches({}, () => runtime, { last: null })
  switches.setSimpleLights([spark()])
  assert.deepEqual(handedAtOpening(switches), [[[spark()]]], 'handed before any session')
  switches.setSimpleLights([])
  assert.deepEqual(handedAtOpening(switches), [])
})

test('an entry out of its range is refused at the call, and the list held stays', () => {
  const { runtime } = countingRuntime()
  const switches = worldSwitches({}, () => runtime, { last: null })
  switches.setSimpleLights([spark()])
  assert.throws(() => switches.setSimpleLights([{ ...spark(), radius: -1 }]), {
    code: 'INVALID_SCENE_LIGHT',
  })
  assert.deepEqual(handedAtOpening(switches), [[[spark()]]])
})

test('a world that hands no list writes none and reserves nothing', () => {
  const { switches, written, counts } = openWorld()
  const store = createSceneLightStore()
  assert.deepEqual(handedAtOpening(switches), [])
  switches.setSimpleLights([])
  assert.deepEqual(written, [])
  assert.equal(counts.invalidated, 0)
  assert.equal(store.simple.capacity, 0)
  assert.equal(store.simple.packed.byteLength, 0)
})

test('the lights taken away give back the memory the store held for them', () => {
  const store = createSceneLightStore()
  const session = { setSimpleLights: store.setSimpleLights } as unknown as MeasuredWorld
  const { runtime } = countingRuntime()
  runtime.explorer = session
  const switches = worldSwitches({}, () => runtime, { last: null })
  switches.setSimpleLights(Array.from({ length: 100 }, (_, i) => spark(i)))
  assert.ok(store.simple.capacity >= 100)
  switches.setSimpleLights([])
  assert.equal(store.simple.count, 0)
  assert.equal(store.simple.capacity, 0)
  assert.equal(store.simple.packed.byteLength, 0)
})
