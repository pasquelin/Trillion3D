// A held frame cannot hide the arrival of a contract program.
//
// `holdWebgpuFrame` holds the frame as long as the three revisions and the signature have not
// moved. Compilation of the deferred lighting program finishes between two frames, without any
// step writing it: as long as its arrival incremented no revision, two identical frames froze
// the raw albedo of `unlit` until a foreign invalidation. The `onReady` callback of
// `createDeferredLighting` repairs that at the origin of the change, and that is what this file
// proves with the real bricks: `createDeferredLighting`, `run.gate.resourcesChanged`,
// `holdWebgpuFrame`, `keepWebgpuFrame`. `rt` is mounted by hand, reduced to what `frameSettled`
// reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { heldOnAnswer } from './deviceAnswer.fixture.ts'
import { FRAMES_NOT_DRAWN, imageCounted } from './imageCount.fixture.ts'
import { openWhy } from '../../diagnostic/why/window.ts'
import { keepWebgpuFrame } from './hold.ts'
import { createDeferredLighting } from '../../lighting/deferred/deferred.ts'
import type { DirectLightResources } from '../../lighting/deferred/program.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { armHold, drawFinalImage, establishedRt, keptImage, settledRt } from './hold.fixture.ts'
import { holdFrame } from './holdFrame.fixture.ts'
import { CUT_MOVING } from './unsettled.ts'
import { surface, view } from './deferredHarness.fixture.ts'
import { deferredLightingHarness } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { directLightResources } from '../prepare/contractLight.ts'
import { heldCompiles, track } from '../../lighting/deferred/compileLedger.ts'
import { advanceImageNumber } from './imageNumber.ts'
import { ALL_ASKS, CAUSE, STANDING_ASKS } from '../../diagnostic/why/names.ts'
import { WORLD_TIME } from '../../materials/graph/clocks.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

installGpuGlobals()

test('GEO-02: the contract program that finishes compiling breaks the held frame', async () => {
  const h = deferredLightingHarness()
  const rt = settledRt()
  // The wiring of `../prepare/preparePages.ts`, word for word.
  const lighting = await createDeferredLighting(h.device, () =>
    rt.run.gate.resourcesChanged(CAUSE.litProgram),
  )
  rt.gpu.deferred = lighting

  // The frame binds what the hold asks the lit program for (`contractLight.ts`), the engine's own
  // resources: one program asked, whose arrival is one resource. A hand-written key that differs
  // in one cut (the lobes) asks a second program, and each arrival bumped the revision.
  const direct = directLightResources(rt)
  // Two identical real frames: DIRECT compilation is started, `unlit` renders while waiting.
  for (let i = 0; i < 2; i++) {
    lighting.bind(surface, view(), view(), true, direct, () => {})
    imageCounted(rt.run)
    keepWebgpuFrame(rt)
  }
  assert.equal(lighting.usesContract, false, 'compilation starts, the render stays unlit')
  assert.equal(rt.run.gate.hold.stable, true, 'two identical frames in a row arm the hold')
  // Holding during compilation remains right: nothing has changed the frame yet.
  assert.equal(holdFrame(rt, h.device), true)
  const frameTenue = rt.run.frame

  // The program arrives: the callback increments resources and breaks the hold.
  const ressources = rt.run.gate.revisions.resources
  h.finishCompilation()
  await lighting.settle()
  assert.equal(rt.run.gate.revisions.resources, ressources + 1, 'the arrived program is a resource')
  assert.equal(holdFrame(rt, h.device), false, 'the next frame is remade')
  assert.equal(rt.run.frameHeld, false)

  // The remade frame adopts the contract program: the declared light finally lights.
  lighting.bind(surface, view(), view(), true, direct, () => {})
  imageCounted(rt.run)
  keepWebgpuFrame(rt)
  assert.equal(lighting.usesContract, true, 'contract draws the frame after arrival')
  assert.equal(rt.run.frame, frameTenue + 1)
  keepWebgpuFrame(rt)
  drawFinalImage(rt, h.device)
  assert.equal(holdFrame(rt, h.device), true, 'the contract frame is held once remade')
})

