// The reflections' temporal accumulation: where a pixel's history is read in the last image, by the surface's own
// motion (`temporalOwnMotion`, run in JavaScript by `shaderRun`), whose vectors are read only against the image
// just before, the change of jitter between the two images taken out by `stillPast` alone, and the clamp its history
// is held in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeBuffer } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { VECTOR_CODEC_WGSL } from '../../post/taa/velocityWgsl.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from '../../lighting/reflections/texelWgsl.ts'
import { heldImage } from '../../lighting/reflections/heldImage.fixture.ts'
import { temporalPixelOf } from './temporalPixel.fixture.ts'
import { vectorsReach } from '../../lighting/reflections/litImage.ts'
import { REFLECTION_VIEW_AT, REFLECTION_VIEW_WORDS } from '../../lighting/rays/view/viewLayout.ts'
import { createReflectionViewWriter } from '../../lighting/reflections/viewWrite.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'
import { dotVector3 } from '../../../../math/src/vector/vector.ts'
import { unit } from '../../../../math/src/vector/vectorTuple.ts'

type Vec2 = [number, number]

const SIZE: Vec2 = [64, 32]
const codec = shaderRun<{
  encodeOwnVector: (v: Vec2, own: boolean) => number
  withDepthStep: (word: number, step: number) => number
}>(VECTOR_CODEC_WGSL, ['encodeOwnVector', 'withDepthStep'], {})
/** `temporalOwnMotion` and `stillPast` on the shipped text, for a pixel whose vector word is `word`,
 *  on the surface `layer`, the view-projections jittered by `jitter` (this image's, then the last's). */
const motionRun = (word: number, layer = 0, jitter = [0, 0, 0, 0]) =>
  shaderRun<{
    temporalOwnMotion: (coord: Vec2, camera: number[]) => Vec2
    stillPast: (clip: number[]) => Vec2
  }>(wgslModule(REFLECTION_TEMPORAL_WGSL), ['temporalOwnMotion', 'stillPast'], {
    REFLECTION_LAYER: layer,
    reflectionView: { jitter },
    temporalVectors: { load: () => [word, 0, 0, 0] },
    textureDimensions: () => SIZE,
    reflectionViewport: () => SIZE,
  })
/** The clip position, `w` 2, of the device position `ndc`. */
const clipOf = ([x, y]: Vec2) => [2 * x, 2 * y, 0.5, 2]
/** `temporalOwnMotion` of that pixel, its point seen at the device position `camera` before. */
const ownMotion =
  (word: number, layer = 0, jitter = [0, 0, 0, 0]) =>
  (at: Vec2, camera: Vec2) =>
    motionRun(word, layer, jitter).temporalOwnMotion(at, clipOf(camera))

const coord: Vec2 = [20, 10]
// The pixel's own device position, its texel's centre, and where the camera alone puts its point.
const here: Vec2 = [(20.5 / 64) * 2 - 1, 1 - (10.5 / 32) * 2]
const camera: Vec2 = [here[0] - 0.05, here[1] + 0.02]
const moving: Vec2 = [0.125, -0.0625]

test('a still pixel reads its history where the camera alone puts its point', () => {
  const vector: Vec2 = [here[0] - camera[0], here[1] - camera[1]]
  near(
    ownMotion(codec.encodeOwnVector(vector, false))(coord, camera),
    [0, 0],
    'no own motion',
    2e-3,
  )
  const jittered = ownMotion(codec.encodeOwnVector(vector, false), 0, [0.01, -0.02, 0.03, 0.01])
  near(jittered(coord, camera), [0, 0], 'whatever the jitter', 2e-3)
})

test('a dynamic pixel reads its history where its vector says it stood: the camera position less its own motion', () => {
  const own = ownMotion(codec.encodeOwnVector(moving, true))(coord, camera)
  // Its own motion is the vector less the camera's motion at the pixel.
  near(
    own,
    [moving[0] - (here[0] - camera[0]), moving[1] - (here[1] - camera[1])],
    'own motion',
    2e-3,
  )
  // The history's position, `clip(Q) − own`, is the pixel's less its vector.
  near(
    [camera[0] - own[0], camera[1] - own[1]],
    [here[0] - moving[0], here[1] - moving[1]],
    'stood',
    2e-3,
  )
})

