import '../../materials/graph/compilerHeld.fixture.ts'
import { NO_RASTERS } from '../../materials/graph/graphRasters.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { taaShape } from './frame.fixture.ts'
import { inertTaaDevice } from './device.fixture.ts'
import {
  prepareTemporalAntialiasing,
  setWebgpuTemporalAntialiasing,
  temporalAside,
} from './prepare.ts'
import { destroyRetired, retireBacklog } from '../../gpu/core/frameRetire.ts'
import { graphRastersOf } from '../../materials/graph/graphRasters.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { TAA_CAPABILITIES } from './capability.ts'
import { beginTaaFrame } from './frame.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createScaleControl } from '../../frame/scale/scaleControl.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

function runtime(temporalAntialiasing: boolean) {
  let changed = 0,
    broken = 0
  const revisions = { scene: 0, view: 0, resources: 0 }
  const scale = createScaleControl(undefined),
    view = { scale }
  const rt = {
    views: { main: view, active: view, persistent: [] },
    context: { temporalAntialiasing },
    gpu: {
      temporal: undefined,
      temporalLevel: 'max',
      device: inertTaaDevice(),
      targetBytes: 0,
      allocatedSize: [4, 2],
      targetSize: [4, 2],
    },
    capabilities: { unsupported: [...TAA_CAPABILITIES] },
    layout: { selectionRoots: [] },
    signal: new AbortController().signal,
    capture: { capturing: false },
    vis: { rasters: NO_RASTERS },
    bounce: { wanted: false },
    // A frame asked of the views: every one's by the resources revision (a switch of the main
    // view's pass), the view's own by its hold broken (a pass rigged, `breakHeldFrame`).
    run: {
      diagnostic: 'beauty',
      gate: {
        revisions,
        resourcesChanged: () => void (changed++, revisions.resources++),
        // The drawn view's own hold broken: the frame a rigged pass asks of its view alone
        // (`breakHeldFrame`), the resources' revision every view reads left as it was.
        breakView: () => void broken++,
      },
    },
    lights: {},
  } as unknown as WebgpuPagesRuntime
  return { rt, changed: () => changed, broken: () => broken }
}

/** Whether the pass's capabilities (`TAA_CAPABILITIES`), granted together, are served. */
const served = (rt: WebgpuPagesRuntime) =>
  TAA_CAPABILITIES.every((name) => !rt.capabilities.unsupported.includes(name))

// The session opened with it off turns it on in place, and off again, without reopening.
test('temporal antialiasing is switched during the session', async () => {
  const { rt, changed, broken } = runtime(false)
  await prepareTemporalAntialiasing(rt, rt.gpu.device!)
  assert.equal(rt.gpu.temporal, undefined, 'refused at opening: nothing created')
  setWebgpuTemporalAntialiasing(rt, 'max')
  assert.equal(served(rt), false, 'not drawn while the program compiles')
  for (let turn = 0; turn < 5; turn++) await new Promise(setImmediate)
  const temporal = rt.gpu.temporal!
  assert.ok(temporal && served(rt), 'rigged in place')
  assert.equal(changed(), 1, 'a frame of every view at the switch')
  assert.equal(broken(), 1, "one of the view's own once rigged")
  temporal.frame.hasHistory = true
  setWebgpuTemporalAntialiasing(rt, 'off')
  assert.equal(served(rt), false)
  assert.equal(temporal.frame.hasHistory, false, 'the history is dropped')
  const cam = { viewProjection: new Float64Array(16), eye: [0, 0, 0] } as unknown as EngineCamera
  beginTaaFrame(rt, cam)
  assert.equal(temporal.frame.active, false, 'off: the image does not accumulate')
  setWebgpuTemporalAntialiasing(rt, 'max')
  assert.ok(rt.gpu.temporal === temporal && served(rt), 'on again: the kept program, at once')
  assert.equal(changed(), 3, 'a frame of every view at each switch')
  assert.equal(broken(), 1, 'the kept program rigs nothing again')
})