test('GEO-02: both contract variants announce their arrival, DIRECT as well as BOUNCE', async () => {
  const h = deferredLightingHarness()
  let arrivees = 0
  const lighting = await createDeferredLighting(h.device, () => arrivees++)
  const bounce = { lights: {}, bounceGrid: {}, probes: {} } as unknown as DirectLightResources
  lighting.bind(surface, view(), view(), true, { lights: {} as GPUBuffer }, () => {})
  lighting.bind(surface, view(), view(), true, bounce, () => {})
  assert.equal(arrivees, 0, 'nothing is announced while both compilations last')
  h.finishCompilation()
  await lighting.settle()
  assert.equal(arrivees, 2, 'DIRECT and BOUNCE each announce theirs')
})

test('a frame held on a compile in flight is no image: a world that compiles meanwhile ends at the image number of one that did not', () => {
  const h = deferredLightingHarness()
  const warm = settledRt(),
    cold = settledRt()
  warm.gpu.device = cold.gpu.device = h.device
  // The warm world holds its still frame once; the cold one first meets a program its frames wait for, and is asked three times.
  let arrives!: () => void
  track(h.device, new Promise<void>((resolve) => (arrives = resolve)), true)
  /** A frame entry that holds: the hold, then the frame entry's number (`renderWebgpuPages`). */
  const entry = (rt: typeof cold) => {
    const held = holdFrame(rt, h.device)
    advanceImageNumber(rt.run, held, rt.timing.clock)
    return held
  }
  for (let i = 0; i < 3; i++) {
    assert.equal(entry(cold), true, 'held on the answer')
    assert.equal(cold.run.frameHeld, false, 'not the still frame the page waits for')
  }
  assert.equal(cold.run.frame, FRAMES_NOT_DRAWN, 'three frames held on an answer advanced no image')
  arrives()
  return Promise.resolve().then(() => {
    keepWebgpuFrame(cold)
    keepWebgpuFrame(warm)
    entry(cold)
    entry(warm)
    assert.equal(cold.run.frame, warm.run.frame, 'the same image number once the program is there')
  })
})

test('a frame held on targets the device has not granted draws nothing: it is no still frame and advances no image', () => {
  const h = deferredLightingHarness()
  const rt = settledRt()
  rt.gpu.device = h.device
  ;(rt.gpu as { targetGrant?: unknown }).targetGrant = { mode: 'held' }
  for (let i = 0; i < 3; i++) {
    const held = holdFrame(rt, h.device)
    advanceImageNumber(rt.run, held, rt.timing.clock)
    assert.equal(held, true, 'held on the grant')
    assert.equal(rt.run.heldEmpty, true, 'it drew no image')
  }
  assert.equal(rt.run.frame, FRAMES_NOT_DRAWN, 'three frames held on a grant advanced no image')
})

test('a run of frames held on the grant is recorded image by image, in order, none advancing the image number', () => {
  const h = deferredLightingHarness()
  const rt = settledRt()
  rt.gpu.device = h.device
  ;(rt.gpu as { targetGrant?: unknown }).targetGrant = { mode: 'held' }
  const why = openWhy(rt.run.gate.why!)
  for (let i = 0; i < 3; i++) holdFrame(rt, h.device)
  const window = why.read()!
  assert.deepEqual(
    window.images.map(({ frame, verdict }) => [frame, verdict]),
    [
      [FRAMES_NOT_DRAWN, 'targetsAwaited'],
      [FRAMES_NOT_DRAWN, 'targetsAwaited'],
      [FRAMES_NOT_DRAWN, 'targetsAwaited'],
    ],
  )
  assert.deepEqual(
    [window.frames, window.counts.main?.verdicts],
    [{ from: 0, to: 2 }, { targetsAwaited: 3 }],
  )
  assert.equal(rt.run.frameVerdict, 'targetsAwaited', 'published as the frame’s verdict')
  assert.equal(rt.run.drawnBecause, null, 'held: drawn for nothing')
  assert.deepEqual(
    window.images.map(({ answer }) => answer),
    ['targets in flight', 'targets in flight', 'targets in flight'],
  )
  // Settled and still held: refused at this size, waiting to be asked again.
  Object.assign(rt.gpu.targetGrant!, { settled: true })
  holdFrame(rt, h.device)
  assert.deepEqual(why.read()!.images[0].answer, 'targets refused')
})

