// A still point behind the last image's eye stood nowhere in it (#1676): its last clip position has a w below zero, and its division by
// w mirrors it across the screen, onto another surface's history. The screen passes that reproject a pixel into the last image — the
// accumulation of the denoiser, the reflections' temporal filter, their hits' reading of the last lit image, the reduction of that image
// for the indirect light, the shadows' history — read none for it; a surface's own vector still places it, and a point in front of the
// eye reads its history as before. Run in JavaScript from the shipped text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { denoiseAccumulationWgsl } from './denoise/accumulationWgsl.ts'
import { prevFrameFirstWgsl } from './prevFrameWgsl.ts'
import { SCREEN_SPACE_REPROJECT_WGSL } from './rayCastWgsl.ts'
import { temporalWgsl } from './temporalWgsl.ts'
import { historyWgsl } from '../denoise/shadowDenoiseTemporalWgsl.ts'

type V = number[]
const SIDE = 8
/** The pixel the tests reproject: its screen position is (-0.375, 0.625), the mirror of it (0.375, -0.625) is well inside the image. */
const PIXEL = [2, 1]
const UV = [(PIXEL[0]! + 0.5) / SIDE, (PIXEL[1]! + 0.5) / SIDE]
const DEPTH = 0.5
const diagonal = (...d: number[]) =>
  new Mat([d[0]!, 0, 0, 0, 0, d[1]!, 0, 0, 0, 0, d[2]!, 0, 0, 0, 0, d[3]!])
/** The camera's motion from this image's clip space to the last one's: none (the point in front of the eye), or one that puts every point
 *  behind the last eye at its own depth (w = -1, z = -z: the device depth z / w is the one it has now). It is its own inverse. */
const STILL = diagonal(1, 1, 1, 1)
const BEHIND = diagonal(1, 1, -1, -1)
/** A vector word with the surface's own motion (`hasOwnMotion`, bit 0) and a vector of about nothing; a still surface's word is 0. */
const OWN_MOTION = 32767 | (32767 << 16)

const texture = (load: (at: V) => V, size = [SIDE, SIDE]) => ({ size, load })
const sink = () => ({
  stored: [] as V[],
  store(_: V, a: V, b?: V) {
    this.stored.push(b ?? a)
  },
})

const view = (motion: Mat, extra: object = {}) => ({
  size: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
  clipToPrevClip: motion,
  prevClipToWorld: motion,
  clipToWorld: STILL,
  previous: [0.5, -0.5, 0.5, 0.5],
  tiles: [0, 0, 0, 0],
  temporal: [0, 0, 1, 0],
  blur: [1, 0, 1, 0],
  frame: [0, 0, 0, 0],
  depth: [0, 1, 1, 0],
  pixelRadius: [0.01, 0, 0, 0],
  sky: [0, 1, 0, 0],
  camera: [0, 0, 0, 1],
  ...extra,
})
const scope = (motion: Mat, word: number, extra: object = {}) => ({
  ssView: view(motion, extra),
  colorVectors: texture(() => [word, 0, 0, 0]),
  hizOpaqueDepth: () => DEPTH,
})

/** How many history texels the denoiser's accumulation loads for the pixel. */
function accumulationReads(motion: Mat, word: number) {
  let reads = 0
  const none = { s: { n: 0, c: [0, 0, 0, 0], m: 0 }, conf: 1 }
  const { denoiseCompute } = shaderRun<{ denoiseCompute: (id: V) => void }>(
    denoiseAccumulationWgsl('indirect'),
    ['denoiseCompute'],
    {
      ...scope(motion, word),
      dnParams: { grid: [SIDE, SIDE, 1, 0], time: [0, 1, 0, 0] },
      historyA: texture(() => (reads++, [0, 0, 0, 0])),
      historyB: texture(() => [0, 0, 0, 0]),
      dnMetaCur: () => ({ P: [0, 0, -2], depth: 2, N: [0, 0, 1], rough: 0 }),
      dnLoadSource: () => none,
      dnRejectTap: () => {},
      outA: sink(),
      outB: sink(),
    },
  )
  denoiseCompute([...PIXEL, 0])
  return reads
}