// Decision 14: off releases the history's targets — not a byte kept —, the programs stay; on again
// makes them at the view's size, counted with its targets, and the first image starts afresh.
test('switched off, the history leaves its targets; on again, it is made at once', async () => {
  const { rt } = runtime(true)
  await prepareTemporalAntialiasing(rt, rt.gpu.device!)
  const temporal = rt.gpu.temporal!
  Object.assign(rt.gpu, { hdrTexture: {}, displaySize: [4, 2] })
  temporal.resize(taaShape(4, 2), 4, 2, 2)
  const bytes = temporal.historyBytes
  assert.ok(bytes > 0)
  rt.gpu.targetBytes = 1000 + bytes
  setWebgpuTemporalAntialiasing(rt, 'off')
  assert.equal(temporal.historyBytes, 0, 'off: no history target')
  assert.equal(rt.gpu.targetBytes, 1000, 'its bytes leave the count')
  assert.equal(rt.gpu.temporal, temporal, 'the pass and its programs stay')
  setWebgpuTemporalAntialiasing(rt, 'max')
  assert.equal(temporal.historyBytes, bytes, 'on: made again at the view size')
  assert.equal(rt.gpu.targetBytes, 1000 + bytes)
  assert.equal(temporal.frame.hasHistory, false, 'its first image reads no history')
})

// The renderer's temporal upscaling is the pass's own (`TAA_CAPABILITIES`), served and withdrawn
// with it.
test('temporal upscaling is served with the pass', async () => {
  const { rt } = runtime(true)
  assert.equal(served(rt), false, 'not before the pass exists')
  await prepareTemporalAntialiasing(rt, rt.gpu.device!)
  assert.equal(served(rt), true)
  setWebgpuTemporalAntialiasing(rt, 'off')
  assert.equal(served(rt), false)
})

test('a pass switched off while it compiles is not kept', async () => {
  const { rt } = runtime(false)
  await prepareTemporalAntialiasing(rt, rt.gpu.device!)
  setWebgpuTemporalAntialiasing(rt, 'max')
  setWebgpuTemporalAntialiasing(rt, 'off')
  for (let turn = 0; turn < 5; turn++) await new Promise(setImmediate)
  assert.equal(rt.gpu.temporal, undefined)
  assert.equal(served(rt), false)
})

const still = { viewProjection: new Float64Array(16), eye: [0, 0, 0] } as unknown as EngineCamera

// A barrier image after a switch reads no history from before it.
test('a barrier after the switch does not read the history from before it', async () => {
  const { rt } = runtime(true)
  await prepareTemporalAntialiasing(rt, rt.gpu.device!)
  const temporal = rt.gpu.temporal!
  Object.assign(rt.gpu, { targetSize: [4, 2], allocatedSize: [4, 2], displaySize: [4, 2] })
  Object.assign(rt.run, { frame: 3, textureConverging: false })
  temporal.frame.hasHistory = true
  beginTaaFrame(rt, still)
  setWebgpuTemporalAntialiasing(rt, 'off')
  setWebgpuTemporalAntialiasing(rt, 'max')
  rt.run.textureConverging = true
  beginTaaFrame(rt, still)
  assert.equal(temporal.frame.active, true)
  assert.equal(temporal.frame.hasHistory, false, 'the old history is not read')
})

// A capture at the view's size reallocates no target after it: the history is made at once.
test('a pass rigged during a capture gets its history targets', async () => {
  const { rt } = runtime(false)
  await prepareTemporalAntialiasing(rt, rt.gpu.device!)
  Object.assign(rt.gpu, {
    hdrTexture: {},
    targetSize: [4, 2],
    allocatedSize: [4, 2],
    displaySize: [4, 2],
  })
  rt.capture.capturing = true
  setWebgpuTemporalAntialiasing(rt, 'max')
  for (let turn = 0; turn < 5; turn++) await new Promise(setImmediate)
  const bytes = rt.gpu.temporal!.historyBytes
  assert.ok(bytes > 0)
  assert.equal(rt.gpu.targetBytes, bytes, 'counted with the targets')
})

