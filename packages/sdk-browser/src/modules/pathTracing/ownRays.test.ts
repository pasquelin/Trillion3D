// The path tracer traces the scene whatever the surface atlas does, through a scene trace of its own that no lighting lends it
// (`ownRays.ts`): a world whose surface atlas holds no imprint is path traced, and one whose surface atlas lights is path
// traced at every image through one trace, the tracer's own, the lighting making none for it — cut by the graph masks the world's
// materials hold, on a device that binds no more than WebGPU's four storage textures a stage.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { running } from '../../session/world/restyle.fixture.ts'
import { SCENE_TRACE_PARAMS } from '../../lighting/rays/sceneTrace/sceneTraceWgsl.ts'
import type { EngineDiagnostic } from '../../diagnostic/events/types.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { SAMPLE, floorWorld } from './floorWorld.fixture.ts'

type LitFloor = Awaited<ReturnType<typeof litFloor>>

/** The floor world (`floorWorld`) wearing `worn`, on a device left at WebGPU's limits: four storage
 *  textures a stage; `heard` hears the engine's diagnostics. Opened, its floor drawn. */
async function litFloor(
  t: Parameters<typeof floorWorld>[0],
  worn = material.meshStandard(),
  heard?: (diagnostic: EngineDiagnostic) => void,
) {
  const lit = floorWorld(t, {}, { worn, heard })
  await running(lit.world, () => lit.world.draws(lit.floor))
  return lit
}

/** The buffers of scene traces made so far. */
const traceBuffers = ({ world }: LitFloor) =>
  world.gpu.buffers.filter(({ label }) => label?.startsWith('Trillion3D scene trace'))
const traces = (lit: LitFloor) => traceBuffers(lit).length

/** The world's frames led until `done` reads true after one, each frame's verdict and the samples of the path tracer it encoded. */
async function frames({ world, passes }: LitFloor, done: () => boolean) {
  const each: { verdict: string; samples: number }[] = []
  for (let frame = 0; frame < 80; frame++) {
    assert.ok(await world.runtime.drawable(), `a session runs: ${world.said.failed}`)
    const at = world.gpu.computePasses.length
    const metrics = world.runtime.render() as FrameMetrics | null
    await Promise.all([new Promise((settle) => setTimeout(settle, 16)), world.runtime.settled()])
    const samples = passes(at).filter((label) => label === SAMPLE).length
    each.push({ verdict: metrics?.frameVerdict ?? 'none', samples })
    if (done()) return each
  }
  return assert.fail('the frames end')
}

test('a world whose surface atlas holds no imprint is path traced', async (t) => {
  const { world, passes, traced } = await litFloor(t)
  const session = world.runtime.explorer!
  session.setSurfaceAtlas('runtimeMeshImprints', false)
  await running(world, () => true)
  const from = world.gpu.computePasses.length
  session.setPathTracing('pathTracing', true)
  await running(world, () => traced(from))
  assert.ok(!passes(from).includes('Trillion3D surface atlas lighting'), 'no cache lit')
  assert.deepEqual(world.said.failed, [])
})

test('a world whose surface atlas lights is path traced at every image through the same trace, the lighting making none for it', async (t) => {
  const lit = await litFloor(t)
  const { world, passes, traced } = lit
  const before = traces(lit)
  world.runtime.explorer!.setPathTracing('pathTracing', true)
  await running(world, () => traced())
  const from = world.gpu.computePasses.length
  // Up to an image the cache's lighting runs in: until then it has no rays to lend the tracer. Each of
  // them drawn, none held, and path traced once — however many images the lighting takes to be ready.
  const led = await frames(lit, () => passes(from).includes('Trillion3D surface atlas lighting'))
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
  const drawn = passes(from)
  const count = (label: string) => drawn.filter((each) => each === label).length
  assert.equal(count('Trillion3D scene trace culling'), count(SAMPLE))
  assert.equal(traces(lit) - before, 3, 'one trace made: its geometry, its table, its parameters')
})

test("the tracer's own trace follows the session's ray tracing settings, as the lighting's does", async (t) => {
  const { world, traced } = await litFloor(t)
  const session = world.runtime.explorer!
  session.setSurfaceAtlas('runtimeMeshImprints', false)
  session.setSurfaceAtlas('surfaceAtlasHardwareRayTracingMaxIterations', 7)
  session.setPathTracing('pathTracing', true)
  await running(world, () => traced())
  const { data } = world.gpu.writes
    .filter(({ buffer }) => buffer.label === 'Trillion3D scene trace parameters')
    .at(-1)!
  const words = new Uint32Array(data.buffer, data.byteOffset, SCENE_TRACE_PARAMS.words)
  assert.equal(words[SCENE_TRACE_PARAMS.at.maxIterations], 7)
})

test("a view no more path traced gives the tracer's own trace back", async (t) => {
  const lit = await litFloor(t)
  const { world, traced } = lit
  const session = world.runtime.explorer!
  session.setSurfaceAtlas('runtimeMeshImprints', false)
  session.setPathTracing('pathTracing', true)
  await running(world, () => traced())
  const made = traceBuffers(lit)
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
  const { world, traced } = await litFloor(t, material.meshStandard({ graph }))
  world.runtime.explorer!.setPathTracing('pathTracing', true)
  // The trace's kernels made over the rasters' graph masks: their program cuts by the mask graph.
  const cut = () =>
    world.gpu.computePipelines.some(({ compute: { module } }) => {
      const { label, code } = module as unknown as GPUShaderModuleDescriptor
      return !!label?.startsWith('Trillion3D path tracer trace') && code.includes('maskGraphValue')
    })
  await running(world, () => traced() && cut())
  assert.deepEqual(world.said.failed, [])
})

// A device's limits are its own for its life: a trace it holds passed them as it was made, and is
// never measured again (`makeTraceSet`). The device here binds 64 bytes of storage at most from
// before the trace is asked, which every trace's buffers pass.
test('a trace the device refuses leaves the view to the lighting and is said once, why with it', async (t) => {
  const told: string[] = []
  const { world, traced } = await litFloor(t, undefined, ({ phase, context }) => {
    if (phase === 'path-tracing-refused') told.push(String(context.why))
  })
  await running(world, () => true)
  const limits = world.gpu.device.limits as { maxStorageBufferBindingSize: number }
  limits.maxStorageBufferBindingSize = 64
  world.runtime.explorer!.setPathTracing('pathTracing', true)
  const from = world.gpu.computePasses.length
  for (let frame = 0; frame < 4; frame++) await running(world, () => true)
  assert.ok(!traced(from), 'nothing traced')
  assert.equal(told.length, 1, 'said once')
  assert.match(told[0]!, /bind past the device's storage limit/)
})
