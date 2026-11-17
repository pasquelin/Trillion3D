import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { dropTaaHistory, taaConverged } from './landing.ts'
import { historySampleLaws } from './historyWgsl.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { taaRenderJitter, taaRenderMatrix } from './frame.ts'
import { askVelocity } from './velocityFrame.ts'
import { noteFirstImage, pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { noteTessellating, tessellationDrawable } from '../../visibility/tessellation/wanted.ts'
import { loadDisplacementCode } from '../../modules/displacement/kit.fixture.ts'
import { runtime } from './frame.fixture.ts'
import { jitterViewProjection, TAA_SAMPLES } from './jitter.ts'
import type { TaaInputs } from './inputs.ts'
import { TAA_VIEW } from './bindingsWgsl.ts'
import { NO_VIEW_SET } from '../../../../sdk-core/src/world/camera/viewSet.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { graphRastersOf } from '../../materials/graph/graphRasters.ts'
import { velocityWpo } from './velocityWpo.ts'
import { VELOCITY_INPUT_BINDINGS } from './nearestSurfaceWgsl.ts'
import { velocityInputEntries } from './inputs.ts'
import { SURFACE_VELOCITY_WGSL, surfaceVelocityShader } from './surfaceVelocityWgsl.ts'
import { velocityShader } from './nearestVelocityWgsl.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { nearly } from '../../../../math/src/float/near.fixture.ts'

// The displacement's code loaded, as its family loads it: it lends the renderer the tessellation,
// which an image whose scene holds a displaced surface may draw from then on (`tessellationArrived`).
await loadDisplacementCode()

/** The uniform's words a frame writes: whether the history describes nothing (a cut, none yet),
 *  and whether a placement moved. */
const CUT = TAA_VIEW.at.params,
  MOVED = CUT + 2

test("without accumulation this frame, the render matrix is the camera's and composition reads the lit image", () => {
  const { rt, cam, encoded, frame } = runtime()
  // A capture drawn aside whose view has the pass off: the last image of a capture of fewer than
  // four, drawn without temporal antialiasing.
  rt.capture.capturing = true
  rt.gpu.temporalLevel = 'off'
  assert.equal(frame(false), null)
  assert.equal(taaRenderMatrix(rt, cam), cam.viewProjection)
  assert.equal(encoded.length, 0)
  rt.capture.capturing = false
  rt.gpu.temporalLevel = 'max'
  rt.run.diagnostic = 'screen-error' as never
  assert.equal(frame(false), null)
  assert.equal(taaRenderMatrix(rt, cam), cam.viewProjection)
})

test('a capture whose view holds the pass accumulates its images like any view', () => {
  const { rt, cam, encoded, frame } = runtime()
  rt.capture.capturing = true
  assert.ok(frame(false))
  assert.notEqual(taaRenderMatrix(rt, cam), cam.viewProjection, 'the matrix carries the jitter')
  assert.equal(encoded.length, 1)
})

test('an accumulated frame advances jitter, writes the uniform and returns the written target', () => {
  const { rt, cam, temporal, encoded, frame } = runtime()
  const selection = rt.run.gpuSelection as unknown as {
    previous: GPUTextureView
    posesMoving: boolean
  }
  let u = frame(false)!
  assert.notEqual(taaRenderMatrix(rt, cam), cam.viewProjection, 'the matrix carries the jitter')
  assert.equal(encoded.length, 1)
  assert.equal(
    (encoded[0] as TaaInputs).normals,
    rt.vis.concatNrm,
    'the atlas a prism is solved by',
  )
  // The placements' motion is read from the cut's poses now and as the last drawn frame drew them
  // (`previousPoses.ts`): the velocity reads both tables, and no motion of its own is kept.
  assert.equal((encoded[0] as TaaInputs).previous, selection.previous, 'the kept poses')
  // Without history the frame is a cut (`params.x`); the next one reads it, and nobody moved
  // (`params.z`).
  assert.equal(u[CUT], 1)
  u = frame(false)!
  assert.equal(u[CUT], 0)
  assert.equal(u[MOVED], 0)
  assert.equal(temporal.frame.sample, 2)
  // A pose that moved since the kept poses is told to the pass, and the history stands.
  selection.posesMoving = true
  u = frame(false)!
  assert.equal(u[MOVED], 1)
  assert.equal(u[CUT], 0, 'a moved pose is no cut')
  // A view drawn less often than its frame — other views drew the frames between, poses moving —
  // measures from the scene's kept poses as every view does: its history stands.
  rt.run.frame += 2
  u = frame(false)!
  assert.equal(u[MOVED], 1)
  assert.equal(u[CUT], 0, 'frames the view did not draw: the history stands')
  selection.posesMoving = false
  u = frame(false)!
  assert.equal(u[CUT], 0, 'the history stands')
  // No flag is read by the pass: a debug view's as-is pixels are composed after it (it read the
  // flags of a frame with as-is pixels).
  assert.ok(!('flags' in (encoded.at(-1) as object)))
})

test('the jitter runs on every image, a cut drops the history', () => {
  const { temporal, frame } = runtime()
  // Three moving frames: the jitter advances.
  for (let i = 0; i < 3; i++) frame(false)
  assert.equal(temporal.frame.sample, 3)
  frame(false)
  // A still frame: the history is read, the jitter rank runs on.
  const start = temporal.frame.sample
  let u = frame(true)!
  assert.equal(u[CUT], 0, 'the history is kept')
  assert.equal(temporal.frame.sample, start + 1, 'the jitter rank runs on')
  for (let k = 1; k < TAA_SAMPLES; k++) frame(true)
  assert.equal(temporal.frame.sample, start, 'the cycle turns on still images')
  // Something moves: history stays and mixes at its own share.
  u = frame(false)!
  assert.equal(u[CUT], 0)
  dropTaaHistory(temporal.frame)
  assert.equal(temporal.frame.hasHistory, false)
  assert.equal(temporal.frame.sample, 0)
})

test('motion restarts the convergence count: a still view after it holds once its own images fill the history', () => {
  const { rt, cam, temporal, frame } = runtime()
  const converged = () => taaConverged(temporal.frame, 64, 64)
  for (let i = 0; i < 30; i++) frame(true)
  assert.equal(temporal.frame.accumulated, 30, 'a still view counts every image')
  // The camera moves: the history is kept, its count restarts with this image.
  cam.viewProjection = Float64Array.from(IDENTITY_MATRIX4, (v, i) => (i === 12 ? 0.25 : v))
  frame(false)
  assert.equal(temporal.frame.accumulated, 1)
  assert.equal(temporal.frame.hasHistory, true)
  // Still again: never whole before the history holds its most samples of still images.
  let images = 1
  while (!converged()) {
    frame(true)
    images++
  }
  const { samples } = historySampleLaws(1)
  assert.ok(images >= samples, `${images} still images, at least ${samples}`)
  assert.equal(temporal.frame.sample, 0, 'held at the end of a jitter cycle')
  // A resource landing restarts it too.
  rt.run.gate.resourcesChanged(CAUSE.pageLanded)
  frame(true)
  assert.equal(temporal.frame.accumulated, 1)
})

test('a view that has a plane is jittered like any other, the pass accumulating', () => {
  const { rt, cam, temporal, frame } = runtime()
  cam.viewSet = Object.freeze({ ...NO_VIEW_SET, clipPlane: [0, 0, 1, 2] }) as never
  frame(false)
  assert.notDeepEqual(Array.from(temporal.frame.jitter), [0, 0], 'a sub-pixel sample')
  assert.notDeepEqual(Array.from(taaRenderMatrix(rt, cam)), Array.from(cam.viewProjection))
  assert.equal(temporal.frame.active, true)
})

test("the frame's tessellation picks the velocity stage's program and the pass's: decided once", () => {
  const { rt, temporal, velocity, frame } = runtime()
  frame(false)
  assert.deepEqual(velocity.drawn, [false], 'no displaced surface: the surfaces are flat')
  Object.assign(rt.vis.materialTable.displaced, { count: 1 })
  frame(false)
  assert.deepEqual(velocity.drawn, [false, true])
  assert.equal(temporal.frame.tessellated, true, 'decided once, by the stage, for the pass')
  Object.assign(rt.context, { tessellation: false })
  frame(false)
  assert.deepEqual(velocity.drawn, [false, true, false], 'the setting off draws them flat')
})

test('an image that draws displaced surfaces asks the velocity program that solves their flat points, any other asks none', () => {
  const { rt, device, computePipelines } = runtime()
  const stages = () =>
    computePipelines
      .filter(({ compute }) => compute.entryPoint === 'surfaceVelocity')
      .map(({ compute }) => compute.constants)
  askVelocity(rt, device)
  assert.deepEqual(stages(), [undefined], 'the flat program only')
  Object.assign(rt.vis.materialTable.displaced, { count: 1 })
  // The image's word on, as an entry whose programs landed writes it (`followTessellationReady`).
  noteTessellating(rt, tessellationDrawable(rt))
  askVelocity(rt, device)
  assert.deepEqual(stages(), [undefined, { DISPLACED: 1 }], 'the same module, the displaced stage')
})

test('an image that may tessellate but draws flat while its displaced programs are swapped in swaps the flat velocity program in, no frame held', () => {
  const { rt, device, computePipelines } = runtime()
  const stages = () =>
    computePipelines
      .filter(({ compute }) => compute.entryPoint === 'surfaceVelocity')
      .map(({ compute }) => compute.constants)
  // After the session's first image, a displaced surface joined: the image's word off while the
  // displacement's own programs compile (`followTessellationReady`), which count none of the stage's.
  noteFirstImage(device)
  Object.assign(rt.vis.materialTable.displaced, { count: 1 })
  noteTessellating(rt, false)
  askVelocity(rt, device)
  assert.deepEqual(stages(), [undefined], 'the flat program compiles')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
})

test('a velocity stage that starts after the first image on an image that draws displaced surfaces swaps its displaced program in, no frame held', () => {
  const { rt, device, computePipelines } = runtime()
  const stages = () =>
    computePipelines
      .filter(({ compute }) => compute.entryPoint === 'surfaceVelocity')
      .map(({ compute }) => compute.constants)
  // The session showed its first image, its displaced surfaces tessellated: the image's word on,
  // its own programs landed (`followTessellationReady`), none of the stage's among them.
  noteFirstImage(device)
  Object.assign(rt.vis.materialTable.displaced, { count: 1 })
  noteTessellating(rt, true)
  askVelocity(rt, device)
  assert.deepEqual(stages(), [{ DISPLACED: 1 }], 'the displaced program compiles')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
})

test('a flat velocity stage that starts after the first image swaps its program and the water patch in, no frame held', () => {
  const { rt, device, computePipelines } = runtime()
  const entries = () =>
    computePipelines
      .map(({ compute }) => compute.entryPoint)
      .filter((entry) => entry === 'surfaceVelocity' || entry === 'waterVelocity')
      .sort()
  // The session showed its first image; a pass that reads the vectors starts, no displaced surface
  // in the scene: the stage draws flat.
  noteFirstImage(device)
  askVelocity(rt, device)
  assert.deepEqual(entries(), ['surfaceVelocity', 'waterVelocity'], 'both compile')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
})

test("an image that draws flat while its displaced programs are swapped in swaps the water's velocity patch in too, no frame held", () => {
  const { rt, device, computePipelines } = runtime()
  const waters = () =>
    computePipelines.filter(({ compute }) => compute.entryPoint === 'waterVelocity').length
  // The displacement's code arrived after the session's first image, a displaced surface joined,
  // the image's word off while its set compiles: the thin water's texels are still patched.
  noteFirstImage(device)
  Object.assign(rt.vis.materialTable.displaced, { count: 1 })
  noteTessellating(rt, false)
  askVelocity(rt, device)
  assert.equal(waters(), 1, "the water's patch compiles")
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
})

test('where an offset moves vertices, the velocity places a pixel on them now and before, over the records and the frame it reads', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output('worldPositionOffset', g.multiply(g.time(), g.constant(1, 0, 0)))
  const rasters = graphRastersOf([{ graph: g }])
  assert.equal(rasters.offsets.length, 1)
  const offsets = velocityWpo(rasters.offsets)
  assert.deepEqual(
    velocityInputEntries().map(({ binding }) => binding),
    Object.values(VELOCITY_INPUT_BINDINGS).sort((a, b) => a - b),
    'the records and the frame are in the layout whatever the session holds: a program that joins later is a module',
  )
  // The stage alone reads the graph: the analysis's nearest velocity reads its vectors.
  assert.doesNotMatch(velocityShader(), /materialGraphWord|@binding\(13\)/)
  const text = surfaceVelocityShader(offsets)
  assert.match(text, /let word=materialGraphWord\(page\.material\);/)
  assert.match(text, /@binding\(13\) var materialTable/)
  assert.match(text, /@binding\(14\) var<uniform> graphFrame/)
  // A row whose offset is a motion is measured as one that moves, and reprojected by the vertices
  // of the image before, the placement's motion taking the object back.
  assert.match(text, /\(page\.wpo&2u\)!=0u/)
  assert.match(text, /pagePreviousPosition\(page,h,corners\.x,before\)/)
  assert.doesNotMatch(SURFACE_VELOCITY_WGSL, /materialGraphWord|@binding\(13\)/)
})

