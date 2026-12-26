import test from 'node:test'
import assert from 'node:assert/strict'
import { metricsOf, vertexBytesOf } from './metrics.ts'
import { createWebgpuRunState } from '../backend/state/runState.ts'
import { createWebgpuVisState } from '../backend/state/visState.ts'
import { createWebgpuBlendState } from '../../blend/state.ts'
import { createWebgpuLightState } from '../backend/state/lights.ts'
import { createWebgpuBounceState } from '../backend/state/bounce.ts'
import { createWebgpuTimingState } from '../backend/state/timing.ts'
import { createScaleControl } from '../scale/scaleControl.ts'
import { createTileCounters } from '../../materials/virtual/counters.ts'
import { PAGED_SHADOW_STAGES } from '../../diagnostic/world/metricKeys.ts'
import { directLightTimings } from '../../diagnostic/time/stage/mapping.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** The smallest runtime `metricsOf` reads: fresh states around `run` and `gpu`, nothing
 *  streamed yet. */
function runtimeOver(
  run: ReturnType<typeof createWebgpuRunState>,
  gpu: object = {},
  counters = { walkedRequests: 0, walkedUnits: 0 },
) {
  return {
    run,
    // A view's state holds the size it draws at from its creation (`createWebgpuGpuState`).
    gpu: { targetSize: [1, 1], ...gpu },
    vis: createWebgpuVisState(),
    timing: createWebgpuTimingState(),
    blendState: createWebgpuBlendState(),
    services: {
      ...{ bootstrapState: { ready: true }, residencySets: { keepCount: 0 } },
      residency: { counters },
    },
    setup: { geometryPool: { slots: 0 }, texturePool: {} },
    lights: createWebgpuLightState(),
    bounce: createWebgpuBounceState(false, {}),
    views: { main: { scale: createScaleControl(undefined) } },
    // A session no world opened: none of the modules' words (`moduleGatesOf`), no mark held.
    context: {},
  } as unknown as WebgpuPagesRuntime
}

// The triangles drawn are the cut's selected, its drawn list taken after both its occlusion
// passes, without the `pending` guard (`!gpuMetricsReady`) that hides `submittedTriangles`.
test('metricsOf publishes drawnTriangles as the cut selected them', () => {
  const run = createWebgpuRunState()
  run.gpuMetricsReady = false // An image still in flight: submittedTriangles must be null.
  run.selectedTriangles = 4321
  const metrics = metricsOf(runtimeOver(run))
  assert.equal(metrics.selectedTriangles, 4321)
  assert.equal(metrics.drawnTriangles, 4321)
  assert.equal(metrics.submittedTriangles, null, 'witness: the pending guard does hide this one')
})

test("the bounce's metrics are made only where a value moved, and a result held is the caller's own", () => {
  const rt = runtimeOver(createWebgpuRunState())
  const first = metricsOf(rt).bounce
  assert.equal(metricsOf(rt).bounce, first, 'nothing moved: the same record, none made')
  rt.bounce.probesUpdated = 7
  const second = metricsOf(rt).bounce
  assert.equal(second?.probesUpdated, 7, 'a value moved: read')
  assert.equal(first?.probesUpdated, 0, 'the result held before is not rewritten')
})

test('what the streaming’s last update walked reaches the result', () => {
  const metrics = metricsOf(
    runtimeOver(createWebgpuRunState(), {}, { walkedRequests: 3, walkedUnits: 41 }),
  )
  assert.deepEqual([metrics.residencyRequestsWalked, metrics.residencyUnitsWalked], [3, 41])
})

test("texture metrics are the streamer's, and `null` until it is built", () => {
  const rt = runtimeOver(createWebgpuRunState())
  const before = metricsOf(rt) as Record<string, unknown>
  assert.equal('texturePoolBytes' in before, false, 'no pool: nothing is published, not even zero')
  rt.vis.textures = {
    metrics: () => ({ texturePoolBytes: 512, textureTilesResident: 3, textureLevelReads: null }),
  } as unknown as typeof rt.vis.textures
  const metrics = metricsOf(rt)
  assert.equal(metrics.texturePoolBytes, 512)
  assert.equal(metrics.textureTilesResident, 3)
  assert.equal(metrics.textureLevelReads, null, 'without a level reader: unmeasured, never zero')
})

