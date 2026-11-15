// The path tracer traces the scene whatever the surface cache does, as Unreal's path tracer traces the ray tracing scene whatever
// Lumen does (`ownRays.ts`): a world whose surface cache holds no card is path traced, and one whose surface cache lights is path
// traced at every image through one trace, the tracer's own, the lighting making none for it — cut by the graph masks the world's
// materials hold, on a device that binds no more than WebGPU's four storage textures a stage.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Light } from '../../../../sdk-core/src/world/light/light.ts'
import { engineWorld } from '../../session/world/engineWorld.fixture.ts'
import { running } from '../../session/world/restyle.fixture.ts'
import { SCENE_TRACE_PARAMS } from '../../lighting/rays/sceneTrace/sceneTraceWgsl.ts'
import type { EngineDiagnostic } from '../../diagnostic/events/types.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'

/** A world drawing a floor under a sun, wearing `worn`, on a device left at WebGPU's limits: four storage textures a stage;
 *  `heard` hears the engine's diagnostics. */
async function litFloor(
  t: Parameters<typeof engineWorld>[0],
  worn = material.meshStandard(),
  heard?: (diagnostic: EngineDiagnostic) => void,
) {
  const world = engineWorld(t, undefined, undefined, { heard })
  const floor = object.mesh(geometry.box(4, 0.1, 4), worn)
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

/** The path tracer's pass of an image. */
const SAMPLE = 'Trillion3D path tracer sample'

/** `world`'s frames led until `done` reads true after one, each frame's verdict and the samples of the path tracer it encoded. */
async function frames(world: ReturnType<typeof engineWorld>, done: () => boolean) {
  const each: { verdict: string; samples: number }[] = []
  for (let frame = 0; frame < 80; frame++) {
    assert.ok(await world.runtime.drawable(), `a session runs: ${world.said.failed}`)
    const at = world.gpu.computePasses.length
    const metrics = world.runtime.render() as FrameMetrics | null
    await Promise.all([new Promise((settle) => setTimeout(settle, 16)), world.runtime.settled()])
    const samples = passes(world, at).filter((label) => label === SAMPLE).length
    each.push({ verdict: metrics?.frameVerdict ?? 'none', samples })
    if (done()) return each
  }
  return assert.fail('the frames end')
}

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
  await running(world, () => passes(world).includes(SAMPLE))
  const from = world.gpu.computePasses.length
  // Up to an image the cache's lighting runs in: until then it has no rays to lend the tracer. Each of
  // them drawn, none held, and path traced once — however many images the lighting takes to be ready.
  const led = await frames(world, () =>
    passes(world, from).includes('Trillion3D surface cache lighting'),
  )
  assert.deepEqual(
    led.map(({ verdict }) => verdict),
    led.map(() => 'drawn'),
    'every image drawn, none held',
  )
  assert.deepEqual(
    led.map(({ samples }) => samples),
    led.map(() => 1),
    'every image path traced, once',
  )
  const drawn = passes(world, from)
  const count = (label: string) => drawn.filter((each) => each === label).length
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

test("the tracer's own trace cuts by the graph masks the world's materials hold", async (t) => {
  const graph = material.graph('surface')
  graph.output('opacityMask', graph.channel(graph.vectorParameter('cut', [0.6, 0, 0, 0]), 'r'))
  const world = await litFloor(t, material.meshStandard({ graph }))
  world.runtime.explorer!.setPathTracing('pathTracing', true)
  // The trace's kernels made over the rasters' graph masks: their program cuts by the mask graph.
  const cut = () =>
    world.gpu.computePipelines.some(({ compute: { module } }) => {
      const { label, code } = module as unknown as GPUShaderModuleDescriptor
      return !!label?.startsWith('Trillion3D path tracer trace') && code.includes('maskGraphValue')
    })
  await running(world, () => passes(world).includes('Trillion3D path tracer sample') && cut())
  assert.deepEqual(world.said.failed, [])
})

// A device's limits are its own for its life: a trace it holds passed them as it was made, and is
// never measured again (`makeTraceSet`). The device here binds 64 bytes of storage at most from
// before the trace is asked, which every trace's buffers pass.
test('a trace the device refuses leaves the view to the lighting and is said once, why with it', async (t) => {
  const told: string[] = []
  const world = await litFloor(t, undefined, ({ phase, context }) => {
    if (phase === 'path-tracing-refused') told.push(String(context.why))
  })
  await running(world, () => true)
  const limits = world.gpu.device.limits as { maxStorageBufferBindingSize: number }
  limits.maxStorageBufferBindingSize = 64
  world.runtime.explorer!.setPathTracing('pathTracing', true)
  const from = world.gpu.computePasses.length
  for (let frame = 0; frame < 4; frame++) await running(world, () => true)
  assert.ok(!passes(world, from).includes('Trillion3D path tracer sample'), 'nothing traced')
  assert.equal(told.length, 1, 'said once')
  assert.match(told[0]!, /bind past the device's storage limit/)
})
