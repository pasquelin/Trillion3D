// A headless world (`headless().createWorld`) is `createWorld`'s world, ticked by its page: in
// Node, with no GPU, no canvas and no document, it opens synchronously in a few milliseconds, asks no
// device, runs no benchmark, opens no session, plays no sound and starts no physics worker, and its
// disposal leaves no timer, no listener and nothing that holds it — fifty collected once let go.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { summaryOf } from '../../../math/src/scalar/quantile.ts'
import { collectUntil } from '../../../sdk-core/src/runtime/collect.fixture.ts'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { Sound } from '../../../sdk-core/src/modules/audio/sound.ts'
import { ParticleEmitter } from '../../../sdk-core/src/modules/particles/kit.fixture.ts'
import { capture } from './capture/index.ts'
import { families } from '../session/host/families.ts'
import { attachParticles } from '../session/world/session.ts'
import type { WorldControls } from '../session/world/camera.ts'
import { fields } from './fieldsFamily.ts'
import { headless } from './headlessFamily.ts'
import { terrain } from './terrainFamily.ts'

/** An open in the time a page leaves: a world's opening is synchronous and asks nothing, so the
 *  median of fifty is the cost of one. */
const OPEN_MS = 100
/** Past this, an open did work it should not: any single one, held up by a collection or another
 *  process's load as a whole run may be, stays far below. */
const HELD_UP_MS = 1000

/** The camera controllers a world is made with, `'vehicle'` apart (`createWorld` refuses it). */
const CONTROLS: readonly WorldControls[] = [
  'none',
  'orbit',
  'fly',
  'firstPerson',
  'character',
  'trackball',
  'panZoom',
]

/** What the process is asked while `t` runs: the timers still pending, the workers made, the
 *  reads of `navigator.gpu` (a device asked) and the errors said, each recorded, the platform's own
 *  call made all the same. Put in place by hand, not by `t.mock`, whose record of every call's
 *  arguments would hold the timers' callbacks, and the worlds they reach. */
function watched(t: TestContext) {
  const pending = new Set<unknown>(),
    asked = { workers: 0, gpu: 0, errors: [] as string[] }
  const { setTimeout, clearTimeout, setInterval, clearInterval } = globalThis
  const platform = { setTimeout, clearTimeout, setInterval, clearInterval, error: console.error }
  const { setTimeout: wait, clearTimeout: stop, setInterval: every } = platform
  const Worker = class {
    constructor() {
      asked.workers++
    }
  }
  Object.assign(globalThis, {
    setTimeout: (run: () => void, ms?: number) => {
      const id = wait(() => (pending.delete(id), run()), ms)
      return (pending.add(id), id)
    },
    setInterval: (run: () => void, ms?: number) => {
      const id = every(run, ms)
      return (pending.add(id), id)
    },
    clearTimeout: (id: unknown) => (pending.delete(id), stop(id as never)),
    clearInterval: (id: unknown) => (pending.delete(id), stop(id as never)),
    Worker,
  })
  console.error = (...said: unknown[]) => void asked.errors.push(said.map(String).join(' '))
  const unhandled = (reason: unknown) => void asked.errors.push(`unhandled ${String(reason)}`)
  process.on('unhandledRejection', unhandled)
  const gpu = () => (asked.gpu++, undefined)
  Object.defineProperty(navigator, 'gpu', { get: gpu, configurable: true })
  t.after(() => {
    Object.assign(globalThis, { setTimeout, clearTimeout, setInterval, clearInterval })
    console.error = platform.error
    process.off('unhandledRejection', unhandled)
    Reflect.deleteProperty(globalThis, 'Worker')
    Reflect.deleteProperty(navigator, 'gpu')
  })
  return { pending, asked }
}

/** A canvas in no document that keeps the listeners set on it and on its document, each by its
 *  target, its type and its function, until that very one is taken away; `heard` counts them all. */