// The geometry bytes beside the page pool are the float pool's three lists, read where they lie:
// nothing else holds vertices (a transparent draws its clusters from the page cache).
test("vertexBytesOf sums the float pool's positions, UVs and normal atlas, a missing one as zero", () => {
  const buffer = (size: number) => ({ size }) as unknown as GPUBuffer
  const bytes = (vis: object) => vertexBytesOf(vis as Parameters<typeof vertexBytesOf>[0])
  assert.equal(bytes({}), 0)
  const pool = { concatPos: buffer(2048), concatUv: buffer(512), vertexPool: { normalBytes: 96 } }
  assert.equal(bytes(pool), 2048 + 512 + 96)
  assert.equal(bytes({ concatUv: buffer(64) }), 64)
})

// The effect chain's targets count in the frame target bytes, like the frame's own.
test('the targets of the effect chain count in gpuFrameTargetBytes', () => {
  const gpu = { targetBytes: 1000, effects: { bytes: 24 } }
  assert.equal(metricsOf(runtimeOver(createWebgpuRunState(), gpu)).gpuFrameTargetBytes, 1024)
  const bare = { targetBytes: 1000 }
  assert.equal(metricsOf(runtimeOver(createWebgpuRunState(), bare)).gpuFrameTargetBytes, 1000)
})

test('the tone table’s texture counts in gpuFrameTargetBytes, whatever its size', () => {
  const gpu = { targetBytes: 1000, deferred: { toneLut: { bytes: 32 ** 3 * 8 } } }
  assert.equal(metricsOf(runtimeOver(createWebgpuRunState(), gpu)).gpuFrameTargetBytes, 263144)
})

test('the display cadence and the GPU idle are published as the scale clock and the timer hold them', () => {
  const rt = runtimeOver(createWebgpuRunState())
  const before = metricsOf(rt)
  assert.equal(before.rafIntervalMs, null, 'no frame interval before two frames')
  assert.equal(before.displayRefreshMs, null, 'no refresh before the clock finds one')
  for (let frame = 0; frame < 4; frame++) rt.views.main.scale.tick((frame * 1000) / 120)
  // A frame that missed a refresh: two of them, read on the same grid.
  rt.views.main.scale.tick((5 * 1000) / 120)
  rt.timing.lastGpuIdleMs = 1.25
  const metrics = metricsOf(rt)
  assert.ok(Math.abs(metrics.rafIntervalMs! - 2000 / 120) < 1e-9)
  assert.ok(Math.abs(metrics.displayRefreshMs! - 1000 / 120) < 1e-9)
  assert.equal(metrics.gpuIdleMs, 1.25)
})

test('the cadence the frame pace holds and the refreshes the main images missed are published, the cadence null before the refresh is measured', () => {
  const rt = runtimeOver(createWebgpuRunState())
  // A page capped at 30 images a second: every fourth refresh at 120 Hz, once it is measured.
  rt.views.main.scale = createScaleControl(undefined, 30)
  const before = metricsOf(rt)
  assert.equal(before.cadenceTicks, null, 'no cadence before the clock finds the refresh')
  assert.equal(before.missedRefreshes, 0, 'none missed')
  for (let frame = 0; frame < 4; frame++) rt.views.main.scale.tick((frame * 1000) / 120)
  rt.views.main.scale.tick((5 * 1000) / 120)
  rt.views.main.scale.flight.missed = 3
  const metrics = metricsOf(rt)
  assert.equal(metrics.cadenceTicks, 4, 'every fourth refresh')
  assert.equal(metrics.missedRefreshes, 3)
})

test('the size the image was drawn at is the one every pass up to the resolve drew at', () => {
  const gpu = { targetSize: [1728, 1112] }
  const metrics = metricsOf(runtimeOver(createWebgpuRunState(), gpu))
  assert.deepEqual([metrics.renderWidth, metrics.renderHeight], [1728, 1112])
})

const keysOf = (rt: WebgpuPagesRuntime, held?: Parameters<typeof metricsOf>[1]) =>
  Object.keys(metricsOf(rt, held))

test('a result is the caller’s own: the next frame’s metrics do not rewrite it', () => {
  const rt = runtimeOver(createWebgpuRunState()),
    held: Parameters<typeof metricsOf>[1] = []
  rt.run.selectedTriangles = 1
  const first = metricsOf(rt, held)
  rt.run.selectedTriangles = 2
  const second = metricsOf(rt, held)
  assert.equal(first.selectedTriangles, 1)
  assert.equal(second.selectedTriangles, 2)
  assert.notEqual(first, second)
})

