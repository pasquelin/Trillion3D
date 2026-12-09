// The TAA frame: the render matrix and jitter it carries, the uniform it writes (cut, moved, noise
// clock), the history a cut drops and the convergence count. The velocity stage: `frameVelocity.test.ts`.
import { imageCounted } from '../../frame/loop/imageCount.fixture.ts'
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { dropTaaHistory, taaConverged } from './landing.ts'
import { historySampleLaws } from './historyWgsl.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { taaDrawnJitter, taaRenderJitter, taaRenderMatrix } from './frame.ts'
import { runtime } from './frame.fixture.ts'
import { jitterViewProjection, TAA_SAMPLES } from './jitter.ts'
import type { TaaInputs } from './inputs.ts'
import { TAA_VIEW } from './bindingsWgsl.ts'
import { NO_VIEW_SET } from '../../../../sdk-core/src/world/camera/viewSet.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { nearly } from '../../../../math/src/float/near.fixture.ts'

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
  for (let k = 0; k < 2; k++) imageCounted(rt.run)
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

test('the jitter the lighting is handed is none where the image is drawn steady, the render jitter where it is jittered, the lent one where a reference lends it', () => {
  const { rt, frame } = runtime()
  const into = new Float64Array(2)
  rt.capture.capturing = true
  rt.gpu.temporalLevel = 'off'
  frame(false)
  assert.equal(taaDrawnJitter(rt, into), null, 'drawn steady: none, whose words are +0')
  rt.capture.capturing = false
  rt.gpu.temporalLevel = 'max'
  frame(false)
  assert.deepEqual([...taaDrawnJitter(rt, into)!], [...taaRenderJitter(rt, new Float64Array(2))])
  // A reference of `factor: 1`, the pass off, lends its one sample at the pixel's centre: a jitter lent, of y 0.
  rt.capture.capturing = true
  rt.gpu.temporalLevel = 'off'
  frame(false)
  Object.assign(rt.views.active, {
    overrides: {
      jitter: {
        offset: Float64Array.of(0, 0),
        grid: Float64Array.of(64, 32),
        matrix: new Float64Array(16),
      },
    },
  })
  const lent = taaDrawnJitter(rt, into)
  assert.ok(
    lent && Object.is(lent[1], 0),
    'a jitter lent with a y offset of 0 is handed, never none',
  )
})
