// The passes that carry a pixel into the last image by the camera's motion alone — the light shafts' and the fog's temporal
// filters, the clouds' reconstruction — read no history for a point behind the last eye (#1676): its last clip position has a w
// below zero, and its division by w mirrors it across the screen, onto another place's history (`lastPlace`). A point in front
// of the eye reads its history as before. Run in JavaScript from the shipped text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../materials/texture/shaderRun.fixture.ts'
import { BEHIND, Mat, STILL } from '../materials/texture/shaderRunMatrix.fixture.ts'
import { resolveSettings } from '../../../sdk-core/src/contracts/settingRules.ts'
import { SKY_QUALITY_RULES } from '../../../sdk-core/src/modules/sky/engine.ts'
import { cloudSetupOf } from '../modules/sky/clouds/cloudModes.ts'
import { reconstructProgram } from '../modules/sky/clouds/reconstructWgsl.ts'
import { fogTemporalWgsl, TEMPORAL_ENTRY } from './fog/separateTemporalWgsl.ts'
import {
  LIGHT_SHAFT_TEMPORAL_ENTRY,
  lightShaftTemporalProgram,
} from './lightShafts/temporalWgsl.ts'

type V = number[]
const SIDE = 8
/** The pixel the tests run: the mirror of its screen position is well inside the image. */
const PIXEL = [2, 1]
const DEPTH = 0.5
const texture = (load: (at: V) => V | number) => ({ size: [SIDE, SIDE], load })
/** A plus of black with one white neighbour: the filtered image and a white history differ. */
const plus = (at: V) => (at[0] === PIXEL[0]! + 1 ? [1, 1, 1, 1] : [0, 0, 0, 1])
const near = (a: V, b: V) => a.every((value, i) => Math.abs(value - b[i]!) <= 1e-9)

/** The light shafts' filtered pixel under the camera's `motion`, after a cut (`cut`) or not, over a white history. */
function shaft(motion: Mat, cut: boolean) {
  const run = shaderRun<Record<string, (position: V) => V>>(
    lightShaftTemporalProgram,
    [LIGHT_SHAFT_TEMPORAL_ENTRY.temporal],
    {
      view: {
        clipToPrevClip: motion,
        outputSize: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
        viewportUv: [1, 1, 1 / SIDE, 1 / SIDE],
        inputUv: [1, 1, 0, 0],
        inputRect: [0, 0, SIDE - 1, SIDE - 1],
        history: [0.5, -0.5, 0.5, 0.5],
        plusA: [0.2, 0.2, 0.2, 0.2],
        plusB: [0.2, 0, 0, 0],
        historyMax: [1, 1],
        exposure: [1, 1],
        cut: cut ? 1 : 0,
        slot: 0,
        quantization: 0,
      },
      source: texture(plus),
      sceneDepth: texture(() => DEPTH),
      heldImage: {},
      linearSampler: {},
      textureSampleLevel: () => [1, 1, 1, 1],
      frameRandom: () => [0, 0],
      ditherFloat: (rgb: V) => rgb,
    },
  )
  return run[LIGHT_SHAFT_TEMPORAL_ENTRY.temporal]!([PIXEL[0]! + 0.5, PIXEL[1]! + 0.5, 0, 1])
}

test('the light shafts take the new image alone for a point behind the last eye, as after a cut; in front of it, the history', () => {
  assert.ok(near(shaft(BEHIND, false), shaft(BEHIND, true)))
  assert.ok(!near(shaft(STILL, false), shaft(STILL, true)))
})

/** The camera's motion that carries every point ten screens to the right: off the last screen, the most blur. */
const AWAY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1])

// Mutant: the blur of a point behind the last eye left at its motion's, none (`select(…,1.0,!last.ahead)` dropped), red.
test('the light shafts sharpen a point behind the last eye as one that left the screen: no seam between them', () => {
  assert.ok(near(shaft(BEHIND, false), shaft(AWAY, false)))
})

/** The fog's filtered pixel under the camera's `motion`, after a cut (`cut`) or not, over a white history. */
function fog(motion: Mat, cut: boolean) {
  const stored: V[] = []
  const run = shaderRun<Record<string, (id: V, local: V) => void>>(
    fogTemporalWgsl('rgba16float'),
    [TEMPORAL_ENTRY],
    {
      taa: {
        clipToPrevClip: motion,
        size: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
        history: [SIDE, SIDE, SIDE, SIDE],
        params: [0.1, 1, 1, cut ? 1 : 0],
        frame: [0, 0, 0, 0],
      },
      colour: texture(plus),
      depthTexture: texture(() => DEPTH),
      vectors: texture(() => [0, 0, 0, 0]),
      history: {},
      historySampler: {},
      textureSampleLevel: () => [1, 1, 1, 1],
      groupColours: Array.from({ length: 64 }, () => [0, 0, 0, 0]),
      workgroupBarrier: () => {},
      historyOut: { store: (_: V, value: V) => stored.push(value) },
      levelOut: { store: () => {} },
      frameRandom: () => [0, 0],
      ditherFloat: (rgb: V) => rgb,
    },
  )
  run[TEMPORAL_ENTRY]!([...PIXEL, 0], [1, 1, 0])
  return stored[0]!
}

test('the fog takes the new image alone for a point behind the last eye, as after a cut; in front of it, the history', () => {
  assert.ok(near(fog(BEHIND, false), fog(BEHIND, true)))
  assert.ok(!near(fog(STILL, false), fog(STILL, true)))
})

/** Whether the clouds' reconstruction reads the history for the pixel, the last view-projection `motion` and this one's
 *  inverse the identity. */
function cloudReads(motion: Mat) {
  const setup = cloudSetupOf(resolveSettings(SKY_QUALITY_RULES, {}))
  const { reproject } = shaderRun<{ reproject: (position: V) => { valid: boolean } }>(
    reconstructProgram(setup, true),
    ['reproject'],
    {
      view: {
        inverseViewProj: STILL,
        previousViewProj: motion,
        destination: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
        offset: [0, 0, 0, 0],
        depthTerms: [0, DEPTH, 0, 1],
        distances: [0, 0, 0, 0],
        traced: { coordRect: [0, 0, SIDE - 1, SIDE - 1], uvRect: [0, 0, 1, 1] },
      },
      tracedDepth: texture(() => [1, 1, 1, 1]),
    },
  )
  return reproject([PIXEL[0]! + 0.5, PIXEL[1]! + 0.5]).valid
}

test('the clouds read no history for a ray behind the last eye; in front of it, they do', () => {
  assert.equal(cloudReads(BEHIND), false)
  assert.equal(cloudReads(STILL), true)
})
