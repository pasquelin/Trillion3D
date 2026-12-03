// The sky light's programs hold the frames only before the session's first image (`askedPipelines`,
// `askedWhileLoading`): made after it — a sky light that appears, a backdrop it reads, the clouds it
// traces, a capture made again for another shape of the air — they are started, no frame held, the
// light reading the cube it had while its capture owes the view frames until they land, then until a
// cube made with them is whole; made before it, they are asked, as prepare's own are, and owe none
// (the hold waits for them).
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { noteFirstImage, pipelinesCompiling } from '../../../lighting/deferred/compileLedger.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { KEY } from '../clouds/trace.fixture.ts'
import { createSkyLightCapture } from './capture.ts'
import { createSkyLightPipelines } from './pipelines.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'
import type { SkyLightInputs } from './captureInputs.ts'
import { BLOCK_STRIDE, CUBE_FACES } from './layout.ts'

/** A capture on a gated device whose session showed its first image or not (`shown`), its light
 *  captured in real time with a backdrop shown (`prepareBackdrop`). */
function shownBackdrop(shown: boolean) {
  const kit = gatedDevice()
  if (shown) noteFirstImage(kit.device)
  const capture = createSkyLightCapture(
    kit.device,
    () => {},
    DEFAULT_AIR_SHAPE,
    () => {},
  )
  const { part } = skyLightInput(kit.device, {})
  capture.prepareBackdrop({
    ...part,
    light: { ...part.light, realTimeCapture: true, mobility: 'movable' },
    quality: { ...part.quality, skyLightRealTimeCapture: true },
  } as SkyLightInputs['part'])
  /** Lands what compiles, as many times as the programs ask. */
  const landAll = async () => {
    for (let tries = 0; tries < 5 && !capture.ready; tries++) await kit.land()
    await kit.land()
  }
  return { ...kit, capture, landAll }
}

test('after the first image the sky light’s programs, its backdrop’s among them, hold no frame: the view is drawn on until they land', async () => {
  const { device, capture, landAll } = shownBackdrop(true)
  assert.equal(pipelinesCompiling(device), false, 'no frame held')
  assert.equal(capture.ready, false, 'compiling: the light reads the cube it had')
  assert.equal(capture.owed, true, 'the view drawn on until they land')
  await landAll()
  assert.equal(capture.ready, true)
  assert.equal(capture.owed, true, 'landed: owed until a cube made with them is whole')
  capture.dispose()
})

test('before the first image the sky light’s programs, its backdrop’s among them, hold the frames, as prepare’s own', async () => {
  const { device, capture, landAll } = shownBackdrop(false)
  assert.equal(pipelinesCompiling(device), true, 'the first image waits for them')
  assert.equal(capture.owed, false, 'held: the hold waits, no frame owed')
  await landAll()
  assert.equal(pipelinesCompiling(device), false)
  capture.dispose()
})

// The clouds the capture traces: a key first wanted after the first image — a sky light that
// appears in a cloudy scene, a capture made again, a quality of the clouds written — is started,
// the capture keeping its cube and owing the view frames until it lands.
test('the capture’s tracing of the clouds, first wanted after the first image, holds no frame: the view is drawn on until it lands; before it, the frames wait', async () => {
  for (const shown of [true, false]) {
    const { device, land } = gatedDevice()
    if (shown) noteFirstImage(device)
    const made = createSkyLightPipelines(device, () => {}, DEFAULT_AIR_SHAPE)
    const compiling = () => pipelinesCompiling(device) || made.compiling()
    for (let tries = 0; tries < 5 && compiling(); tries++) await land()
    // The capture's own programs landed: told, before the clouds' program is wanted.
    made.landed()
    const { pipeline } = made.cloudTrace(KEY)
    assert.equal(pipeline.ready, false, 'compiling: the faces draw no cloud yet')
    assert.equal(pipelinesCompiling(device), !shown, shown ? 'no frame held' : 'held')
    assert.equal(made.compiling(), shown, shown ? 'the view drawn on' : 'the hold waits')
    await land()
    assert.equal(pipeline.ready, true)
    assert.equal(made.landed(), shown, 'its landing told where it was started')
    assert.equal(compiling(), false, 'nothing held, nothing compiling')
  }
})

