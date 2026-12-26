// A page places a planar reflection, a cube capture and a fog sphere in a world's scene (`object.planarReflection`, `object.cubeCapture`, `object.fogSphere`): each shown node is its session's
// object, placed by the node's world matrix, its settings over the defaults, written again as they change; hidden or gone, it is
// removed; one its store refuses is said once and holds none.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { PlanarReflection } from '../../../../sdk-core/src/world/object/placedObjects.ts'
import { worldNoticeListeners } from '../../diagnostic/world/worldNotices.ts'
import { until as eventually } from '../../geometry/streaming/eventually.fixture.ts'
import { QUIET_MS } from './quietWindow.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { running } from './restyle.fixture.ts'

type World = ReturnType<typeof engineWorld>

/** The objects the session holds of each kind, as its stores list them. */
const held = (world: World) => {
  const session = world.runtime.explorer!
  return {
    planar: session.planarReflections(),
    captures: session.cubeCaptures(),
    fogs: session.fogSpheres(),
  }
}
/** Frames led until `done` holds of what the session holds. */
const until = (world: World, done: (objects: ReturnType<typeof held>) => boolean) =>
  running(world, () => done(held(world)))

test('each placed node is its session’s object, placed by its world matrix, written again as it changes, removed as it goes', async (t) => {
  const world = engineWorld(t)
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard())
  const holder = new Group()
  holder.position.set(0, 2, 0)
  const mirror = object.planarReflection({ screenPercentage: 75, hidden: [floor] })
  const capture = object.cubeCapture({ shape: 'box' })
  capture.scale.set(5, 3, 8)
  const fog = object.fogSphere({ radialDensity: 2 })
  holder.add(mirror, capture, fog)
  world.scene.add(floor, holder)
  await until(
    world,
    ({ planar, captures, fogs }) => !!planar.length && !!captures.length && !!fogs.length,
  )
  const { planar, captures, fogs } = held(world)
  assert.deepEqual([planar[0].screenPercentage, planar[0].hidden], [75, [floor]])
  assert.equal(planar[0].prefilterRoughness, 0.01, 'a setting left out at its default')
  assert.deepEqual(planar[0].matrix.slice(12, 15), [0, 2, 0], 'placed where its node stands')
  assert.deepEqual(
    [captures[0].shape, captures[0].matrix[0], captures[0].matrix[10]],
    ['box', 5, 8],
  )
  assert.equal(fogs[0].radialDensity, 2)
  mirror.settings.screenPercentage = 50
  fog.settings = { heightDensity: 3 }
  holder.position.y = 4
  await until(world, (now) => now.planar[0]?.screenPercentage === 50)
  const moved = held(world)
  assert.deepEqual(
    [moved.fogs[0].radialDensity, moved.fogs[0].heightDensity],
    [1, 3],
    'written whole',
  )
  assert.equal(moved.captures[0].matrix[13], 4, 'moved with its parent')
  capture.visible = false
  holder.remove(fog)
  await until(world, (now) => !now.captures.length && !now.fogs.length)
  assert.equal(held(world).planar.length, 1, 'the mirror stays')
  world.scene.remove(holder)
  await until(world, (now) => !now.planar.length)
  assert.deepEqual(world.said.failed, [])
})

test('a placed node moved in a scene that holds nothing else is placed where it stands', async (t) => {
  const world = engineWorld(t)
  const holder = new Group()
  holder.add(object.fogSphere())
  world.scene.add(holder)
  await until(world, ({ fogs }) => fogs.length > 0)
  holder.position.x = 3
  await until(world, ({ fogs }) => fogs[0]?.matrix[12] === 3)
})

/** The timers `t`'s world arms of at most its quiet window (`later`, `quietWindow.ts`): those not
 *  fired yet, and how many were armed. */
function quietTimers(t: TestContext) {
  const { setTimeout: arm, clearTimeout: letGo } = globalThis
  const timers = { waiting: new Set<unknown>(), armed: 0 }
  t.mock.method(globalThis, 'setTimeout', (run: () => void, ms = 0) => {
    const timer = arm(() => (timers.waiting.delete(timer), run()), ms)
    if (ms <= QUIET_MS) {
      timers.waiting.add(timer)
      timers.armed++
    }
    return timer
  })
  t.mock.method(globalThis, 'clearTimeout', (timer: NodeJS.Timeout) => {
    timers.waiting.delete(timer)
    letGo(timer)
  })
  return timers
}

test('a mirror that moved asks a frame more, whose step reads what it shows; a still one none', async (t) => {
  const timers = quietTimers(t)
  const world = engineWorld(t)
  const mirror = object.planarReflection()
  world.scene.add(mirror, object.mesh(geometry.box(4, 0.1, 4), material.meshStandard()))
  await until(world, ({ planar }) => planar.length > 0)
  const session = world.runtime.explorer!,
    { invalidate } = session
  let asked = 0
  session.invalidate = () => void (asked++, invalidate())
  // The world takes its box as still by a timer, which asks a frame of its own: the asks are counted
  // once the last such timer fired and a frame armed none and asked none.
  let calm = false
  for (let frame = 0; frame < 20 && !calm; frame++) {
    await eventually(() => !timers.waiting.size)
    const before = [timers.armed, asked].join()
    await running(world, () => true)
    calm = [timers.armed, asked].join() === before
  }
  assert.ok(calm, 'the world comes to rest')
  asked = 0
  for (let frame = 0; frame < 3; frame++) await running(world, () => true)
  const still = asked
  mirror.position.y = 1
  const moved = asked
  await until(world, ({ planar }) => planar[0]?.matrix[13] === 1)
  assert.deepEqual([still, asked - moved], [0, 1])
})

test('a placed node its store refuses is said once and holds no object; a copy is a node of its kind with its settings', async (t) => {
  const world = engineWorld(t)
  const said: string[] = []
  t.after(
    worldNoticeListeners.subscribe(({ phase, context }) => {
      if (phase === 'content-refused') said.push(String(context?.what))
    }),
  )
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard())
  const wrong = object.fogSphere({ radialDensity: Number.NaN })
  world.scene.add(floor, wrong)
  await running(world, () => world.draws(floor))
  for (let frame = 0; frame < 3; frame++) await running(world, () => true)
  assert.deepEqual([said, held(world).fogs], [['FogSphere'], []])
  const mirror = object.planarReflection({ extraFov: 5 })
  const copy = mirror.clone()
  assert.ok(copy instanceof PlanarReflection && copy !== mirror)
  assert.deepEqual(copy.settings, { extraFov: 5 })
  assert.notEqual(copy.settings, mirror.settings, 'settings of its own')
})

test('the scene is never walked for its placed nodes: not on still images, not as a node or a placed node enters later', async (t) => {
  const world = engineWorld(t)
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard())
  world.scene.add(floor)
  await running(world, () => world.draws(floor))
  let walks = 0
  const walk = world.scene.traverse.bind(world.scene)
  world.scene.traverse = (visit) => (walks++, walk(visit))
  for (let frame = 0; frame < 3; frame++) await running(world, () => true)
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  const mirror = new Group()
  mirror.add(object.planarReflection())
  world.scene.add(mirror)
  await until(world, ({ planar }) => planar.length === 1)
  for (let frame = 0; frame < 3; frame++) await running(world, () => true)
  assert.equal(walks, 0)
})