test('a dynamic pixel’s histories are read where its vector carries its centre whatever the jitter of either image, taken out by `stillPast` alone', () => {
  // This image's jitter (0.01, −0.02), the last's (−0.03, 0.01): the vectors are drawn without them.
  const run = motionRun(codec.encodeOwnVector(moving, true), 0, [0.01, -0.02, -0.03, 0.01])
  // The last, jittered, view-projection puts the pixel's point at `camera` plus the last jitter, the hit 0.2 right and 0.1 lower.
  const seen: Vec2 = [camera[0] - 0.03, camera[1] + 0.01]
  const own = run.temporalOwnMotion(coord, clipOf(seen))
  // Where `temporalHistory` reads the history of a point at a clip position: `stillPast(clip) − own`.
  const read = (at: Vec2) => run.stillPast(clipOf(at)).map((v, k) => v - own[k])
  near(
    read(seen),
    [here[0] - moving[0], here[1] - moving[1]],
    'the surface: its centre less its vector',
    2e-3,
  )
  near(
    read([seen[0] + 0.2, seen[1] - 0.1]),
    [here[0] - moving[0] + 0.2, here[1] - moving[1] - 0.1],
    'the hit: carried by the same motion',
    2e-3,
  )
  // No reading of the jitter beside `stillPast`'s.
  assert.equal(wgslModule(REFLECTION_TEMPORAL_WGSL).match(/reflectionView\.jitter/g)?.length, 1)
})

test('a still view reads its history at the pixel’s centre whatever the jitter of either image', () => {
  const { stillPast } = shaderRun<{ stillPast: (clip: number[]) => Vec2 }>(
    wgslModule(REFLECTION_TEMPORAL_WGSL),
    ['stillPast'],
    { reflectionView: { jitter: [0.03, -0.02, -0.01, 0.04] } },
  )
  // The pixel's point lies at its centre `here` in this image less this image's jitter; the last image, the camera still, shows it there plus its own.
  const clip = [(here[0] - 0.03 + -0.01) * 2, (here[1] + 0.02 + 0.04) * 2, 0.5, 2]
  near(stillPast(clip), here, 'the pixel centre', 2e-3)
})

test('the transparents’ front surface has no vector: no own motion', () => {
  near(ownMotion(codec.encodeOwnVector(moving, true), 1)(coord, camera), [0, 0], 'front', 2e-3)
})

