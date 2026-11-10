// The path tracer traces the scene whatever the surface cache does, as Unreal's path tracer traces the ray tracing scene whatever
// Lumen does (`ownRays.ts`): a world whose surface cache holds no card is path traced, and one whose surface cache lights is path
// traced at every image through one trace, the tracer's own, the lighting making none for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Light } from '../../../../sdk-core/src/world/light/light.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { engineWorld } from '../../session/world/engineWorld.fixture.ts'
import { running } from '../../session/world/restyle.fixture.ts'
import { SCENE_TRACE_PARAMS } from '../rays/sceneTrace/sceneTraceWgsl.ts'

/** A world drawing a floor under a sun, on a device that binds the accumulation's five storage textures, as a browser's does. */
async function litFloor(t: Parameters<typeof engineWorld>[0]) {
  const limits = { ...BACKEND.limits, maxStorageTexturesPerShaderStage: 8 }
  const world = engineWorld(t, undefined, { ...BACKEND, limits })
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard())
  world.scene.add(floor, new Light('directional', { intensity: 3 }))
  await running(world, () => world.draws(floor))
  return world
}

/** The labels of the compute passes the world encoded from `from` on. */
const passes = (world: ReturnType<typeof engineWorld>, from = 0) =>
  (world.gpu.computePasses as { label?: string }[]).slice(from).map((pass) => pass.label ?? '')
/** The buffers of scene traces made so far. */
const traceBuffers = (world: ReturnType<typeof engineWorld>) =>
  world.gpu.buffers.filter(({ label }) => label?.startsWith('Trillion3D scene trace'))
const traces = (world: ReturnType<typeof engineWorld>) => traceBuffers(world).length

test('a world whose surface cache holds no card is path traced', async (t) => {
  const world = await litFloor(t)
  const session = world.runtime.explorer!
  session.setSurfaceCache('runtimeMeshCards', false)
  await running(world, () => true)
  const from = world.gpu.computePasses.length
  session.setPathTracing('pathTracing', true)
  await running(world, () => passes(world, from).includes('Trillion3D path tracer sample'))
  assert.ok(!passes(world, from).includes('Trillion3D surface cache lighting'), 'no cache lit')
  assert.deepEqual(world.said.failed, [])
})

test('a world whose surface cache lights is path traced at every image through the same trace, the lighting making none for it', async (t) => {
  const world = await litFloor(t)
  const before = traces(world)
  world.runtime.explorer!.setPathTracing('pathTracing', true)
  await running(world, () => passes(world).includes('Trillion3D path tracer sample'))
  const from = world.gpu.computePasses.length
  // Up to an image the cache's lighting runs in: until then it has no rays to lend the tracer.
  await running(world, () => passes(world, from).includes('Trillion3D surface cache lighting'))
  const drawn = passes(world, from)
  const count = (label: string) => drawn.filter((each) => each === label).length
  assert.ok(count('Trillion3D path tracer sample') > 3, 'the images before it traced too')
  assert.equal(count('Trillion3D scene trace culling'), count('Trillion3D path tracer sample'))
  assert.equal(traces(world) - before, 3, 'one trace made: its geometry, its table, its parameters')
})

test("the tracer's own trace follows the session's ray tracing settings, as the lighting's does", async (t) => {
  const world = await litFloor(t)
  const session = world.runtime.explorer!
  session.setSurfaceCache('runtimeMeshCards', false)
  session.setSurfaceCache('surfaceCacheHardwareRayTracingMaxIterations', 7)
  session.setPathTracing('pathTracing', true)
  await running(world, () => passes(world).includes('Trillion3D path tracer sample'))
  const { data } = world.gpu.writes
    .filter(({ buffer }) => buffer.label === 'Trillion3D scene trace parameters')
    .at(-1)!
  const words = new Uint32Array(data.buffer, data.byteOffset, SCENE_TRACE_PARAMS.words)
  assert.equal(words[SCENE_TRACE_PARAMS.at.maxIterations], 7)
})

test("a view no more path traced gives the tracer's own trace back", async (t) => {
  const world = await litFloor(t)
  const session = world.runtime.explorer!
  session.setSurfaceCache('runtimeMeshCards', false)
  session.setPathTracing('pathTracing', true)
  await running(world, () => passes(world).includes('Trillion3D path tracer sample'))
  const made = traceBuffers(world)
  assert.ok(made.length > 0)
  session.setPathTracing('pathTracing', false)
  await running(world, () => true)
  assert.deepEqual(
    made.filter((buffer) => !world.gpu.destroyed.includes(buffer)),
    [],
  )
})