// Switched on while a capture draws in a view of its own, the pass is the main view's.
test('temporal antialiasing rigged during a capture lands on the main view', async () => {
  const { rt } = runtime(false)
  await prepareTemporalAntialiasing(rt, rt.gpu.device!)
  // The main view opened without the pass, as the session did: its level off.
  const main = { gpu: { temporal: undefined, temporalLevel: 'off', targetBytes: 0 } }
  Object.assign(rt, { views: { main, active: { scale: rt.views.main.scale }, persistent: [] } })
  setWebgpuTemporalAntialiasing(rt, 'max')
  for (let turn = 0; turn < 5; turn++) await new Promise(setImmediate)
  assert.ok(main.gpu.temporal, 'held by the main view')
  assert.equal(rt.gpu.temporal, undefined, 'the capture view holds none')
})

// A graph with an offset joins the session: the pass and the velocity stage it reads are made aside
// over the offsets, the view drawing with those in place meanwhile, then swapped in, those it
// replaced retired with the image that may still bind them; a session whose offsets stand makes none.
test('the temporal pass is made aside over the offsets a session gained, swapped in, the old retired', async () => {
  const { rt } = runtime(true)
  const device = rt.gpu.device!
  await prepareTemporalAntialiasing(rt, device)
  const { temporal, velocity } = rt.gpu
  assert.ok(temporal && velocity)
  const reach = { displaced: false, strands: false }
  ;(await temporalAside(rt, device, rt.vis.rasters.offsets, reach)).swap()
  assert.ok(rt.gpu.temporal === temporal && rt.gpu.velocity === velocity, 'the offsets stand')
  const g = material.graph('surface')
  g.output('worldPositionOffset', g.multiply(g.time(), g.constant(1, 0, 0)))
  const next = graphRastersOf([{ graph: g }], rt.vis.rasters)
  const aside = await temporalAside(rt, device, next.offsets, reach)
  assert.ok(
    rt.gpu.temporal === temporal && rt.gpu.velocity === velocity,
    'drawn with those in place while the set is made aside',
  )
  const disposed: string[] = []
  for (const [name, part] of [
    ['pass', temporal],
    ['stage', velocity],
  ] as const)
    Object.defineProperty(part, 'dispose', { value: () => void disposed.push(name) })
  const retired = retireBacklog(device).retired
  rt.vis.rasters = next
  aside.swap()
  assert.ok(rt.gpu.temporal && rt.gpu.temporal !== temporal, 'a pass of its own')
  assert.ok(rt.gpu.velocity && rt.gpu.velocity !== velocity)
  assert.equal(rt.gpu.velocity.wpo.programs, next.offsets)
  assert.deepEqual(disposed, [], 'retired, not destroyed under an image that may bind them')
  assert.ok(retireBacklog(device).retired > retired, 'retired with the image')
  destroyRetired(device)
  assert.deepEqual(disposed.sort(), ['pass', 'stage'], 'let go once no image may bind them')
  const again = rt.gpu.temporal
  ;(await temporalAside(rt, device, next.offsets, reach)).swap()
  assert.equal(rt.gpu.temporal, again, 'once')
})

// A set made aside and dropped — its offsets moved again while it was made — leaves the view's
// stage and pass as they were, those made for it retired.
test('a temporal pass made aside for a set dropped is retired, the view keeping its own', async () => {
  const { rt } = runtime(true)
  const device = rt.gpu.device!
  await prepareTemporalAntialiasing(rt, device)
  const { temporal, velocity } = rt.gpu
  const g = material.graph('surface')
  g.output('worldPositionOffset', g.multiply(g.time(), g.constant(0, 1, 0)))
  const next = graphRastersOf([{ graph: g }], rt.vis.rasters)
  const retired = retireBacklog(device).retired
  const aside = await temporalAside(rt, device, next.offsets, { displaced: false, strands: false })
  aside.drop()
  assert.ok(rt.gpu.temporal === temporal && rt.gpu.velocity === velocity, 'its own kept')
  assert.equal(retireBacklog(device).retired, retired + 1, 'the one made aside retired')
})
