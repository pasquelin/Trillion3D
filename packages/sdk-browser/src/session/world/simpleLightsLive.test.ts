// The simple lights a page hands its world (`world.setSimpleLights`): held by the world, written into
// the open session in place, given to every session opened later, refused at the call, and free for
// a world that hands none.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BasicLightEntry } from '../../../../sdk-core/src/scene/light/simpleLights.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { sessionOptions } from './options.ts'
import { worldSwitches } from './switches.ts'
import { countingRuntime, recording } from './switches.fixture.ts'
import { runtimeOf, sessionStandIn, type Open } from './runtime.fixture.ts'
import { Scene } from './scene.ts'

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
  assert.deepEqual(handedAtOpening(switches), [[[]]], 'emptied while it opened: emptied there too')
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
  switches.setSimpleLights([])
  assert.deepEqual(written, [])
  assert.equal(counts.invalidated, 0)
  assert.equal(store.simple.capacity, 0)
  assert.equal(store.simple.packed.byteLength, 0)
})

test('sparks that stop and start again keep the room the sampled lighting is sized by', () => {
  const store = createSceneLightStore()
  const sparks = Array.from({ length: 100 }, (_, i) => spark(i))
  store.setSimpleLights(sparks)
  const { capacity } = store.simple
  assert.ok(capacity >= 100)
  store.setSimpleLights([])
  assert.equal(store.simple.count, 0, 'none lights')
  assert.equal(store.simple.capacity, capacity)
  store.setSimpleLights(sparks)
  assert.equal(store.simple.capacity, capacity)
})

test('a session opens with the list in its store, before its preparation', async () => {
  const store = createSceneLightStore()
  let opened = () => {}
  const opening = new Promise<void>((resolve) => (opened = resolve))
  const open: Open = async (_canvas, _options, source) => {
    source!.lights!(store)
    opened()
    return sessionStandIn().session as never
  }
  const held = [spark()]
  const runtime = runtimeOf(
    ...([new Scene(), Promise.resolve(), assert.ifError, open] as const),
    ...([undefined, undefined, { simpleLights: () => held }] as const),
  )
  runtime.ask()
  await opening
  assert.equal(store.simple.count, 1)
  runtime.dispose()
})