test('an image a capture draws while the device still answers is recorded drawn, held on no answer', () => {
  const h = deferredLightingHarness()
  const rt = settledRt()
  rt.gpu.device = h.device
  track(h.device, new Promise<void>(() => {}), true, 'lit program')
  Object.assign(rt.capture, { capturing: true })
  const why = openWhy(rt.run.gate.why!)
  assert.equal(holdFrame(rt, h.device), false, 'a capture is never held')
  assert.equal(heldOnAnswer(rt), 'pipelines', 'what a frame would have been held on')
  assert.deepEqual(
    why.read()!.images.map(({ verdict, because, answer }) => [verdict, because, answer]),
    [['drawn', 'capturing', null]],
  )
})

test('a frame held on a compile in flight names what it waits for', async () => {
  const h = deferredLightingHarness()
  const rt = settledRt()
  rt.gpu.device = h.device
  let arrives!: () => void
  track(h.device, new Promise<void>((resolve) => (arrives = resolve)), true, 'lit program')
  assert.equal(holdFrame(rt, h.device), true, 'held on the answer')
  assert.deepEqual(heldCompiles(h.device), ['lit program'])
  assert.equal(heldOnAnswer(rt), 'pipelines', 'the answer the frame was held on')
  assert.equal(rt.run.heldEmpty, true, 'it drew no image')
  arrives()
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(heldCompiles(h.device), [])
  assert.equal(holdFrame(rt, h.device), false, 'drawn once it answered')
  assert.equal(heldOnAnswer(rt), null, 'and held on none')
})

test('a frame held on a compile is recorded with the answer it waited for, and the frame drawn after it', async () => {
  const h = deferredLightingHarness()
  const rt = settledRt()
  rt.gpu.device = h.device
  const why = openWhy(rt.run.gate.why!)
  let arrives!: () => void
  track(h.device, new Promise<void>((resolve) => (arrives = resolve)), true, 'lit program')
  holdFrame(rt, h.device)
  arrives()
  await Promise.resolve()
  await Promise.resolve()
  holdFrame(rt, h.device)
  assert.deepEqual(
    why.read()!.images.map(({ verdict, answer }) => [verdict, answer]),
    [
      ['heldOnAnswer', 'pipelines'],
      ['drawn', null],
    ],
  )
})

test('the light beginning is a change of the noise’s clock: the image is drawn although the gate stands, and the establishment goes on to its final image', () => {
  const { device } = deferredLightingHarness()
  const rt = settledRt()
  const lighting: { begunAt?: number } = {}
  Object.assign(rt, { surfaceAtlas: { lighting, settings: {} } })
  armHold(rt)
  assert.equal(holdFrame(rt, device), false, 'the light has not begun: drawn')
  imageCounted(rt.run)
  keepWebgpuFrame(rt)
  lighting.begunAt = rt.run.images
  assert.equal(holdFrame(rt, device), false, 'it began: a change, drawn though nothing else moved')
  imageCounted(rt.run)
  keepWebgpuFrame(rt)
  drawFinalImage(rt, device)
  assert.equal(holdFrame(rt, device), true, 'established: held')
})

test('an image after a change, kept once, confirms it; one whose last two images’ work differed is unstable', () => {
  const { rt, device } = establishedRt()
  rt.run.gate.resourcesChanged(CAUSE.pageLanded)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'resources')
  keptImage(rt)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'confirming', 'the revisions moved since the keep before')
  // The image kept next draws one call more: no revision moved, its work did.
  rt.run.gpuDrawCalls++
  keptImage(rt)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'unstable', 'the last two images’ work differed')
})

/** The frame entry's read of the camera (`viewChanged`), moved `step` along its view's x first, at
 *  the quality threshold `error`. */
function seeCamera(rt: WebgpuPagesRuntime, step = 0, error = 1) {
  const { gate } = rt.run
  gate.cam.view[12] += step
  gate.viewChanged(gate.cam, [4, 4], error)
}