test('the accumulation reads no history for a still point behind the last eye; a point in front of it, or one that moves, reads it', () => {
  assert.equal(accumulationReads(BEHIND, 0), 0)
  assert.equal(accumulationReads(STILL, 0), 1)
  assert.equal(accumulationReads(BEHIND, OWN_MOTION), 1)
})

/** The reflections' temporal filter's result at the pixel: a white history over a plus of black with one white neighbour, after a cut (`cut`) or not. */
function temporalResult(motion: Mat, word: number, cut: boolean) {
  const out = sink()
  const { temporalCompute } = shaderRun<{ temporalCompute: (id: V) => void }>(
    temporalWgsl(),
    ['temporalCompute'],
    {
      ...scope(motion, word, { temporal: [0, 0, 1, cut ? 1 : 0] }),
      colorImage: texture((at) => (at[0] === PIXEL[0]! + 1 ? [1, 1, 1, 1] : [0, 0, 0, 1])),
      historyImage: texture(() => [1, 1, 1, 1]),
      temporalOut: out,
      ditherFloat: (rgb: V) => rgb,
      frameRandom: () => [0, 0],
    },
  )
  temporalCompute([...PIXEL, 0])
  return out.stored[0]!
}
const near = (a: V, b: V) => a.every((value, i) => Math.abs(value - b[i]!) <= 1e-9)

test('the temporal filter takes the new image alone for a still point behind the last eye, as after a cut; in front of it, the history', () => {
  assert.ok(near(temporalResult(BEHIND, 0, false), temporalResult(BEHIND, 0, true)))
  assert.ok(!near(temporalResult(STILL, 0, false), temporalResult(STILL, 0, true)))
  assert.ok(
    !near(temporalResult(BEHIND, OWN_MOTION, false), temporalResult(BEHIND, OWN_MOTION, true)),
  )
})

/** Where a hit of the reflections reads the last lit image, and its vignette. */
const reprojected = (motion: Mat, word: number) =>
  shaderRun<{ ssReprojectHit: (hit: V) => { uv: V; vignette: number } }>(
    SCREEN_SPACE_REPROJECT_WGSL,
    ['ssReprojectHit'],
    scope(motion, word),
  ).ssReprojectHit([...UV, DEPTH])

test('a reflection hit on a still point behind the last eye reads no light of the last image; in front of it, its own place', () => {
  assert.equal(reprojected(BEHIND, 0).vignette, 0)
  const still = reprojected(STILL, 0)
  assert.deepEqual([still.uv, still.vignette], [UV, 1])
  assert.equal(reprojected(BEHIND, OWN_MOTION).vignette, 1)
})

/** The reduction's first colour at the pixel: the last lit image red, its depth the one the camera's motion gives the point (z / w). */
const reduced = (motion: Mat, word: number) =>
  shaderRun<{ reductionFirstColor: (pixel: V) => { color: V } }>(
    prevFrameFirstWgsl(),
    ['reductionFirstColor'],
    {
      ...scope(motion, word),
      colorImage: texture(() => [1, 0, 0, 1]),
      prevDepth: texture(() => [DEPTH, 0, 0, 0]),
    },
  ).reductionFirstColor(PIXEL).color

test('the reduction of the last lit image takes no light for a still point behind the last eye; in front of it, the light there', () => {
  assert.deepEqual(reduced(BEHIND, 0), [0, 0, 0, 0])
  assert.deepEqual(reduced(STILL, 0), [1, 0, 0, 1])
  assert.ok(reduced(BEHIND, OWN_MOTION)[3]! > 0)
})

/** Where the shadows' accumulation places the pixel in the last image (`sdPlace`): its texture coordinate, depth and whether it holds a history. */
const placed = (motion: Mat, word: number) =>
  shaderRun<{ sdPlace: (at: V) => V }>(historyWgsl(false), ['sdPlace'], {
    ...scope(motion, word),
    dnParams: { grid: [SIDE, SIDE, 1, 0], previous: [SIDE, SIDE, 0, 0] },
  }).sdPlace(PIXEL)

test('the shadows place no history for a still point behind the last eye; in front of it, or moving, at its place', () => {
  assert.equal(placed(BEHIND, 0)[3], 0)
  assert.deepEqual(placed(STILL, 0), [...UV, DEPTH, 1])
  assert.equal(placed(BEHIND, OWN_MOTION)[3], 1)
})
