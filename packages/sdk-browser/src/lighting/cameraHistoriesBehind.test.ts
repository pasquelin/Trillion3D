// The passes that carry a pixel into the last image by the camera's motion alone — the light shafts' and the fog's temporal
// filters — read no history for a point behind the last eye (#1676): its last clip position has a w
// below zero, and its division by w mirrors it across the screen, onto another place's history (`lastPlace`). A point in front
// of the eye reads its history as before. Run in JavaScript from the shipped text; the clouds' reconstruction is held by
// `modules/sky/clouds/historyBehind.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../materials/texture/shaderRun.fixture.ts'
import { BEHIND, Mat, STILL } from '../materials/texture/shaderRunMatrix.fixture.ts'
import { fogTemporalWgsl, TEMPORAL_ENTRY } from './fog/separateTemporalWgsl.ts'
import {
  DEPTH,
  sameLanes,
  PIXEL,
  plus,
  SIDE,
  texture,
  type V,
} from './screenSpaceTracing/screenSpaceRun.fixture.ts'
import {
  LIGHT_SHAFT_TEMPORAL_ENTRY,
  lightShaftTemporalProgram,
} from './lightShafts/temporalWgsl.ts'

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
  assert.ok(sameLanes(shaft(BEHIND, false), shaft(BEHIND, true)))
  assert.ok(!sameLanes(shaft(STILL, false), shaft(STILL, true)))
})

/** The camera's motion that carries every point ten screens to the right: off the last screen, the most blur. */
const AWAY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1])

// Mutant: the blur of a point behind the last eye left at its motion's, none (`select(…,1.0,!last.ahead)` dropped), red.
test('the light shafts sharpen a point behind the last eye as one that left the screen: no seam between them', () => {
  assert.ok(sameLanes(shaft(BEHIND, false), shaft(AWAY, false)))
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
  assert.ok(sameLanes(fog(BEHIND, false), fog(BEHIND, true)))
  assert.ok(!sameLanes(fog(STILL, false), fog(STILL, true)))
})