function listeningCanvas() {
  const held: { on: string; type: string; listener: unknown }[] = []
  let heard = 0
  const target = (on: string, members: object) =>
    Object.assign(members, {
      addEventListener: (type: string, listener: unknown) => {
        heard++
        held.push({ on, type, listener })
      },
      removeEventListener: (type: string, listener: unknown) => {
        const at = held.findIndex(
          (one) => one.on === on && one.type === type && one.listener === listener,
        )
        if (at >= 0) held.splice(at, 1)
      },
    })
  const ownerDocument = target('document', { defaultView: null, pointerLockElement: null })
  const canvas = target('canvas', {
    ...{ nodeName: 'CANVAS', width: 64, height: 32, clientWidth: 64, clientHeight: 32 },
    ...{ style: {}, ownerDocument, getContext: () => null },
  }) as unknown as HTMLCanvasElement
  return { canvas, held: () => held.map(({ on, type }) => `${on} ${type}`), heard: () => heard }
}

/** What a frame and the families' loads still owe, run. */
async function settled() {
  await Promise.all([families.physics.settled(), families.session.settled()])
  for (let turn = 0; turn < 3; turn++) await new Promise(setImmediate)
}

test('fifty headless worlds open each at once, a median under 100 ms, and are collected once disposed: no timer, listener, worker or device left', async (t) => {
  const { pending, asked } = watched(t)
  const { createWorld } = await headless()
  const byName = await fields()
  const opened: number[] = []
  /** Opens, uses and disposes fifty worlds; answers only what lets them be collected. */
  const fifty = () =>
    Array.from({ length: 50 }, (_, at) => {
      const start = performance.now()
      const world = createWorld(null, { physics: { simulationRange: 40 + at } })
      opened.push(performance.now() - start)
      byName.physics.set(world, 'timeScale', 0.5)
      byName.settings.set(world, 'film', 'filmGrainIntensity', 0.25)
      world.quality.set('shadows', 'smooth')
      world.scene.add(new Mesh(geometry.box(1, 1, 1), material.meshStandard()))
      world.render()
      world.dispose()
      return new WeakRef(world)
    })
  const worlds = fifty()
  await settled()
  const { p50, max } = summaryOf(opened)!
  assert.ok(
    p50 < OPEN_MS,
    `each open at once: median ${p50.toFixed(2)} ms, ${opened.map(Math.round)}`,
  )
  assert.ok(max < HELD_UP_MS, `no open that works: ${max.toFixed(1)} ms, ${opened.map(Math.round)}`)
  assert.deepEqual(asked, { workers: 0, gpu: 0, errors: [] }, 'nothing asked, nothing said')
  assert.equal(pending.size, 0, 'no timer left')
  assert.ok(
    await collectUntil(() => worlds.every((world) => !world.deref()), 50, 5),
    'all collected',
  )
})

test('a headless world of every controller sets its listeners on the canvas it is given, and takes every one away when disposed', async (t) => {
  const { pending } = watched(t)
  const { createWorld } = await headless()
  for (const controls of CONTROLS) {
    const { canvas, held, heard } = listeningCanvas()
    const world = createWorld(canvas, { controls, physics: true })
    assert.equal(world.canvas, canvas, `${controls}: the page's canvas`)
    assert.equal(world.controls.kind, controls)
    world.dispose()
    assert.ok(controls === 'none' || heard() > 0, `${controls}: its controller listened`)
    assert.deepEqual(held(), [], `${controls}: every listener taken away`)
  }
  await settled()
  assert.equal(pending.size, 0, 'no timer left')
})