test('the vectors are read against the image just before alone, and the view tells both jitters', () => {
  assert.equal(vectorsReach(heldImage({ valid: true, image: 6 }), 7), true)
  assert.equal(vectorsReach(heldImage({ valid: true, image: 5 }), 7), false, 'an older image')
  assert.equal(vectorsReach(heldImage({ image: 6 }), 7), false, 'none held')
  const gpu = fakeDevice()
  const buffer = gpu.device.createBuffer({
    size: REFLECTION_VIEW_WORDS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const { data } = buffer as unknown as FakeBuffer
  const words = new Float32Array(data.buffer, data.byteOffset, REFLECTION_VIEW_WORDS)
  const frame = {
    viewProjection: new Float64Array(16),
    eye: [0, 0, 0],
    size: SIZE,
    depthDrawn: true,
  }
  createReflectionViewWriter(gpu.device, buffer)(
    { ...frame, jitter: [0.25, -0.5] },
    heldImage({ jitter: [0.125, 0.75] }),
  )
  const at = REFLECTION_VIEW_AT.jitter
  assert.deepEqual([...words.slice(at, at + 4)], [0.25, -0.5, 0.125, 0.75])
})

test('the accumulation holds a history within its neighbourhood, carries its second moment and stores a finite light above zero', () => {
  const text = wgslModule(REFLECTION_TEMPORAL_WGSL)
  // a history is held within the neighbourhood: twice its extent for a reconstructed sample, its own noise only where it was read at rest, by the lobe’s rough share
  {
    // The scatter the box reaches at rest (temporalNoise.test.ts), none for a history read between texels nor for a true mirror, a near
    // mirror's by its rough share (56dd038e7d, temporalWidened.test.ts); the window's extent, twice for a reconstructed sample, named apart
    // since the box without the scatter decides whether a history settles (903df2ccc8, temporalWidened.test.ts).
    assert.match(text, /let spread=window\.extent\*select\(1\.0,2\.0,reconstructed\);/)
    assert.match(text, /let extent=max\(spread,vec3f\(scatter\)\);/)
    assert.match(text, /temporalBox\(window,spread,scatter,mirrorShare\)/)
    assert.match(
      text,
      /let scatter=select\(0\.0,reflectionView\.denoise\.y\*sqrt\(heldSpread\)\*atLight\*\(1\.0-mirrorShare\),atRest\);/,
    )
  }
  // a history carries its second moment with the light the clamp left it at, and what it stores is finite and above zero
  {
    // Its spread round its own luminance kept round the clamped one's (temporalNoise.test.ts).
    assert.match(text, /moment=mix\(heldSpread\+clampedLuminance\*clampedLuminance,moment,fresh\);/)
    assert.doesNotMatch(text, /variance/, 'the history stores a moment, never a variance')
    // The light made finite and held above zero, then rounded into its halves by chance (34eb248988), which keeps it finite, above zero and
    // within a step of a half (temporalStored.test.ts).
    assert.match(
      text,
      /historyPack\(temporalStored\(reflectionLinear\(max\(makeFinite3\(lighting\),vec3f\(0\.0\)\)\),coord\),surfaceLinearDepth\(P\),max\(makeFinite\(moment\),0\.0\),count,moverHit\|\|carried,settledRun\)/,
    )
  }
})

test('the history of the hit is read where a flat mirror shows the hit: its image across the mirror’s plane, a hit’s distance on along the pixel’s view ray, off the view’s axis and under either projection', () => {
  // A perspective looking down +z from the origin, a point's clip `w` its depth, and an orthographic projection: what either would read.
  const viewProj = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0])
  const hitPoint = (slab: number[]) =>
    shaderRun<{ temporalHitPoint: (P: number[], V: number[], hit: number) => number[] }>(
      wgslModule(REFLECTION_TEMPORAL_WGSL),
      ['temporalHitPoint'],
      { reflectionView: { slab, viewProj }, view: { camera: [0, 0, 0, 1] } },
    ).temporalHitPoint
  const along = (a: number[], b: number[], t: number) => a.map((x, k) => x + t * b[k])
  // A pane at P, 17° off the view's axis, tilted toward the eye; the eye's ray mirrored by it meets the scene 5 m on.
  const P = [3, 1, 10]
  const N = unit([-0.2, 0.5, -1])
  const ray = unit([P[0]!, P[1]!, P[2]!])
  const hit = along(P, along(ray, N, -2 * dotVector3(ray, N)), 5)
  const image = along(hit, N, -2 * dotVector3(along(hit, P, -1), N))
  const toEye = ray.map((x) => -x)
  near(hitPoint([0, 0, 0, 1])(P, toEye, 5), image, 'perspective', 2e-3)
  near(hitPoint([0, 0, 0, 0])(P, toEye, 5), image, 'orthographic', 2e-3)
})

test('the images a history holds are the setting’s, down to two for a mirror, over the mirror’s roughness, never past the setting', () => {
  const { reflectionMaxFrames } = shaderRun<{
    reflectionMaxFrames: (f: number, r: number) => number
  }>(wgslModule(REFLECTION_TEXEL_WGSL), ['reflectionMaxFrames'], {})
  assert.equal(reflectionMaxFrames(12, 0), 2)
  near([reflectionMaxFrames(12, 0.025)], [7], 'halfway', 2e-3)
  // The roughness at the mirror's bar, read as the shader reads it (both in f32): the whole history.
  assert.equal(reflectionMaxFrames(12, Math.fround(0.05)), 12)
  assert.equal(reflectionMaxFrames(12, 0.5), 12)
  // Never more than the setting: one image for a mirror where the setting holds one.
  assert.equal(reflectionMaxFrames(1, 0), 1)
})