/** The inputs of a real-time capture of 16 texels sliced a face a frame, over the air, its sky
 *  shaded by the opaque scene where `shaded` says (`skyLightShadowFromOpaque`, the maps handed). */
function slicedInput(device: GPUDevice) {
  // Read here, the device made: the kit installs the usage flags with its first device.
  const STORAGE = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    UNIFORM = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
  const base = skyLightInput(device, {})
  const buffer = (usage: number) => device.createBuffer({ size: BLOCK_STRIDE * 6, usage })
  const maps = {
    pageTable: buffer(STORAGE),
    projectionData: buffer(STORAGE),
    uniforms: buffer(UNIFORM),
    pool: buffer(STORAGE),
    view: buffer(UNIFORM),
  }
  const light = {
    ...base.part.light,
    realTimeCapture: true,
    affectsWorld: true,
    mobility: 'movable',
  }
  const quality = {
    ...base.part.quality,
    skyLightRealTimeCapture: true,
    skyLightTimeSlicing: true,
    skyLightFacesPerFrame: 1,
    skyLightCloudDivider: 2,
    skyLightCaptureSupersample: 1,
  }
  return (shaded: boolean) =>
    ({
      ...base,
      width: 16,
      position: [0, 0, 0],
      atmosphere: true,
      lit: 1,
      air: { ...base.air, maps },
      part: { ...base.part, light, quality: { ...quality, skyLightShadowFromOpaque: shaded } },
    }) as unknown as SkyLightInputs
}

const SHADED = 'Trillion3D sky light sky shadowed'

/** A sliced real-time capture on a gated device, its programs landed, the session past its first
 *  image and its cubes made whole (at rest); `frame` encodes one frame, shaded or not. `landed`
 *  hears the cubes it tells. */
async function slicedAtRest(landed = () => {}) {
  const kit = gatedDevice()
  const { device } = kit
  const capture = createSkyLightCapture(device, () => {}, DEFAULT_AIR_SHAPE, landed)
  for (let tries = 0; tries < 5 && !capture.ready; tries++) await kit.land()
  noteFirstImage(device)
  const input = slicedInput(device)
  const frame = (shaded = false) => capture.encode(device.createCommandEncoder(), input(shaded))
  for (let at = 0; at < 30; at++) frame()
  assert.equal(capture.owed, false, 'its cubes whole, nothing moved: at rest')
  return { ...kit, capture, frame, input }
}

// A program landing after the first image begins the cube under way again with it (`restartCube`): a
// real-time capture made over the frames is owed until that cube is whole — one cube of slices, never
// one step and a still view resting on the cube of before.
test('a program landing on a sliced capture owes the view one whole cube made with it, then rests', async () => {
  const kit = await slicedAtRest()
  const { device, capture, frame } = kit
  const layer = capture.read()!.layer
  // The sky shaded by the opaque scene, written after the first image: its program is started.
  frame(true)
  assert.equal(pipelinesCompiling(device), false, 'no frame held')
  assert.equal(capture.owed, true, 'compiling: the view drawn on, the light keeping its cube')
  await kit.land()
  let frames = 0
  for (; capture.owed && frames < 100; frames++) frame(true)
  // 22 slices a face a frame (six faces of sky, six of clouds, ten of mips, filter and harmonics),
  // swapped in at the frame after.
  assert.equal(frames, 23, `one cube made with it, never one step nor two cubes: ${frames} frames`)
  assert.notEqual(capture.read()!.layer, layer, 'the cube made with it is the ready one')
  const shaded = kit.draws.filter((draw) => (draw.pipeline as { label?: string }).label === SHADED)
  assert.ok(shaded.length >= CUBE_FACES, `its faces drawn with the shaded sky: ${shaded.length}`)
  capture.dispose()
})