test('the render jitter is the one the render matrix carries, in the pixels of the target: none, the temporal pass’s, a lent one', () => {
  const { rt, cam, frame } = runtime()
  const jitter = () => [...taaRenderJitter(rt, new Float64Array(2))]
  /** The camera's matrix shifted by the render jitter over the target. */
  const carried = () => {
    const [jx, jy] = jitter()
    const [width, height] = rt.gpu.targetSize
    return jitterViewProjection(new Float64Array(16), cam.viewProjection, jx!, jy!, width!, height!)
  }
  const same = (a: ArrayLike<number>, b: ArrayLike<number>) =>
    Array.from(a).every((v, i) => nearly(v, b[i]!, 1e-12))
  rt.capture.capturing = true
  rt.gpu.temporalLevel = 'off'
  frame(false)
  assert.deepEqual(jitter(), [0, 0], 'no accumulation: none')
  rt.capture.capturing = false
  rt.gpu.temporalLevel = 'max'
  frame(false)
  assert.notDeepEqual(jitter(), [0, 0], 'the pass jitters the image')
  assert.ok(same(carried(), taaRenderMatrix(rt, cam)), 'the temporal pass’s')
  // The view's owner lends a jitter given in a grid twice the target's: brought to the target's pixels.
  const offset = Float64Array.of(0.3, -0.2)
  Object.assign(rt.views.active, {
    overrides: { jitter: { offset, grid: Float64Array.of(128, 64), matrix: new Float64Array(16) } },
  })
  assert.ok(same(jitter(), [0.15, -0.1]), `${jitter()}`)
  assert.ok(same(carried(), taaRenderMatrix(rt, cam)), 'the lent one')
})

test('the shading history draws by the noise clock’s index word for word, and by one more each image while the temporal sequences are frozen', () => {
  const { rt, frame } = runtime()
  const NOISE = TAA_VIEW.at.jitter + 2,
    DRAW = TAA_VIEW.at.draws
  const drawOf = (u: Float32Array) => new Uint32Array(u.buffer, u.byteOffset, u.length)[DRAW]
  // Not frozen, the index is the noise clock's word for word (`view.jitter.z`), image after image.
  const noises: number[] = []
  for (let i = 0; i < 12; i++) {
    const u = frame(false)!
    noises.push(u[NOISE]!)
    assert.equal(drawOf(u), u[NOISE], `image ${i}`)
  }
  assert.equal(new Set(noises).size, noises.length, 'the clock runs')
  // Frozen, the clock stands at zero and the index runs on from where it was.
  Object.assign(rt.context, { freezeTemporalSequences: true })
  let last = noises.at(-1)!
  for (let i = 0; i < 12; i++) {
    const u = frame(false)!
    assert.equal(u[NOISE], 0, 'the clock stands')
    assert.equal(drawOf(u), ++last, `frozen image ${i}: the draw index runs on`)
  }
})