test('a dynamic pixel’s depth is carried by its own step: the step the velocity stage drew less the depth the camera alone takes off it', () => {
  const ownDepth = (word: number, flags: number, layer = 0) =>
    shaderRun<{ temporalOwnDepth: (coord: Vec2, nowZ: number, cameraZ: number) => number }>(
      wgslModule(REFLECTION_TEMPORAL_WGSL),
      ['temporalOwnDepth'],
      {
        REFLECTION_LAYER: layer,
        temporalVectors: { load: () => [word, flags, 0, 0] },
        textureDimensions: () => SIZE,
      },
    ).temporalOwnDepth(coord, 0.5, 0.375)
  const moving = codec.encodeOwnVector([0.125, -0.0625], true)
  const flags = codec.withDepthStep(0, 0.25)
  // The pixel's device depth 0.5 became 0.375 by the camera's motion alone: the step 0.25 less that 0.125.
  near([ownDepth(moving, flags)], [0.125], 'own step', 2e-3)
  // The camera's motion alone (a step of 0.125) moves the surface by none of its own.
  near([ownDepth(moving, codec.withDepthStep(0, 0.125))], [0], 'the camera’s step', 2e-3)
  near(
    [ownDepth(codec.encodeOwnVector([0.125, -0.0625], false), flags)],
    [0],
    'a still pixel',
    2e-3,
  )
  near([ownDepth(moving, flags, 1)], [0], 'the front surface has no vector', 2e-3)
})

test('every constant in pre-exposed radiance is divided by the image’s pre-exposure: the better history’s margin, the clamp’s floor, the denoiser’s tonemap', () => {
  const text = wgslModule(REFLECTION_TEMPORAL_WGSL)
  assert.match(
    text,
    /length\(window\.centre-surfaceY\)\+0\.01\/max\(view\.preExposure\.x,REFLECTION_EPSILON\)\)\{alpha=0\.8\*\(1\.0-mirrorShare\);\}/,
  )
  assert.match(text, /REFLECTION_CLAMP_FLOOR\/max\(view\.preExposure\.x,REFLECTION_EPSILON\)/)
  assert.match(
    wgslModule(REFLECTION_TEXEL_WGSL),
    /view\.preExposure\.x\/reflectionView\.denoise\.w/,
  )
  // No read of the CPU exposure is left: the view's structure still declares it.
  assert.doesNotMatch(`${text}${wgslModule(REFLECTION_TEXEL_WGSL)}`, /view\.lightParams/)
  // The tonemap's scale: a radiance of the range's luminance, once pre-exposed, weighs half.
  const { reflectionDenoised } = shaderRun<{ reflectionDenoised: (c: number[]) => number[] }>(
    wgslModule(REFLECTION_TEXEL_WGSL),
    ['reflectionDenoised'],
    { view: { preExposure: [0.5, 0, 0, 0] }, reflectionView: { denoise: [12, 1, 0.03, 10] } },
  )
  // Luminance 20 at a pre-exposure of 0.5 is 10 pre-exposed: weighed by 1 / (1 + 10 / 10) = ½.
  near(reflectionDenoised([20, 20, 20]), [10, 10, 10], 'half', 2e-3)
})

test('a fresh hit is held at the miss distance, 65504 cm, as far as a ray goes; a nearer one keeps its own', () => {
  const { freshHit, freshPack } = shaderRun<{
    freshPack: (r: number[], hit: number) => number[]
    freshHit: (t: number[]) => number
  }>(wgslModule(REFLECTION_TEXEL_WGSL), ['freshPack', 'freshHit'], {})
  const read = (hit: number) => freshHit(freshPack([1, 1, 1], hit).slice(0, 2))
  // The greatest half under 655.04 is 655: the store rounds the miss distance to its half, never past it.
  assert.equal(read(1000), 655)
  assert.equal(read(4e4), 655)
  assert.equal(read(12.5), 12.5)
})

test('a view cut, a lit image no cut has left alone and the temporal setting off each start the history again: the pixel keeps its fresh light and counts no image', () => {
  const written = (traced: number, accumulating: boolean) =>
    temporalPixelOf(0.5, {
      // No movers' list this image (`reflectionMoversListed`, which every pixel asks since 2fe3b93e12).
      reflectionView: { traced: [traced, 0, 0, 0], lobe: [0, 0, 0, 0], temporal: [0, 0, 0, 0] },
      reflectionDone: () => accumulating,
    })
  // The share the resolve wrote is the pixel's light as it is, no history mixed in, whichever way the history is refused.
  for (const [traced, accumulating, why] of [
    [0, true, 'the screen is not traced against the last image: a view cut'],
    [1, false, 'the temporal pass is off'],
  ] as const) {
    const fresh = written(traced, accumulating)
    near(fresh.light, [0.5, 0.25, 0.125], why, 2e-3)
    assert.equal(fresh.count, 0, why)
  }
})