// A real-time cube owed — what it reads moved, a program landed — tells the light it lands once it
// is made whole (`landed`, the bounce beginning its light again), never a step before nor at rest.
test('a real-time cube owed tells its light once made whole, for a move and for a program landing; at rest nothing', async () => {
  let landings = 0
  const kit = await slicedAtRest(() => landings++)
  const { capture, frame } = kit
  const rested = landings
  for (let at = 0; at < 30; at++) frame()
  assert.equal(landings, rested, 'at rest: nothing told')
  capture.owe()
  frame()
  assert.equal(landings, rested, 'one step: the cube under way holds the move in part')
  for (let at = 0; at < 100 && capture.owed; at++) frame()
  assert.equal(landings, rested + 1, 'the cubes owed made whole: told once')
  frame(true)
  await kit.land()
  for (let at = 0; at < 100 && capture.owed; at++) frame(true)
  assert.equal(landings, rested + 2, 'the cube a landing begins again, whole: told once')
  for (let at = 0; at < 30; at++) frame(true)
  assert.equal(landings, rested + 2, 'at rest again: nothing')
  capture.dispose()
})

// A capture whose own programs are refused is never encoded: one of them landing owes no cube, or the
// view would be drawn for ever for a cube that never comes.
test('a capture after the first image some of whose programs land and the rest are refused owes no frame', async () => {
  const kit = gatedDevice({ failCompute: true })
  noteFirstImage(kit.device)
  const capture = createSkyLightCapture(
    kit.device,
    () => {},
    DEFAULT_AIR_SHAPE,
    () => {},
  )
  for (let tries = 0; tries < 3; tries++) await kit.land()
  assert.equal(capture.ready, false, 'its filters refused: never ready, never encoded')
  assert.equal(capture.owed, false, 'its face draws landed: nothing to step, no frame owed')
  capture.dispose()
})

// An image reads whether the capture is owed more than once — the hold, then its step
// (`encodeCapture`, which hears a landing first) —: a landing is the capture's state, the same
// answer to each, never one taken by the first reader.
test('after a landing every read of whether the capture is owed answers alike, before its step and after it', async () => {
  const { capture, frame, land } = await slicedAtRest()
  frame(true)
  await land()
  const reads = [capture.owed, capture.owed]
  frame(true)
  reads.push(capture.owed)
  assert.deepEqual(reads, [true, true, true], 'one step: no cube shown, no light restarted')
  capture.dispose()
})

test('a landing is heard at the read that follows it, even while a move keeps the capture owed: one cube from it', async () => {
  const { capture, frame, input, land } = await slicedAtRest()
  // A face of the sky meshes moved: the cube under way and the next owed.
  capture.owe()
  frame()
  // A program none of its faces waits for, started meanwhile: the backdrop's sky, no backdrop handed.
  capture.prepareBackdrop(input(false).part)
  await land()
  let frames = 0
  for (; capture.owed && frames < 100; frames++) frame()
  // Begun again at once, the cube holds the move and the program: not the two owed, then a third.
  assert.equal(frames, 23, `one cube begun again at once: ${frames} frames`)
  capture.dispose()
})

// A move owed, then the cube's side changed before the cubes it owes are whole: the capture starts
// again (`restart`), the slices owed dropped, and makes whole in that image the cube that holds the
// move, which it tells, as the cubes owed would have been, once.
test('a move owed, the capture begun again for another side before its cubes are whole, tells the cube made whole of it once', async () => {
  let landings = 0
  const { device, capture, input } = await slicedAtRest(() => landings++)
  const rested = landings
  const wider = { ...input(false), width: 32 }
  capture.owe()
  capture.encode(device.createCommandEncoder(), wider)
  assert.equal(landings, rested + 1, 'begun again for another side, whole in its image: told')
  for (let at = 0; at < 30; at++) capture.encode(device.createCommandEncoder(), wider)
  assert.equal(landings, rested + 1, 'then at rest: nothing more')
  capture.dispose()
})