test('a camera that moves draws its image for the view, the cut it moves owed by it all the same', () => {
  const { rt, device } = establishedRt((made) => seeCamera(made))
  // The camera moved, and the cut was taken under the camera before it (`cutMoving`).
  seeCamera(rt, 1)
  rt.run.cutPosesHeld = false
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'view', 'the view moved: the cause, before the cut it moves')
  assert.equal(rt.run.imageAsked.unsettled & CUT_MOVING, CUT_MOVING, 'its cut owed all the same')
  // The camera stands again: the cut still read under the last pose is the work drawn for.
  keptImage(rt)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'cutMoving', 'a view that stands, its cut still moving')
})

test('a camera that stood since the image drawn before names its cut, though that image was never kept', () => {
  const { rt, device } = establishedRt((made) => seeCamera(made))
  // The camera moves while the textures converge: its image is drawn, never kept (`keepWebgpuFrame`).
  rt.run.textureConverging = true
  seeCamera(rt, 1)
  rt.run.cutPosesHeld = false
  assert.equal(holdFrame(rt, device), false)
  keptImage(rt)
  // The camera stands, the textures converged: only the cut taken under its last pose is owed.
  rt.run.textureConverging = false
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'cutMoving', 'the camera stood since the image drawn before')
})

test('a camera that moves names the view before its cut alone: before no other work owed, and no view setting is its move', () => {
  const { rt, device } = establishedRt((made) => seeCamera(made))
  // The camera moves while a capture is asked: the first work owed names the image, as standing.
  Object.assign(rt.capture, { capturePending: true })
  seeCamera(rt, 1)
  rt.run.cutPosesHeld = false
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'capturePending', 'work the move does not make itself')
  keptImage(rt)
  Object.assign(rt.capture, { capturePending: false })
  holdFrame(rt, device)
  keptImage(rt)
  // The quality threshold moves, the camera stands: its view revision moved, never the camera.
  seeCamera(rt, 0, 2)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'cutMoving', 'a view setting is no camera move')
})

test('a camera that orbits a scene still loading names the view before the cut it streams', () => {
  const { rt, device } = establishedRt((made) => seeCamera(made))
  seeCamera(rt, 1)
  // The cut taken under the pose before, its readback late, its pages awaited and streaming.
  Object.assign(rt.run, { cutPosesHeld: false, gpuMetricsReady: false })
  rt.services.cutPending.count = 2
  Object.assign(rt.services.residency, { busy: true })
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'view', 'the orbit, before the work its cut owes')
})

test('a quality threshold that moves alone draws for the view revision, the camera standing', () => {
  const { rt, device } = establishedRt((made) => seeCamera(made))
  seeCamera(rt, 0, 2)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'view', 'a view setting: the revision that moved')
  assert.equal(rt.run.gate.hold.cameraMoving, false, 'never a camera move')
})

test('while the world’s clock stands, an established view is held through a term and a work owed to a clock alone, and drawn again by them once it runs', () => {
  // A material graph that animates (a term), the beauty image's exposure still adapting on the
  // world's seconds (a work).
  const clocked = {
    graphsAnimated: (rt: WebgpuPagesRuntime) => void (rt.vis.graphsAnimated = WORLD_TIME),
    exposure: (rt: WebgpuPagesRuntime) => {
      rt.run.diagnostic = 'beauty'
      rt.gpu.exposure = { moving: true, changed: () => false } as never
    },
  }
  for (const [name, start] of Object.entries(clocked)) {
    // Established while the clock stands, as a reference's hold is.
    const { rt, device } = establishedRt((made) => {
      start(made)
      made.run.gate.hold.asks = STANDING_ASKS
    })
    assert.equal(holdFrame(rt, device), true, `${name}: held while the clock stands`)
    rt.run.gate.hold.asks = ALL_ASKS
    assert.equal(holdFrame(rt, device), false, `${name}: drawn once it runs`)
    assert.equal(rt.run.drawnBecause, name)
  }
})

test('in a play, the exposure’s change test runs on no frame its adaptation already draws, as ever', () => {
  let tested = 0
  const { rt, device } = establishedRt((made) => {
    made.run.diagnostic = 'beauty'
    made.gpu.exposure = { moving: true, changed: () => (tested++, false) } as never
    made.run.gate.hold.asks = STANDING_ASKS
  })
  rt.run.gate.hold.asks = ALL_ASKS
  tested = 0
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'exposure')
  assert.equal(tested, 0, 'the settings never compared while the meter adapts')
})