test('a headless world draws, sounds and simulates nothing and asks nothing: no device, session, audio or physics session; its ticks draw nothing, its pages are awaited at once', async (t) => {
  const { pending, asked } = watched(t)
  const { createWorld } = await headless()
  const world = createWorld(undefined, { physics: true, quality: { preset: 'auto' } })
  assert.deepEqual([world.canvas.width, world.canvas.height], [300, 150], 'a canvas of its own')
  world.scene.add(new Mesh(geometry.sphere(1, 16, 8), material.meshPhysical()))
  // A sound that plays as it enters, one asked to play, and the ears' settings: held, never heard.
  const sound = new Sound(null, { volume: 0.5 })
  world.scene.add(sound, new Sound(null, { autoplay: false }))
  sound.play()
  world.listener.volume = 0.25
  // Particles — an emitter, a pool the measurement entry attaches — and a terrain step with its
  // ticks and start nothing: the code that draws particles never fetched, no worker, no timer.
  world.particles.add({ capacity: 64, rate: 30 })
  attachParticles(world, new ParticleEmitter({ capacity: 8 }).pool)
  await terrain.create(world, { components: [2, 2], grain: 16 })
  world.render()
  world.invalidate()
  await world.awaitPages()
  world.render()
  await settled()
  await Promise.all([families.audio.settled(), families.particles.settled()])
  assert.deepEqual(asked, { workers: 0, gpu: 0, errors: [] })
  const arrived = ['session', 'physics', 'audio', 'particles', 'pageWork'] as const
  assert.deepEqual(
    arrived.map((name) => families[name].arrived),
    [false, false, false, false, false],
  )
  assert.deepEqual([sound.volume, world.listener.volume, world.listener.time], [0.5, 0.25, 0])
  assert.equal(world.diagnostic.sessions, 0, 'no session')
  assert.equal(world.physics.enabled, true, 'on, as its options asked, and simulating nothing')
  assert.deepEqual([world.physics.stats.bodies, world.physics.error], [0, null])
  assert.deepEqual([world.quality.preset, world.quality.hardware], ['auto', null], 'no benchmark')
  // What reads a session is refused for the world's own reason, whatever its scene holds.
  const headlessWorld = { code: 'HEADLESS_WORLD' }
  await assert.rejects(capture.buffer(world, { width: 4, height: 4 }), headlessWorld)
  assert.throws(() => world.materials(), headlessWorld)
  // So is what asks the physics' session, which it never has: an exact ray, an overlap; and an
  // inspection of the next image, which no session will ever draw.
  await assert.rejects(world.raycast({ x: 150, y: 75 }, { exact: true }), headlessWorld)
  const box = { type: 'box', halfExtents: { x: 1, y: 1, z: 1 } } as const
  await assert.rejects(world.physics.overlap(box, { at: { x: 0, y: 0, z: 0 } }), headlessWorld)
  // Refused at once: one waiting for a session would be still pending a turn later.
  const inspected = world.diagnostic.inspect().then(
    () => 'answered',
    (error: { code?: string }) => error.code,
  )
  const turn = new Promise((done) => setImmediate(done, 'pending'))
  assert.equal(await Promise.race([inspected, turn]), 'HEADLESS_WORLD')
  world.dispose()
  assert.equal(pending.size, 0, 'no timer left')
})

test('a headless world holding a mesh, never ticked, arms no watch of its first frame: it draws none by its nature', async (t) => {
  const { pending, asked } = watched(t)
  const { createWorld } = await headless()
  const world = createWorld(null, { quality: { preset: 'fine' } })
  world.scene.add(new Mesh(geometry.box(1, 1, 1), material.meshStandard()))
  await settled()
  assert.equal(pending.size, 0, 'no timer pending while it lives')
  world.dispose()
  assert.deepEqual(asked, { workers: 0, gpu: 0, errors: [] })
})

test('a headless world takes no device, and refuses what createWorld refuses', async () => {
  const { createWorld } = await headless()
  assert.equal(await headless(), await headless(), 'the same object at every call')
  assert.throws(
    () => createWorld(null, { device: {} as GPUDevice }),
    /^TypeError: headless\.createWorld: a headless world draws on no device$/,
  )
  assert.throws(() => createWorld(null, { controls: 'vehicle' }), { code: 'NO_VEHICLE' })
  assert.throws(() => createWorld(null, { fixedTimeStep: 0 }), { code: 'INVALID_FIXED_TIME_STEP' })
  assert.throws(() => createWorld(null, { physics: { step: 0 } }), /step/)
  assert.throws(
    () => createWorld(null, { quality: { preset: 'nope' as never } }),
    /^Error: QUALITY_PRESET: no preset nope$/,
  )
})