test('the keys and their order do not depend on what the metrics held, and leave with their part', () => {
  const rt = runtimeOver(createWebgpuRunState()),
    held: Parameters<typeof metricsOf>[1] = []
  const bare = keysOf(rt)
  assert.deepEqual(keysOf(rt, held), bare)
  const textures = {
    metrics: () => ({ texturePoolBytes: 512 }),
  } as unknown as typeof rt.vis.textures
  const tiles = {
    poolMetrics: () => ({
      tileLightPoolReserved: 1,
      tileLightPoolCapacity: 2,
      tileLightPoolOverflowed: false,
    }),
  } as unknown as typeof rt.lights.tiles
  rt.vis.textures = textures
  const textured = keysOf(rt)
  assert.deepEqual(keysOf(rt, held), textured)
  assert.ok(textured.indexOf('texturePoolBytes') > textured.indexOf('totalSubmittedTriangles'))
  assert.ok(textured.indexOf('texturePoolBytes') < textured.indexOf('cpuSubmitMs'))
  rt.lights.tiles = tiles
  const tiled = keysOf(rt)
  assert.deepEqual(keysOf(rt, held), tiled)
  assert.ok(tiled.indexOf('tileLightPoolReserved') > tiled.indexOf('gpuLightingMs'))
  assert.ok(tiled.indexOf('tileLightPoolOverflowed') < tiled.indexOf('shadowPoolBytes'))
  rt.vis.textures = undefined
  assert.equal(keysOf(rt, held).includes('texturePoolBytes'), false)
  rt.lights.tiles = undefined
  assert.deepEqual(keysOf(rt, held), bare)
})

// Each is copied by name, for its cost: a field added beside these must fail here, not read `null`
// for ever.
test('every texture metric the counters make reaches the result', () => {
  const made = createTileCounters().metrics([], { liveBytes: 1 }, 'bc') as Record<string, unknown>
  const rt = runtimeOver(createWebgpuRunState())
  rt.vis.textures = { metrics: () => made } as unknown as typeof rt.vis.textures
  const metrics = metricsOf(rt) as Record<string, unknown>
  for (const key of Object.keys(made)) assert.equal(metrics[key], made[key], key)
})

test('every light tile metric reaches the result', () => {
  type Pool = ReturnType<NonNullable<WebgpuPagesRuntime['lights']['tiles']>['poolMetrics']>
  // Typed in full: a field added to the pool's metrics does not compile here.
  const made: Required<Pool> = {
    tileLightPoolReserved: 1,
    tileLightPoolCapacity: 2,
    tileLightPoolOverflowed: true,
  }
  const rt = runtimeOver(createWebgpuRunState())
  rt.lights.tiles = { poolMetrics: () => made } as unknown as typeof rt.lights.tiles
  const metrics = metricsOf(rt) as Record<string, unknown>
  for (const [key, value] of Object.entries(made)) assert.equal(metrics[key], value, key)
})

test('every shadow stage and direct light time has its place in the result', () => {
  const keys = new Set(Object.keys(metricsOf(runtimeOver(createWebgpuRunState()))))
  for (const key of [...PAGED_SHADOW_STAGES, ...Object.keys(directLightTimings(null))])
    assert.ok(keys.has(key), key)
})

test("the last image's time from its step to the canvas and to the device's answer is published, null where none is known", () => {
  const run = createWebgpuRunState()
  const before = metricsOf(runtimeOver(run))
  assert.equal(before.stepToCanvasMs, null, 'none before an image')
  assert.equal(before.stepToDoneMs, null, 'nor an answer')
  run.delay.toCanvas = 24.5
  run.delay.toDone = 31.25
  const after = metricsOf(runtimeOver(run))
  assert.equal(after.stepToCanvasMs, 24.5)
  assert.equal(after.stepToDoneMs, 31.25)
})

test('metricsOf publishes the world graph’s record bytes, none for a session without one', () => {
  const rt = runtimeOver(createWebgpuRunState())
  const none = metricsOf(rt)
  assert.deepEqual([none.worldGraphBytes, none.worldGraphReadBytes], [0, 0])
  Object.assign(rt.context, { worldRoots: { graph: { standing: 700, read: 900 } } })
  const held = metricsOf(rt)
  assert.deepEqual([held.worldGraphBytes, held.worldGraphReadBytes], [700, 900])
})
