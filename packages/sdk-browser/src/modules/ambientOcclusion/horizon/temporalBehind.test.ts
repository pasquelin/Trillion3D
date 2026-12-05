// The horizon occlusion's temporal filter reads the history where the pixel's point stood in the last image (`hzReproject`), run in
// JavaScript from the shipped text: a still point behind the last image's eye stood nowhere in it, and its division by w would mirror it
// onto another surface's history (#1676). It reads none, as a point that left the image: the pixel keeps this image's value; a point in
// front of the eye blends its history in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { HORIZON_TEMPORAL_WGSL } from './filterWgsl.ts'

const SIDE = 256
/** The pixel next to the centre: the mirror of its point is a third of a pixel away, near enough for its history to be read. */
const PIXEL = [127, 127]
const CURRENT = 0.5
const diagonal = (...d: number[]) =>
  new Mat([d[0]!, 0, 0, 0, 0, d[1]!, 0, 0, 0, 0, d[2]!, 0, 0, 0, 0, d[3]!])
/** The camera's motion: none, or one that puts every point behind the last eye at its own depth (w = -1). */
const STILL = diagonal(1, 1, 1, 1)
const BEHIND = diagonal(1, 1, -1, -1)

const filtered = (clip: Mat) =>
  shaderRun<{ hzTemporalMain: (at: number[]) => number[] }>(
    HORIZON_TEMPORAL_WGSL,
    ['hzTemporalMain'],
    {
      view: {
        rects: [SIDE, SIDE, 0, 0],
        lens: [1, 1, SIDE, SIDE],
        input: [SIDE, SIDE, 0, 0],
        history: [SIDE, SIDE, 0, 0],
        clip,
        delta: [0, 0, 0.1, 0],
      },
      hzInputLinear: () => CURRENT,
      hizOpaqueDepth: () => 0.5,
      vectors: { size: [SIDE, SIDE], load: () => [0, 0, 0, 0] },
      historyTex: { size: [SIDE, SIDE], load: () => [0.55, 0, 0, 0] },
    },
  ).hzTemporalMain([PIXEL[0]! + 0.5, PIXEL[1]! + 0.5, 0, 1])[0]!

test('the temporal filter keeps this image alone for a still point behind the last eye; in front of it, blends the history', () => {
  assert.equal(filtered(BEHIND), CURRENT)
  assert.ok(Math.abs(filtered(STILL) - (0.55 * 0.9 + CURRENT * 0.1)) < 1e-12)
})
